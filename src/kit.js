// Artist-made buildings, scanned rocks, plants and street props (see README for authors): loading, shading and fracturing.
import * as THREE from 'three';
import { shared, loadImage, LAYER, rng, clamp } from './gfx.js';
import KIT from './kit.json';

export { KIT };
const models = new Map(), waiting = new Map();
const url = (f) => `${import.meta.env.BASE_URL}kit/${f}`;
export const kit = (name) => models.get(name);

// ------------------------------------------------------------------ loading
/** Geometry travels as delta-coded bytes in PNG pixels: images are all a strict content policy lets a page load. */
function decode(M, bytes) {
  let o = 0;
  const u16 = (n) => { const a = new Uint16Array(n); let p = 0; for (let i = 0; i < n; i++) { const z = bytes[o + i] | (bytes[o + n + i] << 8); p = (p + ((z >> 1) ^ -(z & 1))) & 65535; a[i] = p; } o += n * 2; return a; };
  const u8 = (n) => { const a = new Uint8Array(n); let p = 0; for (let i = 0; i < n; i++) a[i] = p = (p + bytes[o + i]) & 255; o += n; return a; };
  const s16 = (v) => (v << 16) >> 16, s8 = (v) => (v << 24) >> 24;
  return M.lods.map(([nv, ni]) => {
    const p = [u16(nv), u16(nv), u16(nv)], q = [u8(nv), u8(nv), u8(nv)], t = [u16(nv), u16(nv)], m = u8(nv), index = u16(ni);
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), tint = new Uint8Array(nv * 4), mat = new Uint8Array(nv * 4);
    for (let i = 0; i < nv; i++) {
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = (s16(p[k][i]) / 32767) * M.scale; nor[i * 3 + k] = s8(q[k][i]) / 127; }
      uv[i * 2] = (s16(t[0][i]) / 32767) * M.uv; uv[i * 2 + 1] = (s16(t[1][i]) / 32767) * M.uv;
      const [layer, r, g, b, rough, kind] = M.mats[m[i]];
      tint.set([r, g, b, layer < 0 ? 254 : layer], i * 4); mat.set([rough, kind, 0, 0], i * 4);
    }
    return geometry(pos, nor, uv, tint, mat, index);
  });
}
function geometry(pos, nor, uv, tint, mat, index) {
  const g = new THREE.BufferGeometry(), at = (n, a, s, norm) => g.setAttribute(n, new THREE.BufferAttribute(a, s, norm));
  at('position', pos, 3); at('normal', nor, 3); at('uv', uv, 2); at('aTint', tint, 4, true); at('aSurf', mat, 4);
  if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/** Turns geometry built in code (see gfx.js) into a kit model, so it breaks the same way the buildings do. */
export function adopt(name, src, core) {
  const g = src.index ? src.toNonIndexed() : src, n = g.attributes.position.count, C = g.attributes.color, A = g.attributes.aMat, tint = new Uint8Array(n * 4), mat = new Uint8Array(n * 4), index = new Uint32Array(n);
  for (let i = 0; i < n; i++) { index[i] = i; for (let k = 0; k < 3; k++) tint[i * 4 + k] = Math.round(255 * Math.min(1, C.getComponent(i, k)) ** (1 / 2.2)); tint[i * 4 + 3] = 254; mat.set([Math.round(A.getY(i) * 255), 2 + Math.round(A.getZ(i) * 200), A.getX(i) < 16 ? A.getX(i) : 0, 0], i * 4); }
  const geo = geometry(g.attributes.position.array, g.attributes.normal.array, g.attributes.uv.array, tint, mat, index), b = geo.boundingBox, one = (srgb) => ({ value: texture(new Uint8Array([255, 255, 255, 255]), 1, 1, srgb) }), maps = { kA: one(true), kB: one(false) };
  const m = { name, kind: 'building', core, plain: true, size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], geo: [geo], maps, mat: material(maps, { building: true }) };
  m.drop = () => { geo.dispose(); m.broken?.geo.dispose(); maps.kA.value.dispose(); maps.kB.value.dispose(); m.mat.dispose(); }; return m;
}

