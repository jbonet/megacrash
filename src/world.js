// Builds a playable map: country, roads, traffic lanes, buildings, street furniture, pickups.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { box, cyl, merge, paint, solid, decalMat, shared, flat, S, LAYER, rng, lerp, smooth, clamp, labelTexture } from './gfx.js';
import * as L from './looks.js';
import { Sim, glowMaterial } from './sim.js';
import { Road, ribbon, roadMat, roadU } from './roads.js';
import { groundMat, setLand, mountains, sea, Grass, fbm, ridged, noise } from './land.js';
import { kit, KIT, adopt, fracture, pieceSpeck } from './kit.js';

const FAR = 620; // roads run on into the haze, so no end is ever visible
const FLAT = 42; // the crash zone (z < FLAT) is level ground at y = 0
const deg = Math.PI / 180, sunAt = (x, z, el) => { const l = Math.hypot(x, z); return [(x / l) * Math.cos(el * deg), Math.sin(el * deg), (z / l) * Math.cos(el * deg)]; };

// Sun azimuths match the photographed skies. haze: metres until two thirds of the view is air. nature: [trees, bushes, rocks].
export const THEMES = {
  city:   { sky: 'city', leaf: [0.8, 0.72, 0.6, 0.25], fog: [0.36, .37, .4], haze: 1400, sun: [1, .74, .46], sunI: 9, env: 1, exposure: 1.02, sunDir: sunAt(.13, -1, 15), layer: 'grass', land: [.12, .13, .045], land2: [.16, .14, .06], soil: [.2, .16, .11], cliff: [.24, .2, .15], bounce: [.13, .11, .09], grass: { height: .3, tip: [.2, .22, .07], root: [.035, .045, .015], density: .8 }, trees: ['ash1', 'oak2', 'aspen2'], bushes: ['bush1', 'shrub1'], rocks: ['mossrock1'] },
  town:   { sky: 'bypass', roll: -.68, leaf: [0.88, 0.78, 0.55, 0.25], fog: [0.4, .43, .49], haze: 1700, sun: [1, .7, .42], sunI: 9.5, env: 1.05, exposure: .98, sunDir: sunAt(-.3, -1, 13), layer: 'grass', land: [.13, .14, .05], land2: [.21, .17, .07], soil: [.22, .17, .11], cliff: [.3, .27, .22], bounce: [.13, .12, .08], grass: { height: .62, tip: [.36, .32, .12], root: [.035, .05, .015], density: .95 }, trees: ['oak1', 'ash1', 'aspen1'], bushes: ['bush1', 'bush2', 'shrub1'], rocks: ['mossrock1', 'mossrock2'] },
  coast:  { sky: 'town', roll: .583, scan: [1.02, 1, .96], leaf: [0.85, 0.8, 0.5, 0.45], fog: [0.42, .42, .48], haze: 2100, sun: [1, .56, .26], sunI: 10, env: 1.15, exposure: 1, sunDir: sunAt(.3, -1, 11), layer: 'grass', land: [.2, .16, .07], land2: [.26, .2, .09], soil: [.26, .2, .13], cliff: [.3, .22, .15], bounce: [.16, .12, .08], grass: { height: .62, tip: [.5, .38, .16], root: [.09, .07, .03], density: 1 }, trees: ['pine1', 'pine2', 'oak2'], bushes: ['shrub1', 'shrub2', 'bush2', 'rooibos'], rocks: ['boulder2', 'boulder4', 'boulder1', 'mossrock2'] },
  canyon: { sky: 'canyon', scan: [1.75, 1.25, .95], leaf: [0.95, 0.8, 0.55, 0.5], fog: [0.52, .5, .5], haze: 2300, sun: [1, .85, .66], sunI: 10.5, env: .95, exposure: .82, sunDir: sunAt(-.62, -.8, 15), layer: 'sand', land: [.42, .25, .14], land2: [.5, .31, .18], soil: [.45, .29, .18], cliff: [.46, .22, .12], bounce: [.3, .19, .11], grass: { height: .45, tip: [.52, .42, .22], root: [.2, .14, .08], density: .16 }, trees: ['quiver'], bushes: ['shrub2', 'rooibos', 'shrub1'], rocks: ['boulder1', 'boulder2', 'boulder3', 'boulder4'] },
  port:   { sky: 'port', leaf: [0.8, 0.72, 0.55, 0.4], fog: [0.4, .42, .45], haze: 1200, sun: [1, .8, .58], sunI: 7, env: 1.05, exposure: 1.02, sunDir: sunAt(.3, -1, 17), layer: 'grass', land: [.16, .15, .08], land2: [.2, .18, .11], soil: [.2, .18, .15], cliff: [.25, .22, .19], bounce: [.15, .14, .13], wet: .55, grass: { height: .4, tip: [.34, .3, .14], root: [.07, .06, .03], density: .6 }, trees: ['aspen1', 'pine1'], bushes: ['shrub2', 'nettle', 'bush2'], rocks: ['mossrock1'] },
  bypass: { sky: 'canyon', roll: 1.02, leaf: [0.9, 0.78, 0.5, 0.3], fog: [0.42, .45, .5], haze: 1900, sun: [1, .78, .5], sunI: 10, env: 1, exposure: .98, sunDir: sunAt(.38, -1, 14), layer: 'grass', land: [.15, .14, .05], land2: [.23, .18, .075], soil: [.24, .18, .12], cliff: [.28, .23, .17], bounce: [.14, .13, .08], grass: { height: .72, tip: [.42, .34, .13], root: [.05, .055, .02], density: 1 }, trees: ['oak1', 'pine1', 'aspen1', 'ash1'], bushes: ['bush1', 'bush2', 'shrub1'], rocks: ['boulder2', 'mossrock2'] },
  night:  { sky: 'night', leaf: [0.8, 0.75, 0.6, 0.3], fog: [.035, .042, .06], haze: 700, sun: [.55, .68, 1], sunI: 1.5, env: .2, exposure: 1.4, sunDir: sunAt(-.4, -1, 34), layer: 'grass', land: [.1, .12, .05], land2: [.12, .12, .06], soil: [.18, .15, .11], cliff: [.2, .18, .16], bounce: [.2, .16, .1], night: true, wet: .62, grass: { height: .35, tip: [.18, .2, .08], root: [.03, .04, .02], density: .7 }, trees: ['ash1', 'oak2'], bushes: ['bush1'], rocks: ['mossrock1'] },
  snow:   { sky: 'town', leaf: [0.8, 0.8, 0.75, 0.5], fog: [.5, .52, .58], haze: 1200, sun: [1, .74, .55], sunI: 6, env: 1, exposure: .82, sunDir: sunAt(-.3, -1, 12), layer: 'snow', land: [.7, .73, .8], land2: [.8, .83, .88], soil: [.55, .55, .57], cliff: [.25, .23, .22], bounce: [.45, .45, .5], frost: 1, wet: .45, grass: { height: .4, tip: [.5, .45, .36], root: [.45, .45, .48], density: .12 }, trees: ['pine1', 'pine2', 'aspen2'], bushes: ['shrub2'], rocks: ['boulder2', 'mossrock1'] },
};
const PROPS = ['fern', 'hydrant', 'trash', 'bag', 'utility1', 'utility2', 'planter', 'lamppost', 'bench', 'pole', 'jersey', 'tyre', 'carton', 'crate2', 'tables'];
/** Every model a map uses. */
export const kitFor = (def) => { const t = THEMES[def.theme]; return [...new Set([...PROPS, ...t.trees, ...t.bushes, ...t.rocks, ...(def.kit || []), ...(def.back || []), ...(def.extra || [])])]; };

const KERB = S('concrete', [.36, .35, .33]);
const prop = (name, o) => { const [w, h, d] = KIT[name].size; return { key: `kit-${name}`, kit: name, half: [w / 2, h / 2, d / 2], m: .1, tough: .5, usd: 1500, ...o }; };
const LOOK = {}; const look = (name, o) => (LOOK[name] ||= prop(name, o));
const treeLook = (name) => look(name, { half: [.28, KIT[name].size[1] / 2, .28], m: 1.4, tough: 3.5, usd: 900 });
const PROP = { fern: { m: .01, tough: .05, usd: 20 }, hydrant: { m: .15, tough: .6 }, trash: { m: .06, tough: .3, usd: 400 }, bag: { m: .02, tough: .1, usd: 50 }, utility1: { m: .3, tough: 1.4, usd: 9000 }, utility2: { m: .4, tough: 1.8, usd: 12000 }, planter: { m: .3, tough: .8, usd: 700 }, lamppost: { half: [.12, 2.5, .12], m: .2, tough: .8, usd: 4000 }, bench: { m: .12, tough: .6, usd: 1200 }, pole: { half: [.12, 4.25, .12], m: .5, tough: 1.6, usd: 6000 }, jersey: { m: 1.4, tough: 1, usd: 900 }, tyre: { m: .02, tough: .1, usd: 60 }, carton: { m: .01, tough: .05, usd: 30 }, crate2: { m: .05, tough: .2, usd: 300 }, tables: { m: .04, tough: .2, usd: 600 } };

