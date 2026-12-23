// Vehicle catalogue, artist-made car models (see README for authors), paint and glass shaders, crush deformation.
// Forward is -Z; origin is the centre of the w*h*l box.
import * as THREE from 'three';
import { clamp, lerp, smooth, shared, loadImage } from './gfx.js';
import BAKED from './cars.json';

// Real-world figures. m tonnes, usd value; sizes come from the models, in metres.
// b0/b1: Campbell crush model, dv = b0 + b1 * crush (m/s, 1/s). Around b1 = 22 matches a family car in a 56 km/h barrier test.
export const TYPES = {
  hatch:     { m: 1.0, usd: 19000, b0: 1.8, b1: 23, colors: [0x0b3a40, 0x8f1414, 0x9aa3ab, 0x1d3f73, 0xb8babc, 0x23262a] },
  sedan:     { m: 1.35, usd: 34000, b0: 2, b1: 22, colors: [0x0d0f12, 0xc9ccce, 0x5d646b, 0x10204a, 0x5c0a10, 0x2f3b34] },
  estate:    { m: 1.6, usd: 27000, b0: 2, b1: 23, colors: [0x0d3a4c, 0x4a3520, 0x6b6a5c, 0x54100f, 0x1c2b1e] },
  suv:       { m: 1.7, usd: 41000, b0: 2, b1: 24, colors: [0xbfc2c4, 0x14161a, 0x3e4a33, 0x5a1a0e, 0x46525e] },
  taxi:      { m: 1.7, usd: 36000, b0: 2, b1: 22, colors: [0xffffff] },
  police:    { m: 1.8, usd: 62000, b0: 2.2, b1: 24, colors: [0xffffff], beacon: true },
  sports:    { m: 1.25, usd: 140000, b0: 2, b1: 24, colors: [0xa30a0a, 0xb9bcbf, 0x1b1d20, 0x12306a] },
  pickup:    { m: 1.6, usd: 48000, b0: 2.2, b1: 24, colors: [0x4a1212, 0x22303c, 0xb9bdc0, 0x101214] },
  van:       { m: 2.1, usd: 42000, b0: 2, b1: 25, colors: [0xb4b7b9, 0x5a2413, 0x1f3550, 0x24382b] },
  ambulance: { m: 3.2, usd: 160000, b0: 2, b1: 23, colors: [0xffffff], beacon: true },
  bus:       { m: 12, usd: 420000, b0: 1.2, b1: 14, colors: [0xffffff] },
  truck:     { m: 5.5, usd: 120000, b0: 1.4, b1: 17, colors: [0xc4c6c7, 0x1f3e66, 0x7a1a14, 0x2c3b2f] },
  tanker:    { w: 2.7, m: 17, usd: 310000, b0: 1.2, b1: 15, colors: [0xffffff], explosive: true },
  wagon:     { w: 3, m: 32, usd: 600000, b0: 0.8, b1: 10, colors: [0xffffff] },
  player:    { m: 1.75, usd: 95000, b0: 2, b1: 24, colors: [0x8c0606] },
};
for (const [k, T] of Object.entries(TYPES)) { const { w, h, l, r } = BAKED.cars[k]; Object.assign(T, { w: T.w ?? w, h, l, r: r || 0.45 }); }

const url = (name) => `${import.meta.env.BASE_URL}cars/${name}`;
const tex = { cA: { value: null }, cB: { value: null } };
const models = {};

