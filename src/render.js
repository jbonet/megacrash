// HDR pipeline: image-based sky lighting, ambient occlusion, bloom, motion blur and filmic tone mapping.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { loadImage, asset, shared } from './gfx.js';

export const TIERS = {
  low:    { ratio: 0.8, msaa: 0, ao: 0, shadow: 1024, coat: false, lamps: 2, grass: 0.25 },
  medium: { ratio: 1, msaa: 2, ao: 0, shadow: 2048, coat: false, lamps: 4, grass: 0.5 },
  high:   { ratio: 1.25, msaa: 4, ao: 8, shadow: 3072, coat: true, lamps: 7, probe: 128, reach: 1.4, grass: 1, rays: 1 },
  ultra:  { ratio: 2, msaa: 4, ao: 16, shadow: 4096, coat: true, lamps: 9, probe: 256, reach: 2.2, grass: 1.7, rays: 1 },
};
const NAMES = Object.keys(TIERS), KEY = 'megacrash.quality';

const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fragmentShader, uniforms, defines) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader, uniforms, ...(defines && { defines }), depthTest: false, depthWrite: false }));
const u = (value) => ({ value });

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap;
    gl.toneMapping = THREE.NoToneMapping; gl.info.autoReset = false;
    this.pmrem = new THREE.PMREMGenerator(gl);
    this.skies = new Map();
    this.look = { exposure: 1, blur: 0, night: 0, hit: 0 };
    let saved = null; try { saved = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
    const ext = gl.getContext().getExtension('WEBGL_debug_renderer_info'), gpu = ext ? gl.getContext().getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    this.auto = !TIERS[saved];
    // Integrated and phone graphics start one step down; the frame-rate watchdog does the rest.
    this.tier = TIERS[saved] ? saved : /Intel|Mali|Adreno|PowerVR|SwiftShader|llvmpipe/i.test(gpu) && !/Arc/.test(gpu) ? 'medium' : /NVIDIA|GeForce|RTX|Radeon (RX|Pro)|Apple M|Arc/i.test(gpu) ? 'ultra' : 'high';
    this.scale = 1;
    this.blank = new THREE.CubeTexture(Array.from({ length: 6 }, () => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; })); this.blank.needsUpdate = true;

    this.aoPass = pass(`
      varying vec2 vUv; uniform sampler2D tD; uniform mat4 inv; uniform vec2 px; uniform float proj;
      vec3 at(vec2 uv){ vec4 p = inv * vec4(vec3(uv, texture2D(tD, uv).x) * 2. - 1., 1.); return p.xyz / p.w; }
      void main(){
        vec3 P = at(vUv); if (-P.z > 160.) { gl_FragColor = vec4(1.); return; }
        vec3 a = at(vUv + vec2(px.x, 0.)) - P, b = P - at(vUv - vec2(px.x, 0.)), c = at(vUv + vec2(0., px.y)) - P, d = P - at(vUv - vec2(0., px.y));
        vec3 N = normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d));
        float ang = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283, R = 1.5, r = R * proj / -P.z, o = 0.;
        for (int i = 0; i < N_S; i++) {
          float t = (float(i) + .5) / float(N_S), th = ang + float(i) * 2.4;
          vec3 v = at(vUv + vec2(cos(th) * px.x / px.y, sin(th)) * r * t) - P;
          float l = dot(v, v); o += max(0., dot(v, N) - .02 * -P.z * .15) / (l + .06) * smoothstep(R * R * 2., 0., l);
        }
        gl_FragColor = vec4(mix(clamp(1. - o * 1.5 / float(N_S), 0., 1.), 1., smoothstep(80., 160., -P.z)));
      }`, { tD: u(null), inv: u(new THREE.Matrix4()), px: u(new THREE.Vector2()), proj: u(1) }, { N_S: 8 });
    this.down = pass(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
      void main(){ vec3 c = texture2D(t, vUv).rgb * 4.; for (int i = 0; i < 4; i++) c += texture2D(t, vUv + px * (vec2(i & 1, i >> 1) * 2. - 1.)).rgb; c /= 8.;
        if (first > .5) { if (!(c.r + c.g + c.b >= 0.)) c = vec3(0.); c = min(c, vec3(24.)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1., 2.6, l); } gl_FragColor = vec4(c, 1.); }`, { t: u(null), px: u(new THREE.Vector2()), first: u(0) });
    // Shafts of light: the bright sky smeared away from the sun, blocked by whatever stands in front of it.
    this.rayPass = pass(`varying vec2 vUv; uniform sampler2D t, tD; uniform vec2 sun; uniform float asp;
      void main(){ vec2 d = (sun - vUv) * .92; float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))), k = 1., s = 0.; vec3 c = vec3(0.);
        for (int i = 0; i < 28; i++) { vec2 p = vUv + d * (float(i) + j) / 28.; vec2 o = (p - sun) * vec2(asp, 1.); k *= .965; s += k; if (p.x > 0. && p.x < 1. && p.y > 0. && p.y < 1.) c += min(texture2D(t, p).rgb, vec3(6.)) * step(.99999, texture2D(tD, p).x) * exp(-dot(o, o) * 16.) * k; }
        vec2 e = (vUv - sun) * vec2(asp, 1.); gl_FragColor = vec4(c / s * exp(-dot(e, e) * 2.2), 1.); }`, { t: u(null), tD: u(null), sun: u(new THREE.Vector2()), asp: u(1) });
    this.up = pass(`varying vec2 vUv; uniform sampler2D t, base; uniform vec2 px;
      void main(){ vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(t, vUv + vec2(x, y) * px).rgb * float((2 - abs(x)) * (2 - abs(y))); gl_FragColor = vec4(texture2D(base, vUv).rgb + c / 16., 1.); }`, { t: u(null), base: u(null), px: u(new THREE.Vector2()) });
    this.final = pass(`
      varying vec2 vUv; uniform sampler2D tC, tB, tAO, tR; uniform float rays, exposure, blur, night, time, aoOn, hit; uniform vec2 px;
      vec3 hill(vec3 c){ // ACES, Stephen Hill's fit
        c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c;
        c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .432951) + .238081);
        return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.); }
      void main(){
        vec2 d = vUv - vec2(.5, .46); vec3 c = texture2D(tC, vUv).rgb;
        if (blur > .001) { float w = 1.; float k = blur * smoothstep(.08, .6, length(d)); for (int i = 1; i <= 7; i++) c += texture2D(tC, vUv - d * k * float(i) / 7.).rgb; c /= 8.; }
        if (hit > .01) { c.r = mix(c.r, texture2D(tC, vUv + d * hit * .004).r, .8); c.b = mix(c.b, texture2D(tC, vUv - d * hit * .004).b, .8); }
        if (aoOn > .5) { float o = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) o += texture2D(tAO, vUv + (vec2(x, y) - 1.5) * px * 2.).r; c *= mix(1., o / 16., .85); }
        c += texture2D(tB, vUv).rgb * .1; if (rays > .01) { vec2 q = px * 3.; c = c * (1. - rays * .12) + (texture2D(tR, vUv + q).rgb + texture2D(tR, vUv - q).rgb + texture2D(tR, vUv + vec2(q.x, -q.y)).rgb + texture2D(tR, vUv + vec2(-q.x, q.y)).rgb) * .25 * rays; }
        c = hill(c * exposure * 1.45);
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(l), c, 1.16); c = mix(c, c * c * (3. - 2. * c), .32); c *= mix(vec3(.95, .99, 1.05), vec3(1.03, 1., .955), smoothstep(.05, .6, l)); c = mix(c, c * vec3(.94, .99, 1.07), night * .6);
        c *= 1. - .42 * smoothstep(.35, .95, length(d * vec2(1.1, 1.)));
        c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
        c += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022;
        gl_FragColor = vec4(c, 1.);
      }`, { tC: u(null), tB: u(null), tAO: u(null), tR: u(null), rays: u(0), exposure: u(1), blur: u(0), night: u(0), time: u(0), aoOn: u(0), hit: u(0), px: u(new THREE.Vector2()) });
  }

  get T() { return TIERS[this.tier]; }
  cycle() { this.tier = NAMES[(NAMES.indexOf(this.tier) + 1) % NAMES.length]; this.auto = false; this.scale = 1; try { localStorage.setItem(KEY, this.tier); } catch { /* storage unavailable */ } this.resize(); return this.tier; }
  /** Called when frames keep missing their budget: drop resolution first, then features. */
  relax() {
    if (!this.auto) { if (this.scale > 0.6) { this.scale *= 0.85; this.resize(); } return; }
    if (this.scale > 0.8) this.scale *= 0.85; else if (this.tier !== 'low') { this.tier = NAMES[NAMES.indexOf(this.tier) - 1]; this.scale = 1; } else if (this.scale > 0.55) this.scale *= 0.85; else return;
    this.resize();
  }

  resize() {
    const { gl, T } = this, ratio = Math.min(devicePixelRatio, T.ratio, T.ratio < 1 ? T.ratio : 9) * this.scale;
    gl.setPixelRatio(ratio); gl.setSize(innerWidth, innerHeight, false);
    const w = Math.max(2, Math.floor(innerWidth * ratio)), h = Math.max(2, Math.floor(innerHeight * ratio));
    this.rt?.dispose(); this.ao?.dispose(); this.chain?.forEach((r) => r.dispose()); this.ups?.forEach((r) => r.dispose());
    const depthTexture = T.ao ? new THREE.DepthTexture(w, h, THREE.UnsignedIntType) : null;
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: T.msaa, depthTexture });
    const t = (k) => new THREE.WebGLRenderTarget(Math.max(1, w >> k), Math.max(1, h >> k), { type: THREE.HalfFloatType, depthBuffer: false });
    this.ao = T.ao ? new THREE.WebGLRenderTarget(w >> 1, h >> 1, { format: THREE.RedFormat, depthBuffer: false }) : null;
    this.beams?.dispose(); this.beams = T.rays && T.ao ? t(2) : null;
    this.chain = [1, 2, 3, 4, 5].map(t); this.ups = [1, 2, 3, 4].map(t);
    if (T.ao) { this.aoPass.material.defines.N_S = T.ao; this.aoPass.material.needsUpdate = true; }
    if (this.probes?.[0].width !== T.probe) {
      this.probes?.forEach((r) => r.dispose()); this.face = 0; shared.uProbeAt.value.w = 0;
      this.probes = T.probe ? [0, 1].map(() => new THREE.WebGLCubeRenderTarget(T.probe, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true })) : null;
      if (this.probes) { this.cube = new THREE.CubeCamera(0.4, 4900, this.probes[0]); this.cube.coordinateSystem = this.gl.coordinateSystem; this.cube.updateCoordinateSystem(); }
      shared.uProbe.value = this.probes?.[0].texture ?? this.blank;
    }
    this.onTier?.(T);
  }

  draw(pass, target, set) { for (const k in set) pass.material.uniforms[k].value = set[k]; this.gl.setRenderTarget(target); pass.render(this.gl); }

  /** One face per frame of the surroundings of `at`, for reflections on bodywork. `hide` is left out: usually the player's own car. */
  mirror(scene, at, hide) {
    if (!this.probes || !this.cube) return;
    const { gl, cube } = this, rt = this.probes[1], shadows = gl.shadowMap.autoUpdate, t = rt.texture;
    if (this.face === 0) { cube.position.copy(at); cube.updateMatrixWorld(true); }
    const n = shared.uProbeAt.value.w ? 1 : 6; // first time round, do all six at once
    const was = hide?.visible; if (hide) hide.visible = false; gl.shadowMap.autoUpdate = false;
    for (let i = 0; i < n; i++) { t.generateMipmaps = this.face === 5; gl.setRenderTarget(rt, this.face); gl.render(scene, cube.children[this.face]); this.face = (this.face + 1) % 6; }
    if (hide) hide.visible = was; gl.shadowMap.autoUpdate = shadows; gl.setRenderTarget(null);
    if (this.face === 0) { this.probes.reverse(); shared.uProbe.value = this.probes[0].texture; shared.uProbeAt.value.set(cube.position.x, cube.position.y, cube.position.z, 1); }
  }

  /** Has every shader of a scene ready before it is needed, so nothing stutters at the moment of impact. */
  async warm(scene, camera) {
    this.gl.setRenderTarget(this.rt); const done = this.gl.compileAsync(scene, camera); this.gl.setRenderTarget(null); this.keep();
    await Promise.race([done, new Promise((ok) => setTimeout(ok, 15000))]);
  }
  /** Three.js throws a shader away with the last thing that wears it; maps come and go, so hold on to them. */
  keep() { for (const p of this.gl.info.programs) if (!p.kept && p.type !== 'ShaderMaterial') { p.kept = true; p.usedTimes++; } }

  render(scene, camera) {
    const { gl, rt, chain, ups, look } = this, V = (r, k = 1) => new THREE.Vector2(k / r.width, k / r.height);
    gl.info.reset();
    gl.setRenderTarget(rt); gl.render(scene, camera);
    if (this.ao) this.draw(this.aoPass, this.ao, { tD: rt.depthTexture, inv: camera.projectionMatrixInverse, px: V(rt, 2), proj: camera.projectionMatrix.elements[5] * 0.5 });
    chain.forEach((r, i) => { const src = i ? chain[i - 1] : rt; this.draw(this.down, r, { t: src.texture, px: V(src), first: i ? 0 : 1 }); });
    let last = chain[4];
    for (let i = 3; i >= 0; i--) { this.draw(this.up, ups[i], { t: last.texture, base: chain[i].texture, px: V(last) }); last = ups[i]; }
    let rays = 0; if (this.beams && !look.night) {
      const s = this.sunAt ||= new THREE.Vector3(); s.copy(shared.uSun.value).transformDirection(camera.matrixWorldInverse); const ahead = -s.z;
      if (ahead > 0.15) { s.multiplyScalar(100).applyMatrix4(camera.projectionMatrix); const sun = new THREE.Vector2(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5), off = Math.max(0, Math.abs(s.x) - 1, Math.abs(s.y) - 1); rays = 0.2 * Math.min(1, (ahead - 0.15) * 3) * Math.max(0, 1 - off); if (rays > 0.01) this.draw(this.rayPass, this.beams, { t: rt.texture, tD: rt.depthTexture, sun, asp: camera.aspect }); }
    }
    this.draw(this.final, null, { tR: this.beams?.texture ?? null, rays, tC: rt.texture, tB: last.texture, tAO: this.ao?.texture ?? null, aoOn: this.ao ? 1 : 0, px: V(rt), exposure: look.exposure, blur: look.blur, night: look.night, hit: look.hit * 0.45, time: performance.now() % 997 });
  }

  /** Photographed sky as both backdrop and light source. Resolves to { map, env }. */
  sky(name, ground) {
    if (!this.skies.has(name)) this.skies.set(name, (async () => {
      const [bg, ei] = await Promise.all([loadImage(asset(`sky-${name}.jpg`)), loadImage(asset(`env-${name}.png`))]);
      const map = new THREE.Texture(bg); map.minFilter = THREE.LinearFilter; map.generateMipmaps = false; map.wrapS = THREE.RepeatWrapping; map.needsUpdate = true;
      const c = document.createElement('canvas'), W = c.width = 512, H = c.height = 256, x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(ei, 0, 0); const s = x.getImageData(0, 0, W, H).data, d = new Float32Array(W * H * 4);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const o = ((H - 1 - j) * W + i) * 4, k = (j * W + i) * 4, below = Math.min(1, Math.max(0, (j - 126) / 6));
        for (let q = 0; q < 3; q++) d[o + q] = (s[k + q] / 255) ** 2 * 16 * (1 - below) + ground[q] * below; // light bounced off the land
        d[o + 3] = 1;
      }
      const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
      const env = this.pmrem.fromEquirectangular(t).texture; t.dispose();
      return { map, env };
    })());
    return this.skies.get(name);
  }
}

