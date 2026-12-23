// Physically based rendering toolkit: photo-scanned material layers, one shared surface shader and geometry helpers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Layers of the texture arrays. Files live in public/pbr (NNa = albedo, NNb = normal.xy + roughness).
export const LAYER = { none: 0, asphalt: 1, concrete: 2, brick: 3, plaster: 4, paving: 5, grass: 6, rock: 7, sand: 8, snow: 9, metal: 10, container: 11, corrugated: 12, bark: 13, rubble: 14, planks: 15 };
const SCANS = 15, DEPTH = 16;
const METRES = [1, 5, 3.2, 2.2, 3.5, 3, 3.5, 7, 4, 5, 3, 3, 2.4, 1.6, 2.6, 2.4]; // size of one tile

// Average colours of the scans. Albedo is stored relative to its mean, so any surface can also be tinted freely.
const own = { brick: [.4, .19, .11], concrete: [.29, .27, .23], plaster: [.46, .43, .4], paving: [.24, .22, .19], rubble: [.29, .25, .21], grass: [.12, .14, .045], rock: [.23, .15, .09], sand: [.42, .27, .15], snow: [.8, .83, .88], bark: [.13, .1, .065], planks: [.2, .14, .09], asphalt: [.085, .085, .085], corrugated: [.3, .3, .3], container: [.4, .4, .4], metal: [.3, .3, .3] };
/** Surface description: colour, texture layer, roughness factor, metalness, and whether instance tints apply. */
export const S = (layer, c = own[layer], { r = 1, m = 0, t = 0 } = {}) => ({ c, l: LAYER[layer], r, m, t });
export const flat = (c, r = 0.6, m = 0, t = 0) => ({ c, l: 0, r, m, t });
export const DARK = flat([.025, .025, .028], 0.55);

export const shared = { uA: { value: null }, uB: { value: null }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 }, uScan: { value: new THREE.Vector3(1, 1, 1) }, uLeaf: { value: new THREE.Vector4(1, 1, 1, 0) }, uFrost: { value: new THREE.Vector3() }, uProbe: { value: null }, uProbeAt: { value: new THREE.Vector4() } };

// ------------------------------------------------------------------ atmosphere: haze that brightens towards the sun
const C = THREE.ShaderChunk;
// Keep every pixel finite: one overflowing glint would spread through bloom and reflections.
C.dithering_fragment = 'gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(90.)); if (!(gl_FragColor.r + gl_FragColor.g + gl_FragColor.b >= 0.)) gl_FragColor.rgb = vec3(0.);';
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n vFogW = mvPosition.xyz * mat3(viewMatrix);\n#endif';
C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec3 vFogW;
  #ifdef SUNFOG
    uniform vec3 uSun, uSunCol;
  #endif
#endif`;
C.fog_fragment = `#ifdef USE_FOG
  { float fd = length(vFogW); vec3 fc = fogColor;
    #ifdef SUNFOG
      float sd = max(dot(vFogW / fd, uSun), 0.); fc += uSunCol * (pow(sd, 6.) * .055 + pow(sd, 40.) * .07);
    #endif
    float air = 1. - exp(-pow(fd / fogFar, 1.25)); gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, air); }
#endif`;