// ------------------------------------------------------------------ loading
/** Geometry travels as delta-coded bytes in PNG pixels: images are all a strict content policy lets a page load. */
function decode(type, bytes) {
  const M = BAKED.cars[type]; let o = 0;
  const u16 = (n) => { const a = new Uint16Array(n); let p = 0; for (let i = 0; i < n; i++) { const z = bytes[o + i] | (bytes[o + n + i] << 8); p = (p + ((z >> 1) ^ -(z & 1))) & 65535; a[i] = p; } o += n * 2; return a; };
  const u8 = (n) => { const a = new Uint8Array(n); let p = 0; for (let i = 0; i < n; i++) a[i] = p = (p + bytes[o + i]) & 255; o += n; return a; };
  const s16 = (v) => (v << 16) >> 16, s8 = (v) => (v << 24) >> 24;
  return M.lods.map(([nv, ni, solid, scale]) => {
    const p = [u16(nv), u16(nv), u16(nv)], q = [u8(nv), u8(nv), u8(nv)], t = [u16(nv), u16(nv)], m = u8(nv), index = u16(ni);
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), surf = new Uint8Array(nv * 4), tint = new Uint8Array(nv * 4);
    for (let i = 0; i < nv; i++) {
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = (s16(p[k][i]) / 32767) * scale; nor[i * 3 + k] = s8(q[k][i]) / 127; }
      uv[i * 2] = (s16(t[0][i]) / 32767) * M.uv; uv[i * 2 + 1] = (s16(t[1][i]) / 32767) * M.uv;
      const [la, lb, kind, r, g, b, rough, metal] = M.mats[m[i]];
      surf.set([la, kind, rough, metal], i * 4); tint.set([r, g, b, lb], i * 4);
    }
    const geo = new THREE.BufferGeometry(), at = (n, a, s, norm) => geo.setAttribute(n, new THREE.BufferAttribute(a, s, norm));
    at('position', pos, 3); at('normal', nor, 3); at('uv', uv, 2); at('aSurf', surf, 4); at('aTint', tint, 4); at('aDmg', new Float32Array(nv * 2), 2);
    geo.setIndex(new THREE.BufferAttribute(index, 1)); geo.userData.solid = solid; geo.computeBoundingSphere(); geo.computeBoundingBox();
    // Seams share a position but not texture coordinates, and must keep a common normal once crumpled.
    const seen = new Map(), weld = new Uint16Array(nv);
    for (let i = 0; i < nv; i++) { const k = `${p[0][i] >> 1},${p[1][i] >> 1},${p[2][i] >> 1},${Math.round(nor[i * 3] * 3)},${Math.round(nor[i * 3 + 1] * 3)},${Math.round(nor[i * 3 + 2] * 3)}`; let g = seen.get(k); if (g === undefined) seen.set(k, g = seen.size); weld[i] = g; }
    geo.userData.weld = weld; geo.userData.groups = seen.size;
    return geo;
  });
}

export async function loadVehicles(size, onProgress) {
  const nA = BAKED.have.length, nB = BAKED.detail + 1, px = size * size * 4, A = new Uint8Array(px * nA), B = new Uint8Array(px * nB);
  A.fill(255, 0, px); for (let i = 0; i < px; i += 4) { B[i] = B[i + 1] = 128; B[i + 2] = B[i + 3] = 255; }
  const cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true }), names = Object.keys(TYPES);
  const jobs = [...names.map((n) => ['g', n]), ...BAKED.have.flatMap((h, i) => (h ? [['a', i]] : [])), ...Array.from({ length: BAKED.detail }, (_, i) => ['b', i + 1])]; let done = 0;
  await Promise.all(jobs.map(async ([k, v]) => {
    const img = await loadImage(url(k === 'g' ? `${v}.png` : `${k}${String(v).padStart(2, '0')}.jpg`));
    const w = cv.width = k === 'g' ? img.width : size, h = cv.height = k === 'g' ? img.height : size;
    c.drawImage(img, 0, 0, w, h); const d = c.getImageData(0, 0, w, h).data;
    if (k === 'g') { const raw = new Uint8Array(w * h * 3); for (let i = 0, j = 0; i < d.length; i += 4) { raw[j++] = d[i]; raw[j++] = d[i + 1]; raw[j++] = d[i + 2]; } models[v] = decode(v, raw); }
    else (k === 'a' ? A : B).set(d, v * px);
    onProgress?.(++done / jobs.length);
  }));
  const make = (data, depth, srgb) => {
    const t = new THREE.DataArrayTexture(data, size, size, depth);
    t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.onUpdate = () => { t.onUpdate = null; }; t.needsUpdate = true;
    return t;
  };
  tex.cA.value = make(A, nA, true); tex.cB.value = make(B, nB, false);
}

/** Shared undamaged mesh. lod 0 is the full model with its interior, 1 and 2 are shells for the distance. */
export function vehicleGeometry(type, lod = 0) {
  const g = models[type][lod];
  if (lod === 0 && !g.groups.length) { g.addGroup(0, g.userData.solid, 0); g.addGroup(g.userData.solid, g.index.count - g.userData.solid, 1); }
  return g;
}
/** A copy whose shape and damage can change; everything else stays shared. */
export function ownGeometry(type, lod) {
  const g = vehicleGeometry(type, lod), o = new THREE.BufferGeometry();
  for (const k in g.attributes) o.setAttribute(k, k === 'position' || k === 'normal' || k === 'aDmg' ? g.attributes[k].clone() : g.attributes[k]);
  o.setIndex(g.index); o.groups = g.groups; o.userData = g.userData; o.boundingSphere = g.boundingSphere.clone(); o.boundingSphere.radius += 0.6;
  return o;
}
/** Wheel of a type in metres, hub at the origin and outer face towards +X; far is a simpler one. Null for trains. */
export const wheelGeometry = (type, far) => models[type][far ? 4 : 3] ?? null;
export const wheelSpots = (type) => BAKED.cars[type].spots;

