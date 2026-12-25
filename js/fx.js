// Wildmere — lighting and surface effects: height fog lit by the sun, generated normal / roughness / occlusion
// maps for the ground and buildings, a mirror reflection on Glassmere, and glow (bloom) around bright lights.
// Phones and the Quest get the cheap parts only: no mirror pass and no bloom pass, smaller maps.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------- volumetric-style fog ------------------------------------------------------------------------
// Low-lying haze that pools in hollows and over the lake and thins with height, on top of the distance fog,
// and that glows warm where you look toward the sun (light scattering in the air). Patched into three's fog
// chunks, so every fogged material gets it without its own code.
const FOG_PATCHED = { done: false };
export function patchFog() {
  if (FOG_PATCHED.done) return; FOG_PATCHED.done = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogView;\n varying float vFogWY;\n#endif\n';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogView = mvPosition.xyz;\n vFogWY = ((mvPosition.xyz - viewMatrix[3].xyz) * mat3(viewMatrix)).y;\n#endif\n';
  C.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor;
 varying float vFogDepth;
 varying vec3 vFogView;
 varying float vFogWY;
 #ifdef FOG_EXP2
  uniform float fogDensity;
 #else
  uniform float fogNear;
  uniform float fogFar;
 #endif
#endif
`;
  C.fog_fragment = `#ifdef USE_FOG
 #ifdef FOG_EXP2
  float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
 #else
  float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
 #endif
  // height haze: thick near the ground and over water, thinning as the ground rises
  float fogH = exp( - max( vFogWY + 1.0, 0.0 ) * 0.11 );
  float fogHaze = 1.0 - exp( - vFogDepth * 0.0042 * fogH );
  fogFactor = clamp( max( fogFactor, fogHaze * 0.55 ), 0.0, 1.0 );
  vec3 fogC = fogColor;
 #if ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) ) && NUM_DIR_LIGHTS > 0
  // sunlight scattering in the haze: brighter and warmer looking toward the sun
  float fogSun = pow( max( dot( normalize( vFogView ), directionalLights[ 0 ].direction ), 0.0 ), 6.0 );
  fogC = mix( fogC, fogC * 0.7 + directionalLights[ 0 ].color * 0.16, fogSun * 0.65 );
 #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogC, fogFactor );
#endif
`;
}

// ---------- generated surface maps -------------------------------------------------------------------------
// A tiling height field made from periodic value noise (fine grit, small pebbles and soft lumps), turned into a
// tangent-space normal map, plus an "ORM" map: R = ambient occlusion in the dips, G = roughness.
function hashP(x, y, p, s) { x = ((x % p) + p) % p; y = ((y % p) + p) % p; let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; }
function pnoise(x, y, p, s) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hashP(xi, yi, p, s), b = hashP(xi + 1, yi, p, s), c = hashP(xi, yi + 1, p, s), d = hashP(xi + 1, yi + 1, p, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function cellP(x, y, p, s) { // distance to the nearest scattered point (pebbles)
  const xi = Math.floor(x), yi = Math.floor(y); let d = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = xi + i, cy = yi + j; const px = cx + hashP(cx, cy, p, s + 7), py = cy + hashP(cx, cy, p, s + 11); d = Math.min(d, Math.hypot(x - px, y - py)); }
  return d;
}
function heightToMaps(H, N, strength, roughBase, roughVar) {
  const nrm = new Uint8Array(N * N * 4), orm = new Uint8Array(N * N * 4);
  const at = (x, y) => H[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    nrm[i] = (-dx / l * .5 + .5) * 255; nrm[i + 1] = (-dy / l * .5 + .5) * 255; nrm[i + 2] = (1 / l * .5 + .5) * 255; nrm[i + 3] = 255;
    let avg = 0; for (let k = -3; k <= 3; k += 3) for (let m = -3; m <= 3; m += 3) avg += at(x + k, y + m); avg /= 9;
    const cav = Math.max(0, Math.min(1, (avg - at(x, y)) * 4));
    orm[i] = (1 - cav * .75) * 255; orm[i + 1] = Math.max(0, Math.min(1, roughBase + (cav - .3) * roughVar)) * 255; orm[i + 2] = 0; orm[i + 3] = 255;
  }
  const mk = (d) => { const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  return { normal: mk(nrm), orm: mk(orm) };
}
export function groundMaps(N = 256) {
  const H = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; let h = 0;
    h += pnoise(u * 8, v * 8, 8, 1) * .5 + pnoise(u * 16, v * 16, 16, 2) * .25 + pnoise(u * 48, v * 48, 48, 3) * .12 + pnoise(u * 96, v * 96, 96, 4) * .06;
    const c = cellP(u * 14, v * 14, 14, 5); h += Math.max(0, .42 - c) * 1.1; // pebbles
    H[y * N + x] = h;
  }
  return heightToMaps(H, N, N / 64, .9, .25);
}
export function rockMaps(N = 256) {
  const H = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const c = cellP(u * 6, v * 6, 6, 9); let h = Math.min(.5, c) * .8 + pnoise(u * 20, v * 20, 20, 8) * .3 + pnoise(u * 64, v * 64, 64, 6) * .12;
    H[y * N + x] = h;
  }
  return heightToMaps(H, N, N / 48, .82, .35);
}
// buildings already draw their plaster, stone and shingle textures on canvases: turn each into a proper normal
// map (from its brightness) and an occlusion / roughness map, so mortar lines sink in and stone faces catch light
const _canvasMaps = new Map();
function canvasMaps(tex, strength) {
  if (_canvasMaps.has(tex)) return _canvasMaps.get(tex);
  let out = null;
  try {
    const cv = tex.image, g = cv && cv.getContext && cv.getContext('2d'); const W = cv && cv.width, Hh = cv && cv.height;
    const id = g && g.getImageData ? g.getImageData(0, 0, W, Hh) : null;
    if (id && id.data && id.data.length === W * Hh * 4) {
      const N = W, M = Hh, H = new Float32Array(N * M);
      for (let i = 0; i < N * M; i++) H[i] = (id.data[i * 4] * .3 + id.data[i * 4 + 1] * .59 + id.data[i * 4 + 2] * .11) / 255;
      if (N === M) out = heightToMaps(H, N, strength, .9, .3);
    }
  } catch (e) { out = null; }
  _canvasMaps.set(tex, out); return out;
}

// ---------- applying the maps to the world ------------------------------------------------------------------
export function applySurfaceMaps(world, scene, quality) {
  const N = quality ? 256 : 128;
  const gm = groundMaps(N), rm = rockMaps(N);
  const info = { terrain: false, buildings: 0, rocks: false };
  const T = world.terrain;
  if (T && T.material) {
    const m = T.material; const rep = quality ? 150 : 110;
    for (const t of [gm.normal, gm.orm]) t.repeat.set(rep, rep * (T.geometry.parameters ? T.geometry.parameters.height / T.geometry.parameters.width : 1));
    m.normalMap = gm.normal; m.normalScale = new THREE.Vector2(.7, .7); m.roughnessMap = gm.orm; m.aoMap = gm.orm; m.aoMapIntensity = .7;
    m.userData.antiTile = !!quality; m.needsUpdate = true; info.terrain = true;
  }
  // buildings: swap the old bump maps for normal + occlusion + roughness maps
  scene.traverse(o => { if (!o.isMesh) return; const m = o.material; if (!m || !m.isMeshStandardMaterial || !m.bumpMap || m.userData.fxMaps) return;
    const cm = canvasMaps(m.bumpMap, (m.bumpScale || .03) * 700);
    m.userData.fxMaps = true; if (!cm) return;
    cm.normal.repeat.copy(m.bumpMap.repeat); cm.orm.repeat.copy(m.bumpMap.repeat);
    m.normalMap = cm.normal; m.normalScale = new THREE.Vector2(.9, .9); m.roughnessMap = cm.orm; m.aoMap = cm.orm; m.aoMapIntensity = .8; m.bumpMap = null; m.needsUpdate = true; info.buildings++; });
  // rocks and wood posts have no UVs, so they take the rock map in world space from three directions (triplanar)
  if (world.rockMat) { world.rockMat.userData.rockN = rm.normal; world.rockMat.userData.rockO = rm.orm; world.rockMat.userData.triplanar = !!quality; world.rockMat.needsUpdate = true; info.rocks = true; }
  return info;
}

// ---------- planar reflection on Glassmere ------------------------------------------------------------------
export class LakeMirror {
  constructor(renderer, water, scale = .42) {
    this.renderer = renderer; this.water = water; this.scale = scale; this.on = false;
    this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(0);
    this.texMat = new THREE.Matrix4();
    const rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, samples: 0 }); rt.texture.generateMipmaps = false; this.rt = rt;
    this.u = { tRefl: { value: rt.texture }, uTexMat: { value: this.texMat }, uReflOn: { value: 0 } };
    this._v = { rp: new THREE.Vector3(), cp: new THREE.Vector3(), n: new THREE.Vector3(), view: new THREE.Vector3(), look: new THREE.Vector3(), tgt: new THREE.Vector3(), rot: new THREE.Matrix4(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(), size: new THREE.Vector2() };
    this.passes = 0;
  }
  setSize(w, h) { const W = Math.max(64, Math.round(w * this.scale)), H = Math.max(64, Math.round(h * this.scale)); if (this.rt.width !== W || this.rt.height !== H) this.rt.setSize(W, H); }
  update(scene, camera, near) {
    const R = this.renderer, wv = this.water, v = this._v;
    if (!near || !wv || R.xr.isPresenting) { this.u.uReflOn.value = 0; return; }
    wv.updateMatrixWorld();
    v.rp.setFromMatrixPosition(wv.matrixWorld); v.cp.setFromMatrixPosition(camera.matrixWorld);
    v.rot.extractRotation(wv.matrixWorld); v.n.set(0, 0, 1).applyMatrix4(v.rot);
    v.view.subVectors(v.rp, v.cp); if (v.view.dot(v.n) > 0) { this.u.uReflOn.value = 0; return; }
    v.view.reflect(v.n).negate(); v.view.add(v.rp);
    v.rot.extractRotation(camera.matrixWorld); v.look.set(0, 0, -1).applyMatrix4(v.rot); v.look.add(v.cp);
    v.tgt.subVectors(v.rp, v.look); v.tgt.reflect(v.n).negate(); v.tgt.add(v.rp);
    const vc = this.cam; vc.position.copy(v.view); vc.up.set(0, 1, 0).applyMatrix4(v.rot).reflect(v.n); vc.lookAt(v.tgt);
    vc.far = camera.far; vc.updateMatrixWorld(); vc.projectionMatrix.copy(camera.projectionMatrix);
    this.texMat.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1); this.texMat.multiply(vc.projectionMatrix); this.texMat.multiply(vc.matrixWorldInverse); this.texMat.multiply(wv.matrixWorld);
    // oblique near plane at the water surface, so nothing under the water shows in the mirror
    v.plane.setFromNormalAndCoplanarPoint(v.n, v.rp); v.plane.applyMatrix4(vc.matrixWorldInverse);
    v.clip.set(v.plane.normal.x, v.plane.normal.y, v.plane.normal.z, v.plane.constant);
    const pm = vc.projectionMatrix.elements;
    v.q.x = (Math.sign(v.clip.x) + pm[8]) / pm[0]; v.q.y = (Math.sign(v.clip.y) + pm[9]) / pm[5]; v.q.z = -1; v.q.w = (1 + pm[10]) / pm[14];
    v.clip.multiplyScalar(2 / v.clip.dot(v.q)); pm[2] = v.clip.x; pm[6] = v.clip.y; pm[10] = v.clip.z + 1 - .003; pm[14] = v.clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();
    const prevRT = R.getRenderTarget(), prevAuto = R.shadowMap.autoUpdate, prevXr = R.xr.enabled;
    wv.visible = false; R.shadowMap.autoUpdate = false; R.xr.enabled = false;
    R.setRenderTarget(this.rt); R.clear(); R.render(scene, vc);
    R.setRenderTarget(prevRT); R.xr.enabled = prevXr; R.shadowMap.autoUpdate = prevAuto; wv.visible = true;
    this.u.uReflOn.value = 1; this.passes++;
  }
}

// ---------- the whole set, wired to the renderer ----------------------------------------------------------------
export function setupFX({ renderer, scene, camera, world, quality }) {
  const fx = { quality, bloom: null, mirror: null, info: {}, frames: 0 };
  try { fx.info = applySurfaceMaps(world, scene, quality); } catch (e) { fx.info = { error: String(e && e.message) }; }
  // small, far-off things (grass, flowers) live on layer 5 so the mirror pass can skip them
  camera.layers.enable(5);
  if (world.small) for (const m of world.small) m.layers.set(5);
  if (world.mirrorSkip) for (const m of world.mirrorSkip) m.layers.set(5);
  if (quality && world.water && world.water.material && world.water.material.userData) {
    try { fx.mirror = new LakeMirror(renderer, world.water); world.water.material.userData.mirror = fx.mirror.u; world.water.material.needsUpdate = true; } catch (e) { fx.mirror = null; }
  }
  if (quality) {
    try {
      const size = renderer.getSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
      const comp = new EffectComposer(renderer, rt);
      comp.addPass(new RenderPass(scene, camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), .42, .45, 1.1); comp.addPass(bloom);
      comp.addPass(new OutputPass());
      fx.bloom = comp; fx.bloomPass = bloom;
    } catch (e) { fx.bloom = null; }
  }
  fx.resize = (w, h) => {
    if (fx.bloom) { fx.bloom.setPixelRatio(renderer.getPixelRatio()); fx.bloom.setSize(w, h); }
    if (fx.mirror) fx.mirror.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  };
  try { const s = renderer.getSize(new THREE.Vector2()); fx.resize(s.x, s.y); } catch (e) { }
  // night makes the lanterns, eyeshine and glowing Wildkin bloom a little more
  fx.setNight = (k) => { if (fx.bloomPass) { fx.bloomPass.strength = .42 + k * .35; fx.bloomPass.threshold = 1.1 - k * .35; } };
  fx.render = (camPos) => {
    fx.frames++;
    const xr = renderer.xr.isPresenting;
    if (fx.mirror) { const L = world.lake; const near = !!(L && camPos && Math.hypot(camPos.x - L.x, camPos.z - L.z) < L.r + 140 && camPos.y > -.2); fx.mirror.update(scene, camera, near); }
    if (fx.bloom && !xr) fx.bloom.render(); else renderer.render(scene, camera);
  };
  return fx;
}
