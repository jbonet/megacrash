// Arcade handling before the crash, and "aftertouch" steering of the wreck afterwards.
import * as THREE from 'three';
import { STEP } from './sim.js';
import { TYPES } from './vehicles.js';
import { clamp, damp, lerp } from './gfx.js';

const CRUISE = 44, BOOST = 74, AXLE = 1.5;
const Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ');

export class Player {
  constructor(world) {
    this.w = world; this.sim = world.sim;
    const z = world.startZ, x = world.cx(z) + 4, T = TYPES.player;
    this.yaw = Math.atan2(-(world.cx(z - 4) - world.cx(z)), 4);
    this.pitch = 0; this.steer = 0; this.speed = 26; this.grounded = true; this.meter = 0.35; this.kick = 0; this.boosting = false; this.air = 0;
    this.car = this.sim.addCar('player', TYPES.player.colors[0], new THREE.Vector3(x, world.cy(z) + T.h / 2 + 0.05, z), this.yaw, true);
    this.car.body.setGravityScale(3.6, true); // driving stays arcade: punchy jumps. The crash itself is not.
    this.car.lean = new THREE.Quaternion();
    this.car.body.setLinvel({ x: -Math.sin(this.yaw) * this.speed, y: 0, z: -Math.cos(this.yaw) * this.speed }, true);
  }

  get pos() { return this.car.p1; }

  drive(input, autoGas) {
    const { car, sim, w } = this, p = car.p1, v = car.body.linvel(), ride = car.T.h / 2;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const gf = sim.groundAt(p.x - s * AXLE, p.y + 0.8, p.z - c * AXLE), gr = sim.groundAt(p.x + s * AXLE, p.y + 0.8, p.z + c * AXLE);
    const y = gf !== null && gr !== null ? (gf + gr) / 2 : gf ?? gr;
    const slope = gf !== null && gr !== null ? Math.atan2(gf - gr, AXLE * 2) : this.pitch;
    const height = y === null ? 99 : p.y - ride - y;
    const was = this.grounded;
    this.grounded = height < (was ? 0.5 : 0.15) && Math.abs(slope) < 0.75 && v.y - Math.sin(slope) * this.speed < 4;

    this.steer = damp(this.steer, input.x, 9, STEP);
    this.kick = Math.max(0, this.kick - STEP);
    const wants = input.on('boost') && this.meter > 0;
    if (input.on('down') || input.on('breaker')) this.kick = 0; // the brake always wins
    this.boosting = (wants || this.kick > 0) && !input.on('down') && !input.on('breaker');
    if (this.boosting && !this.kick) this.meter = Math.max(0, this.meter - STEP * 0.3);

    if (this.grounded) {
      if (!was && this.air > 0.35) this.landed = this.air;
      this.air = 0;
      this.pitch = damp(this.pitch, slope, 22, STEP);
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      let f = -v.x * s * cp + v.y * sp - v.z * c * cp;
      let side = v.x * c - v.z * s;
      const hand = input.on('breaker'), brake = input.on('down') || hand, gas = !brake && (this.boosting || autoGas || input.on('up'));
      const max = this.boosting ? BOOST : CRUISE;
      this.braking = brake && f > 3;
      if (brake) f = Math.max(hand ? Math.min(f, 0) : -9, f - (f > 0 ? 30 : 12) * STEP);
      else if (gas) f += (f < max ? (this.boosting ? 40 : 19) * (1 - 0.75 * Math.max(f, 0) / max) : -7) * STEP;
      else f -= Math.sign(f) * Math.min(Math.abs(f), 5 * STEP);
      if (p.z > 45 && w.beside(p.x, p.z) > 2.2 && f > 26) f -= 9 * STEP; // grass
      const rate = clamp(f / 10, -1, 1) * lerp(1.55, 0.62, clamp(Math.abs(f) / 65)) * (this.braking ? 1.75 : gas ? 1 : 1.25); // weight on the front wheels turns the car in
      this.yaw -= this.steer * rate * STEP;
      side *= Math.exp((this.braking ? -3.6 : -5.5) * STEP);
      // Rails: slide along them, never snag on them.
      let x = p.x;
      if (w.railed && p.z < w.railed[0] && p.z > w.railed[1]) {
        const o = (p.x - w.cx(p.z)) / w.slant(p.z), lim = w.roadHalf - 0.95;
        if (Math.abs(o) > lim) {
          const out = Math.sign(o), road = Math.atan2(-(w.cx(p.z - 2) - w.cx(p.z)), 2);
          x = w.off(p.z, out * lim);
          if (side * out > 0) side = 0;
          // Turn the nose back along the road, scrubbing a little speed for a clumsy angle.
          const into = -(this.yaw - road) * out;
          if (into > 0) { f *= 1 - Math.min(0.05, into * 0.08); this.yaw = damp(this.yaw, road, 14, STEP); }
          this.scrape = out;
        }
      }
      const S = Math.sin(this.yaw), C = Math.cos(this.yaw);
      const spring = clamp((y + ride - p.y) * 14, -6, 14);
      car.body.setLinvel({ x: -S * cp * f + C * side, y: sp * f + spring, z: -C * cp * f - S * side }, true);
      if (x !== p.x) car.body.setTranslation({ x, y: p.y, z: p.z }, true);
      this.speed = f;
    } else {
      this.air += STEP; this.braking = false;
      this.yaw -= this.steer * 0.45 * STEP;
      this.pitch = damp(this.pitch, clamp(Math.atan2(v.y, Math.max(8, this.speed)), -0.6, 0.5), 1.8, STEP);
      this.speed = Math.hypot(v.x, v.z);
      const turn = this.steer * 7 * STEP; // a little air control
      car.body.setLinvel({ x: v.x + c * turn, y: v.y, z: v.z - s * turn }, true);
    }
    car.body.setRotation(Q.setFromEuler(E.set(this.pitch, this.yaw, 0)), true);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    car.spin += (this.speed / car.T.r) * STEP;
    car.steer = -this.steer * 0.42;
    car.lean.setFromEuler(E.set(this.boosting ? 0.035 : this.braking ? -0.04 : 0, -this.steer * 0.09, this.steer * 0.06 * clamp(this.speed / 30)));
  }