// ------------------------------------------------------------------ paint, trim, glass and damage shader
const mats = new Map();
export function setClearcoat(on) { for (const m of mats.values()) if (!!m.clearcoat !== on) { m.clearcoat = on ? 1 : 0; m.needsUpdate = true; } setClearcoat.on = on; }

const GLSL = `
  precision highp sampler2DArray; uniform sampler2DArray cA, cB, uA; uniform vec3 uPaint; uniform float uNight, uTime; uniform samplerCube uProbe; uniform vec4 uProbeAt;
  varying vec2 vD, vAt; varying vec3 vP; varying vec4 vS, vT;
  float h1(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  vec2 shard(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; vec2 id = i; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = vec2(h1(i + g), h1(i + g + 17.)); float d = length(g + o - f); if (d < a) { b = a; a = d; id = i + g; } else b = min(b, d); } return vec2(b - a, h1(id)); }`;

function material(key, color, glass) {
  if (mats.has(key)) return mats.get(key);
  const m = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, clearcoat: setClearcoat.on ? 1 : 0, clearcoatRoughness: .03, ...(glass && { transparent: true, premultipliedAlpha: true, depthWrite: false }) });
  m.defines = { ...m.defines, USE_UV: '', SUNFOG: '', ...(glass && { GLASS: '' }) };
  m.customProgramCacheKey = () => (glass ? 'vehicle-glass' : 'vehicle');
  const uPaint = { value: new THREE.Color(color) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, tex, { uPaint });
    s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec2 aDmg; attribute vec4 aSurf, aTint; varying vec2 vD, vAt; varying vec3 vP; varying vec4 vS, vT;\n#include <common>')
      .replace('#include <project_vertex>', 'vD = aDmg; vAt = uv; vP = position; vS = vec4(aSurf.xy, aSurf.zw / 255.); vT = vec4(pow(aTint.rgb / 255., vec3(2.2)), aTint.a);\n#include <project_vertex>');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `${GLSL}\n#include <common>`)
      .replace('#include <map_fragment>', `
      vec4 base = texture(cA, vec3(vAt, floor(vS.x + .5))), det = texture(cB, vec3(vAt, floor(vT.a + .5))); int kind = int(vS.y + .5);
      float dmg = clamp(vD.x, 0., 1.), burnt = clamp(vD.y, 0., 1.);
      vec3 fo = normalize(cross(dFdx(vP), dFdy(vP))), ab = abs(fo); vec2 q = ab.x > ab.y && ab.x > ab.z ? vP.zy : ab.y > ab.z ? vP.xz : vP.xy;
      float g1 = texture(uA, vec3(q * 1.7, 14.)).g, g2 = texture(uA, vec3(q * .43 + .4, 11.)).g;
      float metal = step(.5, det.b) * vS.w, rough = (det.b > .5 ? (det.b - .55) / .45 : det.b / .45) * vS.z, coat = 0.;
      vec3 col = base.rgb * vT.rgb, glow = vec3(0.);
      if (kind == 1) {
        // Metallic base coat under lacquer; it chips to bare steel where panels fold.
        col = base.rgb * uPaint; rough = .36; metal = .25; coat = 1.;
        float chip = smoothstep(.74, .84, 1. - g1 + (dmg - 1.) * .3) * step(.04, dmg), worn = smoothstep(.62, .74, 1. - g1 + (dmg - 1.) * .3) * step(.04, dmg);
        col = mix(mix(col, vec3(.2, .19, .18), worn * .55), vec3(.3, .29, .28), chip); coat *= 1. - worn * .6; metal = mix(metal, .85, chip); rough = mix(rough, .5, chip); coat *= 1. - chip;
      }
      #ifndef GLASS
      if (kind == 2) { col = vec3(.012, .015, .017); rough = .03; metal = 0.; coat = 0.; } // distant windows: dark cabin behind
      #endif
      if (kind > 2) {
        rough = .08; metal = 0.; coat = 1.; float on = dmg > .12 ? 0. : 1., lum = dot(base.rgb, vec3(.33)); vec3 hue = kind == 3 ? vec3(1., .93, .8) : kind == 4 ? vec3(1., .035, .015) : kind == 7 ? vec3(.0) : vec3(1., .3, .02);
        if (vS.x < .5) col = kind == 3 ? vec3(.35) : vec3(.3, .01, .008);
        float k = kind == 3 ? mix(.12, 7., uNight) : kind == 4 ? mix(.1, 1.6, uNight) : kind == 5 ? mix(.02, .35, uNight) : 0.;
        if (kind == 6) { float ph = fract(uTime * 1.6 + step(0., vP.x) * .5); k = ph < .1 || (ph > .16 && ph < .26) ? 9. : .05; hue = vP.x < 0. ? vec3(1., .02, .01) : vec3(.02, .09, 1.); col = hue * .3; }
        glow = hue * k * on * (.25 + lum);
      }
      float dirt = clamp(smoothstep(-.1, -.75, vP.y) * g2 * .8 + dmg * .3 * g1, 0., .7) * step(.5, float(kind != 2)); col = mix(col, vec3(.13, .115, .095), dirt * .4); rough = mix(rough, .85, dirt * .5); coat *= 1. - dirt * .7;
      if (kind != 1 && dmg > .05) { float scuff = smoothstep(.7 - dmg * .4, .9 - dmg * .4, 1. - g1); col = mix(col, col * .5 + .03, scuff); rough = mix(rough, .7, scuff * .7); }
      col = mix(col, vec3(.018) + vec3(.09, .04, .02) * smoothstep(.45, .7, g2), burnt * .94); rough = mix(rough, .92, burnt); metal *= 1. - burnt * .7; coat *= 1. - burnt; glow *= 1. - burnt;
      #ifdef GLASS
        // Laminated windscreen: crazes white, then drops out piece by piece.
        rough = .02; metal = 0.; coat = 0.; col = vec3(.01, .016, .015); float cover = .3;
        if (dmg > .05 || burnt > .2) { float br = max(dmg, burnt); vec2 c = shard(q * vec2(34.)), c2 = shard(q * vec2(7.)); if (c2.y < (br - .16) * 2.6) discard; float ln = 1. - smoothstep(0., .1, min(c.x, c2.x * 1.8)); col = mix(col, vec3(.5, .55, .55), ln); rough = mix(rough, .6, ln); cover = mix(cover + .12, .85, ln); }
        col = mix(col, vec3(.02), burnt); cover = mix(cover, .8, burnt * .6);
      #else
        if (!gl_FrontFacing && kind == 1) { col = vec3(.035); rough = .8; metal = 0.; coat = 0.; }
      #endif
      diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, kind == 0 ? .1 : .02, 1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `
      { vec3 e1 = dFdx(vViewPosition), e2 = dFdy(vViewPosition); vec2 t1 = dFdx(vAt), t2 = dFdy(vAt);
        vec3 fl = normalize(cross(e1, e2)); if (dot(fl, normal) < 0.) fl = -fl;
        #ifndef GLASS
        if (vT.a > .5) { vec3 a = cross(normal, e2), b = cross(e1, normal), T = a * t1.x + b * t2.x, B = a * t1.y + b * t2.y; float iv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12)); vec2 n = det.xy * 2. - 1.; normal = normalize(normal + (T * n.x + B * n.y) * iv * faceDirection); }
        #endif
        normal = normalize(mix(normal, fl, clamp(dmg * .8, 0., .3) * step(.5, float(kind != 2)))); // sheet metal folds into creases
        if (kind == 1) { vec2 fk = vec2(h1(floor(q * 900.)), h1(floor(q * 900.) + 9.)) - .5; normal = normalize(normal + vec3(fk, 0.) * .05 * smoothstep(9., 2., length(vViewPosition))); } }`)
      .replace('#include <clearcoat_normal_fragment_begin>', '#ifdef USE_CLEARCOAT\n vec3 clearcoatNormal = normalize(mix(normal, nonPerturbedNormal, kind == 1 && dmg < .03 ? 1. : 0.));\n#endif')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      { // The street itself mirrored in lacquer and glass, from a cube map rendered around the action.
        vec3 rel = cameraPosition + vFogW - uProbeAt.xyz; float near = uProbeAt.w * smoothstep(34., 12., length(rel)) * smoothstep(.75, .4, material.roughness);
        if (near > .01) {
          vec3 R = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float b = dot(rel, R), h = sqrt(max(0., b * b - dot(rel, rel) + 1600.));
          vec3 C = textureLod(uProbe, rel + R * (h - b), material.roughness * 6.5).rgb; radiance = mix(radiance, C, near);
          #ifdef USE_CLEARCOAT
          R = inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix); b = dot(rel, R); h = sqrt(max(0., b * b - dot(rel, rel) + 1600.));
          clearcoatRadiance = mix(clearcoatRadiance, textureLod(uProbe, rel + R * (h - b), .6).rgb, near);
          #endif
        } }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= coat;\n#else\n material.roughness = mix(material.roughness, .12, coat * .6);\n#endif');
    if (glass) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float shine = clamp(max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0., 1.); gl_FragColor = vec4(totalDiffuse * cover + totalSpecular, max(cover, shine * .6));').replace('#include <premultiplied_alpha_fragment>', '');
  };
  mats.set(key, m);
  return m;
}
export const vehicleMaterial = (color) => material(color, color, false);
export const glassMaterial = () => material('glass', 0, true);

// ------------------------------------------------------------------ crush
const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s) - .5; };
const wave = (x, y, z) => { // smooth value noise, so folds are continuous across panels
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = smooth(x - i), b = smooth(y - j), c = smooth(z - k);
  const e = (p, q) => lerp(hash(i, j + p, k + q), hash(i + 1, j + p, k + q), a);
  return lerp(lerp(e(0, 0), e(1, 0), b), lerp(e(0, 1), e(1, 1), b), c);
};
/**
 * Pushes the body in by `depth` metres at local point `at` along unit direction `d` (into the car).
 * Metal ahead of the contact plane moves back; a crumple zone behind it shortens and buckles outwards.
 */
export function crush(geo, at, d, depth, width) {
  const p = geo.attributes.position, nn = geo.attributes.normal, q = geo.attributes.aDmg, zone = Math.max(depth * 1.9, .5), endOn = Math.abs(d.z) > .6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), X = x - at.x, Y = y - at.y, Z = z - at.z;
    const s = X * d.x + Y * d.y + Z * d.z; if (s > zone || s < -1.2) continue;
    const r = Math.hypot(X - s * d.x, (Y - s * d.y) * .6, Z - s * d.z), foot = 1 - smooth((r - width * .45) / (width * .85)); if (foot <= .002) continue;
    const back = s <= 0 ? 1 : 1 - s / zone, move = depth * foot * back, strain = foot * Math.sin(clamp(s / zone) * Math.PI), hard = Math.min(1, depth * 2.6);
    // Sheet metal shortens by pleating: folds run across the push, a hand's width apart, and stand off along the panel's own normal.
    const w = wave(x * 2.3, y * 2.3, z * 2.3), t = (s / .3 + w * 1.6) % 1, pleat = (Math.abs(t < 0 ? t + 1 : t) * 2 - 1), dent = wave(x * 5 + 7, y * 5, z * 5);
    let ax = nn.getX(i), ay = nn.getY(i), az = nn.getZ(i); if (ax * x + ay * (y + .1) + az * z * .2 < 0) { ax = -ax; ay = -ay; az = -az; } // skins and the panels behind them must move together
    const k = ax * d.x + ay * d.y + az * d.z; ax -= k * d.x; ay -= k * d.y; az -= k * d.z;
    let out = (Math.abs(pleat) * 2 - 1) * .055 * hard * strain + dent * .11 * hard * foot;
    if (endOn && ay > .5 && y > 0) out += Math.min(.2, depth * .4) * strain * (1 - Math.min(1, Math.abs(x) * .9) ** 2); // the bonnet tents
    p.setXYZ(i, x + d.x * move + ax * out, y + d.y * move + ay * out, z + d.z * move + az * out);
    q.setX(i, Math.min(1, q.getX(i) + foot * (.2 + .8 * back) * Math.min(1, depth * 2)));
  }
  p.needsUpdate = q.needsUpdate = true;
}
/** Soot and heat damage over the whole body. */
export function scorch(geo, amount) { const q = geo.attributes.aDmg; for (let i = 0; i < q.count; i++) { q.setY(i, Math.min(1, q.getY(i) + amount)); q.setX(i, Math.max(q.getX(i), amount * .5)); } q.needsUpdate = true; }

export function weldNormals(geo) {
  const { weld, groups } = geo.userData, p = geo.attributes.position.array, ix = geo.index.array, n = geo.attributes.normal, sum = new Float32Array(groups * 3);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { const g = weld[ix[i + k]] * 3; sum[g] += x; sum[g + 1] += y; sum[g + 2] += z; }
  }
  for (let i = 0; i < n.count; i++) { const g = weld[i] * 3, l = Math.hypot(sum[g], sum[g + 1], sum[g + 2]) || 1; n.setXYZ(i, sum[g] / l, sum[g + 1] / l, sum[g + 2] / l); }
  n.needsUpdate = true;
}
