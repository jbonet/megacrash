// Simulation core: rigid bodies, vehicles, destructible chunks, debris and explosions.
// Units: metres, seconds, tonnes. An impulse J is in tonne*m/s, so J / mass is a change of speed in m/s.
// Crash model: Rapier resolves momentum; the speed change each vehicle takes then sets its crush depth (Campbell, dv = b0 + b1 * crush).
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { TYPES, vehicleGeometry, ownGeometry, vehicleMaterial, glassMaterial, wheelGeometry, wheelSpots, crush, scorch, weldNormals } from './vehicles.js';
import { solid, instances, box, lump, merge, clamp, flat, S, labelTexture } from './gfx.js';
import { adTexture } from './looks.js';
import { kit, fracture, pieceMesh, poses, MAX_POSES } from './kit.js';

export const STEP = 1 / 60;
export const GRAVITY = 9.81;
export const G = { STATIC: 1, CAR: 2, CHUNK: 4, DEBRIS: 8 };
const groups = (member, filter) => ((member << 16) | filter) >>> 0;
const ALL = G.STATIC | G.CAR | G.CHUNK | G.DEBRIS;
export const GROUND_RAY = groups(G.CAR, G.STATIC | G.CHUNK);

const V = () => new THREE.Vector3();
const _v = V(), _v2 = V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = V();
const _pos = V(), _rot = new THREE.Quaternion();
const _c = new THREE.Color();
export const glowMaterial = (frag, vert = 'v = uv * 2. - 1.;') => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, vertexShader: `varying vec2 v; void main(){ ${vert} vec4 p = vec4(position, 1.);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * p; }`, fragmentShader: `varying vec2 v; void main(){ ${frag} }` });
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const _c2 = new THREE.Color(), GREY = new THREE.Color(0.3, 0.27, 0.23);
const geo = {}; // shared by every map load
const MAX_WHEELS = 640, STONES = 300, PANELS = 160, LOOSE = 60, MAX_CARS = 200;
const MU = 0.85, REACH = 0.3; // tyre grip on dry asphalt; how far above the hub suspension rays start