  /** Stands still on the start line while the camera shows you round. */
  wait() {
    const { car } = this, h = (this.home ||= car.p1.clone());
    car.body.setTranslation(h, true); car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); car.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.speed = 0;
  }
  go() { this.speed = 26; this.car.body.setLinvel({ x: -Math.sin(this.yaw) * 26, y: 0, z: -Math.cos(this.yaw) * 26 }, true); }

  collectBoost() {
    this.kick = 1.5; this.meter = Math.min(1, this.meter + 0.4);
    const v = this.car.body.linvel(), h = Math.hypot(v.x, v.z) || 1, k = Math.min(BOOST + 4, h + 13) / h;
    this.car.body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
  }

  /** Hand the car over to physics exactly as it is: same momentum, plus the yaw rate the driver was asking for. */
  crash() {
    const { car } = this;
    this.sim.wreck(car, true);
    car.drag = 0.12;
    car.lean = null;
    const w = car.body.angvel();
    car.body.setAngvel({ x: w.x, y: w.y - this.steer * 0.8, z: w.z }, true);
  }

  aftertouch(dir, strong) {
    if (!dir.lengthSq()) return;
    const v = this.car.body.linvel(), a = (strong ? 20 : 9) * STEP;
    const x = v.x + dir.x * a, z = v.z + dir.z * a, h = Math.hypot(x, z), cap = Math.max(20, Math.hypot(v.x, v.z)), k = h > cap ? cap / h : 1;
    this.car.body.setLinvel({ x: x * k, y: v.y + (strong ? 3 * STEP : 0), z: z * k }, true);
  }
}
