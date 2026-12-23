// The country around the road: eroded hills, mountains, sea, and grass that bends in the wind right up to the tarmac.
import * as THREE from 'three';
import { shared, lerp, smooth, clamp } from './gfx.js';

// ------------------------------------------------------------------ noise
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); }
export function fbm(x, y, n = 5) { let a = 0.5, s = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); a *= 0.5; const t = x * 1.62 + y * 1.18; y = -x * 1.18 + y * 1.62; x = t; } return s; }
/** Sharp crests with worn gullies between them. */
export function ridged(x, y, n = 6) { let a = 0.5, s = 0, w = 1; for (let i = 0; i < n; i++) { const r = 1 - Math.abs(2 * noise(x, y) - 1), k = r * r * w; s += a * k; w = clamp(k * 1.7); a *= 0.5; const t = x * 1.62 + y * 1.18; y = -x * 1.18 + y * 1.62; x = t; } return s; }

// ------------------------------------------------------------------ ground shader: blends scanned layers by slope, height and noise
const S_COMMON = `
  precision highp sampler2DArray; uniform sampler2DArray uA, uB; varying vec3 vW, vN; varying vec4 vG;
  float h1(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
  vec3 tri(sampler2DArray t, vec3 p, vec3 w, float l){ return texture(t, vec3(p.zy, l)).rgb * w.x + texture(t, vec3(p.xz, l)).rgb * w.y + texture(t, vec3(p.xy, l)).rgb * w.z; }`;