// ------------------------------------------------------------------ the surface shader
const VERT_PARS = `
attribute vec4 aMat; varying vec4 vMat; varying vec2 vTuv; varying vec4 vInst;
#ifdef USE_INSTANCING
  attribute vec4 aInst;
#endif
#include <common>`;
const VERT_MAIN = `
  vMat = aMat; vTuv = uv; vInst = vec4(0.);
  #ifdef USE_INSTANCING
    vInst = aInst;
  #endif
#include <project_vertex>`;
const FRAG_PARS = `
precision highp sampler2DArray;
uniform sampler2DArray uA, uB; varying vec4 vMat; varying vec2 vTuv; varying vec4 vInst;
mat3 frame(vec3 eye, vec3 n, vec2 uv){
  vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B)), k = d == 0. ? 0. : inversesqrt(d);
  return mat3(T * k, B * k, n);
}
#include <common>`;
const FRAG_MAP = `
  float layer = floor(vMat.x + .5);
  vec2 tuv = vTuv + fract(vInst.w) * vec2(7.3, 3.1);
  vec4 ta = texture(uA, vec3(tuv, layer)), tb = texture(uB, vec3(tuv, layer));
  float glow = step(1.001, max(vColor.r, max(vColor.g, vColor.b)));
  float rough = clamp(tb.b * vMat.y, .04, 1.), metal = vMat.z;
  diffuseColor.rgb = vColor.rgb * ta.rgb * 2.5;
  #ifdef MACRO
    float macro = texture(uA, vec3(tuv * .137 + .31, layer)).g * 2.5;
    diffuseColor.rgb *= mix(1., macro, .55);
  #endif
  if (layer > 9.5 && layer < 10.5) diffuseColor.rgb = vColor.rgb * mix(vec3(dot(ta.rgb, vec3(.33))), ta.rgb, .15) * 2.5; // scanned steel without its blue film
  if (glow > .5) diffuseColor.rgb = vec3(.02);`;

export function surface({ defines = {}, side = THREE.FrontSide, ...rest } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side, ...rest });
  m.defines = { ...m.defines, USE_UV: '', SUNFOG: '', ...defines };
  m.customProgramCacheKey = () => 'surface' + JSON.stringify(defines);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <project_vertex>', VERT_MAIN)
      .replace('#include <color_vertex>', `vColor = vec4(color.rgb, 1.);
        #ifdef USE_INSTANCING_COLOR
          if (aMat.w > .5) vColor.rgb *= instanceColor.rgb;
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_PARS).replace('#include <map_fragment>', FRAG_MAP).replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `
        if (layer > .5) { vec3 tn = vec3(tb.xy * 2. - 1., 0.); tn.z = sqrt(max(.05, 1. - dot(tn.xy, tn.xy))); normal = normalize(frame(-vViewPosition, normal, vTuv) * tn); }`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor.rgb * glow;`);
  };
  return m;
}

export const solidMat = surface();
export const decalMat = surface({ defines: { MACRO: '' }, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

// ------------------------------------------------------------------ loading the scans
export const loadImage = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`Could not load ${url}`)); i.src = url; });
export const asset = (name) => `${import.meta.env.BASE_URL}pbr/${name}`;

export async function loadSurfaces(size, onProgress) {
  const A = new Uint8Array(size * size * 4 * DEPTH), B = new Uint8Array(size * size * 4 * DEPTH), px = size * size * 4;
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const put = (arr, layer) => arr.set(c.getImageData(0, 0, size, size).data, layer * px);
  let n = 0;
  await Promise.all(Array.from({ length: SCANS * 2 }, async (_, i) => {
    const layer = (i >> 1) + 1, b = i & 1, img = await loadImage(asset(`${String(layer).padStart(2, '0')}${b ? 'b' : 'a'}.jpg`));
    c.drawImage(img, 0, 0, size, size); put(b ? B : A, layer); onProgress(++n / (SCANS * 2));
  }));
  A.fill(170, 0, px); for (let i = 3; i < px; i += 4) A[i] = 255;
  for (let i = 0; i < px; i += 4) { B[i] = B[i + 1] = 128; B[i + 2] = 255; B[i + 3] = 255; }
  const make = (data, srgb) => {
    const t = new THREE.DataArrayTexture(data, size, size, DEPTH);
    t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
    return t;
  };
  shared.uA.value = make(A, true); shared.uB.value = make(B, false);
}