export class World {
  constructor(scene, fx, hooks, def, view, rush = false) {
    this.def = def; this.theme = THEMES[def.theme]; this.scene = scene; this.view = view; this.fx = fx;
    this.sim = new Sim(scene, fx, hooks); this.sim.night = !!this.theme.night; this.sim.rush = rush; // a run is on, rather than the menu
    this.group = this.sim.group; this.rand = rng(def.seed);
    Object.assign(this, { decals: [], scenery: [], pickups: [], crashPickups: [], roads: [], lots: [], pools: [], spread: new Map(), heads: [] });
    this.roadHalf = def.roadHalf || 8; this.startZ = def.length; this.end = def.end ?? -FAR; this.lit = shared.uNight;
    this.xKeys = def.curve || [[0, 0]]; this.yKeys = def.height || [[0, 0]];
    this.bend = Float32Array.from({ length: this.startZ + 1100 }, (_, i) => { const z = i - 640; return Math.hypot(1, (this.cx(z + 1) - this.cx(z - 1)) / 2); });
    this.pave = S('paving', def.theme === 'snow' ? [.45, .46, .48] : undefined, this.theme.wet ? { r: 1 - this.theme.wet * .5 } : {});
    this.atmosphere();
    const pts = []; for (let z = this.startZ + 340; z > this.end + 4; z -= 9) pts.push([this.cx(z), z, this.cy(z)]); pts.push([this.cx(this.end), this.end, this.cy(this.end)]);
    this.main = new Road(pts, { half: this.roadHalf, phase: 'z', urban: !!def.city, main: true, lanes: [2, 2] });
    def.roads?.(this); this.measure();
    def.build(this);
    this.country();
    if (def.tunnel) this.tunnel(def.tunnel);
    if (rush) this.approach();
    this.finish();
  }

  // Path of the approach road, as x(z) and y(z). Keys are eased, except heights marked 'drop'.
  cx(z) { return keyed(this.xKeys, z); }
  cy(z) { return z <= FLAT ? 0 : keyed(this.yKeys, z); }
  /** How much further along x it is to get one metre away from the road, where it runs at an angle. */
  slant(z) { return this.bend[clamp(Math.round(z) + 640, 0, this.bend.length - 1)]; }
  /** x of a point `o` metres to the right of the centre line. */
  off(z, o) { return this.cx(z) + o * this.slant(z); }

  // ------------------------------------------------------------- lie of the land
  /** Distance field to the edge of every road but the approach, on a coarse grid. */
  measure() {
    const D = (this.field = { x0: -650, z0: -650, s: 5, w: 261, h: Math.ceil((this.startZ + 1000) / 5) }); D.a = new Float32Array(D.w * D.h).fill(200); D.b = D.a.slice();
    for (const r of this.roads) { if (r.path) continue; for (let i = 0; i <= r.n; i += 2) { const p = r.p[i], F = r.deck && Math.hypot(p.x, p.z) < 230 ? D.b : D.a, ci = Math.round((p.x - D.x0) / 5), ck = Math.round((p.z - D.z0) / 5); for (let k = Math.max(0, ck - 14); k <= Math.min(D.h - 1, ck + 14); k++) for (let q = Math.max(0, ci - 14); q <= Math.min(D.w - 1, ci + 14); q++) { const d = Math.hypot(D.x0 + q * 5 - p.x, D.z0 + k * 5 - p.z) - r.half, o = k * D.w + q; if (d < F[o]) F[o] = d; } } }
  }
  away(x, z, F = this.field.a) { const D = this.field, u = clamp((x - D.x0) / 5, 0, D.w - 1.01), v = clamp((z - D.z0) / 5, 0, D.h - 1.01), i = Math.floor(u), k = Math.floor(v), a = u - i, b = v - k, o = k * D.w + i; return lerp(lerp(F[o], F[o + 1], a), lerp(F[o + D.w], F[o + D.w + 1], a), b); }
  /** Distance from the edge of a bridge overhead. */
  under(x, z) { return this.away(x, z, this.field.b); }
  /** Distance from the edge of the approach road. */
  beside(x, z) { return z > this.end ? Math.abs(x - this.cx(z)) / this.slant(z) - this.roadHalf : Math.hypot(x - this.cx(this.end), z - this.end) - this.roadHalf; }

  ground(x, z) {
    const h = this.land(x, z), T = this.def.tunnel; if (!T || z > T - 19) return h;
    return Math.max(h, (24 + (fbm(x * 0.03, z * 0.03, 4) - 0.4) * 22) * smooth((T - 19 - z) / 12) * smooth((130 - Math.abs(x)) / 90)); // the hill a tunnel runs into
  }
  land(x, z) {
    const def = this.def, y = this.cy(z), wide = clamp((Math.max(Math.abs(x), -z) - 200) * 0.12, 0, 36), d = this.beside(x, z) - 3 - wide; // the ground mesh is coarse far out, so roads need more room there
    if (d <= 0) return y;
    const raw = RELIEF[def.relief || 'hills'](x, z, y, def, x - this.cx(z)), wild = z > FLAT ? smooth((z - FLAT) / 45) : 1;
    let h = lerp(y, raw, smooth(d / (def.bank || 24)) * wild);
    if (z < FLAT + 40) { const r = Math.hypot(x, (z + 12) * 1.05), pad = smooth((r - (def.pad ?? 72)) / (def.fall ?? 55)); h = lerp(h, h * pad, smooth((FLAT + 40 - z) / 40)); }
    const o = this.away(x, z) - wide; if (o < 48) h *= smooth((o - 5) / 40);
    const u = this.under(x, z); if (u < 38 && h > 2.5) h = lerp(2.5, h, smooth((u - 4) / 34)); // hills keep clear of bridges
    return h;
  }