const landU = { uSoil: { value: new THREE.Color() }, uLand: { value: new THREE.Color() }, uLand2: { value: new THREE.Color() }, uCliff: { value: new THREE.Color() }, uLayer: { value: 6 }, uCap: { value: new THREE.Vector4(1e6, 0, 0, 0) }, uDamp: { value: 0 }, uWild: { value: new THREE.Vector2() } };
export function landMaterial(far = false) {
  const m = new THREE.MeshStandardMaterial(); m.defines = { ...m.defines, SUNFOG: '', ...(far && { DISTANT: '' }) }; m.customProgramCacheKey = () => 'land' + far;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, landU);
    s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec4 aGround; varying vec4 vG; varying vec3 vW, vN;\n#include <common>').replace('#include <project_vertex>', 'vG = aGround; vW = (modelMatrix * vec4(transformed, 1.)).xyz; vN = normal;\n#include <project_vertex>');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `uniform vec3 uSoil, uLand, uLand2, uCliff; uniform float uLayer, uDamp; uniform vec2 uWild; uniform vec4 uCap; ${S_COMMON}\n#include <common>`)
      .replace('#include <map_fragment>', `
        // vG: soil (verge, track), paving, spare, spare
        vec3 N = normalize(vN), w = pow(abs(N), vec3(4.)); w /= w.x + w.y + w.z; float dist = distance(vW, cameraPosition);
        float n1 = vn(vW.xz * .021), n2 = vn(vW.xz * .13 + 5.), n3 = vn(vW.xz * .9 + 11.);
        #ifdef DISTANT
          float K = .02;
        #else
          float K = 1.;
        #endif
        vec2 gw = vW.xz + (vec2(vn(vW.xz * .23), vn(vW.xz * .23 + 9.)) - .5) * 5.; vec3 g = mix(texture(uA, vec3(gw / 3.1 * K, uLayer)).rgb, texture(uA, vec3(gw.yx / 5.3 * K + .2, 14.)).rgb, uLayer > 7.5 && uLayer < 8.5 ? .35 + .5 * smoothstep(12., 70., dist) : 0.) * mix(1., texture(uA, vec3(vW.zx / 11.7 * K, uLayer)).g * 2.5, .6) * 2.5;
        vec3 land = mix(uLand, uLand2, smoothstep(.3, .7, n1 * .6 + n2 * .4)) * g; vec3 nt = texture(uB, vec3(vW.xz / 3.1 * K, uLayer)).rgb;
        vec3 r1 = tri(uA, vW / 7. * K, w, 7.), r2 = tri(uA, vW / 29. * K + .3, w, 7.), rn = tri(uB, vW / 7. * K, w, 7.); vec3 rock = uCliff * r1 * 2.5 * mix(.55, 1.45, r2.g * 1.6 * .8 + n2 * .2);
        float bed = vW.y * .34 + n1 * 5. + n2 * 1.6 + r2.g * 2.2; rock *= .86 + .24 * smoothstep(.35, .65, vn(vec2(bed, (vW.x + vW.z) * .03))); rock *= mix(1., smoothstep(.1, .42, r1.g + (vn(vec2(vW.x + vW.z, vW.y * .18) * .7) - .5) * .35), .55); // bedding, and dark clefts
        float slope = 1. - N.y, rk = smoothstep(.16 + uWild.x, .34 + uWild.x, slope + (r1.g - .4) * .22 + (n3 - .5) * .08);
        { float sc = vn(vW.xz * .11 + 60.) * .55 + vn(vW.xz * .43 + 7.) * .45, dots = smoothstep(.56, .66, sc) * smoothstep(70., 260., dist) * uWild.y; land = mix(land, vec3(.028, .032, .014), dots * .85); } // scrub, seen from afar
        vec3 soil = uSoil * texture(uA, vec3(vW.xz / 2.6 * K, 14.)).rgb * 2.5; float so = clamp(vG.x + (n3 - .5) * .7 * step(.02, vG.x) * step(vG.x, .98), 0., 1.) * (1. - rk);
        vec3 col = mix(mix(land, soil, so), rock, rk); float rough = mix(.95, .8, rk); vec3 tb = mix(nt, rn, rk);
        if (vG.y > .5) { // yards: patches of old tarmac, poured slabs, setts and bare earth, each with its own wear
          vec2 q = vW.xz, c = q / vec2(15., 12.) + vec2(vn(q * .05), vn(q * .05 + 4.)) * .35, id = floor(c), f = fract(c); float pick = vG.z > .5 ? .72 + .27 * h1(id + 7.) : h1(id + 7.), dk = mix(.72, 1.25, h1(id + 2.)), blot = vn(q * .33) * .6 + vn(q * 1.9 + 3.) * .4, edge = min(min(f.x, 1. - f.x) * 15., min(f.y, 1. - f.y) * 12.);
          float ly = pick < .42 ? 1. : pick < .72 ? 2. : pick < .92 ? 5. : 14.; vec3 base = pick < .42 ? vec3(.085, .083, .08) : pick < .72 ? vec3(.17, .16, .145) : pick < .92 ? vec3(.15, .125, .105) : uSoil * .8;
          vec3 pv = texture(uA, vec3(q / 3.4, ly)).rgb * 2.5, pw = texture(uA, vec3(q.yx / 13., 14.)).rgb * 2.5; vec2 jt = abs(fract(q / 3.) - .5) * 3.; float joint = pick > .42 && pick < .72 ? smoothstep(1.46, 1.49, max(jt.x, jt.y)) : 0.;
          col = base * dk * pv * mix(.6, 1.15, blot) * mix(1., pw.g, .55); col *= 1. - joint * .6; col = mix(col, vec3(.03, .029, .027), smoothstep(.72, .85, vn(q * .7 + 21.)) * .55); col *= mix(.55, 1., smoothstep(.0, .22, edge));
          float weed = smoothstep(.62, .8, vn(q * .8 + 40.) * .6 + n3 * .4) * max(smoothstep(.9, .1, edge), joint); col = mix(col, uLand * .8 * g, weed); tb = texture(uB, vec3(q / 3.4, ly)).rgb; rough = mix(.7, .92, blot); rough = mix(rough, rough * .5, uDamp * smoothstep(.35, .6, blot)); }
        float cap = smoothstep(uCap.x, uCap.x + uCap.y + .01, vW.y + (n1 - .5) * uCap.y * 2.) * smoothstep(.55, .25, slope); col = mix(col, vec3(.8, .84, .9), cap); rough = mix(rough, .7, cap);
        diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', `{ vec3 d = vec3(tb.x - .5, 0., tb.y - .5) * mix(1.6, .6, smoothstep(20., 200., dist)); normal = normalize(normal + mat3(viewMatrix) * (rk > .5 ? vec3(d.x, d.z, d.x * .5) : d)); }`);
  };
  return m;
}
export const groundMat = landMaterial(), farMat = landMaterial(true);
export function setLand({ land, land2, soil, cliff, layer, cap = 1e6, capSoft = 0, wet = 0, rock = 0, scrub = 0 }) { landU.uWild.value.set(rock, scrub); landU.uLand.value.setRGB(...land); landU.uLand2.value.setRGB(...land2); landU.uSoil.value.setRGB(...soil); landU.uCliff.value.setRGB(...cliff); landU.uLayer.value = layer; landU.uCap.value.set(cap, capSoft, 0, 0); landU.uDamp.value = wet; }

// ------------------------------------------------------------------ mountains on the horizon
export function mountains(seed, height, shape = () => 1, base = -6) {
  const A = 300, R = 58, pos = [], uv = [], idx = [];
  for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
    const a = (i / A) * Math.PI * 2, d = 430 + 3300 * (j / R) ** 1.6, x = Math.cos(a) * d, z = Math.sin(a) * d - 60;
    const up = smooth((d - 520) / 1500), big = fbm(x * 0.0011 + seed, z * 0.0011, 3), r = ridged(x * 0.0019 + seed * 3, z * 0.0019 + seed, 7), k = shape(x, z, d);
    pos.push(x, base + (up * (big * 0.7 + r * 1.25) * height + smooth((d - 430) / 200) * fbm(x * 0.008, z * 0.008 + seed, 4) * 26) * k - (1 - k) * 30, z); uv.push(0, 0, 0, 0);
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const q = j * (A + 1) + i; idx.push(q, q + 1, q + A + 1, q + 1, q + A + 2, q + A + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aGround', new THREE.Float32BufferAttribute(uv, 4)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, farMat); m.userData.own = true; m.frustumCulled = false; return m;
}

// ------------------------------------------------------------------ sea
const seaMat = new THREE.MeshStandardMaterial({ color: 0x0a1f26, roughness: 0.1, metalness: 0 });
seaMat.defines = { ...seaMat.defines, SUNFOG: '' };
seaMat.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, shared);
  s.vertexShader = s.vertexShader.replace('#include <common>', 'varying vec3 vW;\n#include <common>').replace('#include <project_vertex>', 'vW = (modelMatrix * vec4(transformed, 1.)).xyz;\n#include <project_vertex>');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `uniform float uTime; ${S_COMMON.replace('varying vec3 vW, vN; varying vec4 vG;', 'varying vec3 vW;')}
    vec2 wave(vec2 p, float t){ return texture(uB, vec3(p + t * vec2(.021, .013), 8.)).xy + texture(uB, vec3(p.yx * 1.37 - t * vec2(.017, -.011), 8.)).xy - 1.; }\n#include <common>`)
    .replace('#include <map_fragment>', `float dist = distance(vW, cameraPosition); vec2 w = wave(vW.xz * .045, uTime) * .8 + wave(vW.xz * .012, uTime * .6) * .9 + wave(vW.xz * .16, uTime * 1.6) * .45 * smoothstep(160., 20., dist);
      w *= mix(.55, .12, smoothstep(60., 1400., dist)); float crest = smoothstep(.62, .85, vn(vW.xz * .05 + uTime * .15) * .6 + vn(vW.xz * .4 - uTime * .3) * .4 + length(w) * .25);
      diffuseColor.rgb = mix(vec3(.012, .045, .055), vec3(.5, .55, .56), crest * .5 * smoothstep(900., 60., dist));`)
    .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * normalize(vec3(w.x, 1., w.y)));')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.08, .3, smoothstep(50., 1500., dist)) + crest * .4;');
};
export function sea(y) { const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2).translate(0, y, 0), seaMat); m.userData.own = true; m.frustumCulled = false; return m; }

