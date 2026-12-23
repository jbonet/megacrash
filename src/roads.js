// Roads: splines with lanes, and one tarmac shader that paints wear, repairs, cracks and markings.
import * as THREE from 'three';
import { shared, lerp } from './gfx.js';

export class Road {
  /** pts: [x, z, y?] control points. o: half (width), lanes per direction [with, against], centre line, urban. */
  constructor(pts, o = {}) {
    Object.assign(this, { half: 8, lanes: [2, 2], line: 'yellow', edge: true, step: 2.5, lift: 0, speed: 14, gap: 16, phase: 'x' }, o);
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z, y = 0]) => new THREE.Vector3(x, y, z)), !!o.closed, 'centripetal'), len = curve.getLength();
    this.n = Math.max(2, Math.round(len / this.step)); curve.arcLengthDivisions = this.n * 6;
    this.p = curve.getSpacedPoints(this.n); this.len = len; this.ds = len / this.n;
    this.t = this.p.map((_, i) => new THREE.Vector3().subVectors(this.p[Math.min(this.n, i + 1)], this.p[Math.max(0, i - 1)]).normalize());
  }
  /** Position and direction at arc length s, `off` metres to the right of travel. */
  at(s, off, p, tan) {
    const f = Math.min(this.n - 1e-4, Math.max(0, s / this.ds)), i = Math.floor(f), k = f - i, a = this.p[i], b = this.p[i + 1], u = this.t[i], v = this.t[i + 1];
    const tx = lerp(u.x, v.x, k), ty = lerp(u.y, v.y, k), tz = lerp(u.z, v.z, k), l = Math.hypot(tx, tz) || 1;
    p.set(lerp(a.x, b.x, k) - (tz / l) * off, lerp(a.y, b.y, k), lerp(a.z, b.z, k) + (tx / l) * off); tan?.set(tx, ty, tz).normalize(); return p;
  }
  /** Distance from a point to the centre line. */
  dist(x, z) {
    let b = 1e9, j = 0; for (let i = 0; i <= this.n; i += 4) { const p = this.p[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < b) { b = d; j = i; } }
    for (let i = Math.max(0, j - 4); i <= Math.min(this.n, j + 4); i++) { const p = this.p[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < b) { b = d; j = i; } }
    this.near = j; return Math.sqrt(b);
  }
}