// ------------------------------------------------------------------ geometry
const _c = new THREE.Color(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const linear = (c) => (Array.isArray(c) ? c : _c.set(c).toArray());

/** Gives geometry its surface: colour, layer and metre-scaled texture coordinates projected per face. */
export function paint(geo, spec) {
  const g = geo.index ? geo.toNonIndexed() : geo, s = typeof spec === 'object' && !Array.isArray(spec) ? spec : flat(spec);
  const n = g.attributes.position.count, p = g.attributes.position, col = new Float32Array(n * 3), mat = new Float32Array(n * 4), uv = new Float32Array(n * 2), rgb = linear(s.c), k = 1 / (METRES[s.l] || 1);
  for (let i = 0; i < n; i++) { col.set(rgb, i * 3); mat.set([s.l, s.r, s.m, s.t], i * 4); }
  for (let i = 0; i < n; i += 3) {
    _a.fromBufferAttribute(p, i); _b.fromBufferAttribute(p, i + 1).sub(_a); _d.fromBufferAttribute(p, i + 2).sub(_a); _b.cross(_d);
    const x = Math.abs(_b.x), y = Math.abs(_b.y), z = Math.abs(_b.z);
    for (let j = i; j < i + 3; j++) {
      const X = p.getX(j), Y = p.getY(j), Z = p.getZ(j);
      if (y >= x && y >= z) { uv[j * 2] = X * k; uv[j * 2 + 1] = Z * k; } else if (x > z) { uv[j * 2] = Z * k; uv[j * 2 + 1] = Y * k; } else { uv[j * 2] = X * k; uv[j * 2 + 1] = Y * k; }
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Box centred at x,y,z. opts: seg [x,y,z], top (scale of the top face), warp(v), rx/ry/rz. */
export function box(w, h, d, spec, x = 0, y = 0, z = 0, opts = {}) {
  const s = opts.seg || [1, 1, 1], g = new THREE.BoxGeometry(w, h, d, ...s);
  if (opts.faces) { const all = [...g.index.array], keep = []; for (const f of opts.faces) keep.push(...all.slice(f * 6, f * 6 + 6)); g.setIndex(keep); } // 0..5 = +x -x +y -y +z -z
  if (opts.top || opts.warp) {
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (opts.top) { const t = v.y / h + 0.5; v.x *= 1 + (opts.top[0] - 1) * t; v.z *= 1 + (opts.top[1] - 1) * t; }
      if (opts.warp) opts.warp(v);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
  }
  if (opts.rx) g.rotateX(opts.rx);
  if (opts.rz) g.rotateZ(opts.rz);
  if (opts.ry) g.rotateY(opts.ry);
  g.translate(x, y, z);
  return paint(g, spec);
}
/** Cylinder; axis is 'y' | 'x' | 'z'. */
export function cyl(r0, r1, h, spec, x = 0, y = 0, z = 0, axis = 'y', seg = 12) {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, spec);
}
/** Irregular lump of masonry inside a unit cube. */
export function lump(seed, spec, detail = 1) {
  const g = new THREE.IcosahedronGeometry(0.62, detail), p = g.attributes.position, r = Math.sin;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.86 + 0.22 * r(x * 9 + seed) * r(y * 8 + seed * 2) + 0.14 * r(z * 13 + seed * 3);
    p.setXYZ(i, Math.max(-0.46, Math.min(0.46, x * k)), Math.max(-0.42, Math.min(0.42, y * k)), Math.max(-0.46, Math.min(0.46, z * k)));
  }
  g.computeVertexNormals();
  return paint(g, spec);
}
export function merge(parts) { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); return g; }

export function solid(geo, mat = solidMat, shadow = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m; }
export function instances(geo, count, { shadow = true, mat = solidMat } = {}) {
  const g = new THREE.BufferGeometry(); // shares vertex data, owns the per-instance attribute
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  const m = new THREE.InstancedMesh(g, mat, count);
  m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

export function labelTexture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), w, h); // drawn by the CPU: no waiting for the graphics card
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(f.range(lo, hi + 1));
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