  atmosphere() {
    const t = this.theme, sky = this.view.lit[t.sky], V = (a) => new THREE.Vector3(...a);
    this.scene.fog = new THREE.Fog(new THREE.Color(...t.fog), 0, t.haze * (this.def.haze || 1));
    this.scene.environment = sky.env; this.scene.environmentRotation.y = -(t.roll || 0); shared.uScan.value.set(...(t.scan || [1.15, 1.1, 1])); this.scene.environmentIntensity = t.env * (t.night ? 1 : 1.5);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(4600, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { map: { value: sky.map }, fog: { value: this.scene.fog.color }, gain: { value: t.env }, roll: { value: (t.roll || 0) / 6.2831853 }, sun: shared.uSun, sunCol: shared.uSunCol, night: { value: t.night ? 1 : 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 d; uniform sampler2D map; uniform vec3 fog, sun, sunCol; uniform float gain, night, roll;
        void main(){ vec3 n = normalize(d); vec2 uv = vec2(atan(n.z, n.x) / 6.2831853 + .5 - roll, 1. - (.5 - asin(n.y) / 3.14159265) / .52);
          vec3 c = texture2D(map, uv).rgb; c = c * c * 8. * gain; float s = max(dot(n, sun), 0.);
          c += sunCol * (pow(s, 1400.) * 1.6 + pow(s, 90.) * .05 + pow(s, 9.) * .012) * (1. - night * .7);
          vec3 h = fog + sunCol * (pow(s, 6.) * .055 + pow(s, 40.) * .07); gl_FragColor = vec4(mix(h, c, smoothstep(-.01, .11, n.y)), 1.); }`,
    }));
    mesh.userData.own = true; mesh.renderOrder = -1; mesh.frustumCulled = false; this.group.add(mesh); this.sky = mesh;
    this.sun = new THREE.DirectionalLight(new THREE.Color(...t.sun), t.sunI); this.sun.castShadow = true; this.sun.shadow.mapSize.setScalar(this.view.T.shadow);
    const c = this.sun.shadow.camera; c.left = c.bottom = -68; c.right = c.top = 68; c.near = 1; c.far = 520;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.07; this.sun.shadow.radius = 2.2;
    this.group.add(this.sun, this.sun.target);
    shared.uSun.value.copy(V(t.sunDir).normalize()); shared.uSunCol.value.setRGB(...t.sun).multiplyScalar(t.sunI); shared.uNight.value = t.night ? 1 : 0; shared.uFrost.value.set(t.frost || 0, 0, 0);
    shared.uLeaf.value.set(...t.leaf); roadU.uWet.value = t.wet || 0; roadU.uDust.value.setRGB(...t.soil); roadU.uSnow.value = t.frost || 0;
    setLand({ land: t.land, land2: t.land2, soil: t.soil, cliff: t.cliff, layer: LAYER[t.layer], rock: this.def.relief === 'mesa' ? 0 : 0.14, scrub: t.scrub ?? 0.8, cap: t.frost ? -50 : this.def.cap ?? 230, capSoft: 60, wet: t.wet || 0 });
    this.fx.ambient.value.setRGB(...t.fog).multiplyScalar(t.night ? 1.6 : 1.1);
    Object.assign(this.view.look, { exposure: t.exposure, night: t.night ? 1 : 0 });
  }

  country() {
    const def = this.def, t = this.theme, ax = (a, steps) => { const o = [a]; for (const [to, s] of steps) while (o[o.length - 1] < to - 1e-3) o.push(Math.min(to, o[o.length - 1] + s)); return o; };
    const half = ax(0, [[36, 2.4], [80, 3.2], [170, 5.5], [330, 11], [660, 30]]), xs = [...half.slice(1).reverse().map((v) => -v), ...half], zs = ax(-660, [[-300, 30], [-110, 9], [this.startZ + 70, 3], [this.startZ + 400, 14]]);
    const pos = [], mix = [], idx = [], n = xs.length, city = !!def.city;
    for (const z of zs) for (const x of xs) {
      const X = x + this.cx(z) * (Math.abs(x) < 330 ? 1 : 0.5), y = this.ground(X, z), d = Math.min(this.beside(X, z), this.away(X, z));
      pos.push(X, y, z); mix.push(1 - smooth((d - 0.6) / 3.2), city || (def.paved?.(X, z) && d < 46) ? 1 : 0, def.lamp === 'classic' ? 1 : 0, 0);
    }
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < n - 1; i++) { const k = j * n + i; idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aGround', new THREE.Float32BufferAttribute(mix, 4)); g.setIndex(idx); g.computeVertexNormals();
    const low = pos.slice(); for (let i = 0; i < low.length; i += 3) if (Math.min(this.beside(low[i], low[i + 2]), this.away(low[i], low[i + 2])) < -0.8) low[i + 1] -= 0.22; // the drawn ground dips under the tarmac
    g.setAttribute('position', new THREE.Float32BufferAttribute(low, 3)); const mesh = new THREE.Mesh(g, groundMat); mesh.receiveShadow = true; mesh.castShadow = true; mesh.userData.own = true; this.group.add(mesh);
    this.sim.addStatic(RAPIER.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)));
    if (def.peaks !== 0) this.group.add(mountains(def.seed, def.peaks ?? 170, def.horizon));
    if (def.sea !== undefined) this.group.add(sea(def.sea));
    // height and grass density for the blades
    const W = 256, H = 512, x0 = -215, z0 = -215, w = 430, h = this.startZ + 330, a = new Float32Array(W * H * 4), G = t.grass;
    for (let k = 0; k < H; k++) for (let i = 0; i < W; i++) {
      const x = x0 + ((i + 0.5) / W) * w, z = z0 + ((k + 0.5) / H) * h, y = this.ground(x, z), d = Math.min(this.beside(x, z), this.away(x, z)), o = (k * W + i) * 4, steep = Math.abs(this.ground(x + 1.5, z) - y);
      let g = smooth((d - 0.5) / 1.6) * G.density * (0.45 + 0.75 * smooth((noise(x * 0.09, z * 0.09) - 0.25) * 2.4)) * (1 - smooth((steep - 0.7) / 0.7)); if (def.sea !== undefined && y < def.sea + 1.4) g = 0;
      a[o] = y; a[o + 1] = g; a[o + 3] = 1;
    }
    for (const q of this.lots) { const [cx, cz, hw, hd, c, s] = q, R = Math.hypot(hw, hd) + 3; for (let k = Math.floor(((cz - R - z0) / h) * H); k <= ((cz + R - z0) / h) * H; k++) for (let i = Math.floor(((cx - R - x0) / w) * W); i <= ((cx + R - x0) / w) * W; i++) { if (i < 0 || k < 0 || i >= W || k >= H) continue; const dx = x0 + ((i + 0.5) / W) * w - cx, dz = z0 + ((k + 0.5) / H) * h - cz; if (Math.abs(dx * c - dz * s) < hw + 1 && Math.abs(dx * s + dz * c) < hd + 1) a[(k * W + i) * 4 + 1] = 0; } }
    if (city || def.paved) for (let k = 0; k < H; k++) for (let i = 0; i < W; i++) { const x = x0 + ((i + 0.5) / W) * w, z = z0 + ((k + 0.5) / H) * h; if (city ? true : def.paved(x, z)) a[(k * W + i) * 4 + 1] = 0; }
    const tex = new THREE.DataTexture(a, W, H, THREE.RGBAFormat, THREE.FloatType); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true; this.fieldTex = tex;
    const f = { tex, x0, z0, w, d: h }, k = this.view.T.grass ?? 1;
    this.grass = k && !city ? [new Grass(f, { count: Math.round(70000 * k), radius: 30, height: G.height, tip: G.tip, root: G.root, blades: 6 }), new Grass(f, { count: Math.round(60000 * k), radius: 105, height: G.height * 1.05, tip: G.tip, root: G.root, blades: 4, wide: 3.2 })] : [];
    for (const q of this.grass) this.group.add(q.mesh);
  }

  /** Puts the traffic back to where it stands as a run starts. */
  refill() { this.sim.clearTraffic(); this.fill?.(); this.sim.prewarm(); }

  // ------------------------------------------------------------- roads and traffic
  road(pts, o = {}) { const r = new Road(pts, { urban: !!this.def.city, ...o }); this.roads.push(r); return r; }
  /** Lane that follows any road. dir 1 runs with its points, -1 against; off counts from the centre line to the driver's right. */
  lane(road, off, dir, o = {}) {
    const w = this, p = new THREE.Vector3(), junction = o.stop ?? this.firstCross(road, off, dir);
    const { speed = road.speed, gap = road.gap, types = ['sedan', 'hatch'], signals = false, train = null, deck = null, lift = 0.09, from = 0, to = road.len, once = false, loose = false } = o, len = to - from;
    const lane = { road, length: len, speed, gap, types, deck, train, once, loose, phase: signals ? road.phase : null, stop: junction - from, next: 0,
      at(s, q, tan) { const u = dir > 0 ? from + s : to - s; road.at(u, off * dir, q, tan); if (dir < 0) tan?.negate(); if (road.main || (road.path && q.z > FLAT && w.beside(q.x, q.z) < 0)) q.y = w.cy(q.z); q.y += lift; } };
    if (!once) { let b = 40; const t = new THREE.Vector3(); for (let s = 0; s < len; s += 2) { lane.at(s, p, t); const d = Math.abs(p.x - this.cx(p.z)); if (Math.abs(p.z) < 60 && d < b) { b = d; lane.meet = s; lane.cross = { x: this.cx(p.z) - p.x, z: p.z, t: t.x }; } } } // where it crosses your path
    this.sim.lanes.push(lane); return lane;
  }
  /**
   * Traffic on the road in, laid out once as a run starts: cars ahead of you, cars coming at you and a queue at the junction.
   * All of it light enough to be shunted aside, so it costs speed and not the run.
   */
  approach() {
    const { main, def, startZ, sim } = this, w = this.roadHalf / 2, at = (z) => { const i = main.p.findIndex((p) => p.z <= z); return (i < 0 ? main.n : i) * main.ds; };
    const types = ['sedan', 'hatch', 'estate', 'suv', 'pickup', 'sports', 'van', ...(def.city ? ['taxi', 'taxi', 'police'] : [])], o = { types, speed: 13, once: true };
    const edge = Math.max(def.lip ?? 0, this.ramped ?? 0), line = this.firstCross(main, w, 1), stop = edge ? at(edge + 14) : line < 1e9 ? line : at(24); // a jump or a ramp is kept clear for you
    const loose = !!edge || def.end !== undefined, to = def.lip ? at(def.lip - 1) : edge ? at(edge) : loose ? main.len : at(-240);
    const lanes = [0, 1].map((i) => ({
      out: this.lane(main, (i + 0.5) * w, 1, { ...o, gap: 30, to, stop, signals: true, loose }),
      back: this.lane(main, (i + 0.5) * w, -1, { ...o, gap: 130, from: at(startZ + 220), to: stop - 8 }),
    }));
    // Mostly open road, to build up speed on: a car or two each way, then a short queue at the junction.
    this.fill = () => lanes.forEach(({ out, back }, i) => {
      const hi = i && !edge ? stop - 16 : stop - 105, tail = i && !edge ? hi - 40 : hi, first = at(startZ - 95 - i * 70);
      out.gap = 30; sim.lay(out, hi, tail); out.gap = 130; sim.lay(out, Math.min(tail - 60, (tail + first) / 2 + 30), first);
      if (!i && (!out.last || out.last.s - first > 45)) sim.spawnOn(out, first); // one well ahead as you set off
      sim.lay(back, back.length + at(startZ + 220) - at(startZ - 120 - i * 65), 0);
    });
    this.fill();
  }
  /** Where a road crosses a railway on the level, its lanes get gates. */
  gates() {
    const p = new THREE.Vector3(), rails = this.roads.filter((r) => r.rail && !r.deck);
    for (const r of rails) { const rail = this.sim.lanes.find((l) => l.road === r); for (const l of this.sim.lanes) { if (l === rail || l.deck || l.road.main) continue; let b = 3, g = null; for (let s = 0; s < l.length; s += 1) { l.at(s, p); if (Math.hypot(p.x, p.z) > 320) continue; const d = r.dist(p.x, p.z); if (d < b) { b = d; g = { s: s - 6, rail, at: r.near * r.ds }; } } if (g) l.gates = [g]; } }
  }
  /** Where a lane first meets another road: that is where it waits at a red light. */
  firstCross(road, off, dir) {
    const p = new THREE.Vector3(), t = new THREE.Vector3(); for (let s = 0; s < road.len; s += 3) { road.at(dir > 0 ? s : road.len - s, off * dir, p, t); if (Math.hypot(p.x, p.z) < 75) for (const r of [this.main, ...this.roads]) if (r !== road && !r.deck && !r.path && r.dist(p.x, p.z) < r.half + 5 && Math.abs(r.t[r.near].dot(t)) < 0.85) return s; } return 1e9; // a road it runs along does not count
  }
  /** Both carriageways of a road, busy. */
  flow(road, o = {}) { const n = road.lanes[0], w = (road.half * 2) / (road.lanes[0] + road.lanes[1]); for (let i = 0; i < n; i++) this.lane(road, (i + 0.5) * w, 1, o); for (let i = 0; i < road.lanes[1]; i++) this.lane(road, (i + 0.5) * w, -1, o); }

  quad(x, y, z, w, d, color, yaw = 0) { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); if (yaw) g.rotateY(yaw); g.translate(x, y, z); this.decals.push(paint(g, color)); }

  layRoads() {
    const all = [this.main, ...this.roads.filter((r) => !r.path)], { lip, resume = 40 } = this.def;
    all.forEach((r, i) => {
      if (r.rail) { this.track(r); return; }
      const others = all.filter((q) => q !== r && !q.deck && !q.rail), near = (x, z) => Math.hypot(x, z) < 130 || r.main;
      const mark = r.deck ? () => 1 : (x, z) => { if (!near(x, z)) return 1; let m = 1; for (const q of others) { const d = q.dist(x, z) - q.half; if (d < 3) m = Math.min(m, smooth(d / 3)); } return m; };
      const keep = r.main && lip ? (p) => p.z > lip - 1 || p.z < resume : undefined;
      const mesh = new THREE.Mesh(ribbon(r, { mark, keep, y: r.main ? (x, z) => this.cy(z) : null, lift: 0.05 + i * 0.014 + (r.deck ? 0.02 : 0) }), roadMat); mesh.receiveShadow = true; mesh.userData.own = true; this.group.add(mesh);
      if ((r.urban || this.def.paved) && !r.deck) this.kerbs(r, others);
    });
  }
  /** Kerb and pavement along both sides, left out where other roads join. */
  kerbs(r, others, w = 3.6) {
    const p = new THREE.Vector3(), out = [], kerb = [], h = 0.13, bare = (x, z) => others.some((q) => q.dist(x, z) < q.half + 1.2) || Math.abs(x) > 330 || z < -330 || (this.def.paved && !this.def.paved(x, z));
    for (const s of [-1, 1]) for (let i = 0; i < r.n; i++) {
      const at = (k, o) => { r.at(k * r.ds, s * o, p); return [p.x, p.y, p.z]; }, a = at(i, r.half + 0.3), b = at(i + 1, r.half + 0.3); if (bare(a[0], a[2]) || bare(b[0], b[2])) continue;
      const c = at(i, r.half + w), d = at(i + 1, r.half + w), up = (v, k) => [v[0], v[1] + k, v[2]], q = (A, B, C, D, l) => (s > 0 ? l.push(...A, ...C, ...B, ...B, ...C, ...D) : l.push(...A, ...B, ...C, ...B, ...D, ...C));
      const ai = at(i, r.half + 0.12), bi = at(i + 1, r.half + 0.12);
      q(up(bi, 0.02), up(ai, 0.02), up(b, h), up(a, h), kerb); q(up(b, h), up(a, h), up(d, h), up(c, h), out);
    }
    for (const [l, m] of [[out, this.pave], [kerb, KERB]]) if (l.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); g.computeVertexNormals(); this.decals.push(paint(g, m)); }
  }
  /** Railway at ground level: ballast, sleepers, rails. */
  track(r) {
    const g = new THREE.Vector3(), t = new THREE.Vector3(), pos = [], p = new THREE.Vector3(), y = r.deck ? 0 : 0.06;
    for (let i = 0; i < r.n; i++) { const q = [[i, -2], [i, 2], [i + 1, -2], [i + 1, 2]].map(([k, o]) => { r.at(k * r.ds, o, p); return [p.x, p.y + y + 0.03, p.z]; }); pos.push(...q[0], ...q[1], ...q[2], ...q[1], ...q[3], ...q[2]); }
    const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.computeVertexNormals(); this.decals.push(paint(b, S('rubble', [.2, .18, .16])));
    for (let s = 0; s < r.len; s += 0.72) { r.at(s, 0, g, t); if (Math.hypot(g.x, g.z) > 190) continue; this.scenery.push(box(2.5, 0.1, 0.24, S('concrete', [.36, .34, .31]), g.x, g.y + y + 0.05, g.z, { ry: Math.atan2(t.x, t.z) })); }
    for (let i = 0; i < r.n; i += 1) for (const o of [-0.74, 0.74]) { r.at((i + 0.5) * r.ds, o, g, t); this.scenery.push(box(0.07, 0.14, r.ds + 0.03, flat([.34, .28, .24], .3, .9), g.x, g.y + y + 0.16, g.z, { ry: Math.atan2(t.x, t.z) })); }
  }

  // ------------------------------------------------------------- buildings
  chunk(look, x, y, z, o) { return this.sim.addChunk(look, x, y, z, o); }
  /** True when a footprint is clear of roads and of everything built so far. */
  free(x, z, hw, hd, yaw, gap = 0.6, kerb = 2) {
    const c = Math.cos(yaw), s = Math.sin(yaw), R = Math.hypot(hw, hd), pt = (a, b) => [x + a * c + b * s, z - a * s + b * c];
    for (const [px, pz, pw, pd, pc, ps] of this.lots) {
      if (Math.hypot(px - x, pz - z) > R + Math.hypot(pw, pd) + gap) continue; let apart = false; // separating axes
      for (const [ax, az] of [[c, -s], [s, c], [pc, -ps], [ps, pc]]) { const d = Math.abs((px - x) * ax + (pz - z) * az), ra = hw * Math.abs(c * ax - s * az) + hd * Math.abs(s * ax + c * az), rb = pw * Math.abs(pc * ax - ps * az) + pd * Math.abs(ps * ax + pc * az); if (d > ra + rb + gap) { apart = true; break; } }
      if (!apart) return false;
    }
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) { const [a, b] = pt((i / 2) * hw, (k / 2) * hd); if (this.beside(a, b) < kerb || this.away(a, b) < kerb || this.under(a, b) < 2.6) return false; if (b > this.end) for (let q = -6; q <= 6; q += 6) if (this.beside(a, b + q) < kerb - 1) return false; }
    return true;
  }
  claim(x, z, hw, hd, yaw) { this.lots.push([x, z, hw, hd, Math.cos(yaw), Math.sin(yaw)]); }

  /** Places a building with its front towards `yaw`. Near the crash it can be smashed; further off it is only scenery. */
  building(name, x, z, yaw = 0, { solid: hard, force = true, y } = {}) {
    const [w, , d] = KIT[name].size; if (!force && !this.free(x, z, w / 2, d / 2, yaw)) return null; this.claim(x, z, w / 2, d / 2, yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw), low = y ?? Math.min(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => this.ground(x + (a * w * c) / 2 + (b * d * s) / 2, z - (a * w * s) / 2 + (b * d * c) / 2))) - 0.05;
    if (this.def.sea !== undefined && low < this.def.sea) { this.lots.pop(); return null; }
    if (hard ?? Math.hypot(x, z) > 175) { this.put(name, x, low, z, yaw); if (Math.hypot(x, z) < 330) this.sim.addStatic(RAPIER.ColliderDesc.cuboid(w / 2, KIT[name].size[1] / 2, d / 2).setTranslation(x, low + KIT[name].size[1] / 2, z).setRotation(new THREE.Quaternion().setFromAxisAngle(UP, yaw)), { wall: true }); return true; }
    return this.sim.addBuilding(name, x, low, z, yaw, { aim: () => this.roadward(x, z) });
  }
  /** Unit vector from a building towards the road it stands closest to, leaning a little to the middle of the junction. */
  roadward(x, z) {
    let b = null, bd = 1e9; for (const r of [this.main, ...this.roads]) { if (r.deck || r.path) continue; const d = r.dist(x, z) - r.half; if (d < bd) { bd = d; b = r.p[r.near]; } }
    const v = new THREE.Vector3(b.x - x, 0, b.z - z).normalize(); return Math.hypot(x, z) < 90 ? v.addScaledVector(new THREE.Vector3(-x, 0, -z).normalize(), 0.45).normalize() : v;
  }
  /** Fills both sides of a road with house fronts. */
  street(road, names, { from = 0, to = road.len, sides = [-1, 1], back = 3.9, gap = [0.1, 0.5], miss = 0.05 } = {}) {
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    for (const s of sides) for (let u = from, last = ''; u < to;) {
      let done = false; if (this.rand() < miss) { u += this.rand.range(6, 14); continue; }
      const order = names.map((n) => [this.rand(), n]).sort((a, b) => a[0] - b[0]).map((a) => a[1]).filter((n) => n !== last || names.length < 3);
      for (const n of order.slice(0, 6)) {
        const [w, , d] = KIT[n].size; if (u + w > to + 6) continue;
        road.at(u + w / 2, s * (road.half + back + d / 2), p, t); const l = Math.hypot(t.x, t.z), fx = (t.z / l) * s, fz = (-t.x / l) * s, yaw = Math.atan2(fx, fz);
        if (this.building(n, p.x, p.z, yaw, { force: false })) { u += w + this.rand.range(...gap); last = n; done = true; break; }
      }
      if (!done) u += 3;
    }
  }
  /** Blocks behind the street fronts, and the city beyond. */
  backdrop(names, n, r0, r1, front = false) { for (let i = 0; i < n * 4 && n > 0; i++) { const a = this.rand() * 6.283, r = this.rand.range(r0, r1), x = Math.cos(a) * r, z = Math.sin(a) * r * (front ? 1 : 1.15) + (this.def.mid ?? 0); if (z > this.startZ + 200) continue; if (this.building(this.rand.pick(names), x, z, Math.round(this.rand() * 4) * 1.5708 + this.rand.range(-0.1, 0.1), { force: false, solid: Math.hypot(x, z) > 95 })) n--; } }

  /** Viaduct along an elevated road: the part near the junction can be brought down. */
  viaduct(road, { w = road.half * 2 + 1.2, reach = 62, rail = false, span = 21, label = 'BRIDGE COLLAPSE!' } = {}) {
    const near = [], far = [], p = new THREE.Vector3(), t = new THREE.Vector3(), conc = S('concrete', [.44, .42, .39]), dark = S('concrete', [.36, .34, .32]), steel = S('metal', [.1, .13, .14]); let last = -99;
    for (let s = 0; s < road.len; s += 5) {
      const l = Math.min(5, road.len - s); road.at(s + l / 2, 0, p, t); const yaw = Math.atan2(t.x, t.z), d = Math.hypot(p.x, p.z), list = d < reach ? near : far, y = p.y, put = (g) => { g.rotateY(yaw); g.translate(p.x, 0, p.z); list.push(g); };
      if (d > 640) continue;
      put(box(w, 0.36, l + 0.12, conc, 0, y - 0.2, 0)); for (const o of [-0.34, 0, 0.34]) put(box(rail ? 0.4 : 1, rail ? 1.1 : 0.9, l + 0.12, rail ? steel : dark, o * w, y - 0.8, 0)); for (const o of [-1, 1]) { put(box(0.32, 0.95, l + 0.12, conc, o * (w / 2 - 0.16), y + 0.42, 0)); if (!rail) put(box(0.08, 0.08, l + 0.12, flat([.36, .38, .4], .5, .8), o * (w / 2 - 0.16), y + 1.25, 0)); }
      if (s - last >= span && this.main.dist(p.x, p.z) > this.main.half + 2.6 && this.away(p.x, p.z) > 2.6) { last = s; for (const o of w > 8 ? [-0.27, 0.27] : [0]) put(cyl(0.8, 0.9, y - 1.6, conc, o * w, (y - 1.6) / 2, 0, 'y', 14)); put(box(w * 0.82, 1, 1.9, conc, 0, y - 1.7, 0)); if (list === far) this.sim.addStatic(RAPIER.ColliderDesc.cuboid(1, y / 2, 1).setTranslation(p.x, y / 2, p.z), { wall: true }); }
    }
    for (const g of far) this.scenery.push(g);
    const model = adopt(`viaduct${this.def.id}${this.def.seed}`, merge(near), 'concrete'); this.models = [...(this.models || []), model]; const site = this.sim.addModel(model, 0, 0, 0, 0, { aim: () => new THREE.Vector3() });
    Object.assign(site, { span: 13, holes: [], ground: true, label, bonus: 750000, usd: 2.4e6 }); this.claimRoad = road; return site;
  }

  // ------------------------------------------------------------- street furniture and plants
  prop(name, x, z, yaw = 0, y = this.ground(x, z)) { const l = look(name, PROP[name]); return this.chunk(l, x, y + KIT[name].size[1] / 2 + 0.01, z, { yaw }); }
  props(l, list, o = {}) { for (const [x, z] of list) if (Math.min(this.away(x, z), this.beside(x, z)) > 1.2) this.chunk(l, x, this.ground(x, z) + l.half[1] + 0.02, z, o); }
  /** Pavement clutter: lamps, bins, benches, planters, and cars parked at the kerb. Whatever stands on the pavement keeps clear of the cars, or it would push them into the road. */
  furnish(road, { from = 0, to = road.len, lamps = 24, cars = 0.4, busy = 0.5, sides = [-1, 1], types = ['sedan', 'hatch', 'estate', 'suv', 'van', 'pickup'] } = {}) {
    const p = new THREE.Vector3(), t = new THREE.Vector3(), r = this.rand, ok = (o) => { const d = this.away(p.x, p.z), m = this.beside(p.x, p.z), other = this.roads.some((q) => q !== road && !q.deck && !q.path && q.dist(p.x, p.z) < q.half + o) || (road !== this.main && m < o); return !other && (road === this.main || d < 99); };
    for (const s of sides) {
      for (let u = from + lamps / 2; u < to; u += lamps) { road.at(u, s * (road.half + (cars ? 2.9 : 0.9)), p, t); if (Math.hypot(p.x, p.z) > 330 || !ok(2)) continue; const yaw = Math.atan2(-t.x * s, -t.z * s) + Math.PI / 2; this.lampAt(p.x, p.z, yaw, p.y); }
      for (let u = from + 4; u < to; u += r.range(3, 14) / busy) { road.at(u, s * (road.half + r.range(cars ? 2.75 : 1.3, 3.2)), p, t); if (Math.hypot(p.x, p.z) > 200 || !ok(1.6) || !this.free(p.x, p.z, 0.5, 0.5, 0, 0.1, 0.4)) continue; const n = r.pick(['trash', 'bench', 'utility1', 'planter', 'hydrant', 'bag', 'bag', 'utility2', 'carton', 'planter', 'tables', 'crate2']), yaw = Math.atan2(t.z * s, -t.x * s); this.prop(n, p.x, p.z, yaw, p.y + 0.12); if (n === 'bag' || n === 'carton') for (let k = 0; k < 2; k++) this.prop(r.pick(['bag', 'carton']), p.x + r.range(-0.8, 0.8), p.z + r.range(-0.8, 0.8), r() * 6, p.y + 0.12); }
      for (let u = from + 8; u < to; u += 6.6) { if (r() > cars || this.parked > 26 || road.t[Math.max(0, Math.round((u - 9) / road.ds))].dot(road.t[Math.min(road.n, Math.round((u + 9) / road.ds))]) < 0.95) continue; road.at(u, s * (road.half + 1.2), p, t); if (Math.hypot(p.x, p.z) > 135 || !ok(7) || road.dist(p.x, p.z) < road.half + 1.1 || [-3, 3].some((o) => road.dist(p.x + t.x * o, p.z + t.z * o) < road.half + 0.95)) continue; this.parked = (this.parked || 0) + 1; this.sim.park(r.pick(types), p, s > 0 ? Math.atan2(-t.x, -t.z) : Math.atan2(t.x, t.z)); }
    }
  }
  lampAt(x, z, yaw, y = this.ground(x, z)) { const old = this.def.lamp === 'classic'; if (old) this.prop('lamppost', x, z, yaw, y + 0.1); else this.chunk(L.lamp(!!this.theme.night), x, y + 3.6, z, { yaw }); if (this.theme.night) { const c = Math.cos(yaw), s = Math.sin(yaw), d = old ? 0 : 1.8; this.pools.push([x + c * d, y + 0.16, z - s * d, old ? 8 : 13]); this.heads.push([x + c * d, y + (old ? 4.6 : 7), z - s * d]); } }
  /** Poles with sagging wires along the approach. */
  wires(zA, zB, side = 1, off = 4.4, step = 34) {
    const at = [], k = this.roadHalf + off; for (let z = zA; z > zB; z -= step) { const x = this.off(z, side * k), y = this.ground(x, z); this.prop('pole', x, z, Math.atan2(this.cx(z - 2) - this.cx(z + 2), 4) * -1); at.push([x, y, z]); }
    const v = []; for (let i = 0; i < at.length - 1; i++) for (const [o, h] of [[-0.55, 8.35], [0, 8.35], [0.55, 8.35], [-0.32, 7], [0.32, 7]]) { const [a, b] = [at[i], at[i + 1]]; let q = null; for (let n = 0; n <= 14; n++) { const u = n / 14, w = [lerp(a[0], b[0], u) + o, lerp(a[1], b[1], u) + h - 1.1 * 4 * u * (1 - u), lerp(a[2], b[2], u)]; if (q) v.push(...q, ...w); q = w; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); const m = new THREE.LineSegments(g, (this.wireMat = new THREE.LineBasicMaterial({ color: 0x0a0a0b, transparent: true, opacity: 0.75 }))); m.userData.own = true; this.group.add(m); this.wire = m;
  }
  chevrons() { for (let z = this.startZ - 20; z > 70; z -= 9) { const b = this.cx(z - 14) - 2 * this.cx(z) + this.cx(z + 14); if (Math.abs(b) < 1.1) continue; const s = Math.sign(b) * -1 || 1, x = this.off(z, s * (this.roadHalf + 1.9)); this.chunk(L.chevron(s > 0 ? -1 : 1), x, this.ground(x, z) + 0.95, z, { yaw: s * -0.35 }); } }
  cones(list) { for (const [x, z] of list) this.chunk(L.cone, x, this.ground(x, z) + 0.39, z); }

  tree(x, z, name = this.rand.pick(this.theme.trees), clear = 1.6) {
    if (Math.min(this.beside(x, z), this.away(x, z)) < clear || !this.free(x, z, 0.8, 0.8, 0, 0.8, 0.4)) return; const y = this.ground(x, z); if (this.def.sea !== undefined && y < this.def.sea + 1.5) return;
    if (Math.abs(this.ground(x + 1.5, z) - y) + Math.abs(this.ground(x, z + 1.5) - y) > 1.7) return; const k = this.rand.range(0.75, 1.2), yaw = this.rand() * 6.28;
    if (Math.hypot(x, z) < 120 || this.beside(x, z) < 9) { const l = treeLook(name); this.chunk(l, x, y + l.half[1] * k - 0.1, z, { yaw, scale: k }); } else this.put(name, x, y - 0.1, z, yaw, k);
  }
  /** Woods and scrub over the whole countryside. */
  grow({ trees = 260, bushes = 420, rocks = 90, near = 3.5 } = {}) {
    const r = this.rand, spot = (spread) => { const z = r.range(-330, this.startZ + 230); return [this.off(z, (r() < 0.5 ? -1 : 1) * (this.roadHalf + near + r() ** 1.9 * spread)), z]; };
    for (let i = 0; i < trees; i++) { const [x, z] = spot(i % 3 ? 190 : 420); if (noise(x * 0.021 + 3, z * 0.021) > 0.42 || i % 5 === 0) this.tree(x, z); }
    for (let i = 0; i < bushes; i++) { const [x, z] = spot(120), y = this.ground(x, z); if (this.def.sea !== undefined && y < this.def.sea + 1) continue; if (this.def.paved?.(x, z) || Math.min(this.beside(x, z), this.away(x, z)) < 1.8 || !this.free(x, z, 1, 1, 0, 0.3, 0.4)) continue; this.put(r.pick(this.theme.bushes), x, y - 0.06, z, r() * 6.28, r.range(0.6, 1.25)); }
    for (let i = 0; i < rocks; i++) { const [x, z] = spot(150), y = this.ground(x, z); if (this.def.paved?.(x, z) || Math.min(this.beside(x, z), this.away(x, z)) < 2.6 || !this.free(x, z, 1.4, 1.4, 0, 0.3, 0.6)) continue; if (Math.abs(this.ground(x + 1.5, z) - y) > 1.1) continue; const k = r.range(0.5, 1.5) * (r() < 0.12 ? 2.4 : 1); this.put(r.pick(this.theme.rocks), x, y - 0.18 * k, z, r() * 6.28, k); if (k > 1.3 && Math.min(this.beside(x, z), 99) < 30) this.sim.addStatic(RAPIER.ColliderDesc.ball(0.7 * k).setTranslation(x, y, z), { wall: true }); }
  }
  /** Scanned rock standing out of every steep slope in sight of the road. */
  crags(n = 260, names = ['cliff1', 'cliff2']) {
    const r = this.rand; for (let i = 0; i < n; i++) {
      const z = r.range(-190, this.startZ + 60), x = this.off(z, r.pick([-1, 1]) * (this.roadHalf + 7 + r() ** 1.5 * 120)), y = this.ground(x, z), gx = (this.ground(x + 2, z) - this.ground(x - 2, z)) / 4, gz = (this.ground(x, z + 2) - this.ground(x, z - 2)) / 4, g = Math.hypot(gx, gz);
      if (g < 0.6 || (this.def.sea !== undefined && y < this.def.sea - 2)) continue; const m = r.pick(names), k = r.range(1, 2.1) * (m === 'cliff2' ? 0.8 : 1.3), [w, h, d] = KIT[m].size;
      if (Math.min(this.beside(x, z), this.away(x, z)) < d * k * 0.6 + 2 || !this.free(x, z, w * 0.3 * k, d * 0.4 * k, 0, 0.5, 1)) continue; this.put(m, x, y - h * k * 0.46, z, Math.atan2(-gx, -gz) + r.range(-0.25, 0.25), k, -Math.atan(1 / g) * 0.55);
    }
  }
  /** Rock faces where the road is cut into a slope. */
  cutting(zA, zB, side, names = ['cliff1', 'cliff2'], off = 5) { for (let z = zA; z > zB; z -= this.rand.range(9, 14)) { const n = this.rand.pick(names), x = this.off(z, side * (this.roadHalf + off + this.rand.range(0, 4))); this.put(n, x + side * KIT[n].size[2] * 0.25, this.ground(x, z) - 0.7, z, side > 0 ? -1.57 + this.rand.range(-0.25, 0.25) : 1.57 + this.rand.range(-0.25, 0.25), this.rand.range(1, 1.5)); } }

  /** Still instanced models, grouped by region so distance can pick a lighter version. */
  put(name, x, y, z, yaw = 0, k = 1, lean = 0) { const key = `${name}|${Math.floor(x / 80)}|${Math.floor(z / 80)}`; if (!this.spread.has(key)) this.spread.set(key, []); this.spread.get(key).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, 'YXZ')), new THREE.Vector3(k, k, k))); }
  plant() {
    for (const [key, list] of this.spread) {
      const m = kit(key.split('|')[0]), h = m.size[1], mk = (g) => { const im = new THREE.InstancedMesh(g, m.mat, list.length); list.forEach((q, i) => im.setMatrixAt(i, q)); im.castShadow = im.receiveShadow = true; if (m.depth) im.customDepthMaterial = m.depth; im.computeBoundingSphere(); this.group.add(im); return im; };
      const near = mk(m.geo[0]); if (!m.geo[1]) continue; const far = mk(m.geo[1]); far.visible = false;
      this.sim.lodded.push({ near, far, at: near.boundingSphere.center.clone(), r: Math.min(70, 18 + h * 4) });
    }
    this.spread.clear();
  }

  gasStation(x, z) {
    this.quad(x, 0.09, z, 24, 20, S('concrete', [.27, .26, .24])); this.claim(x, z, 12, 11, 0);
    const site = { total: 0, broken: 0, bonus: 250000, label: 'GAS STATION!' }, posts = [];
    for (const a of [-5, 5]) for (const b of [-3, 3]) posts.push(this.chunk(L.post(5), x + a, 2.5, z + b, { site }));
    this.chunk(L.canopy, x, 5.65, z, { supports: posts, need: 0.7, site });
    for (const a of [-2.6, 2.6]) for (const b of [-1.6, 1.6]) this.chunk(L.pump, x + a, 1.1, z + b, { site });
  }
  waterTower(x, z) {
    const legs = [-2, 2].flatMap((a) => [-2, 2].map((b) => this.chunk(L.post(9), x + a, 4.5, z + b)));
    this.chunk(L.waterTower, x, 12, z, { supports: legs, need: 0.7 }); this.claim(x, z, 4, 4, 0);
  }
  signals(list) { for (const [x, z, yaw] of list) { this.chunk(L.signal, x, 3, z, { yaw }); if (this.theme.night) this.pools.push([x * 0.7, 0.18, z * 0.7, 13]); } }

  containers(x, z, cols, height, yaw = 0) {
    const tints = [[.3, .06, .035], [.04, .12, .24], [.42, .24, .03], [.05, .17, .1], [.4, .4, .38], [.33, .12, .03]];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < cols; i++) {
      let below = null;
      const n = Math.max(1, height - this.rand.int(0, 1)), o = (i - (cols - 1) / 2) * 3;
      for (let k = 0; k < n; k++) below = this.chunk(L.container, x + o * c, 1.42 + k * 2.82, z - o * s, { yaw, tint: this.rand.pick(tints), supports: below ? [below] : [], need: 1 });
    }
  }

  /** Quay wall: coping stones, bollards and tyres along the water's edge. */
  quayside(z, x0 = -420, x1 = 420) {
    const conc = S('concrete', [.4, .38, .35]), iron = flat([.05, .05, .055], .5, .8), sea = this.def.sea;
    for (let x = x0; x < x1; x += 12) { this.scenery.push(box(11.96, -sea + 5, 1.5, conc, x + 6, (sea - 5) / 2 + 0.16, z)); if (Math.abs(x) < 200) { this.scenery.push(cyl(0.2, 0.26, 0.55, iron, x + 6, 0.45, z + 0.2, 'y', 12), cyl(0.34, 0.3, 0.16, iron, x + 6, 0.78, z + 0.2, 'y', 12), box(0.35, 1.6, 0.4, flat([.02, .02, .022], .9), x, -1.2, z - 0.9)); } }
    this.sim.addStatic(RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, 4, 0.75).setTranslation((x0 + x1) / 2, -3.85, z));
  }
  billboard(x, z, n = this.rand.int(0, 2), yaw = 0, h = 6) {
    const y = this.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
    const legs = [-3, 3].map((o) => this.chunk(L.post(h), x + o * c, y + h / 2, z - o * s, { yaw }));
    this.chunk(L.billboard(n), x, y + h + 2.8, z, { yaw, supports: legs, need: 0.9 });
  }

  ramp(x, z, w, len, h) {
    this.ramped = z + len / 2;
    const pts = [], y = this.cy(z);
    for (const s of [-1, 1]) pts.push([x + (s * w) / 2, y - 0.3, z + len / 2], [x + (s * w) / 2, y - 0.3, z - len / 2], [x + (s * w) / 2, y + h, z - len / 2], [x + (s * w) / 2, y + 0.02, z + len / 2]);
    this.sim.addStatic(RAPIER.ColliderDesc.convexHull(new Float32Array(pts.flat())), { friction: 0.2 });
    const a = Math.atan2(h, len), L2 = Math.hypot(h, len), n = 7;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.scenery.push(box(w, 0.3, L2 / n + 0.02, i % 2 ? S('metal', [.6, .38, .03]) : S('metal', [.03, .03, .035]), x, y + h * t - 0.12, z + len / 2 - len * t, { rx: a }));
    }
    for (const s of [-1, 1]) for (const t of [0.45, 0.72, 0.96]) this.scenery.push(box(0.4, h * t, 0.4, S('corrugated', [.35, .36, .37], { m: .6 }), x + s * (w / 2 - 0.3), y + (h * t) / 2 - 0.1, z + len / 2 - len * t));
  }

  rails(zA, zB, { tall = false } = {}) {
    this.railed = [zA + 60, zB];
    const step = 6;
    for (let z = zB; z < zA; z += step) for (const s of [-1, 1]) {
      const o = s * (this.roadHalf + 0.6);
      const a = new THREE.Vector3(this.off(z, o), this.cy(z), z), b = new THREE.Vector3(this.off(z + step, o), this.cy(z + step), z + step);
      const d = b.clone().sub(a), len = d.length() + 0.1, yaw = Math.atan2(d.x, d.z), pitch = -Math.asin(d.y / d.length());
      const mid = a.add(b).multiplyScalar(0.5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      const galv = flat([.36, .37, .38], .62, .6), r = tall ? box(0.5, 1.5, len, S('concrete', [.4, .38, .35]), 0, 0, 0, { top: [0.5, 1] }) : merge([box(0.05, 0.12, len, galv, -s * 0.05, 0.62, 0), box(0.05, 0.12, len, galv, -s * 0.05, 0.82, 0), box(0.04, 0.12, len, galv, 0.02 * s, 0.72, 0)]);
      if (tall) r.translate(0, 0.7, 0);
      r.applyQuaternion(q); r.translate(mid.x, mid.y, mid.z);
      this.scenery.push(r);
      if (!tall) this.scenery.push(box(0.12, 1, 0.16, flat([.36, .38, .4], .5, .8), a.x + s * 0.1, mid.y + 0.4, mid.z));
      this.sim.addStatic(RAPIER.ColliderDesc.cuboid(0.5, 3, len / 2).setTranslation(mid.x + s * 0.3, mid.y + 2, mid.z).setRotation(q), { friction: 0, wall: true, rail: true });
    }
  }

  /** Road tunnel into a hillside: concrete portal, splayed wing walls, rock above. */
  tunnel(z) {
    const W = this.roadHalf + 1.4, H = 6.6, tint = S('concrete', [.36, .34, .31]), dark = S('concrete', [.16, .15, .14]), n = 14, add = (...g) => this.scenery.push(...g);
    const pts = Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * (i / n); return [Math.cos(a) * W, 3.4 + Math.sin(a) * (H - 1.2)]; }); // vault
    for (let i = 0; i < n; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], l = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax), r = 0.9; for (let k = 0; k < 4; k++) { const f = (k + 0.5) / 4, x = lerp(ax, bx, f), y = lerp(ay, by, f); add(box(Math.abs(bx - ax) / 4 + 0.03, H + 2.6 - y, 1, tint, x, (H + 2.6 + y) / 2, z - 0.1)); } add(box(l + 0.2, r, 1.3, tint, (ax + bx) / 2 + Math.cos(a - Math.PI / 2) * r * 0.45, (ay + by) / 2 + Math.sin(a - Math.PI / 2) * r * 0.45, z, { rz: a }), box(l + 0.1, 0.3, 13, dark, (ax + bx) / 2, (ay + by) / 2, z - 6.5, { rz: a })); }
    for (const s of [-1, 1]) {
      add(box(1, 3.6, 13.6, dark, s * (W + 0.4), 1.8, z - 6.2), box(7.6, H + 5.2, 1.2, tint, s * (W + 3.6), (H + 5.2) / 2, z - 0.1), box(0.9, 7, 13, tint, s * (W + 9.4), 3.5, z + 5.4, { ry: s * 0.42, top: [1, 0.96] }));
      this.sim.addStatic(RAPIER.ColliderDesc.cuboid(4.5, 12, 8).setTranslation(s * (W + 5), 12, z - 8), { wall: true });
      for (let i = 0; i < 2; i++) this.put('cliff2', s * (17 + i * 13), 1.5 + i * 2, z - 7 - i * 4, s * -0.2, 1.3 + i * 0.3, -0.25);
    }
    add(box(W * 2 + 2.4, 2.6, 1.1, tint, 0, H + 3.7, z - 0.05), box(W * 2 + 17, 0.5, 1.8, KERB, 0, H + 5.3, z), box(W * 2, 12, 0.5, flat([.003, .003, .004], 1), 0, 6, z - 9.5)); this.put('cliff1', -4, H + 4.2, z - 6, 0.1, 1.7, -0.3); this.put('cliff1', 9, H + 4.4, z - 7, -0.3, 1.5, -0.3);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) add(box(0.5, 0.12, 1.4, flat([4, 2.6, 1.2]), s * 3.4, H + 1.35, z - 2.5 - k * 4));
    this.sim.addStatic(RAPIER.ColliderDesc.cuboid(W, H, 1).setTranslation(0, H, z - 11), { wall: true });
  }

  boost(z, off = 0) { this.addPickup('boost', this.off(z, off), this.cy(z) + 1.4, z); }
  /** kind 'x2' | 'x4' | cash amount. Appears once the player has crashed (x4 needs a Crashbreaker). */
  loot(kind, x, y, z) { this.crashPickups.push({ kind, x, y, z }); }

  addPickup(kind, x, y, z) {
    const mesh = pickupMesh(kind);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    const p = { kind, mesh, pos: new THREE.Vector3(x, y, z), born: this.sim.time, taken: false };
    this.pickups.push(p);
    return p;
  }

  lightPools() {
    if (!this.pools.length) return;
    const g = merge(this.pools.map(([x, y, z, r]) => new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2).translate(x, y, z)));
    const m = new THREE.Mesh(g, glowMaterial('float k = max(0., 1. - length(v)); gl_FragColor = vec4(vec3(.36, .22, .1) * k * k * .07, 1.);'));
    m.userData.own = true; this.group.add(m); this.poolMesh = m;
  }

  finish() {
    this.layRoads(); this.plant();
    if (this.decals.length) { const m = new THREE.Mesh(merge(this.decals), decalMat); m.receiveShadow = true; m.userData.own = true; this.group.add(m); }
    if (this.scenery.length) { const m = solid(merge(this.scenery)); m.userData.own = true; this.group.add(m); }
    this.lightPools(); if (this.theme.night && this.heads.length) { this.lamps = Array.from({ length: this.view.T.lamps ?? 4 }, () => { const l = new THREE.PointLight(new THREE.Color(1, .66, .34), 0, 46, 2); this.group.add(l); return l; }); }
    // Invisible bounds keep wreckage inside the map.
    for (const s of [-1, 1]) this.sim.addStatic(RAPIER.ColliderDesc.cuboid(1, 60, 700).setTranslation(s * 700, 40, 40), { wall: true });
    this.sim.addStatic(RAPIER.ColliderDesc.cuboid(700, 60, 1).setTranslation(0, 40, -700), { wall: true });
    this.sim.finalize(); this.gates(); this.sim.prewarm();
    // Everything that only shows up in a crash is drawn once, out of sight, during loading.
    const s = this.sim.sites[0]?.model; this.unseen = new THREE.Group(); this.unseen.position.y = -90; this.group.add(this.unseen); this.age = 0;
    this.unseen.add(...this.crashPickups.map((l) => pickupMesh(l.kind)), ...(s ? [pieceSpeck(s)] : [])); this.unseen.traverse((o) => { o.frustumCulled = false; });
  }
  /** Works out where every building in reach will crack, one kind at a time, so nothing hitches at the moment of impact. */
  async crack(progress) {
    const todo = [...new Set(this.sim.sites.filter((s) => Math.hypot(s.x, s.z) < 120).map((s) => s.model))].filter((m) => !m.broken);
    for (let i = 0; i < todo.length && !this.gone; i++) { progress(i / todo.length); await new Promise((ok) => setTimeout(ok)); fracture(todo[i]); }
  }
  /** Per frame: the grass follows the camera. */
  update(camera) {
    if (this.unseen && ++this.age > 4) { this.group.remove(this.unseen); this.dropSpeck(); this.unseen = null; }
    for (const g of this.grass) g.u.uEye.value.copy(camera.position);
    if (!this.lamps) return; // street lamps: a handful of real lights visits whichever lamps stand nearest to the action
    const f = AHEAD.set(0, 0, -16).applyQuaternion(camera.quaternion).setY(0).add(camera.position), list = this.heads; for (const h of list) h[3] = (h[0] - f.x) ** 2 + (h[2] - f.z) ** 2; list.sort((a, b) => a[3] - b[3]); const edge = Math.sqrt(list[Math.min(list.length - 1, this.lamps.length)][3]);
    this.lamps.forEach((l, i) => { const h = list[i]; if (!h) return; l.position.set(h[0], h[1] - 0.25, h[2]); l.intensity = 260 * smooth((edge - Math.sqrt(h[3])) / 14); });
  }

  dropSpeck() { const m = this.unseen?.children.at(-1); if (m?.userData.speck) { m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial.dispose(); } }
  dispose() { this.gone = true; this.dropSpeck(); this.poolMesh?.material.dispose(); this.wireMat?.dispose(); this.wire?.geometry.dispose(); this.fieldTex?.dispose(); this.grass?.forEach((g) => g.dispose()); this.sky.material.dispose(); this.sun.shadow.map?.dispose(); this.sun.dispose(); this.models?.forEach((m) => m.drop()); this.sim.dispose(); }
}
const UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3();

// ------------------------------------------------------------- shapes of land: natural height at x, z beside a road at height y; dx is the offset from it
const RELIEF = {
  hills: (x, z, y, d) => y * (d.shoulder ?? 0.8) + (fbm(x * 0.011 + d.seed, z * 0.011, 4) - 0.36) * (d.hills ?? 14) * 2.2 + smooth((Math.hypot(x, z) - 160) / 400) * ridged(x * 0.004 + d.seed, z * 0.004, 5) * (d.hills ?? 14) * 4,
  dock: (x, z, y, d) => (z < (d.edge ?? -66) ? d.sea - 9 : y + (fbm(x * 0.012 + d.seed, z * 0.012, 3) - 0.45) * (d.hills ?? 2)), // level ground that stops at a quay wall
  flat: (x, z, y, d) => y + (fbm(x * 0.012 + d.seed, z * 0.012, 3) - 0.45) * (d.hills ?? 2),
  coast(x, z, y, d, dx) { // cliffs on the landward side, sea on the other and straight ahead
    const s = d.side ?? 1, out = Math.max(dx * s - 5, (-z - 62) * 1.1), n = fbm(x * 0.02 + d.seed, z * 0.02, 5);
    const up = y + smooth((-dx * s - 4) / 120) * (26 + ridged(x * 0.009, z * 0.009 + d.seed, 6) * 58) + (n - 0.4) * 9, down = lerp(y, d.sea - 9, smooth(out / 62 + (n - 0.45) * 0.35));
    return out > 0 ? Math.min(down, y + (n - 0.4) * 5) : up;
  },
  mesa(X, Z, y, d) { // flat-topped rock standing on desert, its rim eaten into buttresses and gullies
    const x = X + (fbm(X * 0.028, Z * 0.028 + 9, 4) - 0.47) * 46, z = Z + (fbm(X * 0.028 + 40, Z * 0.028, 4) - 0.47) * 46;
    const n = fbm(x * 0.0085 + d.seed, z * 0.0085, 5), a = (n - 0.42) * 3.2, step = (v) => Math.floor(v) + smooth((v - Math.floor(v) - 0.62) / 0.3); const t = step(clamp(a, 0, 1) * 3) / 3;
    return y * 0.85 + t * (d.hills ?? 46) + (fbm(x * 0.05, z * 0.05, 4) - 0.45) * 4;
  },
};

function keyed(keys, z) {
  if (z <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (z <= keys[i][0]) {
      const [z0, a] = keys[i - 1], [z1, b, mode] = keys[i], t = (z - z0) / (z1 - z0);
      return lerp(a, b, mode === 'line' ? t : smooth(t));
    }
  }
  return keys[keys.length - 1][1];
}


// ------------------------------------------------------------- pickup models
const labelMats = new Map();
function label(text, bg, fg) {
  const k = text + bg;
  if (!labelMats.has(k)) {
    labelMats.set(k, new THREE.MeshBasicMaterial({
      transparent: true,
      map: labelTexture((c, w, h) => {
        c.fillStyle = bg; c.beginPath(); c.arc(w / 2, h / 2, w * 0.47, 0, 7); c.fill();
        c.lineWidth = 12; c.strokeStyle = '#fff'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.41, 0, 7); c.stroke();
        c.font = `700 ${text.length > 3 ? 88 : 150}px "Barlow Condensed", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = fg; c.fillText(text, w / 2, h / 2 + 6);
      }),
    }));
  }
  return labelMats.get(k);
}
let boltGeo, coinGeo, beamGeo, face;
export const PICKUP_COLOR = { boost: 0x35d6ff, x2: 0xff9f1c, x4: 0xff2e88, cash: 0x38d26b };
export const kindOf = (k) => (typeof k === 'number' ? 'cash' : k);
export const shortUsd = (n) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);