/** Ribbon mesh. mark(x, z) gives 0..1: how much paint shows there (junctions are left bare). */
export function ribbon(road, { mark = () => 1, keep = () => true, lift = 0.03, y = null } = {}) {
  const pos = [], nor = [], a = [], b = [], idx = [], W = road.half + 0.5, cols = [-W, -road.half * 0.5, 0, road.half * 0.5, W], v = new THREE.Vector3(), t = new THREE.Vector3();
  const [f, r] = road.lanes, line = { none: 0, yellow: 1, white: 2 }[road.line], style = line + (road.edge ? 4 : 0) + (road.urban ? 8 : 0);
  for (let i = 0; i <= road.n; i++) for (const o of cols) {
    road.at(i * road.ds, o, v, t); const h = y ? y(v.x, v.z, v.y) : v.y; pos.push(v.x, h + lift, v.z); const l = Math.hypot(t.x, t.z) || 1; nor.push((-t.x * t.y) / l, l, (-t.z * t.y) / l);
    a.push(o, i * road.ds, road.half, style); b.push(f, r, mark(v.x, v.z), 0);
  }
  for (let i = 0; i < road.n; i++) { if (!keep(road.p[i], i)) continue; for (let k = 0; k < 4; k++) { const q = i * 5 + k; idx.push(q, q + 1, q + 5, q + 1, q + 6, q + 5); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aRoad', new THREE.Float32BufferAttribute(a, 4)); g.setAttribute('aLane', new THREE.Float32BufferAttribute(b, 4)); g.setIndex(idx);
  return g;
}

export const roadU = { uWet: { value: 0 }, uDust: { value: new THREE.Color(.2, .17, .12) }, uSnow: { value: 0 } };
export const roadMat = new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
roadMat.defines = { ...roadMat.defines, SUNFOG: '' };
roadMat.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, shared, roadU);
  s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec4 aRoad, aLane; varying vec4 vRoad, vLane; varying vec3 vW;\n#include <common>').replace('#include <project_vertex>', 'vRoad = aRoad; vLane = aLane; vW = (modelMatrix * vec4(transformed, 1.)).xyz;\n#include <project_vertex>');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `
    precision highp sampler2DArray; uniform sampler2DArray uA, uB; uniform float uWet, uSnow; uniform vec3 uDust; varying vec4 vRoad, vLane; varying vec3 vW;
    float h1(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
    float crack(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); float d = length(g + vec2(h1(i + g), h1(i + g + 17.)) - f); if (d < a) { b = a; a = d; } else b = min(b, d); } return b - a; }
    float band(float x, float w){ float a = fwidth(x) * .75 + .004; return smoothstep(w + a, w - a, abs(x)); }
    #include <common>`)
    .replace('#include <map_fragment>', `
      vec2 q = vW.xz; float u = vRoad.x, v = vRoad.y, W = vRoad.z, style = floor(vRoad.w + .5), urban = step(7.5, style); float s2 = mod(style, 8.), edgeL = step(3.5, s2), line = mod(s2, 4.);
      float dist = distance(vW, cameraPosition), wob = vn(q * .8) - .5;
      if (urban < .5 && abs(u) > W + .1 + wob * .7) discard;
      vec3 a1 = texture(uA, vec3(q / 2.4, 1.)).rgb, a2 = texture(uA, vec3(q.yx / 7.3 + .37, 1.)).rgb; vec3 tb = texture(uB, vec3(q / 2.4, 1.)).rgb;
      float grain = mix(a1.g, a2.g, .4) * 2.5, big = vn(q * .045) * .6 + vn(q * .17 + 9.) * .4, fine = vn(q * 1.7);
      vec3 col = vec3(.078, .077, .076) * mix(.72, 1.32, big) * mix(1., grain, .85); float rough = mix(.8, .6, big) * (.75 + tb.b * .3);
      // repairs: rectangles of newer, darker tarmac with a sealed joint
      vec2 pc = vec2(u / 3.6 + .5, v / 9.), pi = floor(pc), pf = fract(pc); float ph = h1(pi + 41.); vec2 pm = vec2(.08 + h1(pi) * .3, .1 + h1(pi + 3.) * .4), px = vec2(1. - h1(pi + 5.) * .3, 1. - h1(pi + 8.) * .35) - pm;
      vec2 pd = abs(pf - pm - px * .5) - px * .5; float inP = step(.8, ph) * smoothstep(.012, -.012, max(pd.x, pd.y * 2.)), rim = step(.8, ph) * smoothstep(.02, .0, abs(max(pd.x, pd.y * 2.)));
      col = mix(col, vec3(.047, .047, .049) * grain, inP * .8); rough = mix(rough, .72, inP); col *= 1. - rim * .55; rough = mix(rough, .4, rim);
      // cracks, some of them sealed with shiny bitumen
      float near = smoothstep(70., 15., dist), c1 = crack(q * .85 + vec2(vn(q * 3.1), vn(q * 3.1 + 7.)) * .35 + (vec2(fine, vn(q * 9.)) - .5) * .12), where = smoothstep(.6, .78, vn(q * .11 + 31.)); float ck = smoothstep(.03, .0, c1) * where * near * (1. - inP);
      // long sealed splits that wander along and across the lanes
      float jag = (vn(vec2(v * .22, 3.)) - .5) * 2.2 + (vn(vec2(v * 1.4, 8.)) - .5) * .5 + (vn(vec2(v * 6., 1.)) - .5) * .1, run = smoothstep(.55, .62, vn(vec2(v * .035, 20.)));
      float cellv = floor(v / 13.), cut = (cellv + .2 + .6 * h1(vec2(cellv, 4.))) * 13. + (vn(vec2(u * .5, cellv)) - .5) * 1.8 + (vn(vec2(u * 3., cellv)) - .5) * .35;
      float tar = max(band(u - W * .42 - jag, .018 + .014 * fine) * run, band(v - cut, .016 + .016 * fine) * step(.45, h1(vec2(cellv, 9.))) * step(h1(vec2(cellv, 2.)), .5 + .5 * sign(u) * step(.5, h1(vec2(cellv, 6.))))) * (1. - inP);
      col = mix(col, vec3(.022), tar * .85); rough = mix(rough, .52, tar);
      col *= 1. - ck * .75; rough = mix(rough, .5, ck * step(.5, vn(q * .05 + 3.)));
      // wheel tracks polish the surface, oil drips between them
      float n = vLane.x + vLane.y, lw = W * 2. / max(n, 1.), lu = fract((u + W) / lw) - .5, track = exp(-pow((abs(lu) * lw - .82) / .28, 2.)), oil = exp(-pow(lu * lw / .35, 2.)) * smoothstep(.35, .8, vn(vec2(u * 2., v * .35)));
      col *= 1. - track * .16; rough -= track * .13; col *= 1. - oil * .35; rough -= oil * .12;
      // paint
      float show = vLane.z, worn = smoothstep(.2, .62, vn(q * 5.) * .5 + grain * .28 + vn(q * .4) * .35), paint = 0.; vec3 pcol = vec3(.62, .61, .57);
      float centre = (vLane.x == vLane.y) ? 0. : W - lw * vLane.x; // right of the centre line runs with the road
      if (line > .5 && line < 1.5) { float m = max(band(u - centre - .17, .06), band(u - centre + .17, .06)); paint = m; pcol = mix(pcol, vec3(.62, .37, .045), m); }
      else if (line > 1.5) paint = band(u - centre, .06) * step(fract(v / 9.), .45);
      if (n > 2.5) { float k = floor((u + W) / lw + .5); if (k > .5 && k < n - .5 && abs(k * lw - W - centre) > .5) paint = max(paint, band(u + W - k * lw, .055) * step(fract(v / 9.), .36)); }
      if (edgeL > .5) paint = max(paint, band(abs(u) - W + .45, .065));
      paint *= show * worn; col = mix(col, pcol * mix(.75, 1.1, a1.g), paint * .9); rough = mix(rough, .55, paint);
      // dust gathers at the edges
      float ed = smoothstep(W - 1.1, W + .4, abs(u) + wob * .9 + (fine - .5) * .5) * (urban > .5 ? .45 : .9); col = mix(col, uDust * mix(.6, 1.3, grain * .5 + fine * .5), ed); rough = mix(rough, .92, ed);
      float pud = 0.;
      if (uWet > 0.) { float w = vn(q * .11 + 5.) * .55 + vn(q * .37) * .3 + (1. - grain * .5) * .15; pud = smoothstep(.62 - uWet * .28, .72 - uWet * .22, w + track * .06); col *= mix(1., .55, uWet); rough = mix(mix(rough, .42, uWet), .035, pud); }
      if (uSnow > 0.) { float sn = smoothstep(.45, .75, vn(q * .7) * .5 + fine * .25 + abs(lu) * .15 + ed * .8 - track * .35) * uSnow; col = mix(col, vec3(.68, .72, .78), sn); rough = mix(rough, .75, sn); }
      diffuseColor.rgb = col; vec2 rn = (tb.xy - .5) * (1. - pud) * mix(1.5, .5, smoothstep(5., 60., dist)) + (texture(uB, vec3(q.yx / 7.3, 1.)).xy - .5) * .5 * (1. - pud);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, .03, 1.);')
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= .38; // you drive into a low sun: full glare would hide the traffic')
    .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * vec3(rn.x, 0., rn.y));');
};