const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
const pixels = (img, w = img.width, h = img.height) => { cv.width = w; cv.height = h; ctx.drawImage(img, 0, 0, w, h); return ctx.getImageData(0, 0, w, h).data; };
function texture(data, size, depth, srgb) {
  const t = new THREE.DataArrayTexture(data, size, size, depth);
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
let budget = 1024;
export const setKitSize = (n) => { budget = n; };
async function load(name) {
  const M = KIT[name], n = Math.max(1, M.n), size = Math.min(budget, M.px), px = size * size * 4;
  const [g, ...layers] = await Promise.all([loadImage(url(`${name}.png`)), ...Array.from({ length: M.n * 2 }, (_, i) => loadImage(url(`${name}-${i & 1 ? 'b' : 'a'}${i >> 1}.jpg`)))]);
  const d = pixels(g), raw = new Uint8Array((d.length / 4) * 3); for (let i = 0, j = 0; i < d.length; i += 4) { raw[j++] = d[i]; raw[j++] = d[i + 1]; raw[j++] = d[i + 2]; }
  const lods = decode(M, raw), A = new Uint8Array(px * n), B = new Uint8Array(px * n);
  layers.forEach((img, i) => (i & 1 ? B : A).set(pixels(img, size, size), (i >> 1) * px));
  if (!M.n) { A.fill(255); for (let i = 0; i < px; i += 4) { B[i] = B[i + 1] = 128; B[i + 2] = B[i + 3] = 255; } }
  const maps = { kA: { value: texture(A, size, n, true) }, kB: { value: texture(B, size, n, false) } }, leafy = M.mats.some((m) => m[5] === 1);
  const mat = material(maps, { stone: /^(cliff|boulder|coast)/.test(name), leafy, building: M.kind === 'building' });
  models.set(name, { name, ...M, geo: lods, maps, mat, leafy, depth: leafy ? depthMaterial(maps) : undefined });
}
/** Loads models that are not in memory yet and drops the ones a map no longer needs. */
export async function loadKit(names, onProgress) {
  const want = [...new Set(names)]; let done = 0;
  for (const [n, m] of models) if (!want.includes(n)) { m.geo.forEach((g) => g.dispose()); m.maps.kA.value.dispose(); m.maps.kB.value.dispose(); m.mat.dispose(); m.depth?.dispose(); m.centred?.forEach((g) => g.dispose()); m.broken?.geo.dispose(); models.delete(n); }
  await Promise.all(want.map(async (n) => {
    if (!models.has(n)) { if (!waiting.has(n)) waiting.set(n, load(n).finally(() => waiting.delete(n))); await waiting.get(n); }
    onProgress?.(++done / want.length);
  }));
}

// ------------------------------------------------------------------ poses of loose fragments, one pair of texels each
const POSES = 128;
export const poses = new THREE.DataTexture(new Float32Array(POSES * POSES * 4), POSES, POSES, THREE.RGBAFormat, THREE.FloatType);
export const MAX_POSES = (POSES * POSES) / 2;
const uPose = { value: poses };

// ------------------------------------------------------------------ shading
const POSE = `
  #ifdef PIECES
    attribute float aSlot; uniform highp sampler2D uPose; uniform float uBase; varying float vLoose;
    vec4 poseAt(float i){ float k = i * 2.; return texelFetch(uPose, ivec2(int(mod(k, ${POSES}.)), int(floor(k / ${POSES}.))), 0); }
    vec4 quatAt(float i){ float k = i * 2. + 1.; return texelFetch(uPose, ivec2(int(mod(k, ${POSES}.)), int(floor(k / ${POSES}.))), 0); }
    vec3 turn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  #endif`;
const WIND = `
  #ifdef LEAFY
    { vec3 at = vec3(0.);
      #ifdef USE_INSTANCING
        at = instanceMatrix[3].xyz;
      #endif
      float h = max(position.y, 0.), g = sin(uTime * .9 + at.x * .08 + at.z * .06) * .5 + .5;
      transformed.xz += vec2(.6, .35) * (g * .012 + sin(uTime * 2.1 + at.x + h * .4) * .006) * min(h, 14.);
      if (aSurf.y > .5 && aSurf.y < 1.5) transformed += sin(uTime * vec3(5.1, 4.3, 5.9) + position.yzx * 3. + at.zxy) * .018 * (.4 + g); }
  #endif`;

function material(maps, { leafy, building, pieces, stone }) {
  const m = new THREE.MeshStandardMaterial({ side: leafy || building ? THREE.DoubleSide : THREE.FrontSide }), defines = { USE_UV: '', SUNFOG: '', ...(leafy && { LEAFY: '' }), ...(stone && { STONE: '' }), ...(building && { BUILDING: '' }), ...(pieces && { PIECES: '' }) };
  m.defines = { ...m.defines, ...defines };
  m.customProgramCacheKey = () => 'kit' + JSON.stringify(defines);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, maps, pieces && { uPose, uBase: { value: 0 } }); m.userData.uniforms = s.uniforms;
    s.vertexShader = s.vertexShader.replace('#include <common>', `attribute vec4 aTint, aSurf; varying vec4 vTint, vSurf; varying vec2 vTuv; varying vec3 vWp, vWn; varying float vTone; uniform float uTime; ${POSE}\n#include <common>`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #ifdef PIECES
          vec4 pq = quatAt(uBase + aSlot), pp = poseAt(uBase + aSlot); objectNormal = turn(pq, objectNormal); vLoose = pp.w;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTint = aTint; vSurf = aSurf; vTuv = uv; vTone = 1.; ${WIND}
        #ifdef PIECES
          transformed = pp.w < -.5 ? vec3(0.) : turn(pq, transformed) + pp.xyz;
        #endif`)
      .replace('#include <project_vertex>', `
        { vec4 w = vec4(transformed, 1.); vec3 n = objectNormal;
        #ifdef USE_INSTANCING
          w = instanceMatrix * w; n = mat3(instanceMatrix) * n; vTone = .8 + .4 * fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 437.5);
        #endif
        vWp = (modelMatrix * w).xyz; vWn = mat3(modelMatrix) * n; }
        #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `
      precision highp sampler2DArray; uniform sampler2DArray kA, kB, uA, uB; uniform float uNight; uniform samplerCube uProbe; uniform vec4 uProbeAt, uLeaf; uniform vec3 uFrost, uScan;
      varying vec4 vTint, vSurf; varying vec2 vTuv; varying vec3 vWp, vWn; varying float vTone;
      #ifdef PIECES
        varying float vLoose;
      #endif
      float h1(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      mat3 frame(vec3 eye, vec3 n, vec2 uv){ vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 s0 = dFdx(uv), s1 = dFdy(uv); vec3 a = cross(q1, n), b = cross(n, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float d = max(dot(T, T), dot(B, B)), k = d == 0. ? 0. : inversesqrt(d); return mat3(T * k, B * k, n); }
      #include <common>`)
      .replace('#include <map_fragment>', `
        float layer = floor(vTint.a * 255. + .5), scan = floor(vSurf.z + .5), rough, metal = vSurf.y > 1.5 ? (vSurf.y - 2.) / 200. : 0., pane = 0.; vec3 tb, room = vec3(0.); bool leaf = vSurf.y > .5 && vSurf.y < 1.5;
        vec3 tint = pow(vTint.rgb, vec3(2.2));
        if (scan > .5) { tb = texture(uB, vec3(vTuv, scan)).rgb; diffuseColor.rgb = tint * texture(uA, vec3(vTuv, scan)).rgb * 2.5; rough = max(tb.b, .7); }
        else if (layer > 250.) { tb = vec3(.5, .5, 1.); diffuseColor.rgb = tint; rough = vSurf.x / 255.; }
        else {
          tb = texture(kB, vec3(vTuv, layer)).rgb; if (leaf && tb.b < .14) discard;
          diffuseColor.rgb = tint * texture(kA, vec3(vTuv, layer)).rgb; rough = clamp((tb.b - .28) / .72, 0., 1.); pane = smoothstep(.5, .3, rough); rough *= vSurf.x / 255.;
        }
        #ifdef BUILDING
          if (scan < .5 && layer < 250.) {
            // Close up a facade photo runs out of detail: grain from the scans takes over, fading with distance.
            float near = smoothstep(45., 6., distance(vWp, cameraPosition)); vec3 an = abs(normalize(vWn)); vec2 q = an.y > .6 ? vWp.xz : an.x > an.z ? vWp.zy : vWp.xy;
            pane *= step(an.y, .4);
            diffuseColor.rgb *= mix(1., texture(uA, vec3(q * .55, 2.)).g * 2.5, .55 * near * (1. - pane)); tb.xy += (texture(uB, vec3(q * .55, 4.)).xy - .5) * .5 * near * (1. - pane);
            diffuseColor.rgb *= mix(1., texture(uA, vec3(q * .031, 14.)).g * 2.5, .35); // years of rain and soot
            rough = mix(max(rough, .55), .08, pane);
            vec2 cell = floor(q / vec2(2.6, 3.1)); float on = step(.52, h1(cell + 3.)) * uNight * smoothstep(.2, .1, dot(diffuseColor.rgb, vec3(.33))); vec2 wf = fract(q / vec2(2.6, 3.1)); room = pane * on * mix(vec3(.62, .34, .13), vec3(.36, .42, .46), step(.82, h1(cell + 9.))) * (.25 + .9 * h1(cell + 1.)) * mix(.45, 1.15, wf.y) * (.6 + 6. * diffuseColor.g);
          }
        #endif
        #ifdef STONE
          diffuseColor.rgb *= uScan;
        #endif
        if (leaf) { rough = .8; float lg = dot(diffuseColor.rgb, vec3(.3, .6, .1)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lg), uLeaf.w) * uLeaf.rgb * vTone; }
        #ifdef PIECES
          if (vLoose > .5) { float dirt = texture(uA, vec3(vTuv * .7 + vWp.xz * .02, 14.)).g * 2.5; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.3, .27, .235) * dirt, .52); rough = max(rough, .75); room = vec3(0.); }
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .81, .86), smoothstep(.35, .8, normalize(vWn).y) * uFrost.x);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, .04, 1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_begin>', leafy ? `#include <normal_fragment_begin>\n if (leaf && !gl_FrontFacing) normal = -normal;` : '#include <normal_fragment_begin>')
      .replace('#include <normal_fragment_maps>', `if (!leaf && layer < 250.) { vec3 tn = vec3(tb.xy * 2. - 1., 0.); tn.z = sqrt(max(.05, 1. - dot(tn.xy, tn.xy))); normal = normalize(frame(-vViewPosition, normal, vTuv) * tn); }
        if (pane > .5) normal = normalize(normal + (h1(floor(vWp.xz * .9 + vWp.y * .7)) - .5) * .02);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += room;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (leaf) { // sun shining through thin leaves
          vec3 sv = normalize((viewMatrix * vec4(uSun, 0.)).xyz); float back = pow(max(dot(-geometryViewDir, sv), 0.), 3.);
          float lit = 1.;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            lit = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
          #endif
          reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * (back * .5 + .06) * lit * vec3(1.05, 1., .5) * .42; reflectedLight.directSpecular *= .25; reflectedLight.indirectSpecular *= .12; reflectedLight.indirectDiffuse *= .5 + .5 * clamp(normalize(vWn).y * .6 + .5, 0., 1.); }
        if (pane > .3 && uProbeAt.w > .5) { vec3 wr = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); reflectedLight.indirectSpecular *= mix(1., 1.6, pane); }`);
  };
  return m;
}
function depthMaterial(maps, pieces) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); if (pieces) m.defines = { PIECES: '' }; else m.defines = { LEAFY: '' };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, maps, pieces && { uPose, uBase: { value: 0 } }); m.userData.uniforms = s.uniforms;
    s.vertexShader = s.vertexShader.replace('#include <common>', `attribute vec4 aTint, aSurf; varying vec3 vL; uniform float uTime; ${POSE}\n#include <common>`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vL = vec3(uv, aSurf.y > .5 && aSurf.y < 1.5 ? floor(aTint.a * 255. + .5) : -1.); ${WIND}
        #ifdef PIECES
          vec4 pq = quatAt(uBase + aSlot), pp = poseAt(uBase + aSlot); transformed = pp.w < -.5 ? vec3(0.) : turn(pq, transformed) + pp.xyz; vLoose = 0.;
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', 'precision highp sampler2DArray; uniform sampler2DArray kB; varying vec3 vL;\n#include <common>').replace('#include <map_fragment>', 'if (vL.z > -.5 && texture(kB, vL).b < .14) discard;');
  };
  m.customProgramCacheKey = () => 'kitdepth' + !!pieces;
  return m;
}
/** A speck that wears the material of building fragments, so its shaders are compiled long before the first wall falls. */
export function pieceSpeck(model) {
  const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2], ['aTint', 4], ['aSurf', 4], ['aSlot', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), n));
  const m = pieceMesh({ maps: model.maps, broken: { geo: g } }, 0); m.userData.speck = true; return m;
}
/** Mesh that shows the fragments of one building; `base` is its first pose slot. */
export function pieceMesh(model, base) {
  const own = (m) => { // same program for all, but every building reads its own stretch of poses
    const f = m.onBeforeCompile; m.onBeforeCompile = (s) => { f(s); s.uniforms.uBase = { value: base }; }; return m;
  };
  const mesh = new THREE.Mesh(model.broken.geo, own(material(model.maps, { building: true, pieces: true })));
  mesh.customDepthMaterial = own(depthMaterial(model.maps, true)); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------------------------ fracture
// The building is cut along the borders of a warped 3D Voronoi pattern. Every cell ("shard") keeps its slice of the facade, gains real wall
// thickness with raw masonry along the crack, and carries its bit of floor and inner wall. Neighbouring shards are grouped into bigger pieces:
// pieces come loose first, and break up into their shards when they land.
const CORE = { brick: ['brick', [122, 92, 80], 0.3, 1.9], stone: ['concrete', [176, 164, 142], 0.4, 2.1], concrete: ['concrete', [150, 146, 138], 0.24, 2.3], timber: ['plaster', [170, 156, 130], 0.2, 1.1], steel: ['metal', [110, 90, 75], 0.05, 4] };
const F = 14; // floats per vertex: position 3, warped position 3, normal 3, uv 2, tint index, scan flag, cut flag

export function fracture(model) {
  if (model.broken) return model.broken;
  const geo = model.geo[0], [W, H, D] = model.size, min = geo.boundingBox.min, P = geo.attributes.position.array, N = geo.attributes.normal.array, UV = geo.attributes.uv.array, TI = geo.attributes.aTint.array, SU = geo.attributes.aSurf.array, I = geo.index.array;
  const r = rng(model.name.length * 977 + Math.round(H * 100)), [coreName, coreTint, thick, density] = CORE[model.core] || CORE.concrete;
  const area = 2 * (W * H + D * H) + W * D, s = Math.max(1.75, Math.cbrt((W * H * D) / (model.plain ? 9000 : 420)), model.plain ? 2.7 : Math.sqrt(area / 330));
  const nx = Math.max(1, Math.round(W / s)), ny = Math.max(1, Math.round(H / (s * 0.92))), nz = Math.max(1, Math.round(D / s)), sx = W / nx, sy = H / ny, sz = D / nz;
  // seeds, staggered like bricks so no crack runs straight through
  const seeds = []; for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) seeds.push([min.x + (i + 0.5 + (r() - 0.5) * 0.8 + (j & 1 ? 0.22 : -0.22)) * sx, min.y + (j + 0.5 + (r() - 0.5) * 0.7) * sy, min.z + (k + 0.5 + (r() - 0.5) * 0.8 + (j & 1 ? -0.2 : 0.2)) * sz]);
  const cellOf = (v, n, lo, d) => Math.min(n - 1, Math.max(0, Math.floor((v - lo) / d))), S2 = (2.3 * Math.max(sx, sy, sz)) ** 2;
  const near = seeds.map((a, i) => { const [ci, cj, ck] = [i % nx, Math.floor(i / (nx * nz)), Math.floor(i / nx) % nz], l = []; for (let j = Math.max(0, cj - 2); j <= Math.min(ny - 1, cj + 2); j++) for (let k = Math.max(0, ck - 2); k <= Math.min(nz - 1, ck + 2); k++) for (let q = Math.max(0, ci - 2); q <= Math.min(nx - 1, ci + 2); q++) { const o = (j * nz + k) * nx + q; if (o !== i) { const b = seeds[o], d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < S2) l.push([d, o]); } } return l.sort((x, y) => x[0] - y[0]).slice(0, 30).map((x) => x[1]); });
  const nearest = (x, y, z) => { let c = (cellOf(y, ny, min.y, sy) * nz + cellOf(z, nz, min.z, sz)) * nx + cellOf(x, nx, min.x, sx), d = (seeds[c][0] - x) ** 2 + (seeds[c][1] - y) ** 2 + (seeds[c][2] - z) ** 2; for (;;) { let best = c; for (const o of near[c]) { const b = seeds[o], e = (b[0] - x) ** 2 + (b[1] - y) ** 2 + (b[2] - z) ** 2; if (e < d) { d = e; best = o; } } if (best === c) return c; c = best; } };
  const f1 = 2.9 / s, f2 = 7.3 / s, wa = s * 0.16, wb = s * 0.07, warp = (v) => { const [x, y, z] = v; v[3] = x + wa * Math.sin(y * f1 + z * f1 * 0.7) + wb * Math.sin(y * f2 + x * 5.1); v[4] = y + wa * Math.sin(x * f1 * 1.1 + z * f1) + wb * Math.sin(x * f2 + z * f2 * 1.3); v[5] = z + wa * Math.sin(y * f1 * 0.9 + x * f1 + 2) + wb * Math.sin(y * f2 * 1.1 + z * 4.7); return v; };

  const cells = seeds.map(() => ({ v: [], tint: [], area: 0, vol: 0, pts: [] }));
  const mid = (a, b, t = 0.5) => { const o = new Array(F); for (let k = 0; k < F; k++) o[k] = a[k] + (b[k] - a[k]) * t; o[11] = a[11]; o[12] = a[12]; o[13] = 0; return o; };
  let LEN = s * 0.75;
  const emit = (c, poly, n, t) => {
    const C = cells[c], push = (v, nx1, ny1, nz1, u, w, src, scan) => C.v.push(v[0], v[1], v[2], nx1, ny1, nz1, u, w, src, scan);
    for (let k = 1; k < poly.length - 1; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) push(v, v[6], v[7], v[8], v[9], v[10], v[11], v[12]);
    let ax = 0, ay = 0, az = 0; for (let k = 1; k < poly.length - 1; k++) { const [a, b, d] = [poly[0], poly[k], poly[k + 1]], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; ax += uy * vz - uz * vy; ay += uz * vx - ux * vz; az += ux * vy - uy * vx; }
    const ar = Math.hypot(ax, ay, az) / 2; for (const v of poly) C.pts.push(v[0], v[1], v[2]);
    if (!t) return; C.area += ar; C.vol += ar * t;
    const off = (v) => [v[0] - n[0] * t, v[1] - n[1] * t, v[2] - n[2] * t], horizontal = Math.abs(n[1]) > 0.7, flat = Math.abs(n[0]) > Math.abs(n[2]);
    // inner face: plaster on walls, bare ceiling under floors
    for (let k = 1; k < poly.length - 1; k++) for (const v of [poly[0], poly[k + 1], poly[k]]) { const o = off(v); push(o, -n[0], -n[1], -n[2], (horizontal ? o[0] : flat ? o[2] : o[0]) * 0.3, (horizontal ? o[2] : o[1]) * 0.3, horizontal ? -2 : -3, horizontal ? LAYER.concrete : LAYER.plaster); }
    for (const v of poly) { const o = off(v); C.pts.push(o[0], o[1], o[2]); }
    poly.forEach((a, k) => { // raw masonry along the crack
      if (!a[13]) return; const b = poly[(k + 1) % poly.length], ao = off(a), bo = off(b), ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], l = Math.hypot(ex, ey, ez); if (l < 1e-4) return;
      let mx = ey * n[2] - ez * n[1], my = ez * n[0] - ex * n[2], mz = ex * n[1] - ey * n[0]; const q = Math.hypot(mx, my, mz) || 1; mx /= q; my /= q; mz /= q;
      const u0 = (a[0] + a[1] + a[2]) * 0.5, u1 = u0 + l * 0.5, w = t * 0.5, layer = LAYER[coreName];
      for (const [v, u, g] of [[a, u0, 0], [ao, u0, w], [b, u1, 0], [b, u1, 0], [ao, u0, w], [bo, u1, w]]) push(v, mx, my, mz, u, g, -1, layer);
    });
  };
  const clip = (poly, A, B) => { // keep what is nearer to seed A than to seed B
    const a = seeds[A], b = seeds[B], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], m = ((a[0] + b[0]) * dx + (a[1] + b[1]) * dy + (a[2] + b[2]) * dz) / 2, d = poly.map((v) => v[3] * dx + v[4] * dy + v[5] * dz - m);
    if (d.every((q) => q <= 0)) return poly; if (d.every((q) => q >= 0)) return null;
    const o = []; for (let k = 0; k < poly.length; k++) { const n = (k + 1) % poly.length, p = poly[k], q = poly[n], dp = d[k], dq = d[n]; if (dp <= 0) { o.push(p); if (dq > 0) { const i = mid(p, q, dp / (dp - dq)); i[13] = 1; o.push(i); } } else if (dq <= 0) { const i = mid(p, q, dp / (dp - dq)); i[13] = p[13]; o.push(i); } }
    return o.length > 2 ? o : null;
  };
  const cut = (a, b, c, t, depth = 0) => {
    const l = [[a, b], [b, c], [c, a]].map(([p, q]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2), m = Math.max(...l);
    if (m > LEN * LEN && depth < 12) { const k = l.indexOf(m), [p, q, o] = k === 0 ? [a, b, c] : k === 1 ? [b, c, a] : [c, a, b], h = warp(mid(p, q)); cut(p, h, o, t, depth + 1); cut(h, q, o, t, depth + 1); return; }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], q = Math.hypot(...n); if (q < 1e-7) return; n[0] /= q; n[1] /= q; n[2] /= q;
    const ids = [a, b, c].map((v) => nearest(v[3], v[4], v[5])); if (ids[0] === ids[1] && ids[1] === ids[2]) { emit(ids[0], [a, b, c], n, t); return; }
    const list = new Set(ids); for (const [p, w] of [[a, b], [b, c], [c, a]]) list.add(nearest((p[3] + w[3]) / 2, (p[4] + w[4]) / 2, (p[5] + w[5]) / 2)); list.add(nearest((a[3] + b[3] + c[3]) / 3, (a[4] + b[4] + c[4]) / 3, (a[5] + b[5] + c[5]) / 3));
    for (const A of list) { let poly = [a, b, c].map((v) => { const o = v.slice(); o[13] = 0; return o; }); for (const B of near[A]) { poly = clip(poly, A, B); if (!poly) break; } if (poly) emit(A, poly, n, t); }
  };
  // the shell
  const vert = (i) => { const v = new Array(F).fill(0); v[0] = P[i * 3]; v[1] = P[i * 3 + 1]; v[2] = P[i * 3 + 2]; v[6] = N[i * 3]; v[7] = N[i * 3 + 1]; v[8] = N[i * 3 + 2]; v[9] = UV[i * 2]; v[10] = UV[i * 2 + 1]; v[11] = i; return warp(v); };
  const gw = Math.ceil(W) + 1, gd = Math.ceil(D) + 1, roof = new Float32Array(gw * gd);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [vert(I[t]), vert(I[t + 1]), vert(I[t + 2])];
    const ar = Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    cut(a, b, c, ar > 0.35 ? thick : 0);
    const x0 = Math.floor(Math.min(a[0], b[0], c[0]) - min.x), x1 = Math.ceil(Math.max(a[0], b[0], c[0]) - min.x), z0 = Math.floor(Math.min(a[2], b[2], c[2]) - min.z), z1 = Math.ceil(Math.max(a[2], b[2], c[2]) - min.z), dn = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(dn) > 1e-5) for (let z = Math.max(0, z0); z <= Math.min(gd - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(gw - 1, x1); x++) { const X = x + min.x, Z = z + min.z, u = ((b[2] - c[2]) * (X - c[0]) + (c[0] - b[0]) * (Z - c[2])) / dn, w = ((c[2] - a[2]) * (X - c[0]) + (a[0] - c[0]) * (Z - c[2])) / dn; if (u >= -0.01 && w >= -0.01 && u + w <= 1.01) { const y = u * a[1] + w * b[1] + (1 - u - w) * c[1]; if (y > roof[z * gw + x]) roof[z * gw + x] = y; } }
  }
  // floors and inner walls: only seen once the building is torn open
  if (model.core !== 'steel' && !model.plain) {
    LEN = s * 1.25;
    const top = (x, z) => roof[Math.min(gd - 1, Math.max(0, Math.round(z - min.z))) * gw + Math.min(gw - 1, Math.max(0, Math.round(x - min.x)))], storey = H > 45 ? 6.4 : H > 24 ? 4.6 : 3.3, g = Math.max(2.2, s * 1.05), inset = thick + 0.25;
    const quad = (p, n, u, w, scan, code, t) => { const v = p.map((q) => { const o = new Array(F).fill(0); o[0] = q[0]; o[1] = q[1]; o[2] = q[2]; o[6] = n[0]; o[7] = n[1]; o[8] = n[2]; o[9] = u(q); o[10] = w(q); o[11] = code; o[12] = scan; return warp(o); }); cut(v[0], v[1], v[2], t); cut(v[0], v[2], v[3], t); };
    const X0 = min.x + inset, Z0 = min.z + inset, mxn = Math.max(1, Math.round((W - 2 * inset) / g)), mzn = Math.max(1, Math.round((D - 2 * inset) / g)), gx = (W - 2 * inset) / mxn, gz = (D - 2 * inset) / mzn;
    for (let y = storey; y < H - 1.4; y += storey) for (let i = 0; i < mxn; i++) for (let k = 0; k < mzn; k++) {
      const x = X0 + i * gx, z = Z0 + k * gz, ok = [[x, z], [x + gx, z], [x, z + gz], [x + gx, z + gz], [x + gx / 2, z + gz / 2]].every(([a, b]) => top(a, b) > y + 1); if (!ok) continue;
      quad([[x, y, z], [x, y, z + gz], [x + gx, y, z + gz], [x + gx, y, z]], [0, 1, 0], (q) => q[0] * 0.4, (q) => q[2] * 0.4, LAYER.planks, -4, 0.24);
    }
    const walls = []; for (let q = 1; q < Math.max(2, Math.round(W / 7)); q++) walls.push([0, min.x + (W * q) / Math.max(2, Math.round(W / 7))]); for (let q = 1; q < Math.max(2, Math.round(D / 8)); q++) walls.push([1, min.z + (D * q) / Math.max(2, Math.round(D / 8))]);
    for (let y = 0; y < H - 2; y += storey) for (const [ax, at] of walls) for (let i = 0; i < (ax ? mxn : mzn); i++) {
      const p = ax ? X0 + i * gx : Z0 + i * gz, l = ax ? gx : gz, h = Math.min(storey - 0.02, H - y - 0.4); if (r() < 0.22) continue;
      const A = ax ? [p, at] : [at, p], B = ax ? [p + l, at] : [at, p + l]; if (top(...A) < y + h || top(...B) < y + h) continue;
      quad([[A[0], y, A[1]], [B[0], y, B[1]], [B[0], y + h, B[1]], [A[0], y + h, A[1]]], ax ? [0, 0, 1] : [-1, 0, 0], (q) => (ax ? q[0] : q[2]) * 0.4, (q) => q[1] * 0.4, LAYER.plaster, Math.floor(y / storey) & 1 ? -5 : -3, 0.14);
    }
  }
  // ---- pack shards, then group them into pieces
  const live = cells.map((c, i) => [c, i]).filter(([c]) => c.v.length), total = live.reduce((n, [c]) => n + c.v.length / 10, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2), tint = new Uint8Array(total * 4), mat = new Uint8Array(total * 4), slot = new Float32Array(total);
  const PAINT = { [-1]: coreTint, [-2]: [150, 145, 136], [-3]: [188, 178, 160], [-4]: [140, 112, 84], [-5]: [150, 162, 158] }, at = new Map(); let o = 0;
  const shards = live.map(([c, i], n) => {
    at.set(i, n); const b0 = [1e9, 1e9, 1e9], b1 = [-1e9, -1e9, -1e9];
    for (let k = 0; k < c.v.length; k += 10, o++) {
      for (let q = 0; q < 3; q++) { pos[o * 3 + q] = c.v[k + q]; nor[o * 3 + q] = c.v[k + 3 + q]; if (c.v[k + q] < b0[q]) b0[q] = c.v[k + q]; if (c.v[k + q] > b1[q]) b1[q] = c.v[k + q]; }
      uv[o * 2] = c.v[k + 6]; uv[o * 2 + 1] = c.v[k + 7]; slot[o] = n; const src = c.v[k + 8], scan = c.v[k + 9];
      if (src >= 0) { tint.set(TI.subarray(src * 4, src * 4 + 4), o * 4); mat.set([SU[src * 4], SU[src * 4 + 1], 0, 0], o * 4); } else { tint.set([...PAINT[src], 0], o * 4); mat.set([255, 0, scan, 0], o * 4); }
    }
    return { cell: i, m: Math.max(0.05, c.vol * density), hull: extremes(c.pts), c: b0.map((v, q) => (v + b1[q]) / 2), half: b0.map((v, q) => Math.max(0.06, (b1[q] - v) / 2)), low: b0[1] };
  });
  const S = s * (model.plain ? 1.9 : 1.55), px = Math.max(1, Math.round(W / S)), py = Math.max(1, Math.round(H / S)), pz = Math.max(1, Math.round(D / S)), roots = [];
  for (let j = 0; j < py; j++) for (let k = 0; k < pz; k++) for (let i = 0; i < px; i++) roots.push([min.x + ((i + 0.5 + (r() - 0.5) * 0.6) * W) / px, min.y + ((j + 0.5 + (r() - 0.5) * 0.5) * H) / py, min.z + ((k + 0.5 + (r() - 0.5) * 0.6) * D) / pz]);
  const pieces = roots.map(() => []); shards.forEach((q, n) => { let b = 0, d = 1e9; roots.forEach((g, i) => { const e = (g[0] - q.c[0]) ** 2 + (g[1] - q.c[1]) ** 2 + (g[2] - q.c[2]) ** 2; if (e < d) { d = e; b = i; } }); pieces[b].push(n); });
  const out = pieces.filter((l) => l.length).map((l) => {
    const pts = l.flatMap((n) => [...shards[n].hull]), b0 = [1e9, 1e9, 1e9], b1 = [-1e9, -1e9, -1e9]; for (let k = 0; k < pts.length; k++) { b0[k % 3] = Math.min(b0[k % 3], pts[k]); b1[k % 3] = Math.max(b1[k % 3], pts[k]); }
    return { shards: l, m: Math.min(l.reduce((m, n) => m + shards[n].m, 0), 0.45 * (b1[0] - b0[0]) * (b1[1] - b0[1]) * (b1[2] - b0[2]) + 0.1), hull: extremes(pts), c: b0.map((v, q) => (v + b1[q]) / 2), half: b0.map((v, q) => Math.max(0.1, (b1[q] - v) / 2)), low: b0[1], near: new Set() };
  });
  const owner = new Int32Array(shards.length); out.forEach((p, i) => p.shards.forEach((n) => { owner[n] = i; }));
  shards.forEach((q, n) => { for (const c of near[q.cell].slice(0, 14)) { const k = at.get(c); if (k !== undefined && owner[k] !== owner[n]) { out[owner[n]].near.add(owner[k]); out[owner[k]].near.add(owner[n]); } } });
  const g = geometry(pos, nor, uv, tint, mat, null); g.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1));
  return (model.broken = { geo: g, shards, pieces: out, ground: min.y });
}

const DIRS = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push([x, y, z]);
/** The outermost points of a cloud: plenty for a convex collision shape. */
function extremes(p) {
  const pick = new Set(); for (const [x, y, z] of DIRS) { let b = 0, d = -1e9; for (let i = 0; i < p.length; i += 3) { const e = p[i] * x + p[i + 1] * y + p[i + 2] * z; if (e > d) { d = e; b = i; } } pick.add(b); }
  const o = new Float32Array(pick.size * 3); let k = 0; for (const i of pick) { o[k++] = p[i]; o[k++] = p[i + 1]; o[k++] = p[i + 2]; } return o;
}
export { clamp };