function pickupMesh(kind) {
  const g = new THREE.Group(), type = kindOf(kind), color = PICKUP_COLOR[type];
  beamGeo ||= new THREE.CylinderGeometry(0.35, 0.6, 16, 12, 1, true);
  const beam = new THREE.Mesh(beamGeo, beamMats[type] ||= new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  beam.position.y = 6; beam.visible = type !== 'boost';
  const spin = new THREE.Group();
  if (type === 'boost') {
    if (!boltGeo) {
      const s = new THREE.Shape([[0.3, 1.5], [-0.9, -0.15], [-0.1, -0.15], [-0.4, -1.5], [0.9, 0.3], [0.1, 0.3]].map((p) => new THREE.Vector2(...p)));
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: false }); e.translate(0, 0, -0.22);
      boltGeo = merge([paint(e, flat([0.12, 0.95, 1.5]))]);
    }
    spin.add(solid(boltGeo));
  } else {
    coinGeo ||= {};
    coinGeo[type] ||= merge([cyl(1.7, 1.7, 0.36, flat(color, 0.25, 0.9), 0, 0, 0, 'z', 48)]);
    face ||= new THREE.PlaneGeometry(3.4, 3.4);
    const css = `#${color.toString(16).padStart(6, '0')}`, mat = label(type === 'cash' ? shortUsd(kind) : type.toUpperCase().replace('X', '') + 'X', css, '#fff');
    const a = new THREE.Mesh(face, mat), b = new THREE.Mesh(face, mat);
    a.position.z = 0.2; b.position.z = -0.2; b.rotation.y = Math.PI;
    spin.add(solid(coinGeo[type]), a, b);
  }
  g.add(beam, spin);
  g.userData = { spin, beam };
  return g;
}
const beamMats = {};
