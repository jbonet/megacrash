// DOM overlay: counters, bars, floating numbers and result screens.
import * as THREE from 'three';
import { shortUsd } from './world.js';

const $ = (id) => document.getElementById(id);
export const usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const _v = new THREE.Vector3();
export const MEDALS = [['b', 'Bronze'], ['s', 'Silver'], ['g', 'Gold']];

export class HUD {
  constructor() {
    this.pops = []; this.shown = 0; this.cache = {};
    this.hintT = 0;
  }
  show(...ids) { for (const id of ['hud', 'menu', 'results', 'inspectbar', 'cine']) $(id).hidden = !ids.includes(id); }
  set(id, prop, v) { const k = id + prop; if (this.cache[k] !== v) { this.cache[k] = v; if (prop === 'text') $(id).textContent = v; else $(id).style.setProperty(prop, v); } }

  reset() {
    this.shown = 0; $('mults').replaceChildren(); this.cache = {};
    this.pops.forEach((p) => p.el.remove()); this.pops = [];
    this.mode('drive'); this.hint('');
  }
  /** Letterbox with the map's name (and later the bill). */
  cine(title, skip) { this.shown = 0; $('cine-title').textContent = title; $('bill').textContent = ''; $('cine-targets').textContent = ''; $('cine-targets').classList.remove('on'); $('skip').textContent = skip; this.show('cine'); }
  targets(list) { $('cine-targets').textContent = [...MEDALS].reverse().map(([, n], i) => `${n}  ${shortUsd(list[2 - i])}`).join('\n'); $('cine-targets').classList.add('on'); }
  cut() { const f = $('fade'); f.classList.remove('cut'); void f.offsetWidth; f.classList.add('cut'); }
  mode(m) {
    $('drivebar').hidden = m !== 'drive'; $('crashbar').hidden = $('clock').hidden = m !== 'crash';
    $('touch').classList.toggle('crash', m === 'crash');
    document.querySelector('#touch [data-hold=boost]').textContent = m === 'crash' ? 'Slow' : 'Boost';
  }
  hint(t, secs = 3) { $('hint').textContent = t || $('hint').textContent; $('hint').classList.toggle('on', !!t); this.hintT = secs; }
  mult(text, color) { const b = document.createElement('b'); b.textContent = text; b.style.color = color; $('mults').append(b); }

  pop(text, pos, cls = '', life = 1.1) {
    // Only one headline at a time.
    if (cls === 'word' || cls === 'good') this.pops = this.pops.filter((p) => { if (p.head) p.el.remove(); return !p.head; });
    if (this.pops.length > 14) this.pops.shift().el.remove();
    const el = document.createElement('div');
    el.className = `pop ${cls}`; el.textContent = text;
    $('pops').append(el);
    this.pops.push({ el, pos: pos && pos.clone(), dx: pos && !cls ? (Math.random() - 0.5) * 150 : 0, life, max: life, tilt: 0, w: 0, head: cls === 'word' || cls === 'good', big: cls === 'big', bill: cls === 'bill' });
  }

  update(dt, cam, g) {
    const W = innerWidth, H = innerHeight, rows = [];
    this.pops = this.pops.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) { p.el.remove(); return false; }
      const t = 1 - p.life / p.max;
      let x = W / 2, y = H * 0.24, vis = true;
      if (p.pos) { _v.copy(p.pos); _v.y += 2 + t * 4; _v.project(cam); x = (_v.x * 0.5 + 0.5) * W + p.dx; y = (-_v.y * 0.5 + 0.5) * H; vis = _v.z < 1 && !(p.bill && (Math.abs(_v.x) > 0.96 || Math.abs(_v.y) > 0.8)); }
      p.w ||= p.el.offsetWidth;
      x = Math.min(W - p.w / 2 - 10, Math.max(p.w / 2 + 10, x)); y = Math.min(H - 60, Math.max(110, y));
      if (y < 190 && x + p.w / 2 > W - 360) y = 190; // the score lives in that corner
      if (p.big || p.bill) { for (let i = 0; i < 5 && rows.some((q) => Math.abs(q.y - y) < 54 && Math.abs(q.x - x) < (q.w + p.w) / 2); i++) y += 56; rows.push({ x, y, w: p.w }); }
      const s = t < 0.12 ? 0.6 + (t / 0.12) * 0.48 : t < 0.2 ? 1.08 - ((t - 0.12) / 0.08) * 0.08 : t > 0.8 ? (1 - t) / 0.2 : 1;
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${p.tilt}deg) scale(${s.toFixed(3)})`;
      p.el.style.visibility = vis ? 'visible' : 'hidden';
      return true;
    });
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.hint('');
    const goal = g.tally;
    const d = goal - this.shown;
    this.shown = Math.abs(d) < 60 ? goal : this.shown + d * Math.min(1, dt * 9);
    if (g.state === 'count') this.set('bill', 'text', usd(this.shown));
    else this.set('damage', 'text', g.state === 'crash' || g.state === 'settle' ? `${g.wrecks} wrecked` : ''); // the money waits until the dust has settled
    if (g.state === 'drive') {
      this.set('speed', '--k', '1');
      $('speed').firstChild.textContent = Math.round(Math.max(0, g.player.speed) * 3.6);
      this.set('boost', '--v', g.player.meter.toFixed(3));
    } else if (g.state === 'crash') {
      this.set('impact', '--v', g.impact.toFixed(3));
      const k = Math.min(1, g.charge / g.need), ready = k >= 1 && !g.broke;
      this.set('breaker', '--v', g.broke ? '0' : k.toFixed(3));
      $('breaker').classList.toggle('ready', ready);
      const left = Math.ceil(g.need - g.charge);
      const t = ready ? 'Crashbreaker! Hit Space' : g.broke ? 'Crashbreaker used' : `Crashbreaker in ${left}`;
      if (this.cache.bt !== t) { this.cache.bt = t; $('breaker').lastChild.textContent = ready && document.body.classList.contains('touch') ? 'Crashbreaker!' : t; }
      this.set('clock', '--v', `${Math.max(0, (g.clock / g.clockMax) * 100).toFixed(1)}%`);
      $('clock').lastChild.textContent = Math.max(0, g.clock).toFixed(1);
    }
  }

  results(g, r) {
    $('verdict').textContent = r.medal === 2 ? 'Insurance nightmare!' : r.medal === 1 ? 'Beautiful carnage' : r.medal === 0 ? 'Respectable wreckage' : r.wrecks ? 'Barely a dent' : 'You missed?!';
    const rows = [['Vehicles wrecked', r.wrecks], ['Structures wrecked', r.structures], ['Damage', usd(r.damage)], ['Cash pickups', usd(r.cash)], ['Multiplier', `x${r.mult}`]];
    $('tally').replaceChildren(...rows.flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; }));
    $('medals').replaceChildren(...MEDALS.map(([c, n], i) => { const d = document.createElement('div'); d.textContent = `${n} ${shortUsd(g.def.targets[i])}`; if (r.medal >= i) { d.className = `won ${c}`; d.style.animationDelay = `${0.4 + i * 0.22}s`; } return d; }));
    $('total').textContent = usd(r.total); $('total').classList.toggle('record', r.record);
    this.show('results');
  }
}