// ------------------------------------------------------------------ grass
/** A field of blades that follows the camera. field: { tex (height, density), x0, z0, w, d }. */
export class Grass {
  constructor(field, { count, radius, height, tip, root, blades = 6, wide = 1 }) {
    const pos = [], bend = [], idx = [];
    for (let b = 0; b < blades; b++) {
      const a = b * 2.4, d = 0.03 + 0.05 * ((b * 7) % 5), h = 0.6 + 0.4 * (((b * 13) % 7) / 7), w = (0.008 + 0.006 * ((b * 5) % 3)) * wide, lean = 0.25 + 0.35 * (((b * 11) % 6) / 6), cx = Math.cos(a) * d * wide, cz = Math.sin(a) * d * wide, dx = Math.cos(a + 0.6), dz = Math.sin(a + 0.6), k = pos.length / 3;
      for (const [t, q] of [[0, 1], [0.45, 0.8], [0.8, 0.45]]) for (const s of [-1, 1]) { pos.push(cx + dx * lean * t * t * h - dz * w * q * s, h * t, cz + dz * lean * t * t * h + dx * w * q * s); bend.push(t); }
      pos.push(cx + dx * lean * h, h * 0.97, cz + dz * lean * h); bend.push(1); idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4, k + 3, k + 5, k + 4, k + 4, k + 5, k + 6);
    }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(bend, 1)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const seed = new Float32Array(count * 3); let r = 7; const rnd = () => { r = Math.imul(r ^ (r >>> 15), 2246822519) + 0x6d2b79f5; return ((r ^ (r >>> 13)) >>> 0) / 4294967296; }; for (let i = 0; i < count * 3; i++) seed[i] = rnd();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 3)); g.instanceCount = count;
    const m = (this.mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 })); m.defines = { ...m.defines, SUNFOG: '' };
    this.u = { uField: { value: field.tex }, uRect: { value: new THREE.Vector4(field.x0, field.z0, field.w, field.d) }, uEye: { value: new THREE.Vector3() }, uR: { value: radius }, uH: { value: height }, uTip: { value: new THREE.Color(...tip) }, uRoot: { value: new THREE.Color(...root) } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute float aT; attribute vec3 aSeed; uniform sampler2D uField; uniform vec4 uRect; uniform vec3 uEye; uniform float uR, uH, uTime; varying float vT, vK, vFar;\n#include <common>')
        .replace('#include <beginnormal_vertex>', `
          vec2 cell = (aSeed.xy - .5) * 2. * uR, gp = cell + floor((uEye.xz - cell) / (2. * uR) + .5) * 2. * uR; vec4 fd = texture2D(uField, (gp - uRect.xy) / uRect.zw);
          float far = distance(gp, uEye.xz) / uR, alive = step(aSeed.z, fd.g) * step(far, .98), yaw = aSeed.z * 97.; vT = aT; vK = fract(aSeed.x * 71.3 + aSeed.y * 13.1); vFar = far;
          vec3 objectNormal = normalize(vec3(0., 1., 0.) + vec3(cos(yaw), 0., sin(yaw)) * .25);`)
        .replace('#include <begin_vertex>', `
          float sz = uH * (.55 + .75 * vK) * alive * smoothstep(1., .8, far) * (.6 + .4 * fd.g); vec3 b = position * vec3(max(uH, .5) * 1.3, sz, max(uH, .5) * 1.3) * step(.01, sz); float c = cos(yaw), sn = sin(yaw); b.xz = mat2(c, sn, -sn, c) * b.xz;
          float gust = sin(uTime * 1.3 + gp.x * .11 + gp.y * .07) * .5 + .5; b.xz += vec2(.8, .5) * (gust * .3 + sin(uTime * 4. + gp.x * 1.7 + gp.y) * .06) * aT * aT * sz;
          vec3 transformed = b + vec3(gp.x, fd.r - .03, gp.y);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', 'uniform vec3 uTip, uRoot; varying float vT, vK, vFar;\n#include <common>')
        .replace('#include <map_fragment>', 'diffuseColor.rgb = mix(uRoot, uTip * mix(.7, 1.35, vK), smoothstep(0., .9, vT));')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { vec3 sv = normalize((viewMatrix * vec4(uSun, 0.)).xyz); float back = pow(max(dot(-geometryViewDir, sv), 0.), 4.), lit = 1.;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            lit = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
          #endif
          reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * (.05 + back * .5) * vT * lit; reflectedLight.directSpecular *= .4; reflectedLight.indirectDiffuse *= .35 + .65 * vT; }`);
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.userData.own = true;
  }
  dispose() { this.mat.dispose(); }
}