export class Sim {
  constructor(scene, fx, hooks) {
    this.scene = scene;
    this.fx = fx;
    this.hooks = hooks; // damage(usd, pos, label), wreck(car), playerHit(dv, other), sound(name, vol, pos), shake(n, pos)
    this.group = new THREE.Group();
    scene.add(this.group);
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = STEP;
    this.events = new RAPIER.EventQueue(true);
    this.byCollider = new Map();
    this.movers = new Set();
    this.cars = [];
    this.chunks = [];
    this.sites = []; this.slots = 0; // buildings, and how many fragment poses are taken
    this.lodded = [];
    this.looks = new Map();
    // Loose parts: masonry, torn sheet metal and wheels, each with a fixed budget that recycles the oldest piece.
    this.debris = { stone: { max: STONES, next: 0, list: [] }, panel: { max: PANELS, next: 0, list: [] }, wheel: { max: LOOSE, next: 0, list: [] } };
    this.lanes = [];
    this.time = 0;
    this.queue = [];
    this.tick = 0;
    this.rush = false; this.prey = 0; // how far right of the centre line the player drives
    this.player = null;
    this.calm = false; // the clock has run out: no new traffic, and whoever still drives pulls up
    this.chaos = false; // set once the player has crashed: signals fail and drivers panic
    this.solidGround = (col) => { const e = this.byCollider.get(col.handle); return !!e && (e.kind === 'static' || e.look?.m > 10 || (e.site?.ground && e.state < 2)); };

    this.hollow = (site) => (p) => site.holes.some(([x, z]) => Math.abs(x - p.x) < 4 && Math.abs(z - p.z) < 4);
    this.wheels = {}; this.reach = 1; // how far full detail reaches, set from the graphics tier
    this.debris.stone.mesh = instances((geo.stone ||= lump(3, S('rubble', [1, 1, 1], { t: 1 }))), STONES);
    this.debris.panel.mesh = instances((geo.panel ||= merge([box(1, 1, 1, flat([1, 1, 1], 0.4, 0.15, 1), 0, 0, 0, { seg: [3, 1, 3], warp(v) { v.y += Math.sin(v.x * 5 + 1) * Math.cos(v.z * 4) * 1.6; } })])), PANELS);
    const white = new THREE.Color(1, 1, 1);
    for (const d of [this.debris.stone, this.debris.panel]) { for (let i = 0; i < d.max; i++) { d.mesh.setMatrixAt(i, HIDDEN); d.mesh.setColorAt(i, white); } this.group.add(d.mesh); }
    // Headlight glow on the road, for night maps.
    this.beams = new THREE.InstancedMesh(geo.beam ||= new THREE.PlaneGeometry(6, 14).rotateX(-Math.PI / 2), geo.beamMat ||= glowMaterial('float w = .3 + .7 * (1. - v.y); vec2 q = vec2(v.x / w, v.y); float k = max(0., 1. - q.x * q.x) * smoothstep(1., .55, v.y) * smoothstep(0., .5, v.y); gl_FragColor = vec4(vec3(.32, .3, .26) * k * k * .9, 1.);', 'v = vec2(uv.x * 2. - 1., 1. - uv.y);'), MAX_CARS);
    this.beams.frustumCulled = false; this.beams.count = 0;
    // Darkness gathered under a car: what a shadow map alone never quite gives.
    this.pools = new THREE.InstancedMesh(geo.pool ||= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), geo.poolMat ||= new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 v; void main(){ vec2 k = smoothstep(vec2(1.), vec2(.55), abs(v)); gl_FragColor = vec4(0., 0., 0., .78 * k.x * k.y); }' }), MAX_CARS);
    this.pools.frustumCulled = false; this.pools.count = 0; this.pools.renderOrder = -1;
    this.group.add(this.beams, this.pools);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) { o.dispose(); if (o.geometry.attributes.aInst) o.geometry.dispose(); }
      if (o.isMesh && o.userData.own) o.geometry.dispose();
      if (o.userData.pieces) { o.material.dispose(); o.customDepthMaterial.dispose(); }
    });
    this.byCollider.clear();
    this.events.free();
    this.world.free();
  }

  after(delay, fn) { this.queue.push({ t: this.time + delay, fn }); }

  // ---------------------------------------------------------------- bodies
  addStatic(desc, { friction = 0.7, wall = false, rail = false } = {}) {
    const col = this.world.createCollider(desc.setFriction(friction).setRestitution(0.05).setCollisionGroups(groups(G.STATIC, ALL)));
    this.byCollider.set(col.handle, { kind: 'static', wall, rail, col });
    return col;
  }

  track(ent, body) {
    ent.body = body;
    const t = body.translation(), r = body.rotation();
    ent.p0 = V().copy(t); ent.p1 = V().copy(t);
    ent.q0 = new THREE.Quaternion().copy(r); ent.q1 = new THREE.Quaternion().copy(r);
    ent.pv = V();
    ent.v = V();
    this.movers.add(ent);
  }

  remove(ent) {
    if (!ent.body) return;
    this.byCollider.delete(ent.col.handle);
    this.movers.delete(ent);
    this.world.removeRigidBody(ent.body);
    ent.body = null;
  }

  // ---------------------------------------------------------------- vehicles
  addCar(type, color, pos, yaw, isPlayer = false) {
    const T = TYPES[type], lift = isPlayer ? 0.35 : T.l > 8 ? 0.4 : 0.22; // ground clearance: tyres carry the car, not its belly
    const q = _q.setFromAxisAngle(UP, yaw);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setGravityScale(isPlayer ? 1 : 0).setCcdEnabled(isPlayer).setAngularDamping(0.12).setLinearDamping(0.01),
    );
    const { w, h, l, m } = T;
    const hy = (h - lift) / 2;
    const I = { x: (m * (h * h + l * l)) / 12, y: (m * (w * w + l * l)) / 12, z: (m * (h * h + w * w)) / 12 };
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(w / 2 - 0.14, hy - 0.12, l / 2 - 0.14, 0.12)
        .setTranslation(0, lift / 2, 0)
        .setMassProperties(m, { x: 0, y: -h * (T.l > 8 ? 0.12 : 0.13), z: 0 }, I, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0.08)
        .setCollisionGroups(groups(G.CAR, G.STATIC | G.CAR | G.CHUNK))
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(55),
      body,
    );
    const mats = [vehicleMaterial(color), glassMaterial()], mesh = solid(vehicleGeometry(type, 2), mats[0]);
    this.group.add(mesh);
    const car = {
      kind: 'car', type, T, col, mesh, color, isPlayer, health: 1, mats, lod: 2, own: [null, null], dents: [], wrecked: false, gone: false, burn: 0,
      wheels: wheelSpots(type).map(([x, z]) => ({ x, z, up: 0 })),
      // How far each face has been pushed in, and the room it has before the cabin or engine block stops it.
      box: { x0: -w / 2, x1: w / 2, y0: lift - h / 2, y1: h / 2, z0: -l / 2, z1: l / 2 }, give: { x: w * 0.3, y: h * 0.42, z: Math.min(l * 0.27, 1.9) }, used: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 }, drag: 0.02, spin: 0, steer: 0, gap: 1e9, lead: 0, aim: 0, veer: Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0, off: 0, speed: 0,
    };
    if (isPlayer) this.player = car;
    this.track(car, body);
    this.byCollider.set(col.handle, car);
    this.cars.push(car);
    return car;
  }

  removeCar(car) {
    this.remove(car);
    this.group.remove(car.mesh);
    for (const o of car.own) o?.geo.dispose();
    car.gone = true;
  }

  /** A car left at the kerb: it only starts to simulate once something hits it. */
  park(type, p, yaw) {
    const T = TYPES[type], car = this.addCar(type, T.colors[Math.floor(Math.random() * T.colors.length)], _v.set(p.x, p.y + T.h / 2 + 0.06, p.z), yaw + (Math.random() - 0.5) * 0.06);
    car.parked = true; car.body.sleep(); return car;
  }

  /** Turns a driven vehicle into a free rigid body. */
  wreck(car, quiet = false) {
    if (car.wrecked) return;
    car.wrecked = true;
    car.lane = null;
    car.body.setGravityScale(1, true);
    car.col.setFriction(0.4); // steel on asphalt
    car.col.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average);
    car.drag = Math.random() < 0.5 ? 0.06 : 0.25 + Math.random() * 0.45; // free-rolling, or jammed wheels and a driver on the brakes
    if (!quiet) this.hooks.wreck(car);
  }

  hurt(car, amount) {
    amount = Math.min(amount, car.health);
    if (amount <= 0.004) return;
    car.health -= amount;
    // Your own wreck never quite dies, but it can only be written off once.
    const bill = car.isPlayer ? Math.min(amount, 1 - (car.billed || 0)) : amount; if (car.isPlayer && car.wrecked) car.billed = (car.billed || 0) + bill;
    if (bill > 0 && (!car.isPlayer || car.wrecked)) this.hooks.damage(car.T.usd * bill, car.p1, null, car);
    if (car.health < 0.45 && car.burn <= 0) car.burn = 5 + Math.random() * 6;
    if (car.isPlayer) { car.health = Math.max(car.health, 0.35); return; }
    if (car.health <= 0.02 && !car.fused) {
      car.fused = true;
      if (car.T.explosive || Math.random() < 0.16) this.after(0.15 + Math.random() * 0.9, () => this.blowCar(car));
    }
  }

  blowCar(car) {
    if (car.gone || car.blown) return;
    car.blown = true;
    const big = car.T.explosive;
    car.dents.push({ burn: 0.9 });
    this.explode(car.p1.clone(), big ? 20 : 6.5, big ? 19 : 7, big ? 1.1 : 0.4);
    if (!car.gone) {
      const v = car.body.linvel();
      car.body.setLinvel({ x: v.x, y: v.y + (big ? 5 : 3.5), z: v.z }, true);
      car.body.setAngvel({ x: rnd(2), y: rnd(1.5), z: rnd(2) }, true);
    }
    if (big) this.hooks.damage(100000, car.p1, 'TANKER BOOM!', car);
  }

  /** Shows the detail level that suits the distance and brings its bodywork up to date with the dents so far. */
  dress(car, dist) {
    const big = car.T.l > 8 ? 1.4 : 1, a = 42 * big * this.reach, b = 120 * big * this.reach, k = car.lod;
    let lod = car.isPlayer || dist < a * (k === 0 ? 1.12 : 1) ? 0 : dist < b * (k < 2 ? 1.12 : 1) || car.dents.length ? 1 : 2;
    if (car.dents.length) {
      const o = (car.own[lod] ||= { geo: ownGeometry(car.type, lod), n: 0, stale: false });
      if (o.n < car.dents.length) {
        // Hammering thousands of vertices takes a moment: share it out over frames when a lot happens at once.
        const t = performance.now(); if (this.spent > 5) { if (!o.n && k === 2) lod = k; } else {
          while (o.n < car.dents.length && performance.now() - t < 5) { const e = car.dents[o.n++]; if (e.burn) scorch(o.geo, e.burn); else { crush(o.geo, e.at, e.d, e.depth, e.width); o.stale = true; } }
          if (o.stale) { weldNormals(o.geo); o.stale = false; }
          this.spent += performance.now() - t;
        }
      }
      if (lod < 2) car.mesh.geometry = o.geo;
    } else if (lod !== k) car.mesh.geometry = vehicleGeometry(car.type, lod);
    if (lod !== k) { car.mesh.material = lod ? car.mats[0] : car.mats; car.lod = lod; }
  }

  /**
   * Crushes bodywork. `at` is the contact point and `push` the direction of the impulse (both world space), dv the speed change.
   * Returns the depth in metres. The collider shrinks to match, so later hits meet the wreck where it really is.
   */
  crumple(car, at, push, dv, width) {
    const T = car.T, B = car.box, inv = _q.copy(car.q1).invert();
    const d = _v2.copy(push).normalize().applyQuaternion(inv), p = _pos.copy(at).sub(car.p1).applyQuaternion(inv);
    const ax = Math.abs(d.x) > Math.abs(d.z) ? (Math.abs(d.x) > Math.abs(d.y) ? 'x' : 'y') : Math.abs(d.z) > Math.abs(d.y) ? 'z' : 'y';
    const face = ax + (d[ax] > 0 ? 0 : 1); // the side the metal is moving away from
    // Doors and roofs have far less structure in front of the occupants than a bonnet does.
    const stiff = T.b1 * (ax === 'z' ? 1 : ax === 'x' ? 0.75 : 0.6), left = 1 - car.used[face] / car.give[ax];
    const depth = Math.min(car.give[ax] - car.used[face], clamp((dv - T.b0) / stiff, 0, 1.4) * (0.35 + 0.65 * Math.max(0, left)));
    if (depth < 0.015) return 0;
    p.x = clamp(p.x, B.x0, B.x1); p.y = clamp(p.y, B.y0 + 0.2, B.y1); p.z = clamp(p.z, B.z0, B.z1); p[ax] = B[face];
    car.dents.push({ at: p.clone(), d: d.clone(), depth, width });
    const lost = depth * Math.min(1, width / (ax === 'z' ? T.w : T.l * 0.6)) * 0.8 * Math.abs(d[ax]);
    car.used[face] += depth; B[face] += d[ax] > 0 ? lost : -lost;
    const c = car.col, hx = (B.x1 - B.x0) / 2, hy = (B.y1 - B.y0) / 2, hz = (B.z1 - B.z0) / 2;
    c.setHalfExtents({ x: Math.max(0.2, hx - 0.14), y: Math.max(0.12, hy - 0.12), z: Math.max(0.3, hz - 0.14) });
    c.setTranslationWrtParent({ x: (B.x0 + B.x1) / 2, y: (B.y0 + B.y1) / 2, z: (B.z0 + B.z1) / 2 });
    for (const w of car.wheels) if (ax === 'z' && !w.off) { const lim = d.z > 0 ? B.z0 + T.r : B.z1 - T.r; if ((d.z > 0 && w.z < lim) || (d.z < 0 && w.z > lim)) { w.z = lim; w.bent = 0.12 + Math.random() * 0.25; } }
    return depth;
  }

  popWheel(car, at = null) {
    const on = car.wheels.filter((w) => !w.off);
    if (!on.length) return;
    const place = (w) => V().set(w.x * 1.15, -car.T.h / 2 + car.T.r, w.z).applyQuaternion(car.q1).add(car.p1);
    const w = at ? on.reduce((a, b) => (place(a).distanceToSquared(at) < place(b).distanceToSquared(at) ? a : b)) : on[Math.floor(Math.random() * on.length)];
    w.off = true;
    this.spawnDebris(place(w), car.pv.clone().multiplyScalar(0.8).add(_v2.set(rnd(2.5), 1.5 + Math.random() * 3, rnd(2.5))), [car.T.r, car.T.r, car.T.r], car.type, 'wheel', car.q1);
  }

  // ---------------------------------------------------------------- debris
  spawnDebris(pos, vel, size, color, kind = 'panel', rot = null) {
    const pool = this.debris[kind], i = pool.next++ % pool.max, old = pool.list[i];
    if (old) this.remove(old);
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: rnd(6), y: rnd(6), z: rnd(6) });
    if (rot) desc.setRotation(rot);
    const body = this.world.createRigidBody(desc);
    const shape = kind === 'wheel' ? RAPIER.ColliderDesc.cylinder(size[0] * 0.33, size[0]).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setMass(0.022) : RAPIER.ColliderDesc.cuboid(size[0] * 0.46, Math.max(0.03, size[1] * 0.46), size[2] * 0.46).setDensity(kind === 'stone' ? 1.7 : 0.6);
    const big = kind === 'stone' && size[0] * size[1] * size[2] > 0.35; // blocks this heavy stop a car
    const col = this.world.createCollider(shape.setFriction(0.7).setRestitution(kind === 'wheel' ? 0.45 : 0.1).setCollisionGroups(groups(G.DEBRIS, G.STATIC | G.CHUNK | (big ? G.DEBRIS : 0))), body);
    const ent = { kind: 'debris', part: kind, col, i, size, of: color };
    this.track(ent, body);
    pool.list[i] = ent;
    if (pool.mesh) { pool.mesh.setColorAt(i, color.isColor ? color : Array.isArray(color) ? _c.setRGB(...color) : _c.set(color)); pool.mesh.instanceColor.needsUpdate = true; }
  }

  /** Bits of bodywork torn off by an impact. */
  shed(pos, n, color, speed, base) {
    for (let i = 0; i < n; i++) {
      const plastic = Math.random() < 0.4, s = 0.2 + Math.random() * 0.55;
      this.spawnDebris(_v.set(pos.x + rnd(0.5), Math.max(0.2, pos.y + rnd(0.3)), pos.z + rnd(0.5)), V().set(rnd(speed), Math.random() * speed * 0.6 + 0.5, rnd(speed)).addScaledVector(base, 0.55), [s, 0.025, s * (0.4 + Math.random() * 0.7)], plastic ? [0.03, 0.03, 0.032] : color);
    }
  }

  // ---------------------------------------------------------------- destructible chunks
  /** look: { key, geo(), half:[x,y,z], m, tough, usd, blast?, shatter?, light? } */
  addChunk(look, x, y, z, { yaw = 0, tint = 0xffffff, supports = [], need = 0.5, site = null, scale = 1 } = {}) {
    // Pieces are batched per stretch of road, so whatever is out of view costs nothing to draw.
    const batch = `${look.key}|${Math.floor(z / 55)}`;
    if (!this.looks.has(batch)) this.looks.set(batch, { look, list: [] });
    const set = this.looks.get(batch);
    const [hx, hy, hz] = look.half;
    _q.setFromAxisAngle(UP, yaw);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation(_q));
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx - 0.04, hy - 0.03, hz - 0.04).setMass(look.m).setFriction(0.6).setRestitution(0.08)
        .setCollisionGroups(groups(G.CHUNK, ALL)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(Math.max(40, Math.min(look.m * 60, look.tough * 50))),
      body,
    );
    const c = {
      kind: 'chunk', look, body, col, state: 0, supports, need, deps: [], tint: Array.isArray(tint) ? new THREE.Color(...tint) : new THREE.Color(tint), seed: Math.random() * 0.98, i: set.list.length, set, site,
      p1: V().set(x, y, z), q1: _q.clone(), yaw, scale,
    };
    set.list.push(c);
    supports.forEach((s) => s.deps.push(c));
    if (site) site.total++;
    this.byCollider.set(col.handle, c);
    this.chunks.push(c);
    return c;
  }

  /** Builds the instanced meshes once every chunk has been declared. */
  finalize() {
    for (const set of this.looks.values()) {
      const L = set.look, n = set.list.length;
      if (L.kit) { // a scanned or modelled prop, with a lighter version for the distance
        const m = kit(L.kit), geo = (m.centred ||= m.geo.map((g) => { const c = g.clone().translate(0, -L.half[1], 0); return c; }));
        const mk = (g) => { const im = new THREE.InstancedMesh(g, m.mat, n); im.castShadow = im.receiveShadow = true; if (m.depth) im.customDepthMaterial = m.depth; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return im; };
        set.mesh = mk(geo[0]); if (geo[1]) { const far = mk(geo[1]); far.instanceMatrix = set.mesh.instanceMatrix; this.lodded.push({ near: set.mesh, far, at: set.list.reduce((v, c) => v.addScaledVector(c.p1, 1 / n), V()), r: 28 + L.half[1] * 9 }); set.far = far; this.group.add(far); }
      } else set.mesh = instances((L.built ||= L.geo()), n);
      set.list.forEach((c, i) => {
        set.mesh.setMatrixAt(i, _m.compose(c.p1, c.q1, _s.setScalar(c.scale)));
        if (L.kit) return;
        set.mesh.setColorAt(i, c.tint);
        set.mesh.geometry.attributes.aInst.setXYZW(i, ...L.half, c.seed);
      });
      set.mesh.computeBoundingSphere(); set.mesh.boundingSphere.radius += 40; set.mesh.frustumCulled = true; // room for pieces to fly
      if (set.far) { set.far.boundingSphere = set.mesh.boundingSphere; set.far.visible = false; }
      if (L.ad !== undefined) {
        L.face ||= [new THREE.PlaneGeometry(9.7, 5.3).translate(0, 0, 0.17), new THREE.MeshStandardMaterial({ map: labelTexture(adTexture(L.ad), 1024, 560), roughness: 0.6 })];
        const ad = new THREE.InstancedMesh(...L.face, n); ad.instanceMatrix = set.mesh.instanceMatrix; ad.frustumCulled = false; ad.receiveShadow = true; set.mesh.add(ad);
      }
      this.group.add(set.mesh);
    }
  }

  breakChunk(c, vel = null) {
    if (c.state) return;
    c.state = 1; c.site?.holes?.push([c.p1.x, c.p1.z]);
    const p = c.p1, L = c.look;
    c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.track(c, c.body);
    const light = L.m < 2;
    c.body.setLinvel(vel ? { x: vel.x, y: vel.y + (light ? 1.5 : 0), z: vel.z } : { x: rnd(1), y: -1, z: rnd(1) }, true);
    c.body.setAngvel({ x: rnd(light ? 5 : 0.8), y: rnd(light ? 5 : 0.5), z: rnd(light ? 5 : 0.8) }, true);
    if (light && !c.slots) c.col.setCollisionGroups(groups(G.CHUNK, G.STATIC | G.CHUNK)); // small props never block cars
    this.hooks.damage(L.usd, p, null, c.site);
    if (!light) {
      this.fx.dust(p, 2 + L.half[0] * 0.5, 3);
      if (L.ruin) { this.fx.glass(p, c.slots ? 5 : 10, vel, Math.max(0, c.site?.base ?? 0)); if (!c.slots) this.stones(c, 1, 0.4); else if (Math.random() < 0.5) this.crumbs(c, 1); }
      this.hooks.sound('crumble', clamp(L.m / 14, 0.2, 0.8), p);
    } else this.hooks.sound('clank', 0.5, p);
    if (L.blast) this.after(0.05 + Math.random() * 0.2, () => {
      if (c.state === 2) return;
      this.explode(c.p1.clone(), L.blast[0], L.blast[1], L.blast[2]);
      this.shatter(c);
    });
    if (c.slots) { if (!c.site.due) { c.site.due = true; this.after(0.05, () => this.settle(c.site)); } } else if (c.site?.brittle && !c.site.falling && (c.site.hits = (c.site.hits || 0) + (c.floor ? 1 : 2)) >= 3) this.collapse(c.site);
    if (c.site && !c.site.done && ++c.site.broken > c.site.total * 0.6) {
      c.site.done = true;
      this.hooks.damage(c.site.bonus, p, c.site.label, c.site);
      this.hooks.shake(0.9, p);
    }
    for (const d of c.deps) this.after(0.07 + Math.random() * 0.16, () => this.checkSupport(d));
  }

  /** Topples a whole building across the nearest road. */
  collapse(site) {
    if (site.falling || this.movers.size > 520) return;
    site.falling = true;
    const dir = site.aim(), base = site.base;
    this.hooks.shake(0.8, site.chunks[0].p1); this.hooks.sound('boom', 0.6, site.chunks[0].p1);
    if (site.model) {
      // It goes over in one piece, hinged on the side it falls towards, and comes apart on the way down.
      const top = site.model.size[1], h = Math.min(top, 34), w = (h * 0.8 + 3) / (Math.sqrt((2 * h) / GRAVITY) + 0.2) / h;
      this.after(0.12, () => { for (const c of site.chunks) if (!c.state) {
        const y = Math.min(c.p1.y - base, 40), v = w * y; this.breakChunk(c, new THREE.Vector3(dir.x * v + rnd(0.35), c.floor ? -v * 0.12 : -0.5, dir.z * v + rnd(0.35)));
        c.body.setAngvel({ x: dir.z * w + rnd(0.12), y: rnd(0.1), z: -dir.x * w + rnd(0.12) }, true);
      } });
      for (let i = 0; i < 7; i++) this.after(0.1 + i * 0.16, () => this.fx.dust(_v.set(site.x + rnd(site.model.size[0] * 0.5), base + 1 + i * 0.7, site.z + rnd(site.model.size[2] * 0.5)), 5, 5));
      return;
    }
    for (const c of site.chunks) {
      if (c.state) continue;
      this.after(c.floor ? 0.08 + Math.random() * 0.1 : 0.4 + Math.random() * 0.2, () => {
        if (c.state) return;
        // Like a felled tree: the higher the block, the further it lands from the base.
        const y = c.p1.y - base, reach = Math.min(30, y * 0.85 + 2), v = c.floor ? reach / (Math.sqrt((2 * y) / GRAVITY) + 0.15) : 2;
        this.breakChunk(c, new THREE.Vector3(dir.x * v + rnd(1), 0, dir.z * v + rnd(1)));
        c.body.setAngvel({ x: dir.z * 0.55 + rnd(0.2), y: rnd(0.2), z: -dir.x * 0.55 + rnd(0.2) }, true);
      });
    }
  }

  checkSupport(c) {
    if (c.state || !c.supports.length || c.site?.falling) return;
    let ok = 0;
    for (const s of c.supports) if (!s.state) ok++;
    if (ok / c.supports.length < c.need) this.breakChunk(c);
  }

  // ---------------------------------------------------------------- buildings
  /** A building: one still model with an exact collision shape until something big enough hits it. Then it becomes its fragments. */
  addBuilding(name, x, y, z, yaw, { breakable = true, aim = null } = {}) {
    return this.addModel(kit(name), x, y, z, yaw, { breakable, aim });
  }
  addModel(model, x, y, z, yaw, { breakable = true, aim = null } = {}) {
    const mesh = solid(model.geo[0], model.mat), [w, h, d] = model.size; _q.setFromAxisAngle(UP, yaw);
    mesh.position.set(x, y, z); mesh.quaternion.copy(_q); this.group.add(mesh); mesh.updateMatrixWorld();
    const desc = breakable ? RAPIER.ColliderDesc.trimesh(model.geo[0].attributes.position.array, new Uint32Array(model.geo[0].index.array)) : RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2);
    const col = this.addStatic(desc.setTranslation(x, breakable ? y : y + h / 2, z).setRotation(_q), { wall: true }), e = this.byCollider.get(col.handle);
    const volume = w * d * h, site = { model, mesh, col, x, y, z, q: _q.clone(), base: y, total: 0, broken: 0, chunks: [], brittle: true, aim, label: 'BUILDING DOWN!', bonus: Math.round((volume * 55) / 25000) * 25000 + 100000, usd: volume * 75 };
    if (breakable) { e.shell = site; this.sites.push(site); }
    return site;
  }

  /** Swaps the still model for its fragments, which hold each other up until enough of them are gone. */
  arm(site) {
    if (site.armed) return true;
    const f = fracture(site.model); if (this.slots + f.shards.length > MAX_POSES) return false;
    site.armed = true; site.mesh.visible = false; this.byCollider.delete(site.col.handle); this.world.removeCollider(site.col, true);
    const first = this.slots; this.slots += f.shards.length;
    const mesh = pieceMesh(site.model, first); mesh.userData.pieces = true; this.group.add(mesh);
    const total = f.pieces.reduce((n, p) => n + p.m, 0);
    for (const p of f.pieces) {
      const at = V().set(...p.c).applyQuaternion(site.q).add(_v.set(site.x, site.y, site.z)), body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(at.x, at.y, at.z).setRotation(site.q));
      const c = { kind: 'chunk', body, state: 0, supports: [], deps: [], near: p.near, site, root: p.low < f.ground + 0.9, floor: p.low > f.ground + 2.5 ? 1 : 0, slots: p.shards.map((n) => first + n), piece: p, c0: V().set(...p.c), p1: at, q1: site.q.clone(), tint: new THREE.Color(0.5, 0.42, 0.35), seed: 0,
        look: { piece: true, ruin: true, half: p.half, m: p.m, tough: 2.5 + p.m * 0.25, usd: (site.usd * p.m) / total, shatter: 0.75 } };
      c.col = this.hull(p, body, p.m, Math.max(60, c.look.tough * 50)); this.byCollider.set(c.col.handle, c);
      site.chunks.push(c); this.chunks.push(c); site.total++; this.pose(c, c.p1, c.q1);
    }
    return true;
  }

  hull(p, body, m, threshold) {
    const pts = new Float32Array(p.hull.length); for (let i = 0; i < pts.length; i++) pts[i] = (p.hull[i] - p.c[i % 3]) * 0.94;
    const desc = RAPIER.ColliderDesc.convexHull(pts) || RAPIER.ColliderDesc.cuboid(...p.half.map((v) => Math.max(0.05, v * 0.9)));
    return this.world.createCollider(desc.setMass(m).setFriction(0.75).setRestitution(0.03).setCollisionGroups(groups(G.CHUNK, ALL)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(threshold), body);
  }

  /** Writes where the fragments of a piece are, as the transform from building space to the world. */
  pose(c, p, q) {
    const D = poses.image.data, t = _s.copy(c.c0).applyQuaternion(q), loose = c.state ? 1 : 0;
    for (const n of c.slots) { const o = n * 8; D[o] = p.x - t.x; D[o + 1] = p.y - t.y; D[o + 2] = p.z - t.z; D[o + 3] = c.state === 3 ? -1 : loose; D[o + 4] = q.x; D[o + 5] = q.y; D[o + 6] = q.z; D[o + 7] = q.w; }
    poses.needsUpdate = true;
  }

  /** Punches a hole where something struck. Returns the mass that came loose. */
  breach(site, at, v, radius, most = 5) {
    if (!this.arm(site)) return 0;
    const hit = site.chunks.filter((c) => !c.state).map((c) => { const q = _v.copy(at).sub(c.p1).applyQuaternion(_q.copy(c.q1).invert()), h = c.look.half; return [Math.hypot(Math.max(0, Math.abs(q.x) - h[0]), Math.max(0, Math.abs(q.y) - h[1]), Math.max(0, Math.abs(q.z) - h[2])), c]; }).filter(([d]) => d < radius).sort((a, b) => a[0] - b[0]).slice(0, most);
    let m = 0; for (const [, c] of hit) { m += c.look.m; this.breakChunk(c, V().copy(v).multiplyScalar(0.55 / (1 + c.look.m * 0.06))); } return m;
  }

  /** Whatever is no longer joined to the ground through its neighbours comes down. Lose too much of the ground floor and the lot topples. */
  settle(site) {
    site.due = false; if (site.falling) return;
    const L = site.chunks, seen = new Set(), todo = []; let roots = 0, held = 0;
    L.forEach((c, i) => { if (c.root) { roots++; if (!c.state) { held++; seen.add(i); todo.push(i); } } });
    if (!site.span && (held < roots * 0.62 || site.broken > site.total * 0.4)) { this.collapse(site); return; }
    while (todo.length) for (const n of L[todo.pop()].near) if (!seen.has(n) && !L[n].state) { seen.add(n); todo.push(n); }
    // A span can only reach so far from the nearest standing pillar.
    if (site.span) L.forEach((c, i) => { if (seen.has(i) && !c.root && !L.some((r) => r.root && !r.state && Math.hypot(r.p1.x - c.p1.x, r.p1.z - c.p1.z) < site.span)) seen.delete(i); });
    L.forEach((c, i) => { if (!c.state && !seen.has(i)) this.after(Math.random() * 0.12, () => this.breakChunk(c, _v2.set(0, -0.5, 0))); });
  }

  rest(c) { if (c.rested || !c.body) return; c.rested = true; c.still = 0; c.p0.copy(c.p1); c.q0.copy(c.q1); this.pose(c, c.p1, c.q1); c.body.setBodyType(RAPIER.RigidBodyType.Fixed, false); this.movers.delete(c); }
  rouse(c) { if (!c.rested || !c.body) return; c.rested = false; c.still = 0; c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); this.movers.add(c); }

  /** Bricks and mortar knocked off a fragment. */
  crumbs(c, n) {
    const h = c.look.half;
    for (let i = 0; i < n; i++) { const k = 0.12 + Math.random() ** 2 * 0.5; this.spawnDebris(_v.set(rnd(h[0]), rnd(h[1]), rnd(h[2])).applyQuaternion(c.q1).add(c.p1), V().copy(c.v || _v2.set(0, 0, 0)).multiplyScalar(0.6).add(_v2.set(rnd(3), Math.random() * 3, rnd(3))), [k, k * (0.4 + Math.random() * 0.4), k * (0.6 + Math.random() * 0.6)], _c2.copy(c.tint).lerp(GREY, Math.random() * 0.8), 'stone', c.q1); }
  }

  /** Masonry broken off a block. k scales the pieces relative to it. */
  stones(c, n, k) {
    const [x, y, z] = c.look.half, col = _c2.copy(c.tint).lerp(GREY, 0.65);
    for (let i = 0; i < n; i++) {
      const f = () => k * (0.45 + Math.random() * 0.75);
      this.spawnDebris(_v.set(rnd(x * 0.7), rnd(y * 0.6), rnd(z * 0.7)).applyQuaternion(c.q1).add(c.p1), V().copy(c.v || _v2.set(0, 0, 0)).multiplyScalar(0.7).add(_v2.set(rnd(2.5), Math.random() * 2, rnd(2.5))), [x * f(), Math.max(0.12, y * f() * 0.6), z * f()], col, 'stone', c.q1);
    }
  }

  shatter(c) {
    if (c.state >= 2) return;
    if (c.slots) {
      // The piece lands and comes apart along its smaller cracks.
      const v = c.body.linvel(), w = c.body.angvel(), f = c.site.model.broken, first = c.slots[0] - c.piece.shards[0], room = this.movers.size < 620; c.state = 2; this.remove(c);
      this.fx.dust(c.p1, 2 + c.look.half[0], 3); this.crumbs(c, 2); if (c.look.m > 4) this.hooks.sound('crumble', 0.4, c.p1);
      for (const n of c.piece.shards) {
        const p = f.shards[n], e = { kind: 'chunk', shard: true, state: 1, supports: [], deps: [], site: c.site, slots: [first + n], piece: { shards: [n] }, c0: V().set(...p.c), tint: c.tint, look: { piece: true, half: p.half, m: Math.min(p.m, c.look.m), tough: 9, usd: 0, shatter: 0 }, q1: c.q1.clone() };
        const at = e.p1 = V().set(...p.c).sub(c.c0).applyQuaternion(c.q1).add(c.p1);
        if (!room && p.half[0] * p.half[1] * p.half[2] < (this.movers.size > 1000 ? 2 : 0.4)) { e.state = 3; this.pose(e, at, e.q1); continue; }
        const rx = at.x - c.p1.x, ry = at.y - c.p1.y, rz = at.z - c.p1.z;
        const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(c.q1).setLinvel(v.x + w.y * rz - w.z * ry + rnd(0.7), v.y + w.z * rx - w.x * rz + rnd(0.4), v.z + w.x * ry - w.y * rx + rnd(0.7)).setAngvel({ x: w.x + rnd(0.8), y: w.y + rnd(0.8), z: w.z + rnd(0.8) }).setAngularDamping(0.25));
        e.col = this.hull(p, body, e.look.m, 1e6); this.byCollider.set(e.col.handle, e); this.track(e, body); this.chunks.push(e); this.pose(e, at, e.q1);
      }
      return;
    }
    c.state = 2;
    if (c.look.m > 2) this.stones(c, 7, 0.8); else this.shed(c.p1, 3, [0.3, 0.27, 0.23], 3, c.v || _v2.set(0, 0, 0));
    this.fx.dust(c.p1, 2 + c.look.half[0] * 0.6, 5);
    this.remove(c);
    const mesh = c.set.mesh;
    mesh.setMatrixAt(c.i, HIDDEN);
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- explosions
  explode(pos, R, dv, power) {
    pos = pos.clone();
    this.fx.explosion(pos, R, this.groundAt(pos.x, pos.y + 0.5, pos.z) ?? 0);
    this.hooks.sound('boom', clamp(R / 20, 0.35, 1), pos);
    this.hooks.shake(R / 16, pos);
    for (const car of this.cars) {
      if (car.gone) continue;
      const d = car.p1.distanceTo(pos);
      if (d > R + car.T.l * 0.3 || (car.isPlayer && !car.wrecked)) continue;
      const k = clamp(1.1 - d / R, 0.12, 1);
      this.wreck(car);
      const heavy = clamp((car.T.w * car.T.l) / 6 / car.T.m, 0.12, 1.1); // blast pressure acts on area, so light panels fly and trucks rock
      _v.subVectors(car.p1, pos); _v.y = 0; _v.normalize().multiplyScalar(dv * k * heavy); _v.y += dv * 0.65 * k * heavy;
      const v = car.body.linvel();
      car.body.setLinvel({ x: v.x + _v.x, y: Math.max(v.y, 0) + _v.y, z: v.z + _v.z }, true);
      car.body.setAngvel({ x: rnd(5 * k), y: rnd(3 * k), z: rnd(5 * k) }, true);
      if (d > 0.5) this.crumple(car, pos, _v.clone(), 14 * k, 2.4);
      if (k > 0.55) car.dents.push({ burn: (k - 0.4) * 0.6 });
      this.hurt(car, k * power);
      if (k > 0.6 && Math.random() < 0.6) this.popWheel(car);
    }
    for (const s of this.sites) if (!s.armed) { const [w, , d] = s.model.size, q = _v.set(pos.x - s.x, 0, pos.z - s.z).applyQuaternion(_q.copy(s.q).invert()); if (Math.hypot(Math.max(0, Math.abs(q.x) - w / 2), Math.max(0, Math.abs(q.z) - d / 2)) < R * 0.6 * power && pos.y - s.y < s.model.size[1] + 3) this.arm(s); }
    for (const c of this.chunks) {
      if (c.state >= 2) continue;
      const d = c.slots ? Math.max(0, c.p1.distanceTo(pos) - Math.min(...c.look.half)) : c.p1.distanceTo(pos), k = 1 - d / (R * 1.05);
      if (c.rested && d < R * 1.35) this.rouse(c);
      if (k <= 0) continue;
      _v.subVectors(c.p1, pos).normalize().multiplyScalar(dv * k * (c.look.m < 2 ? 1 : 0.55)); _v.y += dv * 0.2 * k;
      if (c.state === 0) { if (c.look.tough < 75 * k * power) this.breakChunk(c, _v); }
      else { const v = c.body.linvel(); c.body.setLinvel({ x: v.x + _v.x, y: v.y + _v.y, z: v.z + _v.z }, true); }
    }
    for (const { list } of Object.values(this.debris)) for (const d of list) {
      if (!d?.body) continue;
      const dist = d.p1.distanceTo(pos);
      if (dist < R) { _v.subVectors(d.p1, pos).normalize().multiplyScalar(dv * (1 - dist / R)); d.body.setLinvel({ x: _v.x, y: _v.y + 3, z: _v.z }, true); }
    }
  }

  // ---------------------------------------------------------------- stepping
  step(beforePhysics) {
    this.time += STEP;
    this.tick++;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].t <= this.time) { const [e] = this.queue.splice(i, 1); e.fn(); }
    }
    if (this.rush && !this.chaos && this.player) this.ambush();
    this.drive();
    beforePhysics();
    for (const c of this.cars) if (c.wrecked && !c.gone) this.tyres(c);
    for (const m of this.movers) if (!m.body.isSleeping()) m.pv.copy(m.body.linvel());
    this.world.step(this.events);

    const hits = [];
    this.events.drainContactForceEvents((e) => {
      const a = this.byCollider.get(e.collider1()), b = this.byCollider.get(e.collider2());
      if (a && b) hits.push([a, b, e.totalForceMagnitude() * STEP, a.kind === 'car' || b.kind === 'car' ? this.contact(a, b) : null]);
    });
    const still = [];
    for (const m of this.movers) {
      m.p0.copy(m.p1); m.q0.copy(m.q1);
      if (m.body.isSleeping()) continue;
      m.p1.copy(m.body.translation()); m.q1.copy(m.body.rotation()); m.v.copy(m.body.linvel());
      // Rubble that has come to rest is locked in place, so a street full of it costs nothing until something hits it hard.
      if (m.slots) { if (m.v.lengthSq() < 0.09) { if ((m.still = (m.still || 0) + 1) > 26) still.push(m); } else m.still = 0; }
    }
    for (const m of still) this.rest(m);
    for (const [a, b, J, at] of hits) { if (a.rested && J > a.look.m * 1.5) this.rouse(a); if (b.rested && J > b.look.m * 1.5) this.rouse(b); this.onHit(a, b, J, at); }

    for (const car of this.cars) {
      if (car.gone) continue;
      if (car.p1.y < -30) { this.removeCar(car); continue; }
      if (car.burn > 0) {
        car.burn -= STEP;
        if (this.tick % 9 === car.wheels.length) this.fx.smoke(_v.set(0, car.T.h * 0.1, car.T.l > 8 ? -car.T.l * 0.42 : -car.T.l * 0.3).applyQuaternion(car.q1).add(car.p1), car.health < 0.1);
      }
    }
    this.cars = this.cars.filter((c) => !c.gone);
  }

  /** Mean world position of a contact patch, as reported by the solver. */
  contact(a, b) {
    const p = V(); let n = 0;
    if (a.body !== null && b.body !== null) this.world.contactPair(a.col, b.col, (m) => { for (let i = 0; i < m.numSolverContacts(); i++) { const q = m.solverContactPoint(i); if (q) { p.add(q); n++; } } });
    return n ? p.divideScalar(n) : null;
  }

  /** Suspension and tyre forces on a wreck that still has wheels under it: this is what makes it slide, spin and roll over. */
  tyres(car) {
    const { body, T } = car; if (!body || body.isSleeping()) return;
    const up = _up.set(0, 1, 0).applyQuaternion(car.q1); if (up.y < 0.25) return;
    const n = car.wheels.length || 1, m = T.m / n, v = car.v, w = body.angvel(), f = _f.set(0, 0, -1).applyQuaternion(car.q1), side = _side.crossVectors(f, up);
    const roll = T.r + REACH; let marks = null;
    if (!car.wheels.length) return;
    for (const k of car.wheels) {
      if (k.off) { k.mark = null; continue; }
      const h = _h.set(k.x, -T.h / 2 + T.r + REACH, k.z).applyQuaternion(car.q1).add(car.p1);
      const hit = this.world.castRay(_ray(h, up), roll + 0.12, true, undefined, GROUND_RAY, undefined, body, this.solidGround);
      if (!hit) { k.up = 0; k.mark = null; continue; }
      const x = roll - hit.timeOfImpact, px = h.x - up.x * hit.timeOfImpact, py = h.y - up.y * hit.timeOfImpact, pz = h.z - up.z * hit.timeOfImpact;
      const rx = px - car.p1.x, ry = py - car.p1.y, rz = pz - car.p1.z, vx = v.x + w.y * rz - w.z * ry, vy = v.y + w.z * rx - w.x * rz, vz = v.z + w.x * ry - w.y * rx;
      k.up = clamp(x, -0.1, 0.16);
      const N = clamp(GRAVITY + x * 95 - (vx * up.x + vy * up.y + vz * up.z) * 7, 0, 60) * m * STEP; // spring and damper, as an impulse
      const vs = vx * side.x + vy * side.y + vz * side.z, vf = vx * f.x + vy * f.y + vz * f.z, grip = MU * N;
      let js = -vs * m * 0.45, jf = clamp(-vf * m * 0.45, -car.drag * N, car.drag * N);
      const l = Math.hypot(js, jf); if (l > grip) { js *= grip / l; jf *= grip / l; }
      body.applyImpulseAtPoint({ x: up.x * N + side.x * js + f.x * jf, y: up.y * N + side.y * js + f.y * jf, z: up.z * N + side.z * js + f.z * jf }, { x: px, y: py, z: pz }, false);
      // Sliding rubber leaves marks.
      const slip = Math.abs(vs) + (car.drag > 0.2 ? Math.abs(vf) : 0);
      if (slip > 4 && (this.tick + (k.x > 0 ? 1 : 0)) % 3 === 0) { marks = { x: px, y: py, z: pz }; if (k.mark) this.fx.skidmark(k.mark, marks, T.r * 0.6); k.mark = marks; if (Math.random() < 0.06) this.fx.skid(_v.set(px, py + 0.2, pz)); } else if (slip <= 4) k.mark = null;
    }
    car.spin += (v.dot(f) / T.r) * STEP * (car.drag > 0.2 ? 0.1 : 1);
  }

  onHit(a, b, J, at) {
    if (a.kind === 'chunk' && b.kind !== 'chunk') { const t = a; a = b; b = t; }
    if (a.kind === 'static') { const t = a; a = b; b = t; }
    if (!a.body) return;

    if (a.kind === 'car' && b.kind === 'chunk') {
      if (b.body && b.state === 0 && J >= b.look.tough) {
        // The solver treated the chunk as immovable, but it has just come loose.
        const keep = a.T.m / (a.T.m + b.look.m * 0.5); // plastic collision: momentum shared with the part that breaks away
        const pv = a.pv.clone();
        if (b.site?.brittle && (a.isPlayer || J > 16) && !(b.site.model?.size[1] > 48) && !b.site.span) this.collapse(b.site);
        this.breakChunk(b, pv.clone().multiplyScalar(keep));
        a.body.setLinvel({ x: pv.x * keep, y: pv.y, z: pv.z * keep }, true);
        a.v.copy(pv).multiplyScalar(keep);
        this.fx.sparks(at || a.p1, 6, pv);
        if (b.look.tough < 6) return; // brushing street furniture aside is free
      }
      this.crash(a, b, J, at);
      return;
    }
    if (a.kind === 'car' && b.kind === 'car') {
      const dva = J / a.T.m, dvb = J / b.T.m;
      if (Math.max(dva, dvb) < 1.4) return;
      this.crash(a, b, J, at); this.crash(b, a, J, at);
      return;
    }
    if (b.shell && !b.shell.armed) {
      const s = b.shell, car = a.kind === 'car';
      if (car ? J > 7 && !(a.isPlayer && !a.wrecked && J < 12) : a.look && J > 30 && a.look.m > 2) {
        const pv = V().copy(a.pv), m = this.breach(s, at || a.p1, pv, car ? 1.5 : 1, car ? 3 + Math.min(3, Math.floor(J / 25)) : 2);
        if (car && m) {
          const keep = a.T.m / (a.T.m + Math.min(m, 9) * 0.35), low = s.model.size[1] < 48 && !s.span; // plastic collision: momentum shared with the masonry that gives way
          this.crash(a, b, J, at); if (a.body) { a.body.setLinvel({ x: pv.x * keep, y: pv.y, z: pv.z * keep }, true); a.v.copy(pv).multiplyScalar(keep); }
          if (low && (a.isPlayer || J > 24)) this.after(0.18, () => this.collapse(s)); this.fx.dust(at || a.p1, 4, 6); return;
        }
      }
    }
    if (a.kind === 'car') { this.crash(a, b, J, at); return; }
    if (a.kind === 'chunk') {
      if (b.kind === 'chunk') {
        if (!b.body) return;
        if (a.state === 0 && J > a.look.tough * 2.2 + b.look.m * 1.5) this.breakChunk(a, b.v);
        else if (b.state === 0 && J > b.look.tough * 2.2 + a.look.m * 1.5) this.breakChunk(b, a.v);
      }
      for (const c of [a, b]) if (c.kind === 'chunk' && c.state === 1 && c.look.shatter && J / c.look.m > 5 && Math.random() < c.look.shatter) this.shatter(c);
    }
  }

  crash(car, other, J, at) {
    const dv = J / car.T.m;
    if (dv < 1.4 || !car.body) return;
    const vsGround = other.kind === 'static' && !other.wall;
    if (car.isPlayer && !car.wrecked) {
      if (this.hooks.playerHit(dv, other)) return;
      if (!car.wrecked) return;
    } else if (!car.wrecked) {
      if (vsGround) return;
      this.wreck(car);
    }
    if (vsGround && dv < 5) return;
    this.hurt(car, clamp((dv - car.T.b0 * 0.6) / 22, 0, 0.8));
    if (dv < 2.2) return;
    // The impulse on this car points the way its velocity changed.
    const push = V().subVectors(car.v, car.pv); if (push.lengthSq() < 0.5) { if (at) push.subVectors(car.p1, at); else return; }
    const hit = at || V().copy(car.p1).addScaledVector(push.clone().normalize(), -car.T.w / 2), o = other.kind === 'car' ? other.T : null;
    const width = o ? clamp((car.T.w + o.w) * 0.42, 1.2, 2.4) : other.kind === 'chunk' ? clamp(Math.min(...other.look.half) * 2, 0.35, 2) : 1.9;
    const depth = this.crumple(car, hit, push, dv, width);
    const floor = Math.max(0, car.p1.y - car.T.h / 2);
    this.fx.sparks(hit, Math.min(22, 4 + dv), car.pv);
    if (depth > 0.05) this.fx.glass(hit, Math.min(26, 6 + depth * 40), car.pv, floor);
    if (this.time - (car.dentAt ?? -1) < 0.12) return;
    car.dentAt = this.time;
    this.hooks.sound('crash', clamp(dv / 20, 0.15, 1), car.p1);
    this.hooks.shake(clamp(dv / 45, 0, 0.6), car.p1);
    if (dv > 5) { this.fx.dust(hit, 0.6, 1, [0.3, 0.29, 0.28]); this.shed(hit, dv > 11 ? 5 : 2, new THREE.Color(car.color).toArray(), 3.5, car.pv); }
    if (dv > 9 && Math.random() < 0.55) this.popWheel(car, hit);
  }

  // ---------------------------------------------------------------- traffic
  spawnOn(lane, s) {
    const T = lane.types[Math.floor(Math.random() * lane.types.length)];
    const colors = TYPES[T].colors, p = V(), tan = V();
    lane.at(s, p, tan);
    p.y += TYPES[T].h / 2;
    const car = this.addCar(T, colors[Math.floor(Math.random() * colors.length)], p, Math.atan2(-tan.x, -tan.z));
    car.lane = lane; car.s = s;
    car.v0 = lane.speed * (lane.train ? 1 : 0.88 + Math.random() * 0.24); car.speed = car.v0 * 0.9;
    lane.last = car;
    if (lane.train) { lane.k = ((lane.k || 0) + 1) % lane.train.n; lane.next = TYPES[T].l + (lane.k ? 0.8 : lane.train.gap); }
    else lane.next = lane.gap * (0.7 + Math.random() * 0.8) + TYPES[T].l;
    return car;
  }

  /** Lines cars up on a lane, from s = hi back to s = lo. */
  lay(lane, hi, lo) { for (let s = hi; s > lo; s -= lane.next) this.spawnOn(lane, s); }

  /**
   * Fills the lanes. Traffic only exists on the stretch around the crash, and that stretch is as long as the car budget allows:
   * cars half a kilometre away cost just as much and are never seen.
   */
  prewarm() {
    const lanes = this.lanes.filter((l) => !l.once), p = V(), room = MAX_CARS - 35 - this.cars.length; // the rest is for wrecks, which stay
    const trim = (R) => {
      let n = 0;
      for (const l of lanes) {
        l.a = 1e9; l.b = 0; for (let s = 0; s <= l.length; s += 5) { l.at(s, p); if (Math.hypot(p.x, p.z) < R) { l.a = Math.min(l.a, s); l.b = s; } }
        const size = l.types.reduce((k, t) => k + TYPES[t].l, 0) / l.types.length;
        n += Math.max(0, l.b - l.a) / (l.train ? size + 0.8 + l.train.gap / l.train.n : l.gap * 1.1 + size);
      }
      return n;
    };
    let R = 300; while (trim(R) > room && R > 120) R -= 10;
    this.lanes = this.lanes.filter((l) => l.once || l.b > l.a);
    for (const l of lanes) {
      if (l.b <= l.a) continue;
      if (l.train) { const one = l.train.n * (TYPES[l.types[0]].l + 0.8) + l.train.gap - 0.8; let s = l.meet - l.speed * l.train.meet; while (s + one < l.b) s += one; for (; s > l.b; s -= l.next) { l.k = ((l.k || 0) + 1) % l.train.n; l.next = TYPES[l.types[0]].l + (l.k ? 0.8 : l.train.gap); } this.lay(l, s, l.a); }
      else this.lay(l, (l.phase && l.phase !== 'x' ? Math.min(l.b, l.stop - 16) : l.b) - Math.random() * l.gap, l.a); // nobody starts out in the middle of a junction on red
    }
  }

  /** Takes all moving traffic off the road, ready to be laid out afresh. */
  clearTraffic() {
    for (const c of this.cars) if (!c.isPlayer && !c.parked && !c.gone) this.removeCar(c);
    this.cars = this.cars.filter((c) => !c.gone);
    for (const l of this.lanes) Object.assign(l, { last: null, hunter: null, k: 0, next: 0 });
  }

  /** True once every wreck and falling wall nearby has come to rest. */
  settled() {
    for (const m of this.movers) if (m.body && !m.body.isSleeping() && m.v.lengthSq() > 1.4 && Math.hypot(m.p1.x, m.p1.z) < 110 && m.p1.y > -6 && (m.kind === 'car' || m.look?.m > 1)) return false;
    return true;
  }

  /** Level crossings are shut while a train is on them or close. */
  crossing(g) {
    if (g.tick !== this.tick) { g.tick = this.tick; g.shut = this.cars.some((c) => c.lane === g.rail && c.s > g.at - c.speed * 3.5 - c.T.l && c.s < g.at + c.T.l / 2 + 4); }
    return g.shut;
  }

  drive() {
    // During a run cross traffic always has the green light, so the junction is busy on arrival.
    const cycle = this.rush ? 0 : this.time % 21;
    const green = this.chaos ? 'both' : cycle < 9 ? 'x' : cycle < 12.6 ? '' : cycle < 17.4 ? 'z' : '';
    const p = _pos, tan = V();
    if (!this.calm) for (const lane of this.lanes) {
      if (!lane.once && (!lane.last || lane.last.gone || lane.last.lane !== lane ? this.laneFree(lane) : lane.last.s - lane.a > lane.next) && this.cars.length < MAX_CARS) this.spawnOn(lane, lane.a);
    }
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i], lane = c.lane;
      if (!lane || c.wrecked) continue;
      lane.at(c.s, p, tan);
      p.y += c.T.h / 2;
      const side = this.swerve(c, tan);
      c.off += side * STEP;
      p.x -= tan.z * c.off; p.z += tan.x * c.off;
      if (!lane.train && (this.tick + i) % 4 === 0) this.lookAhead(c, tan);
      const v0 = this.chaos ? c.v0 * (lane.train ? 1 : 1.35) : c.aim || c.v0;
      let a = 5 * (1 - (c.speed / v0) ** 4);
      let gap = c.gap, lead = c.lead;
      const halt = (d) => { if (d > -1 && c.speed ** 2 / 16 < d + 2 && d < gap) { gap = Math.max(d, 0.1); lead = 0; } };
      if (lane.phase && green !== 'both' && green !== lane.phase) {
        halt(lane.stop - c.s - c.T.l / 2);
      }
      if (lane.gates && !this.chaos) for (const g of lane.gates) { const d = g.s - c.s - c.T.l / 2; if (d > -1 && d < 70 && this.crossing(g)) halt(d); }
      if (this.calm) a = c.speed > 0.05 ? -7 : 0;
      if (gap < 80) { const want = 2 + Math.max(0, c.speed * 0.4 + (c.speed * (c.speed - lead)) / 12); a -= 5 * (want / Math.max(gap, 0.3)) ** 2; } // keeps its distance, more so from something slower
      c.speed = Math.max(0, c.speed + clamp(a, -12, 5) * STEP);
      c.s += c.speed * STEP;
      const off = _v.subVectors(p, c.p1);
      // Shoved out of its lane, or the bridge below is gone: the driver has lost it.
      if (off.lengthSq() > 3.2 || (lane.deck && lane.deck(p))) { this.wreck(c); continue; }
      if (c.s > (lane.once ? lane.length : lane.b)) { if (lane.loose) this.wreck(c); else this.removeCar(c); continue; } // out of road: straight on, into whatever is there
      c.body.setLinvel({ x: tan.x * c.speed - tan.z * side + off.x * 7, y: tan.y * c.speed + off.y * 7, z: tan.z * c.speed + tan.x * side + off.z * 7 }, true);
      if (side) { const k = side / Math.max(c.speed, 6), x = tan.x; tan.x -= tan.z * k; tan.z += x * k; tan.normalize(); }
      c.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      _m.lookAt(ORIGIN, tan, UP);
      c.body.setRotation(_rot.setFromRotationMatrix(_m), false);
      c.spin += (c.speed / c.T.r) * STEP;
    }
  }

  /** While you come in, one driver in every lane of cross traffic times it so that your paths meet. */
  ambush() {
    const P = this.player, speed = Math.max(25, -P.v.z);
    for (const l of this.lanes) {
      if (l.once || l.train || l.deck || !l.cross || (l.phase && l.phase !== 'x')) continue;
      const eta = (P.p1.z - l.cross.z) / speed; if (eta < 0.05 || eta > 3.4) continue;
      const goal = l.meet + (l.cross.x + this.prey) * l.cross.t + 2, need = (c) => (goal - c.s) / eta;
      let b = 0.6, best = null; // the one that has to change its speed least; whoever is on it already is preferred
      for (const c of this.cars) { if (c.lane !== l || c.wrecked || c.s >= goal) continue; const k = Math.abs(Math.log(need(c) / Math.max(5, c.speed))) - (c === l.hunter ? 0.15 : 0); if (k < b) { b = k; best = c; } }
      if (l.hunter && l.hunter !== best) l.hunter.aim = 0;
      l.hunter = best; if (best) best.aim = clamp(need(best), l.speed * 0.5, l.speed * 1.6);
    }
  }

  laneFree(lane) {
    lane.at(lane.a, _v, _v2);
    for (const c of this.cars) if (c.p1.distanceToSquared(_v) < 260) return false;
    return true;
  }

  /** Sideways speed of a panicking driver: into the player if in reach, or off the road into whatever is there. */
  swerve(c, tan) {
    if (!this.chaos || this.calm || c.lane.train || !this.player || this.player.gone) return 0;
    const P = this.player.p1, dx = P.x - c.p1.x, dz = P.z - c.p1.z;
    const ahead = dx * tan.x + dz * tan.z, lat = dz * tan.x - dx * tan.z;
    let v = 0;
    if (ahead > 3 && ahead < 65 && Math.abs(lat) < 15 && Math.abs(P.y - c.p1.y) < 4) v = clamp((lat * c.speed) / ahead, -9, 9);
    else if (c.veer && Math.abs(c.p1.x) < 58 && Math.abs(c.p1.z) < 58) v = c.veer * 7;
    // On a bridge there is only a little room between the parapets.
    if (c.lane.deck && Math.abs(c.off + v * STEP) > 1.2) v = 0;
    return v;
  }

  lookAhead(c, tan) {
    let best = 1e9, who = null;
    if (this.chaos) { c.gap = best; return; } // nobody brakes any more
    for (const o of this.cars) {
      if (o === c || o.gone) continue;
      if (this.rush && (o.isPlayer || o.wrecked)) continue; // during a run nobody brakes for a crash
      if (o.lane === c.lane && !o.wrecked) { const g = o.s - c.s - (c.T.l + o.T.l) / 2; if (o.s > c.s && g < best) { best = g; who = o; } continue; } // round a bend the car in front is not straight ahead
      const dx = o.p1.x - c.p1.x, dz = o.p1.z - c.p1.z;
      const f = dx * tan.x + dz * tan.z;
      if (f <= 0 || f > 60 || Math.abs(o.p1.y - c.p1.y) > 3) continue;
      if (Math.abs(dx * tan.z - dz * tan.x) > 2.1) continue;
      const g = f - (c.T.l + o.T.l) / 2; if (g < best) { best = g; who = o; }
    }
    c.gap = best; c.lead = !who ? 0 : who.lane === c.lane ? who.speed : Math.max(0, who.v.x * tan.x + who.v.z * tan.z);
  }

  // ---------------------------------------------------------------- rendering
  wheel(type, far, p, q) {
    const set = (this.wheels[type] ||= [0, 1].map((f) => { const m = new THREE.InstancedMesh(wheelGeometry(type, f), vehicleMaterial(0), MAX_WHEELS); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); return m; }));
    const m = set[far ? 1 : 0]; if (m.count < MAX_WHEELS) m.setMatrixAt(m.count++, _m.compose(p, q, _s.set(1, 1, 1)));
  }

  render(alpha) {
    const X = new THREE.Vector3(1, 0, 0), Zed = new THREE.Vector3(0, 0, 1), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    this.spent = 0; for (const t in this.wheels) for (const m of this.wheels[t]) m.count = 0;
    const eye = this.camera?.position, look = this.camera?.getWorldDirection(new THREE.Vector3()); let nb = 0, np = 0; const upv = new THREE.Vector3();
    for (const c of this.cars) {
      c.mesh.position.lerpVectors(c.p0, c.p1, alpha);
      c.mesh.quaternion.slerpQuaternions(c.q0, c.q1, alpha);
      if (c.lean) c.mesh.quaternion.multiply(c.lean);
      if (eye) { _v2.subVectors(c.mesh.position, eye); const d = _v2.dot(look); this.dress(c, _v2.length()); if (d < -14 || d > 260) continue; } else this.dress(c, 0);
      if (np < MAX_CARS && upv.set(0, 1, 0).applyQuaternion(c.mesh.quaternion).y > 0.93) this.pools.setMatrixAt(np++, _m.compose(_v.set(0, -c.T.h / 2 + 0.05, 0).applyQuaternion(c.mesh.quaternion).add(c.mesh.position), c.mesh.quaternion, _s.set(c.T.w * 1.25, 1, c.T.l * 1.1)));
      if (this.night && !c.wrecked && nb < MAX_CARS) this.beams.setMatrixAt(nb++, _m.compose(_v.set(0, -c.T.h / 2 + 0.17, -c.T.l / 2 - 6.5).applyQuaternion(c.mesh.quaternion).add(c.mesh.position), c.mesh.quaternion, _s.set(1, 1, 1)));
      for (let i = 0; i < c.wheels.length; i++) {
        const k = c.wheels[i];
        if (k.off || !c.mesh.visible) continue;
        _v.set(k.x, -c.T.h / 2 + c.T.r + k.up, k.z).applyQuaternion(c.mesh.quaternion).add(c.mesh.position);
        qa.copy(c.mesh.quaternion);
        if (i < 2 && c.steer) qa.multiply(qb.setFromAxisAngle(UP, c.steer));
        if (k.bent) qa.multiply(qb.setFromAxisAngle(Zed, k.x > 0 ? k.bent : -k.bent));
        if (k.x < 0) qa.multiply(qb.setFromAxisAngle(UP, Math.PI));
        qa.multiply(qb.setFromAxisAngle(X, k.x < 0 ? c.spin : -c.spin));
        this.wheel(c.type, c.lod > 0, _v, qa);
      }
    }
    for (const d of this.debris.wheel.list) if (d?.body) this.wheel(d.of, false, _v.lerpVectors(d.p0, d.p1, alpha), qa.slerpQuaternions(d.q0, d.q1, alpha));
    for (const t in this.wheels) for (const m of this.wheels[t]) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
    this.pools.count = np; this.pools.instanceMatrix.needsUpdate = true; this.beams.count = nb; this.beams.instanceMatrix.needsUpdate = true;
    if (eye) for (const l of this.lodded) { const near = l.at.distanceTo(eye) < (l.r + 30) * this.reach; l.near.visible = near; l.far.visible = !near; }
    const dirty = new Set();
    for (const m of this.movers) {
      if (m.kind === 'car') continue;
      if (m.kind === 'chunk') {
        if (m.settled && m.body.isSleeping()) continue;
        m.settled = m.body.isSleeping();
        _v.lerpVectors(m.p0, m.p1, alpha); _q.slerpQuaternions(m.q0, m.q1, alpha);
        if (m.slots) { this.pose(m, _v, _q); continue; }
        const mesh = m.set.mesh;
        mesh.setMatrixAt(m.i, _m.compose(_v, _q, _s.setScalar(m.scale)));
        dirty.add(mesh);
      } else if (m.part !== 'wheel') {
        if (m.settled && m.body.isSleeping()) continue;
        m.settled = m.body.isSleeping();
        const mesh = this.debris[m.part].mesh;
        _v.lerpVectors(m.p0, m.p1, alpha); _q.slerpQuaternions(m.q0, m.q1, alpha);
        mesh.setMatrixAt(m.i, _m.compose(_v, _q, _s.set(...m.size)));
        dirty.add(mesh);
      }
    }
    dirty.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
  }

  /** Ray straight down; returns the ground height or null. Only static ground and bridge decks count. */
  groundAt(x, y, z, reach = 60) {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 }), reach, true, undefined, GROUND_RAY, undefined, undefined, this.solidGround);
    return hit ? y - hit.timeOfImpact : null;
  }
}

const ORIGIN = new THREE.Vector3();
const _up = V(), _f = V(), _side = V(), _h = V();
const _ray = (o, up) => new RAPIER.Ray({ x: o.x, y: o.y, z: o.z }, { x: -up.x, y: -up.y, z: -up.z });
const rnd = (s) => (Math.random() - 0.5) * 2 * s;
