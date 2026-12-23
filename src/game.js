// Game flow: menu -> drive -> crash -> results.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { kit, loadKit } from './kit.js';
import { World, kitFor, PICKUP_COLOR, kindOf } from './world.js';
import { Player } from './player.js';
import { FX } from './fx.js';
import { STEP, G } from './sim.js';
import { LEVELS, randomLevel } from './levels.js';
import { usd } from './hud.js';
import { clamp, damp, lerp, shared } from './gfx.js';

const DRIVE_LIMIT = 60;
const TOUR = [3, 2.4, 3]; // seconds for each shot of the look round
const NAMES = { hatch: 'Hatchback', sedan: 'Saloon', estate: 'Estate', suv: 'SUV', taxi: 'Taxi', police: 'Police car', sports: 'Sports car', pickup: 'Pickup', van: 'Van', ambulance: 'Ambulance', bus: 'Bus', truck: 'Truck', tanker: 'Fuel tanker', wagon: 'Rail wagon', player: 'Your car' };
const PLACES = { 'BUILDING DOWN!': 'Building', 'GAS STATION!': 'Gas station', 'RAILWAY COLLAPSE!': 'Railway bridge', 'BRIDGE COLLAPSE!': 'Bridge' };
const SAVE = 'megacrash.v1';
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _dir = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Game {
  constructor(view, hud, input, audio) {
    Object.assign(this, { view, renderer: view.gl, hud, input, audio });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 5200);
    this.fx = new FX(this.scene);
    this.save = { best: {}, medal: {} };
    try { Object.assign(this.save, JSON.parse(localStorage.getItem(SAVE))); } catch { /* storage unavailable */ }
    this.random = randomLevel();
    this.state = 'menu';
    this.acc = 0; this.scale = 1; this.shake = 0; this.orbit = 0; this.focus = new THREE.Vector3();
    this.zero();
  }

  get levels() { return [...LEVELS, this.random]; }
  store() { try { localStorage.setItem(SAVE, JSON.stringify(this.save)); } catch { /* storage unavailable */ } }

  zero() {
    Object.assign(this, { damage: 0, cash: 0, mult: 1, wrecks: 0, structures: 0, charge: 0, impact: 1, clock: 0, clockMax: 1, hold: 0, quiet: 0, runTime: 0, tally: 0, said: '', flash: 0, broke: false });
    this.bills = new Map(); // what each vehicle and building has cost so far
  }

  load(def, rush = false) {
    this.view.keep(); this.world?.dispose();
    this.fx.reset();
    this.def = def;
    this.zero();
    this.acc = 0; this.scale = 1; this.shake = 0;
    this.need = def.breaker;
    this.world = new World(this.scene, this.fx, {
      damage: (n, pos, label, src) => this.onDamage(n, pos, label, src),
      wreck: (car) => this.onWreck(car),
      playerHit: (dv, other) => this.onPlayerHit(dv, other),
      sound: (n, v, p) => this.audio.play(n, v, p),
      shake: (n, p) => { this.shake = Math.min(1.4, this.shake + n * clamp(1.2 - this.focus.distanceTo(p) / 90, 0, 1)); },
    }, def, this.view, rush);
    this.player = null; this.world.sim.camera = this.camera;
    // Real headlights for the player's car at night. They exist, unlit, in the menu too: adding a light later would rebuild every shader.
    this.beam = this.world.theme.night ? new THREE.SpotLight(0xfff1dc, 0, 95, 0.4, 0.8, 1.8) : null;
    if (this.beam) this.world.group.add(this.beam, this.beam.target);
  }

  /** Holds the picture until the graphics card is ready for the new map. */
  async heat() {
    const ticket = (this.ticket = {}); this.waiting = true;
    try { await Promise.all([this.view.warm(this.scene, this.camera), this.world.crack((k) => this.ticket === ticket && this.onLoading?.(0.9 + k * 0.1))]); } finally { if (this.ticket === ticket) { this.waiting = false; this.onLoading?.(1); } }
  }

  /** Models a map needs are fetched the first time it is opened. */
  ready(def) { return kitFor(def).every((n) => kit(n)); }
  async prepare(def, then) {
    const ticket = (this.ticket = {}); this.waiting = true; this.onLoading?.(0);
    try { await loadKit(kitFor(def), (k) => this.ticket === ticket && this.onLoading?.(k * 0.9)); if (this.ticket === ticket) then(); }
    finally { if (this.ticket === ticket) { this.waiting = false; this.onLoading?.(1); } } // unless the map itself is still warming up
  }

  menu(def = this.def || LEVELS[0]) {
    if (!this.ready(def)) return this.prepare(def, () => this.menu(def));
    this.load(def);
    this.state = 'menu';
    this.orbit = 0.6; this.resetCam();
    this.focus.set(0, 3, -4);
    this.hud.reset(); this.hud.show('menu'); this.heat();
  }

  start(def = this.def, intro = false) {
    if (!this.ready(def)) return this.prepare(def, () => this.start(def, intro));
    this.load(def, true);
    this.player = new Player(this.world);
    if (this.beam) { const l = this.beam; l.intensity = 2600; l.position.set(0, 0.1, -2.2); l.target.position.set(0, -1.1, -22); this.player.car.mesh.add(l, l.target); }
    this.camYaw = this.player.yaw;
    this.hud.reset(); this.input.clear(); this.resetCam();
    if (intro) {
      this.state = 'intro'; this.tour = 0; this.shotNo = -1; this.shots = [this.shot(this.world.cx(0), 2, 0, 58, 0)]; this.shots.push(this.landmark(this.shots[0].a));
      this.hud.cine(def.name, this.input.isTouch ? 'Tap to start' : 'Space to start'); this.placeTourCam();
    } else this.go();
    this.heat();
  }

  /** Behind the wheel. */
  go() {
    this.state = 'drive'; this.input.clear(); this.hud.show('hud'); this.hud.cut();
    this.player.go();
    this.focus.copy(this.player.pos);
    this.hud.pop('GO!', null, 'word', 1);
    this.hud.hint(this.input.isTouch ? 'Hit the traffic, or ram a building to drop it on the road' : 'W drives, S or Space brakes, Shift boosts. Brake into a turn to swing the car round', 5);
    this.placeDriveCam(1, true);
  }

  // ------------------------------------------------------------- the look round before a run
  /** Finds the side of a point with the clearest view of it. */
  shot(x, y, z, r, bulk, not = null) {
    const at = new THREE.Vector3(x, y, z), w = this.world.sim.world, open = (a) => {
      const from = { x: x + Math.sin(a) * r, y: Math.max(y, this.world.ground(x + Math.sin(a) * r, z + Math.cos(a) * r)) + r * 0.36, z: z + Math.cos(a) * r }, d = { x: x - from.x, y: y - from.y, z: z - from.z }, l = Math.hypot(d.x, d.y, d.z);
      const hit = w.castRay(new RAPIER.Ray(from, { x: d.x / l, y: d.y / l, z: d.z / l }), l, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
      return Math.min(hit ? hit.timeOfImpact : l, l - bulk);
    };
    let best = -1, a0 = 0;
    for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.283; if (not !== null && Math.cos(a - not) > 0.4) continue; const k = Math.min(open(a - 0.3), open(a - 0.1), open(a + 0.1), open(a + 0.3)); if (k > best + 0.5) { best = k; a0 = a; } }
    return { at, r, a: a0 };
  }

  /** The most expensive thing to knock down around the junction. */
  landmark(not) {
    const near = this.world.sim.sites.filter((s) => Math.hypot(s.x, s.z) < 85), s = near.sort((a, b) => b.bonus - a.bonus)[0];
    if (!s) { const p = this.world.crashPickups.find((l) => l.kind === 'x4') || { x: 0, y: 2, z: 0 }; return this.shot(p.x, p.y, p.z, 34, 0, not); }
    const [w, h, d] = s.model.size, bulk = s.span ? 8 : Math.hypot(w, d) / 2;
    return this.shot(s.x, s.span ? 6 : s.y + Math.min(h * 0.45, 16), s.z, s.span ? 52 : bulk + 38, bulk, not);
  }

  placeTourCam() {
    const w = this.world, cam = this.camera; let t = this.tour, i = 0; while (i < 2 && t > TOUR[i]) t -= TOUR[i++];
    const k = clamp(t / TOUR[i]);
    if (i !== this.shotNo) { this.shotNo = i; if (i) this.hud.cut(); if (i === 2) this.hud.targets(this.def.targets); }
    cam.up.set(0, 1, 0);
    if (i < 2) {
      const s = this.shots[i], a = s.a + (k - 0.5) * 0.6, r = s.r * (1.04 - k * 0.12), x = s.at.x + Math.sin(a) * r, z = s.at.z + Math.cos(a) * r;
      this.focus.copy(s.at); cam.position.set(x, Math.max(s.at.y, w.ground(x, z)) + s.r * 0.36 * (1.08 - k * 0.16), z); cam.lookAt(s.at);
    } else { // back up the road, to end behind the car
      const e = 1 - (1 - k) ** 3, p = this.player, sn = Math.sin(p.yaw), c = Math.cos(p.yaw), z = lerp(w.startZ * 0.45, p.pos.z + c * 7.4, e), near = clamp((z - p.pos.z + 30) / 37);
      cam.position.set(lerp(w.cx(z), p.pos.x + sn * 7.4, near), lerp(w.cy(z) + 6, p.pos.y + 2.5, near * near), z);
      const f = z - 28; this.focus.set(w.cx(f), w.cy(f) + 1.5, f); cam.lookAt(_v.copy(this.focus).lerp(_w.set(p.pos.x - sn * 9, p.pos.y + 0.9, p.pos.z - c * 9), near));
    }
    this.setFov(i < 2 ? 50 : 60, 1);
  }

  resetCam() {
    this.inspect = false; this.zoom = 1; this.tilt = null; this.touched = false;
    this.input.lookX = this.input.lookY = 0; this.input.zoom = 1;
  }

  /** After a run: hide the score card and fly around the wreckage. */
  setInspect(on) {
    this.inspect = on;
    this.hud.show(on ? 'inspectbar' : 'results');
  }

  // ------------------------------------------------------------- scoring
  /** Damage is only noted down during the crash. The bill is added up once everything has settled. */
  onDamage(n, pos, label, src) {
    if (this.state !== 'crash' && this.state !== 'drive' && this.state !== 'settle') return;
    this.damage += n;
    const key = src || 'street', b = this.bills.get(key);
    if (b) b.usd += n; else this.bills.set(key, { src, usd: n, pos: pos.clone() });
    if (label && !(this.said === label && this.runTime - this.saidAt < 1.2)) { this.said = label; this.saidAt = this.runTime; this.hud.pop(label, pos, 'big', 1.9); }
  }

  onWreck(car) {
    if (this.state !== 'drive' && this.state !== 'crash' && this.state !== 'settle') return;
    this.wrecks++;
    this.onDamage(car.T.usd * 0.15, car.p1, null, car);
    if (this.state === 'crash') {
      this.addCharge(1);
      this.clock = Math.min(this.clockMax, this.clock + 0.35 * clamp(1 - (this.runTime - this.crashAt) / 20)); // wrecks buy time, less and less of it
    }
    if (Math.random() < 0.25) this.audio.play('horn', 0.8, car.p1);
  }

  addCharge(n) {
    if (this.broke) return; // one per run
    const before = this.charge < this.need;
    this.charge += n;
    if (before && this.charge >= this.need) { this.audio.play('ready'); this.hud.hint(this.input.isTouch ? 'Crashbreaker ready. Tap Boom!' : 'Crashbreaker ready. Hit Space!', 2.5); }
  }

  onPlayerHit(dv, other) {
    if (this.state !== 'drive') return false;
    if (other.rail) return false;
    // Out on the approach, light traffic gets shunted aside instead of ending the run.
    if (other.kind === 'car' && other.T.m <= 2.1 && this.player.pos.z > 40) {
      if (this.player.speed > 18) { this.shunt(other); return true; }
      this.shake = Math.min(0.5, this.shake + dv * 0.03); return false;
    }
    const hard = other.kind === 'car' ? 3 : other.kind === 'chunk' ? 5 : other.wall ? 15 : 17;
    if (dv < hard) { this.shake = Math.min(0.5, this.shake + dv * 0.03); return false; }
    if (other.kind === 'chunk' && other.look.tough < 5) return false;
    this.startCrash(dv);
    return false;
  }

  shunt(car) {
    const { player } = this, sim = this.world.sim, pv = player.car.pv, keep = 0.93;
    player.car.body.setLinvel({ x: pv.x * keep, y: pv.y, z: pv.z * keep }, true);
    if (car.shunted) return;
    car.shunted = true;
    sim.wreck(car);
    const c = Math.cos(player.yaw), s = Math.sin(player.yaw);
    const side = Math.sign((car.p1.x - player.pos.x) * c - (car.p1.z - player.pos.z) * s) || 1;
    car.body.setLinvel({ x: pv.x * 0.85 + c * side * 7, y: 3, z: pv.z * 0.85 - s * side * 7 }, true);
    car.body.setAngvel({ x: -0.6, y: side * 3, z: -side * 1.6 }, true);
    sim.hurt(car, 0.4);
    const nose = _w.set(0, 0, -player.car.T.l / 2).applyQuaternion(player.car.q1).add(player.pos).clone();
    sim.crumple(car, nose, _v.copy(pv), 14, 1.6); this.fx.glass(nose, 14, pv, nose.y - 0.6); sim.shed(nose, 3, [0.03, 0.03, 0.03], 3, pv);
    this.fx.sparks(nose, 14, pv); this.audio.play('crash', 0.7); this.shake = 0.7;
    player.meter = Math.min(1, player.meter + 0.15);
    this.hud.pop('SHUNT!', car.p1.clone().setY(car.p1.y + 2.8), 'good', 0.9); // above the money it made
  }

  startCrash(dv) {
    this.state = 'crash'; this.input.press.breaker = false; // that was the brake
    this.player.crash(); if (this.beam && dv > 6) this.beam.intensity = 0;
    this.world.sim.chaos = true;
    this.clock = this.clockMax = 12; this.crashAt = this.runTime;
    this.hold = 0.75; this.flash = 0.25; this.shake = 1;
    this.fx.sparks(this.player.pos, 24, this.player.car.pv);
    this.audio.play('crash', 1); this.audio.play('boom', 0.5);
    this.hud.mode('crash');
    this.hud.hint(this.input.isTouch ? 'Steer your wreck to the coins. Drag to look around' : 'WASD steers the wreck. Mouse looks around, wheel zooms. Shift is slow motion', 5);
    for (const l of this.world.crashPickups) if (l.kind !== 'x4') this.world.addPickup(l.kind, l.x, l.y, l.z);
    this.camDist = 9;
  }

  crashbreaker() {
    const p = this.player.pos.clone();
    this.broke = true; this.charge = 0; this.hud.hint('');
    this.world.sim.explode(p, 18, 17, 1);
    const b = this.player.car.body, v = b.linvel();
    this.steerDir(_dir);
    b.setLinvel({ x: v.x * 0.4 + _dir.x * 10, y: 9.5, z: v.z * 0.4 + _dir.z * 10 }, true);
    this.clockMax = Math.max(this.clockMax, 12); this.clock = Math.min(this.clockMax, this.clock + 5);
    this.hold = 0.45; this.flash = 1; this.shake = 1.3; this.impact = Math.min(1, this.impact + 0.5);
    this.hud.pop('CRASHBREAKER!', null, 'word', 1.2);
    for (const l of this.world.crashPickups) if (l.kind === 'x4') { this.world.addPickup('x4', l.x, l.y, l.z); this.hud.hint('4X is out there. Steer to it!', 3); }
  }

  take(p) {
    p.taken = true;
    this.world.group.remove(p.mesh);
    const type = kindOf(p.kind);
    this.fx.ring(p.pos, 6, PICKUP_COLOR[type]);
    if (type === 'boost') { this.player.collectBoost(); this.audio.play('boost'); this.hud.pop('SPEED!', null, 'good', 0.8); return; }
    if (type === 'cash') { this.cash += p.kind; this.audio.play('cash'); this.hud.mult('$', '#f2b632'); this.hud.pop('CASH!', p.pos, 'big', 1.5); }
    else {
      const n = type === 'x4' ? 4 : 2;
      this.mult *= n; this.audio.play('mult');
      const css = `#${PICKUP_COLOR[type].toString(16)}`;
      this.hud.mult(`${n}X`, css); this.hud.pop(`${n}X DAMAGE!`, null, 'word', 1.3);
    }
    this.clock = Math.min(this.clockMax, this.clock + 2);
  }

  /** The clock is out: let the last wrecks slide to a halt before the bill is added up. */
  settle() {
    this.state = 'settle'; this.rest = 0; this.world.sim.calm = true; this.world.sim.chaos = true;
    if (!this.player.car.wrecked) this.player.crash();
    for (const p of this.world.pickups) p.mesh.visible = false; // too late for those
    this.camDist ||= 16; this.hud.mode('settle'); this.hud.hint('');
  }

  /** Visits the wrecks one by one, nearest first, and puts a price on each. */
  startCount() {
    const all = [...this.bills.values()].filter((b) => b.usd >= 1), street = this.bills.get('street');
    const cars = all.filter((b) => b.src?.T), sites = all.filter((b) => b.src && !b.src.T).sort((a, b) => a.usd - b.usd), here = this.player.pos.clone(), order = [];
    while (cars.length) { let n = 0; cars.forEach((c, i) => { if (c.src.p1.distanceToSquared(here) < cars[n].src.p1.distanceToSquared(here)) n = i; }); const [c] = cars.splice(n, 1); order.push(c); here.copy(c.src.p1); }
    const car = clamp(8 / (order.length || 1), 0.02, 0.7), site = clamp(3.6 / (sites.length || 1), 0.1, 0.9);
    this.stops = [
      ...order.map((b) => ({ name: NAMES[b.src.type], usd: b.usd, pos: b.src.gone ? b.pos : b.src.p1, t: car })),
      ...sites.map((b) => ({ name: PLACES[b.src.label] || 'Building', usd: b.usd, pos: b.src.span || !b.src.model ? b.pos : new THREE.Vector3(b.src.x, b.src.y + 3, b.src.z), t: site })),
    ];
    if (street) this.stops.push({ name: 'Street and cargo', usd: street.usd, t: 0.8 });
    if (this.cash) this.stops.push({ name: 'Cash bonus', usd: this.cash, t: 0.8 });
    if (this.mult > 1) this.stops.push({ mult: this.mult, t: 1.3 });
    if (!this.stops.length) { this.finish(); return; }
    this.stops.push({ t: 0.9 }); // a moment to read the total
    this.state = 'count'; this.next = 0.5; this.stop = null; this.resetCam(); this.input.clear();
    this.hud.reset(); this.hud.cine(this.def.name, this.input.isTouch ? 'Tap to skip' : 'Space to skip'); this.hud.cut();
  }

  count(dt) {
    const I = this.input, skip = ['breaker', 'ok', 'tap'].map((k) => I.hit(k)).some(Boolean);
    if (skip) { this.finish(); return; }
    this.next -= dt;
    while (this.next <= 0) {
      const s = this.stops.shift();
      if (!s) { this.finish(); return; }
      this.next += s.t;
      if (s.mult) { this.tally *= s.mult; this.hud.pop(`MONEY MULTIPLIER ${s.mult}X`, null, 'word', 1.6); this.audio.play('mult'); }
      else if (s.usd) {
        this.tally += s.usd; if (s.pos) this.stop = s.pos;
        this.hud.pop(`${s.name}\n${usd(s.usd)}`, s.pos || null, 'bill', s.pos ? 1.5 : 1); this.audio.play(s.usd > 150000 || !s.pos ? 'cash' : 'tick');
      }
    }
  }

  finish() {
    this.state = 'results'; this.inspect = false; this.input.clear();
    const total = Math.round((this.damage + this.cash) * this.mult), id = this.def.id;
    let medal = -1;
    this.def.targets.forEach((t, i) => { if (total >= t) medal = i; });
    const record = total > (this.save.best[id] || 0);
    if (record) this.save.best[id] = total;
    this.save.medal[id] = Math.max(medal, this.save.medal[id] ?? -1);
    this.store();
    this.structures = this.world.sim.chunks.filter((c) => c.state && !c.shard).length;
    this.hud.results(this, { damage: this.damage, cash: this.cash, mult: this.mult, wrecks: this.wrecks, structures: this.structures, total, medal, record });
    this.input.clear();
  }

  // ------------------------------------------------------------- per-step logic
  steerDir(out) {
    const x = this.input.x, y = this.input.y;
    _v.subVectors(this.focus, this.camera.position).setY(0).normalize();
    out.copy(_v).multiplyScalar(y).add(_w.crossVectors(_v, UP).multiplyScalar(x));
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }

  tick() {
    const { player, world, input } = this;
    if (this.state === 'drive') world.sim.prey = (player.pos.x - world.cx(player.pos.z)) / world.slant(player.pos.z);
    world.sim.step(() => {
      if (this.state === 'drive') player.drive(input, input.isTouch);
      else if (this.state === 'intro') player.wait();
      else if (this.state === 'crash') player.aftertouch(this.steerDir(_dir), this.slowmo);
    });
    this.world.sim.reach = this.view.T.reach ?? 1;
    if (this.state === 'settle') { this.rest += STEP; if (this.rest > 6 || (this.rest > 1.4 && world.sim.settled())) this.startCount(); return; }
    if (this.state !== 'drive' && this.state !== 'crash') return;
    const reach = this.state === 'drive' ? 3.1 : 4.4;
    for (const p of world.pickups) {
      if (p.taken || (this.state === 'drive') !== (p.kind === 'boost')) continue;
      if (p.pos.distanceTo(player.pos) < reach) this.take(p);
    }
    this.runTime += STEP;
    if (this.state === 'drive') {
      if (player.pos.z < (this.def.tunnel ? this.def.tunnel + 2 : this.def.over ?? -120)) {
        // Missed everything: bounce off the tunnel mouth, back towards the traffic.
        this.startCrash(20);
        player.car.body.setLinvel({ x: 0, y: 5, z: 30 }, true);
        return;
      }
      if (player.landed) { this.shake = Math.min(1, player.landed * 0.5); this.fx.dust(player.pos, 1.5, 6); this.audio.play('crumble', 0.4); player.landed = 0; }
      if (player.scrape) { if (world.sim.tick % 3 === 0) this.fx.sparks(_v.set(player.scrape * 1.1, 0, -1).applyQuaternion(player.car.q1).add(player.pos), 3); this.audio.play('clank', 0.4); player.scrape = 0; }
      if (player.boosting) {
        for (const s of [-0.6, 0.6]) this.fx.trail(_v.set(s, -0.4, 2.45).applyQuaternion(player.car.q1).add(player.pos), _w.copy(player.car.v).multiplyScalar(0.72), player.kick > 0);
      }
      if (player.braking && player.speed > 9) { if (world.sim.tick % 4 === 0) this.fx.skid(_v.set(world.sim.tick % 8 ? 0.7 : -0.7, -0.55, 1.6).applyQuaternion(player.car.q1).add(player.pos)); this.audio.play('skid', clamp(player.speed / 40, 0.2, 1)); }
      if (Math.abs(player.steer) > 0.75 && player.grounded && player.speed > 30 && world.sim.tick % 5 === 0) { this.fx.skid(_v.set(0, -0.55, 1.6).applyQuaternion(player.car.q1).add(player.pos)); }
      if (this.runTime > DRIVE_LIMIT || player.pos.y < -20) this.settle();
    } else {
      this.clock -= STEP;
      this.addCharge(STEP / 1.6); // trickle charge, so a bad landing still gets a second chance
      if (player.car.gone || this.clock <= 0) { this.settle(); return; }
      // Call it early once everything has come to rest and there is nothing left to trigger.
      const still = this.broke && player.car.v.length() < 1.2 && !input.x && !input.y;
      this.quiet = still && this.clockMax - this.clock > 5 ? this.quiet + STEP : 0;
      if (this.quiet > 3) this.settle();
    }
  }

  // ------------------------------------------------------------- per-frame update
  update(dt) {
    const { input } = this;
    input.poll();
    input.freeLook = this.state === 'crash' || this.state === 'settle' || this.inspect;
    if (this.state === 'intro') {
      this.tour += dt;
      if (['breaker', 'ok', 'tap', 'up', 'boost'].map((k) => input.hit(k)).some(Boolean) || this.tour > TOUR[0] + TOUR[1] + TOUR[2]) { this.world.refill(); this.go(); }
    } else if (this.state === 'count') this.count(dt);
    const inRun = !['menu', 'results'].includes(this.state);
    if (inRun || this.state === 'results') {
      if (input.hit('retry') || (this.state === 'results' && input.hit('ok'))) { this.start(); return; }
      if (input.hit('menu')) { if (this.inspect) this.setInspect(false); else { this.openMenu(); return; } }
    }
    this.slowmo = this.state === 'crash' && input.on('boost') && this.impact > 0 && this.hold <= 0;
    if (this.slowmo) this.impact = Math.max(0, this.impact - dt * 0.17);
    if (this.state === 'crash' && input.hit('breaker') && this.charge >= this.need) this.crashbreaker();
    this.hold = Math.max(0, this.hold - dt);
    const want = this.hold > 0 ? 0.13 : this.slowmo ? 0.3 : this.state === 'results' ? 0.55 : 1;
    this.scale = damp(this.scale, want, want < this.scale ? 30 : 5, dt);

    this.acc = Math.min(this.acc + dt * this.scale, STEP * 4);
    while (this.acc >= STEP) { this.tick(); this.acc -= STEP; }
    const { world, player } = this, sdt = dt * this.scale;
    world.sim.render(this.acc / STEP);
    this.fx.update(sdt, this.camera); shared.uTime.value += sdt;

    for (const p of world.pickups) {
      if (p.taken) continue;
      const k = p.mesh.userData, a = Math.min(1, (world.sim.time - p.born) * 3 + (p.kind === 'boost' ? 1 : 0));
      k.spin.rotation.y += dt * 2.6; k.spin.position.y = Math.sin(performance.now() / 300 + p.pos.x) * 0.3;
      p.mesh.scale.setScalar(Math.max(0.01, a * (p.kind === 'boost' ? 1.45 : 1.25)));
    }

    if (this.state === 'drive') this.placeDriveCam(dt); else if (this.state === 'intro') this.placeTourCam(); else this.placeOrbitCam(dt);
    this.shake = Math.max(0, this.shake - dt * 1.7);
    const s = this.shake * this.shake * 0.9;
    if (s > 0.001) { this.camera.position.x += (Math.random() - 0.5) * s; this.camera.position.y += (Math.random() - 0.5) * s; this.camera.rotateZ((Math.random() - 0.5) * s * 0.05); }

    const T = world.theme.sunDir, L = world.sun;
    const cx = Math.round(this.focus.x / 4) * 4, cz = Math.round((this.focus.z - (this.state === 'drive' ? 26 : 0)) / 4) * 4;
    L.target.position.set(cx, this.focus.y * 0.7, cz);
    _v.set(...T).normalize().multiplyScalar(240); L.position.set(cx + _v.x, this.focus.y * 0.7 + _v.y, cz + _v.z);
    Object.assign(this.view.look, { blur: this.state === 'drive' ? clamp((player.speed - 34) / 45) * 0.075 + (player.boosting ? 0.03 : 0) : 0, hit: this.shake });
    world.sky.position.copy(this.camera.position); world.update(this.camera);
    this.audio.listener = this.camera.position;
    this.audio.update(player ? player.speed : 0, !!player?.boosting, this.scale, this.state === 'drive', this.state);

    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.hud.set('flash', 'opacity', (this.flash * 0.8).toFixed(2));
    if (inRun) this.hud.update(dt, this.camera, this);
  }

  mirrorAt() { return (this.probe ||= new THREE.Vector3()).copy(this.focus).setY(this.focus.y + 1.6); }

  placeDriveCam(dt, snap = false) {
    const p = this.player, m = p.car.mesh.position, base = snap ? p.pos : m;
    this.focus.copy(base);
    this.camYaw = snap ? p.yaw : damp(this.camYaw, p.yaw, 6.5, dt);
    const rush = clamp(p.speed / 74);
    this.camPitch = snap ? 0 : damp(this.camPitch, p.pitch, 5, dt);
    const d = 6.9 + rush * 1.3, h = 2.5 - Math.sin(this.camPitch) * d * 0.85;
    const s = Math.sin(this.camYaw), c = Math.cos(this.camYaw);
    this.camera.position.set(base.x + s * d, base.y + Math.max(1.1, h), base.z + c * d);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(base.x - s * 9, base.y + 0.9 + Math.sin(this.camPitch) * 9, base.z - c * 9);
    this.setFov(lerp(60, 74, rush) + (p.boosting ? 9 : 0), snap ? 1 : dt * 5);
    this.orbit = this.camYaw;
  }

  placeOrbitCam(dt) {
    const menu = this.state === 'menu', input = this.input;
    if (!menu) {
      const turn = (input.on('camLeft') ? 1 : 0) - (input.on('camRight') ? 1 : 0);
      if (input.lookX || input.lookY || turn || input.zoom !== 1) this.touched = true;
      this.orbit -= input.lookX + turn * dt * 2.2;
      if (input.lookY) this.tilt = clamp((this.tilt ?? this.camEl ?? 0.5) + input.lookY, 0.04, 1.45);
      this.zoom = clamp(this.zoom * input.zoom, 0.45, this.inspect ? 4 : 2.6);
    }
    input.lookX = input.lookY = 0; input.zoom = 1;
    if (menu) { // drift down the approach, looking at the junction
      const w = this.world, t = (this.idle = (this.idle || 0) + dt * 0.12), z = Math.max(84, (w.def.lip ?? 0) + 8) + 22 * (1 - Math.cos(t)) / 2, u = z - 46; this.focus.set(w.cx(u), Math.min(w.cy(u) + 2, w.cy(z) + 3), u);
      this.camera.position.set(w.cx(z) + 2.6 * Math.sin(t * 0.7), w.cy(z) + 4.6 + 1.6 * Math.sin(t * 0.9), z); this.camera.lookAt(this.focus); for (const c of w.sim.cars) c.mesh.visible = true;
      this.camera.setViewOffset(innerWidth, innerHeight, innerWidth * -0.13, 0, innerWidth, innerHeight); this.setFov(52, dt * 5); return;
    }
    else if (this.inspect) {
      this.focus.addScaledVector(this.steerDir(_dir), dt * 34 * Math.max(0.6, this.zoom));
      this.focus.x = clamp(this.focus.x, -170, 170); this.focus.z = clamp(this.focus.z, -150, this.world.startZ);
      this.focus.y = damp(this.focus.y, this.world.cy(this.focus.z) + 2, 6, dt);
    } else {
      const m = (this.state === 'count' && this.stop) || this.player.car.mesh.position, pace = this.state === 'count' ? 3.2 : 9;
      this.focus.x = damp(this.focus.x, m.x, pace, dt); this.focus.y = damp(this.focus.y, Math.max(1, m.y), pace * 0.8, dt); this.focus.z = damp(this.focus.z, m.z, pace, dt);
      if (!this.touched) this.orbit += dt * (this.state === 'results' ? 0.16 : this.state === 'count' ? 0.12 : 0.045); // drift until the player takes over
      if (this.player.car.gone) this.focus.y = Math.max(2, this.focus.y);
    }
    const yaw = this.orbit;
    const goal = this.state === 'results' ? 27 : this.state === 'count' ? 21 : this.slowmo ? 11 : this.hold > 0 && this.broke ? 26 : 16;
    this.camDist = damp(this.camDist, goal * this.zoom, 5, dt);
    const aim = (e) => _dir.set(Math.sin(yaw) * Math.cos(e), Math.sin(e), Math.cos(yaw) * Math.cos(e));
    let d = this.camDist;
    {
      // Climb over walls, duck under bridges, and pull in if that is not enough.
      const clear = () => { const hit = this.world.sim.world.castRay(new RAPIER.Ray({ x: this.focus.x, y: this.focus.y + 1.5, z: this.focus.z }, _dir), d, true, RAPIER.QueryFilterFlags.ONLY_FIXED, ((G.CAR << 16) | G.STATIC | G.CHUNK) >>> 0, undefined, undefined, this.opaque ||= (c) => { const e = this.world.sim.byCollider.get(c.handle); return !e?.look || Math.min(...e.look.half) > 0.7; }); return hit ? hit.timeOfImpact - 1 : d; };
      let goalEl = 0.5, room = 0;
      for (const e of this.tilt === null ? [0.5, 0.85, 1.2, 0.12] : [this.tilt]) { aim(e); const c = clear(); if (c > room) { room = c; goalEl = e; } if (c > d * 0.7) break; }
      this.camEl = damp(this.camEl ?? 0.5, goalEl, this.tilt === null ? 4 : 18, dt);
      this.camHit = damp(this.camHit ?? d, this.inspect && room < 5 ? d : Math.max(5, room), 8, dt);
      aim(this.camEl);
      d = Math.min(d, this.camHit);
    }
    this.camera.position.copy(this.focus).addScaledVector(_dir, d); this.camera.position.y += 1.2;
    if (this.inspect) {
      // Flying over a building: rise above its roof instead of clipping into the rooms.
      const c = this.camera.position, sim = this.world.sim;
      // Two samples, because blocks have thin seams a single ray can slip through.
      const drop = (o) => sim.world.castRay(new RAPIER.Ray({ x: c.x + o, y: 90, z: c.z + o }, { x: 0, y: -1, z: 0 }), 90, true, RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, undefined, this.solid ||= (k) => { const e = this.world.sim.byCollider.get(k.handle); return !!e && ((e.wall && !e.rail) || !!e.site?.brittle); })?.timeOfImpact ?? 999;
      const need = Math.max(0, 92 - Math.min(drop(-0.4), drop(0.4)) - c.y);
      this.lift = damp(this.lift || 0, need, need > (this.lift || 0) ? 25 : 4, dt);
      c.y += this.lift;
    }
    this.camera.lookAt(_v.copy(this.focus).setY(this.focus.y + 1));
    // Hide vehicles the camera is sitting inside of.
    for (const c of this.world.sim.cars) c.mesh.visible = c.isPlayer || c.mesh.position.distanceTo(this.camera.position) > c.T.l * 0.5 + 3;
    // Slide the subject off-centre while a panel covers part of the screen.
    const shift = this.state === 'results' && !this.inspect && innerWidth > 900 ? 0.17 : 0;
    if (shift) this.camera.setViewOffset(innerWidth, innerHeight, innerWidth * shift, 0, innerWidth, innerHeight); else if (this.camera.view?.enabled) this.camera.clearViewOffset();
    this.setFov(this.slowmo ? 54 : 60, dt * 5);
  }

  setFov(f, k) {
    // Portrait screens need a taller field of view to keep the road visible.
    const goal = f * (this.camera.aspect < 1 ? 1.2 : 1);
    if (this.camera.view?.enabled && this.state === 'drive') this.camera.clearViewOffset();
    this.camera.fov = lerp(this.camera.fov, goal, Math.min(1, k)); this.camera.updateProjectionMatrix();
  }
}
export { usd };
