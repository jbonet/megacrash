// Volumetric-looking smoke and fire, sparks, flying glass, skid marks and scorch marks. Everything is pooled.
import * as THREE from 'three';
import { flat, box, merge, instances, solidMat, shared, clamp } from './gfx.js';

const PUFFS = 640, SPARKS = 300, SHARDS = 500, SKIDS = 900, SCORCH = 40;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _e = new THREE.Euler();
const Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const rnd = (s) => (Math.random() - 0.5) * 2 * s;

/** Four billowing density sprites on one sheet: r = density, g = finer detail. */
function sprites(n = 128) {
  const S = n * 2, d = new Uint8Array(S * S * 4), H = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v; };
  const fbm = (x, y) => { let s = 0, a = 0.5; for (let o = 0; o < 5; o++) { s += a * noise(x, y); x = x * 2.03 + 11; y = y * 2.03 + 7; a *= 0.5; } return s; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (x < n ? 0 : 1) + (y < n ? 0 : 2), u = ((x % n) + 0.5) / n * 2 - 1, v = ((y % n) + 0.5) / n * 2 - 1, r = Math.hypot(u, v);
    const w = fbm(u * 2.2 + k * 9 + 20, v * 2.2 + 30), f = fbm(u * 2.6 + w * 1.6 + k * 17 + 40, v * 2.6 + w * 1.6 + 50), o = (y * S + x) * 4;
    d[o] = 255 * clamp((1 - r - (0.52 - f) * 1.35) * 2.1) * clamp((1 - r) * 5); d[o + 1] = 255 * clamp(f * 1.25); d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    const sheet = sprites(), quad = new THREE.PlaneGeometry(1, 1), g = this.geo = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.attributes.position = quad.attributes.position; g.attributes.uv = quad.attributes.uv;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
    [this.a, this.b, this.c].forEach((x) => x.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c); g.instanceCount = 0;
    this.ambient = { value: new THREE.Color(0.5, 0.5, 0.5) };
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), t: { value: sheet }, amb: this.ambient, uSun: shared.uSun, uSunCol: shared.uSunCol },
      vertexShader: `attribute vec4 iA, iB, iC; varying vec2 vUv; varying vec4 vC; varying float vH, vNear; varying vec3 vSunV; uniform vec3 uSun;
        #include <fog_pars_vertex>
        void main(){ float s = sin(iB.x), c = cos(iB.x); vec2 p = mat2(c, s, -s, c) * position.xy * iA.w * 2.; vec4 mvPosition = viewMatrix * vec4(iA.xyz, 1.); mvPosition.xy += p;
          float k = iB.y; vUv = uv * .5 + vec2(mod(k, 2.), floor(k / 2.)) * .5; vC = iC; vH = iB.z; vNear = smoothstep(.8, 4., -mvPosition.z - iA.w * .5);
          vec3 sv = (viewMatrix * vec4(uSun, 0.)).xyz; vSunV = vec3(mat2(c, -s, s, c) * sv.xy, sv.z); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec2 vUv; varying vec4 vC; varying float vH, vNear; varying vec3 vSunV; uniform sampler2D t; uniform vec3 amb, uSunCol;
        #include <common>
        #include <fog_pars_fragment>
        void main(){ vec2 d = texture2D(t, vUv).rg, e = vec2(.012, 0.); float dn = d.r; if (dn < .01) discard;
          vec3 n = normalize(vec3(texture2D(t, vUv - e.xy).r - texture2D(t, vUv + e.xy).r, texture2D(t, vUv - e.yx).r - texture2D(t, vUv + e.yx).r, .32));
          float wrap = clamp(dot(n, normalize(vSunV)) * .6 + .4, 0., 1.);
          vec3 col = vC.rgb * (amb * (.65 + .35 * n.y) + uSunCol * wrap * .32) * (.6 + .5 * d.g);
          float a = clamp(dn * vC.a, 0., 1.) * vNear;
          float heat = vH * (dn * .75 + d.g * .55); // black-body ramp: soot, red, orange, white
          vec3 fire = vec3(1.7, .34, .04) * smoothstep(.2, .55, heat) + vec3(1.9, 1.05, .25) * smoothstep(.6, 1.05, heat) + vec3(.8, 1., 1.) * smoothstep(1.15, 1.6, heat);
          gl_FragColor = vec4(col, 1.);
          #include <fog_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a + fire * a * step(.01, vH), a * (1. - .35 * smoothstep(.25, .8, heat)));
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color() })); this.nextPuff = 0; this.order = [];

    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 6.5, 1.6) }), SPARKS);
    this.shardMesh = instances(merge([box(1, 0.12, 0.8, flat([0.5, 0.58, 0.58], 0.05, 0.2), 0, 0, 0, { top: [0.4, 0.7] })]), SHARDS, { mat: solidMat, shadow: false });
    this.sparkPool = this.pool(this.sparkMesh, SPARKS); this.shards = this.pool(this.shardMesh, SHARDS);
    const blot = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mark = (map, opacity, n) => { const m = new THREE.InstancedMesh(blot, new THREE.MeshBasicMaterial({ color: 0x050505, alphaMap: map, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); m.frustumCulled = false; m.next = 0; for (let i = 0; i < n; i++) m.setMatrixAt(i, HIDDEN); scene.add(m); return m; };
    const soft = (fn, w = 64) => { const d = new Uint8Array(w * w * 4); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) d.fill(255 * fn((x + 0.5) / w * 2 - 1, (y + 0.5) / w * 2 - 1), (y * w + x) * 4, (y * w + x) * 4 + 4); const t = new THREE.DataTexture(d, w, w); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.skids = mark(soft((x) => clamp((1 - Math.abs(x)) * 4) * (0.7 + 0.3 * Math.sin(x * 14) ** 2)), 0.5, SKIDS);
    this.burns = mark(soft((x, y) => { // soot: thickest in the middle, thrown outwards in uneven streaks
      const d = Math.hypot(x, y), a = Math.atan2(y, x), ray = 0.5 + 0.22 * Math.sin(a * 7 + 1) + 0.16 * Math.sin(a * 17 + 2.3) + 0.12 * Math.sin(a * 31), dust = 0.82 + 0.18 * Math.sin(x * 23 + Math.sin(y * 17) * 2) * Math.sin(y * 29 + x * 8);
      return clamp((1 - d / (0.45 + 0.55 * ray)) * 1.3) ** 1.3 * dust;
    }), 0.6, SCORCH);
    this.rings = Array.from({ length: 8 }, () => { const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); r.rotation.x = -Math.PI / 2; r.visible = false; r.life = 0; scene.add(r); return r; });
    this.nextRing = 0;
    this.light = new THREE.PointLight(0xff8a3a, 0, 120, 1.6); scene.add(this.light);
  }
  pool(mesh, n) {
    mesh.frustumCulled = false; for (let i = 0; i < n; i++) mesh.setMatrixAt(i, HIDDEN); this.scene.add(mesh);
    return { mesh, next: 0, items: Array.from({ length: n }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3() })) };
  }

  reset() {
    this.puffs.forEach((p) => { p.life = 0; }); this.geo.instanceCount = 0;
    for (const s of [this.sparkPool, this.shards]) for (const p of s.items) p.life = Math.min(p.life, 1e-6);
    this.soot = [];
    for (const [m, n] of [[this.skids, SKIDS], [this.burns, SCORCH]]) { for (let i = 0; i < n; i++) m.setMatrixAt(i, HIDDEN); m.instanceMatrix.needsUpdate = true; }
    this.rings.forEach((r) => { r.life = 0; r.visible = false; }); this.light.intensity = 0;
  }

  puff(p, v, size, life, color, { grow = 2, drag = 1.2, heat = 0, alpha = 0.6, rise = 0 } = {}) {
    const i = this.puffs[this.nextPuff++ % PUFFS];
    i.p.copy(p); i.v.copy(v); i.c.setRGB(...color); i.size = size; i.life = i.max = life; i.grow = grow; i.drag = drag; i.heat = heat; i.alpha = alpha; i.rise = rise; i.rot = Math.random() * 6.28; i.spin = rnd(0.5); i.kind = Math.floor(Math.random() * 4);
  }
  dust(p, spread, n, color = [0.42, 0.37, 0.31]) {
    for (let k = 0; k < n; k++) this.puff(_v.set(p.x + rnd(spread), p.y + rnd(spread * 0.4), p.z + rnd(spread)), new THREE.Vector3(rnd(3), 0.6 + Math.random() * 1.6, rnd(3)), 0.8 + Math.random() * spread * 0.5, 2 + Math.random() * 2.4, color, { grow: 2.6, drag: 1.4, alpha: 0.42 });
  }
  smoke(p, black) {
    this.puff(_v.set(p.x + rnd(0.3), p.y, p.z + rnd(0.3)), new THREE.Vector3(rnd(0.4) + 0.5, 2.2, rnd(0.4)), 0.45 + Math.random() * 0.3, 3 + Math.random(), black ? [0.035, 0.033, 0.03] : [0.32, 0.32, 0.32], { drag: 0.25, grow: 4.2, alpha: black ? 0.75 : 0.32, rise: 0.4 });
    if (black) for (let k = 0; k < 2; k++) this.puff(_v.set(p.x + rnd(0.5), p.y - 0.2, p.z + rnd(0.5)), new THREE.Vector3(rnd(0.4), 2.4, rnd(0.4)), 0.45 + Math.random() * 0.35, 0.55 + Math.random() * 0.3, [0.03, 0.02, 0.02], { heat: 1.3, grow: 1.5, drag: 0.2, alpha: 0.8 });
  }
  trail(p, v, hot) { this.puff(p, v, hot ? 0.24 : 0.15, 0.1, [0.02, 0.02, 0.03], { heat: hot ? 1.9 : 1.4, grow: 0.5, drag: 0, alpha: 0.8 }); }
  skid(p) { this.puff(p, new THREE.Vector3(rnd(0.6), 0.6, rnd(0.6)), 0.4, 1.3, [0.6, 0.6, 0.62], { grow: 3.4, alpha: 0.25 }); }
  /** Rubber left on the road between two ground points. */
  skidmark(a, b, w = 0.22) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l < 0.05 || l > 6) return;
    _q.setFromAxisAngle(UP, Math.atan2(dx, dz)); _v.addVectors(a, b).multiplyScalar(0.5); _v.y += 0.03;
    this.skids.setMatrixAt(this.skids.next++ % SKIDS, _m.compose(_v, _q, _s.set(w, 1, l * 1.05))); this.skids.instanceMatrix.needsUpdate = true;
  }
  burn(p, R, floor = 0) {
    if (this.soot.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < Math.max(s.R, R) * 0.7)) return; // one blast on top of another adds little
    this.soot.push({ x: p.x, z: p.z, R }); if (this.soot.length > SCORCH) this.soot.shift();
    _q.setFromAxisAngle(UP, Math.random() * 6); this.burns.setMatrixAt(this.burns.next++ % SCORCH, _m.compose(_v.set(p.x, floor + 0.2 + Math.random() * 0.02, p.z), _q, _s.set(R * 2, 1, R * 2))); this.burns.instanceMatrix.needsUpdate = true;
  }

  sparks(p, n, base) {
    for (let k = 0; k < n; k++) { const i = this.sparkPool.items[this.sparkPool.next++ % SPARKS]; i.p.copy(p); i.v.set(rnd(9), Math.random() * 7, rnd(9)); if (base) i.v.addScaledVector(base, 0.5); i.life = 0.3 + Math.random() * 0.7; i.floor = p.y - 1.2; i.size = 0.018 + Math.random() * 0.014; }
  }
  glass(p, n, base, floor) {
    for (let k = 0; k < n; k++) { const i = this.shards.items[this.shards.next++ % SHARDS]; i.p.set(p.x + rnd(0.6), p.y + rnd(0.4), p.z + rnd(0.6)); i.v.set(rnd(4), Math.random() * 4, rnd(4)); if (base) i.v.addScaledVector(base, 0.6 + Math.random() * 0.3); i.life = 7 + Math.random() * 5; i.floor = floor + 0.02; i.size = 0.03 + Math.random() * 0.07; i.r = Math.random() * 6; i.w = rnd(16); }
  }

  explosion(p, R, floor = 0) {
    const n = Math.min(70, 14 + R * 2.6);
    for (let k = 0; k < n; k++) {
      const d = new THREE.Vector3(rnd(1), Math.random() * 1.1, rnd(1)).normalize().multiplyScalar(R * (0.5 + Math.random() * 1.5)), z = R * (0.07 + Math.random() * 0.09);
      this.puff(p, d, z, 0.5 + Math.random() * 0.7, [0.05, 0.04, 0.035], { heat: 1.35, drag: 3.4, grow: 2.6, alpha: 0.95, rise: 5 });
      if (k % 2) this.puff(p, d.clone().multiplyScalar(0.75), z * 1.1, 3 + Math.random() * 3, [0.05, 0.047, 0.043], { drag: 2.2, grow: 3, alpha: 0.8, rise: 2.2, heat: 0.5 });
    }
    for (let k = 0; k < 14; k++) { const a = k * 0.449; this.puff(_v.set(p.x, floor + 0.5, p.z), new THREE.Vector3(Math.cos(a) * R * 1.6, 0.5, Math.sin(a) * R * 1.6), R * 0.1, 1.6, [0.4, 0.36, 0.3], { drag: 2.4, grow: 3, alpha: 0.32 }); }
    this.sparks(p, Math.min(60, R * 3)); if (p.y - floor < 4) this.burn(p, R * 0.45, floor);
    this.light.position.copy(p).setY(p.y + 3); this.light.intensity = Math.max(this.light.intensity, R * 110);
  }
  ring(p, R, color) { const r = this.rings[this.nextRing++ % 8]; r.position.copy(p).setY(p.y + 0.4); r.R = R; r.life = 1; r.visible = true; r.material.color.set(color).multiplyScalar(2); }

  update(dt, camera) {
    const { order } = this, cam = camera.position, f = camera.getWorldDirection(new THREE.Vector3()); order.length = 0;
    for (const i of this.puffs) {
      if (i.life <= 0) continue;
      i.life -= dt; if (i.life <= 0) continue;
      const k = Math.exp(-i.drag * dt); i.v.multiplyScalar(k); i.v.y += i.rise * dt; i.p.addScaledVector(i.v, dt); if (i.p.y < 0.2 && i.v.y < 0) i.v.y = 0; i.rot += i.spin * dt;
      i.d = (i.p.x - cam.x) * f.x + (i.p.y - cam.y) * f.y + (i.p.z - cam.z) * f.z; if (i.d > 0) order.push(i);
    }
    order.sort((a, b) => b.d - a.d);
    order.forEach((i, n) => {
      const t = 1 - i.life / i.max; // expand fast, then slowly thin out
      this.a.setXYZW(n, i.p.x, i.p.y, i.p.z, i.size * (1 + (i.grow - 1) * (1 - (1 - t) ** 2.2))); this.b.setXYZW(n, i.rot, i.kind, i.heat * (1 - t) ** 0.8, 0); this.c.setXYZW(n, i.c.r, i.c.g, i.c.b, i.alpha * Math.min(1, t * 12 + 0.3) * (1 - t) ** 0.7 * 1.6);
    });
    this.geo.instanceCount = order.length;
    if (order.length) for (const x of [this.a, this.b, this.c]) { x.clearUpdateRanges(); x.addUpdateRange(0, order.length * 4); x.needsUpdate = true; }

    [this.sparkPool, this.shards].forEach((s, glass) => {
      let live = false;
      s.items.forEach((i, k) => {
        if (i.life <= 0) return; live = true; i.life -= dt;
        if (i.life <= 0) { s.mesh.setMatrixAt(k, HIDDEN); return; }
        i.v.y -= 9.81 * dt; i.p.addScaledVector(i.v, dt);
        if (i.p.y < i.floor) { i.p.y = i.floor; i.v.y *= -0.35; i.v.x *= 0.6; i.v.z *= 0.6; if (Math.abs(i.v.y) < 0.6) { i.v.set(0, 0, 0); i.w = 0; } }
        if (glass) { i.r += i.w * dt; _q.setFromEuler(_e.set(i.w ? i.r : 0, i.r * 0.7, 0)); _s.setScalar(i.size); } else { const sp = i.v.length(); _q.setFromUnitVectors(Z, _v.copy(i.v).divideScalar(sp || 1)); _s.set(i.size, i.size, 0.03 + sp * 0.035); }
        s.mesh.setMatrixAt(k, _m.compose(i.p, _q, _s));
      });
      s.mesh.visible = live; if (live) s.mesh.instanceMatrix.needsUpdate = true;
    });
    for (const r of this.rings) { if (!r.visible) continue; r.life -= dt * 2; if (r.life <= 0) { r.visible = false; continue; } r.scale.setScalar(Math.max(0.01, r.R * (1 - r.life ** 3))); r.material.opacity = r.life * 0.6; }
    this.light.intensity *= Math.exp(-5 * dt);
  }
}
