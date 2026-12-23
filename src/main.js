import RAPIER from '@dimforge/rapier3d-compat';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './style.css';
import { Game } from './game.js';
import { Renderer } from './render.js';
import { loadSurfaces } from './gfx.js';
import { setClearcoat, loadVehicles } from './vehicles.js';
import { setKitSize } from './kit.js';
import { HUD, usd, MEDALS } from './hud.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { THEMES, shortUsd } from './world.js';
import { randomLevel } from './levels.js';
import CREDITS from './credits.json';

const $ = (id) => document.getElementById(id);

async function boot() {
  const view = new Renderer($('view')), small = Math.min(screen.width, screen.height) < 600;
  view.lit = {};
  const part = [0, 0], load = (i) => (k) => { part[i] = k; $('loading').style.setProperty('--v', (part[0] * 0.4 + part[1] * 0.6).toFixed(2)); };
  setKitSize(small || view.tier === 'low' ? 512 : 1024);
  await Promise.all([
    RAPIER.init(), document.fonts.load('700 40px "Barlow Condensed"'), document.fonts.load('500 20px "Barlow Condensed"'),
    loadSurfaces(small ? 512 : 1024, load(0)), loadVehicles(small || view.tier === 'low' ? 512 : 1024, load(1)),
    ...Object.values(THEMES).map(async (t) => { view.lit[t.sky] = await view.sky(t.sky, t.bounce); }),
  ]);
  let muted = false;
  try { muted = localStorage.getItem('megacrash.muted') === '1'; } catch { /* storage unavailable */ }
  const input = new Input(), hud = new HUD(), audio = new Audio(muted);
  const game = new Game(view, hud, input, audio);
  document.body.classList.toggle('touch', input.isTouch);
  let pick = 0;

  view.onTier = (T) => { setClearcoat(T.coat); if (game.world) game.world.sim.reach = T.reach ?? 1; const S = game.world?.sun.shadow; if (S && S.mapSize.x !== T.shadow) { S.mapSize.setScalar(T.shadow); S.map?.dispose(); S.map = null; } label(); };
  const label = () => { $('quality').textContent = `Graphics: ${view.auto ? `auto (${view.tier})` : view.tier}`; };
  const size = () => {
    view.resize();
    game.camera.aspect = innerWidth / innerHeight; game.camera.updateProjectionMatrix();
  };
  addEventListener('resize', size); size();

  const cards = () => {
    $('cards').replaceChildren(...game.levels.map((l, i) => {
      const b = document.createElement('button'), art = document.createElement('img'), n = document.createElement('span'), s = document.createElement('small');
      b.className = 'card'; b.setAttribute('aria-pressed', i === pick);
      art.src = `${import.meta.env.BASE_URL}cards/${l.id}.jpg`; art.alt = ''; art.draggable = false;
      n.textContent = l.id === 'random' ? 'Random map' : l.name;
      const best = game.save.best[l.id], m = game.save.medal[l.id];
      s.textContent = best ? `${shortUsd(best)}${m >= 0 ? `, ${MEDALS[m][1].toLowerCase()}` : ''}` : 'Not crashed yet';
      b.append(art, n, s);
      b.onclick = () => { audio.start(); audio.play('ui'); if (i === pick) return; select(i); };
      return b;
    }));
    const l = game.levels[pick];
    $('picked').querySelector('h2').textContent = l.name; $('blurb').textContent = l.blurb;
    $('targets').textContent = `Gold ${shortUsd(l.targets[2])}. Your best: ${game.save.best[l.id] ? usd(game.save.best[l.id]) : 'none yet'}`;
    $('shuffle').hidden = l.id !== 'random';
  };
  const select = (i) => { pick = i; game.menu(game.levels[i]); cards(); $('touch').hidden = true; };
  const play = (intro = true) => { audio.start(); game.start(game.levels[pick], intro); $('touch').hidden = !input.isTouch; document.activeElement?.blur(); };
  game.openMenu = () => select(pick);
  $('play').onclick = () => play(); $('again').onclick = () => play(false);
  $('inspect').onclick = () => { audio.play('ui'); game.setInspect(true); document.activeElement?.blur(); };
  $('back').onclick = () => { audio.play('ui'); game.setInspect(false); };
  $('quit').onclick = () => { audio.play('ui'); select(pick); };
  $('next').onclick = () => { pick = (pick + 1) % game.levels.length; if (game.levels[pick].id === 'random') game.random = randomLevel(); play(); };
  $('quality').onclick = () => { audio.play('ui'); view.cycle(); };
  const about = (on) => { audio.play('ui'); $('credits').hidden = !on; $('menu').hidden = on; (on ? $('credits-back') : $('about')).focus({ preventScroll: true }); };
  $('artists').replaceChildren(...CREDITS.flatMap(({ by, models }) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = by;
    models.forEach(([name, id], i) => { const a = document.createElement('a'); a.href = `https://sketchfab.com/3d-models/${id}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = name; dd.append(i ? ', ' : '', a); });
    return [dt, dd];
  }));
  $('about').onclick = () => about(true); $('credits-back').onclick = () => about(false);
  $('shuffle').onclick = () => { audio.start(); audio.play('ui'); game.random = randomLevel(); select(pick); };
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat) { audio.setMuted(!audio.muted); try { localStorage.setItem('megacrash.muted', audio.muted ? '1' : '0'); } catch { /* storage unavailable */ } }
    if (e.code === 'KeyG' && !e.repeat) hud.hint(`Graphics: ${view.cycle()}`, 2);
    if (game.state !== 'menu' || e.repeat) return;
    if (!$('credits').hidden) { if (e.code === 'Escape') about(false); return; }
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') { audio.start(); audio.play('ui'); select((pick + (e.code === 'ArrowRight' ? 1 : -1) + game.levels.length) % game.levels.length); }
    else if ((e.code === 'Enter' || e.code === 'Space') && !(e.target instanceof HTMLButtonElement)) play();
  });
  document.addEventListener('visibilitychange', () => audio.suspend(document.hidden));

  game.onLoading = (k) => { $('loading').style.setProperty('--v', k.toFixed(2)); $('loading').classList.toggle('done', k >= 1); };
  select(0);
  let last = performance.now(), slow = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000, dt = Math.max(0, Math.min(raw, 0.066));
    last = now;
    if (game.paused || !game.world || game.waiting) return;
    game.update(dt);
    if (game.focus) view.mirror(game.scene, game.mirrorAt(), game.player?.car.mesh);
    view.render(game.scene, game.camera);
    // Give up some quality on machines that cannot keep up.
    slow = raw > 0.024 && raw < 0.4 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 70) { slow = -40; view.relax(); }
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) window.mega = game;
}

boot().catch((e) => {
  console.error(e);
  $('loading').textContent = 'This game needs WebGL 2 and WebAssembly. Try a current browser.';
  $('loading').style.fontSize = '24px';
});
