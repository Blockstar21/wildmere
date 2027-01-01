// Wildmere — smooth, rounded procedural models for creatures, people and the Lumen Pod.
import * as THREE from 'three';
import { SPECIES } from './data.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MH, MH_LOOKS, buildMH, mhSync, SKIN_LIGHT as MH_SKIN } from './mhperson.js';

const SPH = new THREE.SphereGeometry(1, 32, 24);
const SPH_LO = new THREE.SphereGeometry(1, 18, 12);
const SPH_MID = new THREE.SphereGeometry(1, 22, 14);
const SPH_TINY = new THREE.SphereGeometry(1, 8, 6);
const SPH_SM = new THREE.SphereGeometry(1, 12, 9); // for small details on people, where finer spheres add triangles no one can see
let MID = false; // people are built with lighter shapes: they are small on screen and there are many of them
const matCache = new Map();
// headset graphics tier, set by main.js: 2 full, 1 medium, 0 light (original Quest). At 0 the finest Wildkin details
// (claws, whisker dots, small beads) and the small add-ons on people farther than a few metres are left out
export const HQ = { tier: 2, cam: new THREE.Vector3(), player: null }; const _hqV = new THREE.Vector3();
export function M(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color, roughness: o.rough ?? 0.62, metalness: o.metal ?? 0,
    emissive: o.emissive ? new THREE.Color(o.emissive) : new THREE.Color(0),
    emissiveIntensity: o.ei ?? 1, transparent: !!o.opacity, opacity: o.opacity ?? 1,
    depthWrite: o.opacity ? false : true, side: o.side ?? THREE.FrontSide,
  });
  matCache.set(key, m);
  return m;
}

// soft fresnel rim light so rounded creatures and people read clearly against grass
export function addRim(mat, strength = .32, color = '1.0, 0.94, 0.82', fur = 0) {
  if (mat.userData.rim) return mat;
  mat.userData.rim = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    if (fur > 0) sh.vertexShader = 'varying vec3 vOP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOP = position;');
    sh.fragmentShader = (fur > 0 ? `varying vec3 vOP;
      float fh3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float fn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(fh3(i), fh3(i + vec3(1,0,0)), f.x), mix(fh3(i + vec3(0,1,0)), fh3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(fh3(i + vec3(0,0,1)), fh3(i + vec3(1,0,1)), f.x), mix(fh3(i + vec3(0,1,1)), fh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      ` : '') + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      float wUp = inverseTransformDirection(normal, viewMatrix).y;
      diffuseColor.rgb *= mix(0.66, 1.04, smoothstep(-0.75, 0.45, wUp));
      ${fur > 0 ? `float fz = fn3(vOP * vec3(26.0, 9.0, 26.0)) * 0.6 + fn3(vOP * 60.0) * 0.4;
      diffuseColor.rgb *= 1.0 - ${fur.toFixed(2)} + fz * ${(fur * 2).toFixed(2)};` : ''}
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
      vec3 rimC = vec3(${color}) * ${strength.toFixed(2)};
      #if NUM_DIR_LIGHTS > 0
      // the rim follows the sun: bright and warm on the sunny edge when the sun is behind, soft on the shady side,
      // and it fades with the daylight
      { vec3 Ld = directionalLights[0].direction; float sunK = min(length(directionalLights[0].color) / 3.0, 1.2);
        float back = smoothstep(-0.1, 0.8, -dot(normalize(vViewPosition), Ld)), lit = smoothstep(-0.25, 0.35, dot(normal, Ld));
        rimC *= (0.55 + 1.15 * back * lit) * (0.35 + 0.65 * sunK);
        ${fur > 0 ? `float nl = dot(normal, Ld); float band = smoothstep(-0.3, 0.05, nl) * (1.0 - smoothstep(0.05, 0.45, nl));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.5, 0.2, 0.1) * band * 0.3 * directionalLights[0].color;` : ''} }
      #endif
      totalEmissiveRadiance += rimC * rimF;
      #include <lights_fragment_begin>`);
  };
  mat.customProgramCacheKey = () => 'rim4' + strength + '_' + fur;
  return mat;
}
let shadowTex = null;
export function contactShadow(r = .6, opacity = .38) {
  if (!shadowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    if (g && g.createRadialGradient) { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(.55, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false, color: '#10301a' }));
  m.rotation.x = -Math.PI / 2; m.position.y = .03; m.renderOrder = 1; m.userData.isShadow = true;
  return m;
}
const rimCache = new Map();
function rimShared(mat) { if (!rimCache.has(mat.uuid)) rimCache.set(mat.uuid, addRim(mat.clone(), .22)); return rimCache.get(mat.uuid); }
// per-creature material clone so hit flashes do not tint every creature of that colour
function own(mesh) { mesh.material = mesh.material.clone(); return mesh; }

export function blob(color, sx, sy, sz, x, y, z, parent, o = {}) {
  const small = MID && !o.tiny && (o.sm || Math.max(sx, sy, sz) < .026);
  const m = new THREE.Mesh(o.tiny ? SPH_TINY : small ? SPH_SM : o.lo ? SPH_LO : MID ? SPH_MID : SPH, M(color, o));
  m.scale.set(sx, sy, sz); m.position.set(x, y, z);
  m.castShadow = !o.noShadow; m.receiveShadow = false; if (o.tiny || small || Math.max(sx, sy, sz) < .03) m.userData.fine = true;
  parent.add(m); return m;
}
const _capCache = new Map();
function capMid(r, len) { const k = r.toFixed(4) + '_' + len.toFixed(4); if (!_capCache.has(k)) _capCache.set(k, new THREE.CapsuleGeometry(r, len, 4, 12)); return _capCache.get(k); }
function cap(color, r, len, x, y, z, parent, o = {}) {
  const m = new THREE.Mesh(MID ? capMid(r, len) : new THREE.CapsuleGeometry(r, len, 8, 18), M(color, o));
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
function cone(color, r, h, x, y, z, parent, o = {}) {
  const g = new THREE.ConeGeometry(r, h, 24, 4);
  const m = new THREE.Mesh(g, M(color, o)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// tapered chain of spheres along a curve: smooth tails, stems, tendrils
function chain(color, points, r0, r1, parent, o = {}, n = 14) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const g = new THREE.Group(); parent.add(g);
  const segs = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = curve.getPoint(t), r = r0 + (r1 - r0) * t;
    const col = o.grad && t > o.grad[0] ? o.grad[1] : color;
    const mo = o.grad && t > o.grad[0] ? (o.grad[2] || {}) : o;
    segs.push(blob(col, r, r, r, p.x, p.y, p.z, g, mo));
  }
  g.userData.segs = segs; return g;
}
export function eye(parent, x, y, z, r, iris = '#2b1d14', yaw = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw;
  blob('#fbfbf8', r, r, r * 0.7, 0, 0, 0, g, { rough: .25, noShadow: true });
  blob(iris, r * .66, r * .7, r * .4, 0, -r * .04, r * .44, g, { rough: .15, noShadow: true });
  blob('#09090d', r * .36, r * .42, r * .22, 0, -r * .04, r * .62, g, { rough: .1, noShadow: true });
  blob('#ffffff', r * .17, r * .17, r * .08, r * .24, r * .26, r * .72, g, { emissive: '#ffffff', ei: .7, noShadow: true });
  blob('#ffffff', r * .08, r * .08, r * .05, -r * .2, -r * .22, r * .74, g, { emissive: '#ffffff', ei: .5, noShadow: true });
  parent.add(g); return g;
}
function legs4(parent, col, paw, w, z, y, r, len, out) {
  const L = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const g = new THREE.Group(); g.position.set(sx * w, y, sz * z); parent.add(g);
    cap(col, r, len, 0, -len / 2, 0, g);
    blob(paw, r * 1.25, r * .8, r * 1.5, 0, -len - r * .55, r * .3, g);
    for (let k = -1; k <= 1; k++) blob(paw, r * .42, r * .38, r * .46, k * r * .62, -len - r * .72, r * 1.55, g, { lo: true, noShadow: true });
    L.push(g);
  }
  return L;
}

// paw soles for the fox and ferret shapes: a lobed heel pad and a bean under each toe, leathery and a little
// glossy (dark under dark paws, pink under pale ones), with small curved claws peeking out of the fur at the toe tips
function pawPads(legs, paw, r, len) {
  const pc = new THREE.Color(paw), lum = pc.r * .3 + pc.g * .59 + pc.b * .11, pad = lum > .5 ? '#d4979a' : new THREE.Color('#2b1d1d').lerp(pc, .15).getStyle();
  const claw = lum > .5 ? '#cfc3b0' : '#e6dccb', po = { noShadow: true, tiny: true, rough: .38 };
  for (const g of legs) {
    blob(pad, r * .42, r * .1, r * .38, 0, -len - r * 1.31, r * .12, g, po);
    for (const sx of [-1, 1]) blob(pad, r * .26, r * .09, r * .3, sx * r * .32, -len - r * 1.29, r * .36, g, po);
    for (let k = -1; k <= 1; k++) { blob(pad, r * .2, r * .07, r * .22, k * r * .62, -len - r * 1.07, r * 1.6, g, po);
      const cl = new THREE.Mesh(new THREE.ConeGeometry(r * .075, r * .34, 5), M(claw, { rough: .3 })); cl.castShadow = false; cl.rotation.x = Math.PI / 2 + .55; cl.position.set(k * r * .62, -len - r * .86, r * 1.98); g.add(cl); }
  }
}

// a real leathery nose for the fox, otter and ferret shapes: a heart-shaped pad with a groove down the middle
// running to the lip, comma-shaped nostrils curling out to the sides, and a pebbled, wet-looking surface
let _noseG = null;
function leatherNose(head, col, x, y, z, w) {
  if (!_noseG) { _noseG = new THREE.SphereGeometry(1, 22, 16); const p = _noseG.attributes.position;
    for (let i = 0; i < p.count; i++) { let px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      px *= 1 - .3 * Math.max(0, -py); if (pz > 0) pz *= .82 + .18 * (1 - Math.abs(py)); if (py > .3) py = .3 + (py - .3) * .6;
      if (pz > .2 && py < .35) pz -= .16 * Math.exp(-(px * px) / .02) * Math.min(1, (.35 - py) * 2);
      p.setXYZ(i, px, py, pz); } _noseG.computeVertexNormals(); }
  const g = new THREE.Group(); g.position.set(x, y, z); g.scale.set(w, w * .82, w * .85); head.add(g);
  const nm = M(col, { rough: .2, nose: 1 }); nm.userData.nose = true;
  const pad = new THREE.Mesh(_noseG, nm); pad.castShadow = false; g.add(pad);
  const dk = new THREE.Color(col).multiplyScalar(.35).lerp(new THREE.Color('#0a0606'), .5).getStyle();
  for (const sx of [-1, 1]) { const ns = new THREE.Mesh(new THREE.TorusGeometry(.2, .075, 5, 10, Math.PI * 1.1), M(dk, { rough: .6 })); ns.scale.set(1, .7, .5);
    ns.position.set(sx * .4, -.02, .78); ns.rotation.set(-.25, sx * .5, sx > 0 ? Math.PI * .95 : Math.PI * .05 - .1); ns.castShadow = false; ns.userData.nostril = sx; g.add(ns); }
  g.userData.noseG = true;
  const gr = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(0, -.25, .86), V3w(0, -.75, .82), V3w(0, -1.25, .62)), 6, .045, 4), M(dk, { rough: .6 })); gr.castShadow = false; g.add(gr);
  return g;
}

// small rounded ears for the otters and Frostling: a furred outer ear turned a little outward, a soft hollow
// sunk into its front in a darker, pinker skin tone, and a raised fur lip curling round the hollow's rim
function roundEar(head, col, sx, x, y, z, w, h, d, yaw = .5) {
  const g = new THREE.Group(); g.position.set(sx * x, y, z); g.rotation.y = sx * yaw; head.add(g);
  blob(col, w, h, d, 0, 0, 0, g);
  const cc = new THREE.Color(col), inner = cc.clone().multiplyScalar(.5).lerp(new THREE.Color('#b0706e'), .35).getStyle();
  const hol = blob(inner, w * .6, h * .58, d * .3, 0, -h * .06, d * .8, g, { noShadow: true, lo: true, rough: .75 }); hol.userData.earHollow = true;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(1, .16, 5, 20, Math.PI * 1.35), M(cc.clone().lerp(new THREE.Color('#ffffff'), .12).getStyle(), { rough: .9 }));
  lip.scale.set(w * .66, h * .64, d * .35); lip.rotation.z = -Math.PI * .175; lip.position.set(0, -h * .04, d * .82); lip.castShadow = false; lip.userData.earLip = true; g.add(lip);
  return g;
}
// ---------- creature builders -------------------------------------------------
const B = {};
// fox ears: tall pointed ears that cup forward into a deep hollow, a paler lining inside, a darker back that
// shades toward the tip, the glowing ember tip kept, and soft pale tufts of fur fanning up out of the hollow
let _foxTuftG = null;
function foxEar(e, c) {
  const g = boarEarGeo(1.05, 1), sc = [1.5, 1.15, 1.3];
  if (!g.attributes.color) { const p = g.attributes.position, cl = []; for (let i = 0; i < p.count; i++) { const u = p.getY(i) / .29; cl.push(1 - .45 * u * u, 1 - .45 * u * u, 1 - .45 * u * u); } g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); }
  const shell = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: c.a, vertexColors: true, roughness: .88, side: THREE.DoubleSide })); shell.scale.set(...sc); shell.castShadow = true; shell.userData.foxEar = true; e.add(shell);
  const lin = new THREE.Mesh(boarEarGeo(.8, .84, .02, .004), M(new THREE.Color(c.b).lerp(new THREE.Color('#e0b0a8'), .25).getStyle(), { rough: .72 })); lin.scale.set(...sc); lin.castShadow = false; lin.userData.earLining = true; e.add(lin);
  cone(c.c, .03, .075, 0, .305, .055, e, { emissive: c.c, ei: .8 });
  if (!_foxTuftG) { const parts = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler();
    for (let k = 0; k < 11; k++) { const f = k / 10 - .5, cg = new THREE.ConeGeometry(.007 - Math.abs(f) * .004, .1 + (1 - Math.abs(f) * 2) * .04, 4, 1); cg.translate(0, .05, 0);
      eu.set(.55 + (k % 3) * .12, 0, -f * 1.1); q.setFromEuler(eu); m4.compose(new THREE.Vector3(f * .085, .03 + (k % 3) * .022, -.035 + Math.abs(f) * .02), q, new THREE.Vector3(1, 1, 1)); cg.applyMatrix4(m4); cg.deleteAttribute('uv'); parts.push(cg); }
    _foxTuftG = mergeGeometries(parts); }
  const tufts = new THREE.Mesh(_foxTuftG, M(new THREE.Color(c.b).lerp(new THREE.Color('#ffffff'), .55).getStyle(), { rough: .95 })); tufts.castShadow = false; tufts.userData.earTufts = true; e.add(tufts);
}
B.fox = (c, R) => {
  const body = R.body;
  blob(c.a, .42, .36, .58, 0, .62, 0, body);
  blob(c.b, .3, .28, .3, 0, .62, .36, body);
  const head = new THREE.Group(); head.position.set(0, 1.02, .44); body.add(head); R.head = head;
  blob(c.a, .36, .33, .34, 0, 0, 0, head);
  blob(c.b, .24, .16, .2, -.12, -.1, .18, head); blob(c.b, .24, .16, .2, .12, -.1, .18, head);
  blob(c.a, .15, .12, .22, 0, -.06, .32, head);
  leatherNose(head, '#24161a', 0, -.01, .53, .058);
  R.eyes = [eye(head, -.15, .07, .26, .085, '#5a2b0b', -.35), eye(head, .15, .07, .26, .085, '#5a2b0b', .35)];
  R.ears = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * .2, .28, -.02); e.rotation.z = -s * .35; head.add(e);
    foxEar(e, c);
    R.ears.push(e);
  }
  R.legs = legs4(body, c.a, '#5a3523', .2, .32, .42, .07, .26); pawPads(R.legs, '#5a3523', .07, .26);
  // dark socks on the lower legs
  for (const l of R.legs) { const sk = cap('#4a2c1e', .074, .12, 0, -.2, 0, l); sk.castShadow = false; }
  // big bushy tail, fullest in the middle, turning to the tip colour, with a living flame on the end
  const tail = new THREE.Group(); tail.position.set(0, .7, -.5); body.add(tail); R.tail = tail;
  const tcv = new THREE.CatmullRomCurve3([V3w(0, 0, 0), V3w(0, .15, -.25), V3w(0, .5, -.35), V3w(0, .8, -.22)]);
  const NS = 34, NR = 16, tfr = tcv.computeFrenetFrames(NS, false), tp = [], tcl = [], ti = [], cA = new THREE.Color(c.a), cC = new THREE.Color(c.c), tt = new THREE.Color();
  for (let i = 0; i <= NS; i++) { const u = i / NS, q0 = tcv.getPointAt(u), r = .09 + .13 * Math.sin(Math.PI * Math.min(1, u * 1.05)) + .04 * u;
    tt.copy(cA).lerp(cC, THREE.MathUtils.smoothstep(u, .5, .8));
    for (let j = 0; j <= NR; j++) { const ph = j / NR * Math.PI * 2, tuft = 1 + .06 * Math.sin(ph * 5 + u * 20) * u, q = q0.clone().addScaledVector(tfr.normals[i], Math.cos(ph) * r * tuft).addScaledVector(tfr.binormals[i], Math.sin(ph) * r * tuft);
      tp.push(q.x, q.y, q.z); const k = .92 + .1 * Math.sin(ph * 7 + u * 31); tcl.push(tt.r * k, tt.g * k, tt.b * k); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const p0 = i * (NR + 1) + j, p1 = p0 + NR + 1; ti.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); }
  const tgeo = new THREE.BufferGeometry(); tgeo.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tgeo.setAttribute('color', new THREE.Float32BufferAttribute(tcl, 3)); tgeo.setIndex(ti); tgeo.computeVertexNormals();
  const tmesh = new THREE.Mesh(tgeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 })); tmesh.castShadow = true; tail.add(tmesh);
  const flame = new THREE.Group(); flame.position.set(0, .98, -.2); tail.add(flame); R.flame = flame;
  const fc = new THREE.Color(c.flame || '#ff8a1a'), fe = new THREE.Color(c.flameE || '#ff4a0a'), fk = new THREE.Color(c.flameCore || '#fff3a0');
  R.flameU = [];
  [[0, 0, 0, 1, .5], [.06, -.02, .03, .65, .32], [-.06, -.03, -.02, .7, .34], [0, -.01, .07, .55, .28]].forEach(([x, y, z, sc, H], k) => {
    const prof = []; for (let i = 0; i <= 12; i++) { const v = i / 12; prof.push(new THREE.Vector2(.13 * sc * Math.pow(Math.sin(Math.PI * Math.pow(v, .55)), 1.2) + .001, v * H)); }
    const fm = new THREE.ShaderMaterial({ uniforms: { uT: { value: k * 1.7 }, uH: { value: H }, uEdge: { value: fe.clone().lerp(fc, .3) }, uCore: { value: fk.clone() }, uMid: { value: fc.clone() } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `uniform float uT; uniform float uH; varying vec3 vP;
        void main() { vec3 p = position; float h = p.y / uH; p.x += sin(uT * 7.0 + h * 5.0) * 0.03 * h; p.z += cos(uT * 6.0 + h * 4.0) * 0.025 * h; vP = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uT; uniform float uH; uniform vec3 uEdge; uniform vec3 uCore; uniform vec3 uMid; varying vec3 vP;
        float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
        void main() { float h = clamp(vP.y / uH, 0.0, 1.0);
          float n = fn(vec2(vP.x * 14.0 + vP.z * 9.0, vP.y * 10.0 - uT * 5.0)) * 0.6 + fn(vec2(vP.x * 30.0 - vP.z * 20.0, vP.y * 22.0 - uT * 9.0)) * 0.4;
          float a = smoothstep(0.2, 0.65, (1.0 - h) * (0.55 + 0.75 * n));
          float core = smoothstep(0.55, 0.95, a * (1.2 - h));
          vec3 col = mix(uEdge, uMid, smoothstep(0.1, 0.6, a)); col = mix(col, uCore, core);
          gl_FragColor = vec4(col * (0.7 + a), a * 0.9); }` });
    const fl = new THREE.Mesh(new THREE.LatheGeometry(prof, 14), fm); fl.position.set(x, y - .05, z); fl.rotation.y = k * 1.3; fl.renderOrder = 3; fl.castShadow = false; flame.add(fl); R.flameU.push(fl); });
  // a few embers drifting up from the flame
  R.embers = [];
  for (let k = 0; k < 5; k++) { const em = blob(c.flameCore || '#ffe08a', .018, .018, .018, 0, 0, 0, tail, { emissive: c.flameE || '#ff8a1a', ei: 2.5, noShadow: true, tiny: true }); em.userData.ph = k / 5; R.embers.push(em); }
  R.height = 1.45;
};
B.otter = (c, R) => {
  const body = R.body;
  blob(c.a, .46, .5, .52, 0, .55, 0, body);
  blob(c.b, .34, .4, .3, 0, .5, .28, body);
  const head = new THREE.Group(); head.position.set(0, 1.08, .2); body.add(head); R.head = head;
  blob(c.a, .38, .34, .34, 0, 0, 0, head);
  blob(c.b, .2, .14, .16, 0, -.1, .27, head);
  leatherNose(head, '#1c2836', 0, -.03, .41, .068);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(.006, .006, .26, 6), M('#ffffff'));
    w.position.set(s * .16, -.1 + i * .04, .33); w.rotation.z = Math.PI / 2 + s * (i ? .12 : -.08); head.add(w);
  }
  R.eyes = [eye(head, -.15, .07, .27, .08, '#123a5c', -.3), eye(head, .15, .07, .27, .08, '#123a5c', .3)];
  R.ears = [-1, 1].map(sx => roundEar(head, c.c, sx, .29, .18, 0, .08, .07, .05, 1.25));
  for (const s of [-1, 1]) blob('#0c1218', .014, .01, .008, s * .03, -.02, .455, head, { tiny: true, noShadow: true }); // nostrils
  R.arms = [];
  for (const s of [-1, 1]) { const a = new THREE.Group(); a.position.set(s * .36, .72, .2); body.add(a); blob(c.a, .1, .2, .1, 0, -.12, .05, a);
    webFoot(a, c.c, new THREE.Color(c.c).lerp(new THREE.Color(c.b), .4).getStyle(), 0, -.3, .06, s, .1, 4); R.arms.push(a); }
  R.legs = [];
  for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.set(s * .22, .18, .1); body.add(l); blob(c.a, .12, .1, .14, 0, .02, 0, l);
    webFoot(l, c.c, new THREE.Color(c.c).lerp(new THREE.Color(c.b), .4).getStyle(), 0, -.14, .02, s, .2, 5); R.legs.push(l); }
  // thick tapering rudder tail, a little flatter than it is wide, with darker rings
  const tail = new THREE.Group(); tail.position.set(0, .3, -.4); body.add(tail); R.tail = tail;
  const tc = new THREE.CatmullRomCurve3([V3w(0, 0, 0), V3w(0, -.1, -.28), V3w(0, -.13, -.58), V3w(0, -.1, -.78)]);
  const NS = 36, NR = 14, fr = tc.computeFrenetFrames(NS, false), tpos = [], tcol = [], tidx = [], ta = new THREE.Color(c.a), tdk = ta.clone().multiplyScalar(.78);
  for (let i = 0; i <= NS; i++) { const u = i / NS, p = tc.getPointAt(u), r = .17 * Math.pow(1 - u, .7) + .012, ring = Math.sin(u * 30) > .55 && u > .2;
    for (let j = 0; j <= NR; j++) { const ph = j / NR * Math.PI * 2, q = p.clone().addScaledVector(fr.normals[i], Math.cos(ph) * r * .72).addScaledVector(fr.binormals[i], Math.sin(ph) * r * 1.15);
      tpos.push(q.x, q.y, q.z); const cc = ring ? tdk : ta; tcol.push(cc.r, cc.g, cc.b); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const p0 = i * (NR + 1) + j, p1 = p0 + NR + 1; tidx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(tpos, 3)); tg.setAttribute('color', new THREE.Float32BufferAttribute(tcol, 3)); tg.setIndex(tidx); tg.computeVertexNormals();
  const tm = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5 })); tm.castShadow = true; tail.add(tm);
  R.sleek = [c.a, c.b];
  blob('#bfe8ff', .12, .1, .12, 0, 1.5, .05, body, { opacity: .55, rough: .05, noShadow: true });
  R.height = 1.5;
};
// a leaf: length along +y, width along x, gently cupped and curled, with a pale midrib, side veins
// and a slightly toothed edge, coloured per vertex
function leafGeo(len, wid, cBase, cTip, curl = .2) {
  const NU = 10, NV = 6, pos = [], col = [], idx = [], A = new THREE.Color(cBase), Tc = new THREE.Color(cTip), t = new THREE.Color();
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, w = wid * Math.pow(Math.sin(Math.PI * Math.min(1, u * .95 + .05)), .8) * (1 + .07 * Math.sin(u * 44));
    for (let j = 0; j <= NV; j++) {
      const v = j / NV * 2 - 1;
      pos.push(v * w, u * len, curl * u * u * len + Math.abs(v) * w * .35);
      t.copy(A).lerp(Tc, u * .8);
      const rib = Math.abs(v) < .2 ? 1.25 : 1, vein = (Math.abs(((u * 7 - Math.abs(v) * 2.2) % 1 + 1) % 1 - .5) < .07 && Math.abs(v) > .2) ? 1.12 : 1, edge = Math.abs(v) > .85 ? .82 : 1;
      const k = rib * vein * edge; col.push(Math.min(1, t.r * k), Math.min(1, t.g * k), Math.min(1, t.b * k));
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const leafMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .55 });
// a twig antler beam: a smooth tube along a curve that tapers from base to tip, with lengthwise bark ridges
// and furrows (darker in the furrows, paler on the ridges), small knots, and the tip either rounded or pointed
function antlerGeo(pts, r0, r1, seed, point = false) {
  const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), NS = 14, NR = 9, fr = cv.computeFrenetFrames(NS, false);
  const pos = [], col = [], idx = [], dk = new THREE.Color('#3e2a18'), lt = new THREE.Color('#8a6a48'), tc = new THREE.Color();
  for (let i = 0; i <= NS; i++) { const u = i / NS, c0 = cv.getPointAt(u), tip = point ? Math.pow(1 - u, .8) : 1 - .55 * Math.pow(u, 6);
    const r = (r0 + (r1 - r0) * u) * tip, knot = Math.exp(-Math.pow((u - .45 - .1 * Math.sin(seed)) / .05, 2)) * .25;
    for (let j = 0; j <= NR; j++) { const a = j / NR * Math.PI * 2, rid = .5 + .5 * Math.sin(a * 5 + seed + u * 2.5 + Math.sin(u * 9 + seed) * .8);
      const rr = r * (1 + .1 * (rid - .5) + knot * Math.max(0, Math.cos(a - seed))), q = c0.clone().addScaledVector(fr.normals[i], Math.cos(a) * rr).addScaledVector(fr.binormals[i], Math.sin(a) * rr);
      pos.push(q.x, q.y, q.z); tc.copy(dk).lerp(lt, rid * .8 + .1 * Math.sin(u * 17 + j)).multiplyScalar(1 - .2 * knot); col.push(tc.r, tc.g, tc.b); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const end = cv.getPointAt(1), ei = pos.length / 3; pos.push(end.x, end.y, end.z); col.push(lt.r, lt.g, lt.b);
  for (let j = 0; j < NR; j++) idx.push(NS * (NR + 1) + j, ei, NS * (NR + 1) + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
B.fawn = (c, R) => {
  const body = R.body;
  blob(c.a, .36, .34, .56, 0, .82, 0, body);
  // dappled spots lying flat on the back in two rows
  for (let i = 0; i < 8; i++) { const sx = i % 2 ? .13 : -.13, z = -.34 + i * .09, y0 = .82, nrm = new THREE.Vector3(sx / .36 / .36, .55 / .34 / .34, z / .56 / .56).normalize();
    const py = y0 + .34 * Math.sqrt(Math.max(0, 1 - (sx / .36) ** 2 - (z / .56) ** 2)) - .005;
    const sp = blob(c.b, .055 - (i % 3) * .008, .012, .045, sx, py, z, body, { noShadow: true, lo: true }); sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm); }
  blob(c.b, .24, .24, .22, 0, .8, .32, body);
  const neck = cap(c.a, .13, .25, 0, 1.08, .4, body); neck.rotation.x = .4;
  // a collar of leaves around the base of the neck
  const lc = new THREE.Color(c.c), lcD = lc.clone().multiplyScalar(.72).getStyle(), lcL = lc.clone().lerp(new THREE.Color('#e8f4a0'), .25).getStyle();
  const collar = []; for (let k = 0; k < 11; k++) { const a = (k / 11) * Math.PI * 2; const g = leafGeo(.15, .05, lcD, lcL, .3); g.rotateX(.5 + Math.cos(a) * .35); g.rotateY(a); g.translate(Math.sin(a) * .15, .92 + Math.cos(a) * .04, .4 + Math.cos(a) * .11); collar.push(g); }
  const cm = new THREE.Mesh(mergeGeometries(collar), leafMat()); cm.castShadow = true; body.add(cm);
  const head = new THREE.Group(); head.position.set(0, 1.35, .55); body.add(head); R.head = head;
  blob(c.a, .27, .26, .3, 0, 0, 0, head);
  blob(c.b, .15, .13, .17, 0, -.08, .22, head);
  // a deer's nose: a broad, moist, dark leather pad with curled nostrils and a groove to the lip, a pale band
  // circling the muzzle just behind it, and a dark chin patch under the lower lip
  { const ng = leatherNose(head, '#221810', 0, -.038, .372, .06); ng.scale.x *= 1.3;
    const bc = new THREE.Color(c.b).lerp(new THREE.Color('#f4efe6'), .65).getStyle();
    const band = new THREE.Mesh(new THREE.TorusGeometry(1, .1, 6, 28), M(bc, { rough: .9 })); band.scale.set(.114, .1, .12); band.position.set(0, -.082, .33); band.castShadow = false; band.userData.muzzleBand = true; head.add(band);
    const chin = blob(new THREE.Color(c.a).multiplyScalar(.45).getStyle(), .05, .026, .04, 0, -.198, .27, head, { noShadow: true, lo: true, rough: .85 }); chin.rotation.x = -.35; chin.userData.chinPatch = true; }
  R.eyes = [eye(head, -.14, .06, .18, .085, '#2c1b0d', -.45), eye(head, .14, .06, .18, .085, '#2c1b0d', .45)];
  R.ears = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * .25, .1, -.05); e.rotation.z = -s * 1.1; head.add(e);
    blob(c.a, .07, .17, .04, 0, .14, 0, e); blob(c.b, .04, .12, .02, 0, .14, .025, e); R.ears.push(e);
  }
  // branching twig antlers with real leaves and a small bud at the tip
  R.leaves = [];
  const lm = leafMat();
  for (const s of [-1, 1]) {
    const st = new THREE.Group(); st.position.set(s * .1, .22, -.02); head.add(st);
    // smooth tapering beams with ridged bark, a knobbly burr ring where each antler leaves the head, and a
    // pointed side tine (replaces the old strings of beads)
    const am = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88 });
    const beam = new THREE.Mesh(antlerGeo([[0, -.02, 0], [s * .06, .16, 0], [s * .14, .3, -.02]], .027, .012, 3 + s), am); beam.castShadow = true; beam.userData.antler = true; st.add(beam);
    const tine = new THREE.Mesh(antlerGeo([[s * .045, .12, 0], [s * .01, .24, -.06], [s * -.02, .33, -.1]], .015, .002, 7 + s, true), am); tine.castShadow = true; tine.userData.antler = true; st.add(tine);
    const burr = new THREE.Mesh(new THREE.TorusGeometry(.03, .011, 6, 14), M('#4e3622', { rough: .95 })); burr.rotation.x = Math.PI / 2; burr.position.y = .005; burr.castShadow = false; burr.userData.antlerBurr = true; st.add(burr);
    blob('#f6b8d0', .022, .028, .022, s * .14, .315, -.02, st, { lo: true, noShadow: true });
    const spots = [[s * .03, .08, 0, -s * .9, .2], [s * .07, .17, 0, -s * 1.3, .25], [s * .1, .23, -.01, -s * .5, .3], [s * .0, .25, -.07, s * .3, .22], [s * .13, .29, -.02, -s * .2, .18]];
    for (const [x, y, z, rz, L] of spots) { const lf = new THREE.Mesh(leafGeo(L * .55, L * .22, lcD, lcL, .25), lm); lf.position.set(x, y, z); lf.rotation.set(-.3, s * .3, rz); lf.castShadow = true; st.add(lf); R.leaves.push(lf); }
  }
  R.legs = legs4(body, c.a, '#3a2a1c', .17, .34, .66, .055, .5);
  // cloven hooves: two glossy dark keratin toes split down the middle and splayed a touch, a band of shorter
  // darker hair at the top of the hoof, and two small dewclaws higher up at the back
  for (const l of R.legs) { l.children.slice(1, 5).forEach(o => l.remove(o));
    const hoofC = '#2a1e16', ho = { rough: .25 };
    for (const sx of [-1, 1]) { const h = blob(hoofC, .03, .044, .062, sx * .031, -.53, .016, l, ho); h.rotation.y = sx * .12; h.rotation.x = -.08;
      blob('#4a3a2c', .02, .006, .03, sx * .031, -.571, .02, l, { noShadow: true, tiny: true, rough: .7 }); }
    const cor = new THREE.Mesh(new THREE.TorusGeometry(.052, .013, 6, 18), M(new THREE.Color(c.a).multiplyScalar(.7).getStyle(), { rough: .9 })); cor.rotation.x = Math.PI / 2; cor.position.y = -.488; cor.castShadow = false; l.add(cor);
    for (const sx of [-1, 1]) { const dw = blob(hoofC, .012, .018, .014, sx * .026, -.47, -.05, l, { noShadow: true, tiny: true, rough: .3 }); dw.rotation.x = .5; } }
  // real deer legs: a muscled upper leg (shoulder in front, a deeper haunch behind) tapering into the slim lower
  // leg, with a knee or hock joint showing part way down, instead of one thin stick all the way
  R.legs.forEach((l, i) => { const hind = i >= 2;
    const up = blob(c.a, hind ? .1 : .085, hind ? .2 : .17, hind ? .125 : .1, 0, -.08, hind ? -.02 : .01, l); up.rotation.x = hind ? .18 : -.08;
    const mid = blob(c.a, .066, .12, .07, 0, -.24, hind ? -.03 : .01, l); mid.rotation.x = hind ? .3 : 0;
    blob(new THREE.Color(c.a).multiplyScalar(.9).getStyle(), .05, .045, .055, 0, hind ? -.33 : -.3, hind ? -.045 : .02, l, { lo: true }); });
  const tail = new THREE.Group(); tail.position.set(0, .98, -.54); body.add(tail); R.tail = tail;
  blob(c.b, .08, .11, .07, 0, .02, 0, tail);
  const tl = []; for (let k = 0; k < 3; k++) { const g = leafGeo(.16, .05, lcD, lcL, .3); g.rotateX(-2.4); g.rotateZ((k - 1) * .5); g.translate(0, .06, -.02); tl.push(g); }
  const tm = new THREE.Mesh(mergeGeometries(tl), leafMat()); tm.castShadow = true; tail.add(tm);
  R.height = 1.75;
};
// a coat of soft fur clumps over an ellipsoid: each clump is a small cone leaning outward and a little
// down, pale at the root and lighter at the tip, merged into one mesh so it stays cheap to draw
function furCoatGeo(cx, cy, cz, rx, ry, rz, n, len, rad, cRoot, cTip, seed, skip) {
  const pos = [], col = [], idx = [], tips = [], nrmA = []; const A = new THREE.Color(cRoot), T = new THREE.Color(cTip);
  const rnd = (k) => { const x = Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const nrm = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), fwd = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < n * 3 && k < n; i++) {
    const u = rnd(i * 3), v = rnd(i * 3 + 1); const th = u * Math.PI * 2, ph = Math.acos(1 - 2 * v);
    nrm.set(Math.sin(ph) * Math.sin(th), Math.cos(ph), Math.sin(ph) * Math.cos(th));
    if (skip && skip(nrm)) continue;
    const base = new THREE.Vector3(cx + nrm.x * rx * .9, cy + nrm.y * ry * .9, cz + nrm.z * rz * .9);
    const out = new THREE.Vector3(nrm.x / rx, nrm.y / ry, nrm.z / rz).normalize();
    // locks lie back along the body like a coat rather than standing out like quills
    { const bias = new THREE.Vector3(0, -.55, -.45); bias.addScaledVector(out, -bias.dot(out)); if (bias.lengthSq() < .01) bias.set(0, -1, 0).addScaledVector(out, -out.y); bias.normalize();
      // the lie of the fur runs along the surface (back and down), so from behind the locks are seen along their length, not end-on as flat discs
      fwd.copy(out).multiplyScalar(.5).addScaledVector(bias, .85).add(new THREE.Vector3(rnd(i * 7) - .5, rnd(i * 7 + 2) - .5, rnd(i * 7 + 4) - .5).multiplyScalar(.3)).normalize(); }
    up.set(0, 1, 0); if (Math.abs(fwd.y) > .9) up.set(1, 0, 0); side.crossVectors(fwd, up).normalize(); up.crossVectors(side, fwd).normalize();
    const L = len * (.75 + rnd(i * 5) * .5), r = rad * (.9 + rnd(i * 5 + 1) * .4), o = pos.length / 3;
    const tint = (.985 + rnd(i * 11) * .02) * (.9 + .1 * THREE.MathUtils.smoothstep(nrm.y, -.6, .7)), rc = A.clone().lerp(T, .8), mc = A.clone().lerp(T, .93); // neighbouring locks differ only slightly, so the coat reads as one soft surface
    // a rounded lock: a base ring, a fuller ring part way up and a soft point, shaded as part of the coat's surface
    for (const [f, rr, cc, tt] of [[0, 1, rc, 0], [.42, 1.12, mc, .5]]) for (let s2 = 0; s2 < 7; s2++) { const a = s2 / 7 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const p = base.clone().addScaledVector(fwd, L * f).addScaledVector(side, ca * r * rr).addScaledVector(up, sa * r * rr); pos.push(p.x, p.y, p.z); col.push(cc.r * tint, cc.g * tint, cc.b * tint); tips.push(tt);
      nrmA.push(out.x, out.y, out.z); }
    const tip = base.clone().addScaledVector(fwd, L); pos.push(tip.x, tip.y, tip.z); col.push(T.r, T.g, T.b); tips.push(1); nrmA.push(out.x, out.y, out.z);
    for (let s2 = 0; s2 < 7; s2++) { const a0 = o + s2, a1 = o + (s2 + 1) % 7, b0 = a0 + 7, b1 = a1 + 7; idx.push(a0, a1, b0, a1, b1, b0, b0, b1, o + 14); }
    k++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aFurTip', new THREE.Float32BufferAttribute(tips, 1)); g.setIndex(idx); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrmA, 3)); return g;
}
// a small cumulus puff: an ellipsoid pushed out into rounded billows by a few overlapping bumps, the base
// flattened, white on top shading to a faint blue-grey underneath
const _cloudG = [];
function cloudPuffGeo(seed) {
  const k = seed % 3; if (_cloudG[k]) return _cloudG[k];
  const g0 = new THREE.IcosahedronGeometry(1, 2); g0.deleteAttribute('uv'); g0.deleteAttribute('normal'); const g = mergeVertices(g0), p = g.attributes.position, v = new THREE.Vector3(), col = [];
  const bumps = [[0, .55, 0, .55], [-.55, .25, .2, .45], [.6, .2, -.15, .42], [.15, .35, .55, .38], [-.2, .3, -.55, .36]].map(b => ({ c: new THREE.Vector3(b[0], b[1], b[2] + k * .07).normalize(), w: b[3] }));
  const top = new THREE.Color('#ffffff'), bot = new THREE.Color('#c9d6e6'), tc = new THREE.Color();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let r = 1; for (const b of bumps) r += b.w * Math.pow(Math.max(0, v.dot(b.c)), 6);
    r += .05 * Math.sin(v.x * 9 + k) * Math.sin(v.z * 8 - k); v.multiplyScalar(r); if (v.y < -.25) v.y = -.25 - (v.y + .25) * .25;
    p.setXYZ(i, v.x * .085, v.y * .06, v.z * .075); tc.copy(bot).lerp(top, THREE.MathUtils.smoothstep(v.y, -.3, .6)); col.push(tc.r, tc.g, tc.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return (_cloudG[k] = g);
}
// a bunny paw: a soft ellipsoid whose front end swells into three rounded toes with shallow clefts between them
// and a flattened sole; coloured from the coat colour to paler toe tips
const _pawG = {};
function bunnyPawGeo(rx, ry, rz, cA, cTip, kind) {
  const key = [rx, ry, rz, cA, cTip].join('_'); if (_pawG[key]) return _pawG[key];
  const g0 = new THREE.IcosahedronGeometry(1, 3); g0.deleteAttribute('uv'); g0.deleteAttribute('normal'); const g = mergeVertices(g0), p = g.attributes.position, v = new THREE.Vector3(), col = [];
  const A = new THREE.Color(cA), T = new THREE.Color(cTip), tc = new THREE.Color();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const front = Math.max(0, v.z), low = Math.max(0, -v.y + .2);
    let toe = 0; for (const tx of [-.45, 0, .45]) toe = Math.max(toe, Math.exp(-Math.pow((v.x - tx) / .2, 2)));
    const r = 1 + front * front * (toe * .22 - .1) * (kind ? .8 : 1) * Math.min(1, low * 1.4);
    let x = v.x * r, y = v.y * r, z = v.z * r; if (y < -.75) y = -.75 - (y + .75) * .3;
    p.setXYZ(i, x * rx, y * ry, z * rz); tc.copy(A).lerp(T, THREE.MathUtils.smoothstep(front * Math.min(1, low * 1.4), .35, .9) * .85); col.push(tc.r, tc.g, tc.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return (_pawG[key] = g);
}
B.bunny = (c, R) => {
  const body = R.body; const cloud = R.sp === 'cloudhop';
  const tipC = new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .35).getStyle(), rootC = new THREE.Color(c.a).multiplyScalar(.93).getStyle();
  const coatM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.DoubleSide });
  blob(c.a, .46, .42, .46, 0, .48, 0, body);
  // a thick coat of fur clumps over the body (none underneath)
  const coat = new THREE.Mesh(furCoatGeo(0, .48, 0, .46, .42, .46, 620, .11, .04, rootC, tipC, 3, n => n.y < -.55), coatM); coat.castShadow = false; coat.receiveShadow = false; body.add(coat);
  // fluffy chest bib, a shade paler
  blob(new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .5).getStyle(), .26, .24, .14, 0, .52, .36, body, { rough: .95 });
  const head = new THREE.Group(); head.position.set(0, .82, .22); body.add(head); R.head = head;
  blob(c.a, .31, .28, .29, 0, 0, 0, head);
  head.add(new THREE.Mesh(furCoatGeo(0, 0, 0, .31, .28, .29, 260, .06, .03, rootC, tipC, 7, n => (n.z > .35 && n.y < .55) || n.y < -.6), coatM));
  // muzzle: puffy cheeks, a soft Y-shaped nose that twitches, the split lip and two little front teeth
  const muzzleC = new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .6).getStyle();
  blob(muzzleC, .1, .08, .08, -.06, -.1, .24, head, { rough: .9 }); blob(muzzleC, .1, .08, .08, .06, -.1, .24, head, { rough: .9 });
  const nose = new THREE.Group(); nose.position.set(0, -.035, .29); head.add(nose); R.nose = nose;
  const noseC = new THREE.Color(c.b).lerp(new THREE.Color('#d0707e'), .35).getStyle();
  for (const sx of [-1, 1]) { const lobe = blob(noseC, .026, .02, .02, sx * .016, 0, 0, nose, { rough: .35, noShadow: true, lo: true }); lobe.rotation.z = sx * .5;
    const nos = blob('#6a3a40', .009, .004, .004, sx * .02, -.004, .016, nose, { noShadow: true, tiny: true }); nos.rotation.z = sx * .6; }
  const groove = new THREE.Mesh(new THREE.CylinderGeometry(.0035, .0035, .05, 5), M('#8a5a5e', { rough: .6 })); groove.position.set(0, -.064, .29); head.add(groove);
  for (const sx of [-1, 1]) { const tooth = blob('#fbf7ee', .012, .02, .006, sx * .0125, -.118, .29, head, { rough: .25, noShadow: true, lo: true }); }
  blob(c.b, .07, .04, .02, -.2, -.06, .22, head, { opacity: .55, noShadow: true }); blob(c.b, .07, .04, .02, .2, -.06, .22, head, { opacity: .55, noShadow: true });
  R.eyes = [eye(head, -.13, .06, .22, .075, '#3a2440', -.35), eye(head, .13, .06, .22, .075, '#3a2440', .35)];
  // a pale ring of fur around each eye
  for (const sx of [-1, 1]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(.083, .013, 6, 22), M(muzzleC, { rough: .9 })); ring.position.set(sx * .13, .06, .215); ring.rotation.y = sx * .35; ring.scale.z = .5; head.add(ring); }
  // long ears: furred backs, a pink inner ear with fine veins, a fringe along the edges and darker tips
  R.ears = [];
  const veinM = M(new THREE.Color(c.b).multiplyScalar(.82).getStyle(), { rough: .6 }), tipEar = new THREE.Color(c.c).lerp(new THREE.Color(c.a), .45).getStyle();
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * .12, .22, -.04); e.rotation.z = -s * .25; head.add(e);
    blob(c.a, .08, .3, .06, 0, .28, 0, e); blob(c.b, .045, .22, .02, 0, .28, .045, e, { rough: .55 });
    blob(tipEar, .06, .07, .05, 0, .52, -.004, e, { rough: .9 });
    for (const vx of [-1, 0, 1]) { const vn = new THREE.Mesh(new THREE.CylinderGeometry(.002, .003, .2 - Math.abs(vx) * .05, 4), veinM); vn.position.set(vx * .012, .28, .064); vn.rotation.z = vx * -.1; e.add(vn); }
    const fringe = new THREE.Mesh(furCoatGeo(0, .28, 0, .08, .3, .06, 46, .045, .02, rootC, tipC, 11 + s, n => Math.abs(n.x) < .55), coatM); e.add(fringe);
    R.ears.push(e);
  }
  // paws: two small front paws and long hind feet with toe tufts and pale soles
  R.legs = [];
  const soleC = new THREE.Color(c.c).lerp(new THREE.Color('#ffffff'), .55).getStyle();
  // each paw is one soft furry shape whose front splits into three rounded toes (no longer a ball with three
  // smaller balls stuck on), paler toward the toe tips, with a light coat of fur clumps over the top
  const pawM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 });
  for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.set(s * .16, .14, .3); body.add(l);
    const pw = new THREE.Mesh(bunnyPawGeo(.08, .1, .09, c.a, tipC, 0), pawM); pw.position.set(0, -.04, .03); pw.castShadow = true; pw.userData.bunnyPaw = true; l.add(pw);
    const pf = new THREE.Mesh(furCoatGeo(0, -.04, .03, .08, .1, .09, 26, .035, .02, rootC, tipC, 21 + s, n => n.y < -.3 || n.z > .6), coatM); pf.castShadow = false; l.add(pf); R.legs.push(l); }
  for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.set(s * .27, .11, -.02); body.add(l);
    const hf = new THREE.Mesh(bunnyPawGeo(.1, .07, .24, c.a, tipC, 1), pawM); hf.position.set(0, -.03, .08); hf.castShadow = true; hf.userData.bunnyPaw = true; l.add(hf);
    blob(soleC, .075, .02, .2, 0, -.088, .08, l, { rough: .9, noShadow: true, lo: true }); R.legs.push(l); }
  // cotton tail: a round puff of clumps
  const tail = new THREE.Group(); tail.position.set(0, .5, -.46); body.add(tail); R.tail = tail;
  blob('#ffffff', .12, .12, .12, 0, 0, 0, tail);
  tail.add(new THREE.Mesh(furCoatGeo(0, 0, 0, .12, .12, .12, 150, .05, .025, '#f6f6f6', '#ffffff', 5), coatM));
  // Cloudhop trails little wisps of cloud that drift around its feet and back
  if (cloud) { R.clouds = [];
    // each puff is one soft, lumpy little cumulus (no longer three see-through balls): billowing bumps on top,
    // a flatter, faintly blue-grey underside, and it fades in, drifts and thins away as it rises
    for (let k = 0; k < 6; k++) { const g = new THREE.Group(); body.add(g);
      const cm = new THREE.Mesh(cloudPuffGeo(k), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: c.b, emissiveIntensity: .12, transparent: true, opacity: .6, depthWrite: false }));
      cm.castShadow = false; cm.userData.cloudPuff = true; g.add(cm); g.userData.mesh = cm;
      g.userData.ph = k / 6; R.clouds.push(g); } }
  R.hop = true; R.height = 1.3;
};
// one tapered feather: length along -z, width along y (or x when flat), a raised shaft down the middle,
// slight downward curl, coloured base to tip with a darker shaft and vane edge
const _fq = new THREE.Quaternion(), _fs = new THREE.Vector3(1, 1, 1), _fm = new THREE.Matrix4();
function featherGeo(len, wid, cBase, cTip, side = 1, flat = false, curl = .12) {
  const NU = 8, NV = 4, pos = [], col = [], idx = [], tips = [], fuv = [];
  const A = new THREE.Color(cBase), Bc = new THREE.Color(cTip), tmp = new THREE.Color();
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, w = wid * Math.pow(Math.sin(Math.PI * Math.min(1, u * .92 + .08)), .7) * (u < .15 ? .55 + u * 3 : 1);
    for (let j = 0; j <= NV; j++) {
      const v = j / NV * 2 - 1;
      const across = v * w, ridge = (1 - Math.abs(v)) * w * .28 + Math.sin(u * Math.PI) * len * .03, down = -curl * u * u * len;
      if (flat) pos.push(across, ridge * side + down * .3, -u * len);
      else pos.push(ridge * side, across + down, -u * len);
      tmp.copy(A).lerp(Bc, Math.pow(u, 1.4));
      const sh = (Math.abs(v) < .3 ? .78 : 1) * (Math.abs(v) > .85 ? .86 : 1) * (.92 + .08 * Math.sin(u * 23 + v * 3));
      col.push(tmp.r * sh, tmp.g * sh, tmp.b * sh); tips.push(u * u * .6); fuv.push(u, v);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aFurTip', new THREE.Float32BufferAttribute(tips, 1));
  g.setAttribute('aFU', new THREE.Float32BufferAttribute(fuv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function placeFeather(g, x, y, z, rx, ry = 0, rz = 0) {
  _fq.setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')); _fm.compose(new THREE.Vector3(x, y, z), _fq, _fs); return g.applyMatrix4(_fm);
}
const featherMat = () => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72, side: THREE.DoubleSide }); m.userData.feather = true; return m; };
function featherMesh(geos, parent) {
  const m = new THREE.Mesh(mergeGeometries(geos), featherMat()); m.castShadow = true; parent.add(m); return m;
}
B.bird = (c, R) => {
  const body = R.body;
  const mid = new THREE.Color(c.a).lerp(new THREE.Color(c.c), .45).getStyle();
  const dark = new THREE.Color(c.c).multiplyScalar(.72).getStyle();
  blob(c.a, .4, .4, .44, 0, .62, 0, body);
  blob(c.b, .3, .32, .26, 0, .55, .24, body);
  // soft breast feathers overlapping in rows down the chest
  const breast = [];
  for (let r = 0; r < 3; r++) for (let k = 0; k < 5 - (r === 0 ? 1 : 0); k++) {
    const n = 5 - (r === 0 ? 1 : 0), th = (k - (n - 1) / 2) * .34, ph = .42 - r * .3;
    const d = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.sin(ph), Math.cos(th) * Math.cos(ph));
    breast.push(placeFeather(featherGeo(.13, .065, c.b, new THREE.Color(c.b).multiplyScalar(.9).getStyle(), -1, true, .05), d.x * .29, .55 + d.y * .31, .24 + d.z * .25, -1.45 + r * .12, th));
  }
  featherMesh(breast, body);
  const head = new THREE.Group(); head.position.set(0, 1.02, .12); body.add(head); R.head = head;
  blob(c.a, .28, .27, .27, 0, 0, 0, head);
  // a real beak: a curved upper bill with a slight hook, darkening to the tip, a slimmer lower bill under it,
  // a dark gape line where they meet and two small nostrils near the base
  { const bc = new THREE.Color(c.c), dark = bc.clone().multiplyScalar(.55), lite = bc.clone().lerp(new THREE.Color('#fff4dc'), .18), tc = new THREE.Color();
    const bill = (r, h, hook, sy) => { const g = new THREE.ConeGeometry(r, h, 16, 6); g.rotateX(Math.PI / 2); const p = g.attributes.position, cl = [];
      for (let i = 0; i < p.count; i++) { const z = p.getZ(i), u = (z + h / 2) / h; p.setY(i, p.getY(i) * sy - hook * u * u * h); p.setX(i, p.getX(i) * .85);
        tc.copy(lite).lerp(dark, Math.pow(Math.min(1, Math.max(0, u)), 2.2)); cl.push(tc.r, tc.g, tc.b); }
      g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.computeVertexNormals(); return g; };
    const bm = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: .32 });
    const up = new THREE.Mesh(bill(.07, .2, .22, .78), bm); up.position.set(0, -.01, .31); head.add(up);
    const lo = new THREE.Mesh(bill(.05, .15, -.05, .5), bm); lo.position.set(0, -.055, .29); head.add(lo);
    const gm = M(dark.getStyle(), { rough: .6 });
    for (const sx of [-1, 1]) { const gp = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(sx * .052, -.04, .225), V3w(sx * .035, -.042, .3), V3w(sx * .012, -.046, .37)), 8, .0045, 4), gm); gp.castShadow = false; head.add(gp);
      const ns = blob(dark.clone().multiplyScalar(.5).getStyle(), .009, .006, .014, sx * .026, .03, .27, head, { noShadow: true, tiny: true }); ns.rotation.y = sx * .4; } }
  R.eyes = [eye(head, -.13, .06, .19, .07, '#1a1a2a', -.45), eye(head, .13, .06, .19, .07, '#1a1a2a', .45)];
  // crest of three swept-back plumes
  { const cm = featherMesh([0, 1, 2].map(i => placeFeather(featherGeo(.2 - i * .03, .04, c.a, c.c, 1, true, -.1), (i - 1) * .045, .23, .02 - i * .04, 1.05 + i * .2, (i - 1) * .18)), head);
    const pv = new THREE.Group(); pv.position.set(0, .22, -.02); head.add(pv); pv.add(cm); cm.position.set(0, -.22, .02); R.crest = pv; }
  // neck ruff where the head meets the body
  featherMesh(Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return placeFeather(featherGeo(.14, .06, c.a, mid, -1, true, .05), Math.sin(a) * .2, .86, .1 + Math.cos(a) * .18, -1.25, a); }), body);
  R.wings = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(s * .36, .72, 0); body.add(w);
    blob(c.a, .07, .17, .22, s * .03, -.03, .03, w); // fleshy wing root
    const gs = [];
    // long primaries fanned at the back of the wing, then secondaries, then short coverts on top
    for (let i = 0; i < 5; i++) gs.push(placeFeather(featherGeo(.5 - i * .03, .055, mid, dark, s, false, .1), s * (.05 + i * .006), -.1 - i * .012, .02 - i * .015, -.12 - i * .17));
    for (let i = 0; i < 5; i++) gs.push(placeFeather(featherGeo(.32, .06, c.a, mid, s, false, .08), s * (.08 + i * .004), -.05, .17 - i * .05, -.85 - i * .06));
    for (let i = 0; i < 6; i++) gs.push(placeFeather(featherGeo(.17, .05, c.a, c.a, s, false, .05), s * (.105 + i * .003), .04, .19 - i * .05, -.75 - i * .04));
    featherMesh(gs, w);
    R.wings.push(w);
  }
  const tail = new THREE.Group(); tail.position.set(0, .55, -.38); body.add(tail); R.tail = tail;
  featherMesh(Array.from({ length: 7 }, (_, i) => { const k = i - 3; return placeFeather(featherGeo(.42 - Math.abs(k) * .03, .06, i % 2 ? c.a : mid, dark, 1, true, -.04), k * .035, Math.abs(k) * -.006, 0, .12, k * .2); }), tail);
  R.legs = [];
  // scaly bird feet: three toes spread forward and one behind, jointed with little knuckle pads and tipped with
  // small dark claws, on a thin leg ringed with scales
  const toeG = new THREE.CapsuleGeometry(.011, .07, 3, 8), hindG = new THREE.CapsuleGeometry(.011, .045, 3, 8), clawG = new THREE.ConeGeometry(.008, .03, 6), ringG = new THREE.TorusGeometry(.03, .004, 4, 12);
  const clawM = M(new THREE.Color(c.c).multiplyScalar(.35).getStyle(), { rough: .3 }), scaleM = M(new THREE.Color(c.c).multiplyScalar(.82).getStyle());
  for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.set(s * .14, .26, .05); body.add(l); cap(c.c, .03, .14, 0, -.08, 0, l);
    for (let k = 0; k < 4; k++) { const rg = new THREE.Mesh(ringG, scaleM); rg.rotation.x = Math.PI / 2; rg.position.y = -.02 - k * .035; rg.castShadow = false; l.add(rg); }
    blob(c.c, .035, .025, .035, 0, -.205, .01, l, { lo: true });
    for (const a of [-.5, 0, .5]) { const tg = new THREE.Group(); tg.position.set(0, -.217, .015); tg.rotation.set(-.12, a, 0); l.add(tg);
      const t = new THREE.Mesh(toeG, M(c.c)); t.rotation.x = Math.PI / 2; t.position.z = .05; tg.add(t);
      for (const z of [.035, .07]) blob(c.c, .014, .011, .014, 0, -.002, z, tg, { tiny: true, noShadow: true });
      const cl = new THREE.Mesh(clawG, clawM); cl.rotation.x = Math.PI / 2 + .5; cl.position.set(0, -.006, .102); cl.castShadow = false; tg.add(cl); }
    { const tg = new THREE.Group(); tg.position.set(0, -.217, 0); tg.rotation.x = .15; l.add(tg); const t = new THREE.Mesh(hindG, M(c.c)); t.rotation.x = Math.PI / 2; t.position.z = -.035; tg.add(t);
      const cl = new THREE.Mesh(clawG, clawM); cl.rotation.x = -Math.PI / 2 - .5; cl.position.set(0, -.006, -.072); cl.castShadow = false; tg.add(cl); }
    R.legs.push(l); }
  R.height = 1.35;
};
// coiled snail shell: a tube swept along a growing spiral so each whorl wraps the last, with growth
// ridges and a spiral colour band painted per vertex, ending in a flared lip
function spiralShellGeo(cBase, cBand) {
  const NU = 140, NV = 18, a = .155, b = .154, th0 = -3 * Math.PI, th1 = Math.PI, pos = [], col = [], idx = [], su = [];
  const A = new THREE.Color(cBase), Bd = new THREE.Color(cBand), t = new THREE.Color(), X = new THREE.Vector3(1, 0, 0);
  const C = (th) => { const R = a * Math.exp(b * th), ps = th - 1.25 * Math.PI; return new THREE.Vector3(Math.sin(th * .5 + 1.5) * .0, R * Math.sin(ps), R * Math.cos(ps)); };
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, th = th0 + (th1 - th0) * u, R = a * Math.exp(b * th), r = R * .47 * (u > .96 ? 1 + (u - .96) * 4 : 1);
    const p = C(th), T = C(th + .01).sub(p).normalize(), N = new THREE.Vector3().crossVectors(X, T).normalize();
    const ridge = 1 + .035 * Math.pow(Math.abs(Math.sin(th * 7)), 6);
    for (let j = 0; j <= NV; j++) {
      const ph = j / NV * Math.PI * 2, rr = r * ridge;
      const q = p.clone().addScaledVector(N, Math.cos(ph) * rr).addScaledVector(X, Math.sin(ph) * rr * .9);
      pos.push(q.x, q.y, q.z);
      const band = Math.exp(-Math.pow((Math.cos(ph) + .2) / .25, 2)) * .8;
      t.copy(A).lerp(Bd, band); const sh = (.82 + .18 * Math.pow(Math.abs(Math.sin(th * 7)), 3)) * (.75 + .25 * u);
      col.push(t.r * sh, t.g * sh, t.b * sh); su.push(th, j / NV, u);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const p0 = i * (NV + 1) + j, p1 = p0 + NV + 1; idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aSU', new THREE.Float32BufferAttribute(su, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { g, end: C(th1), endR: a * Math.exp(b * th1) * .47 * 1.16, endT: C(th1 + .01).sub(C(th1)).normalize() };
}
B.snail = (c, R) => {
  const body = R.body;
  const foot = blob(c.a, .32, .2, .75, 0, .2, .05, body); R.foot = foot;
  // soft rippled skirt around the foot
  const sk = new THREE.TorusGeometry(1, .09, 6, 48), skp = sk.attributes.position;
  for (let i = 0; i < skp.count; i++) { const x = skp.getX(i), y = skp.getY(i), z = skp.getZ(i), an = Math.atan2(y, x); skp.setXYZ(i, x, y, z + Math.sin(an * 14) * .035); }
  sk.computeVertexNormals();
  const skirt = new THREE.Mesh(sk, M(new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .15).getStyle(), { rough: .3 })); skirt.rotation.x = Math.PI / 2; skirt.scale.set(.3, .72, .5); skirt.position.set(0, .08, .05); body.add(skirt);
  const head = new THREE.Group(); head.position.set(0, .55, .58); body.add(head); R.head = head;
  blob(c.a, .26, .3, .26, 0, 0, 0, head);
  R.eyes = [];
  R.ears = [];
  for (const s of [-1, 1]) {
    const st = new THREE.Group(); st.position.set(s * .1, .22, 0); st.rotation.z = -s * .3; head.add(st);
    cap(c.a, .035, .22, 0, .12, 0, st);
    R.eyes.push(eye(st, 0, .3, .02, .075, '#2a3a12', 0)); R.ears.push(st);
    // short lower feelers
    const lf = cap(c.a, .022, .07, s * .09, -.1, .2, head); lf.rotation.set(1.1, 0, -s * .5); lf.castShadow = false;
  }
  blob('#5a3a2a', .08, .03, .03, 0, -.08, .25, head);
  const shell = new THREE.Group(); shell.position.set(0, .66, -.16); body.add(shell); R.shell = shell;
  const sg = spiralShellGeo(c.c, new THREE.Color(c.c).lerp(new THREE.Color('#fff4d8'), .45).getStyle());
  const shM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42 }); shM.userData.snailShell = true;
  const sh = new THREE.Mesh(sg.g, shM); sh.scale.setScalar(1.12); sh.castShadow = true; shell.add(sh);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(sg.endR * 1.12, .018, 8, 26), M(new THREE.Color(c.c).lerp(new THREE.Color('#ffffff'), .5).getStyle(), { rough: .35 }));
  lip.position.copy(sg.end).multiplyScalar(1.12); lip.lookAt(lip.position.clone().add(sg.endT)); shell.add(lip);
  // moss tufts and tiny flowers growing on top of the shell
  // real moss: each tuft is a soft cushion of tiny fronds standing up off the shell, splaying outward, in mixed
  // greens with paler tips; and little five-petalled flowers on short stems with a golden centre
  { const pos = [], col = [], idx = [], base = new THREE.Color(c.b), tipC = base.clone().lerp(new THREE.Color('#e8f0a0'), .4), dark = base.clone().multiplyScalar(.6); let rs = 11; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    const strand = (p0, dir, len, r0, c0, c1) => { const b0 = pos.length / 3, nx = new THREE.Vector3(0, 0, 1).cross(dir).normalize(), by = dir.clone().cross(nx);
      for (let a = 0; a <= 2; a++) { const u = a / 2, cc = c0.clone().lerp(c1, u), q0 = p0.clone().addScaledVector(dir, u * len), r = r0 * (1 - u * .8);
        for (let j = 0; j < 3; j++) { const an = j / 3 * Math.PI * 2, q = q0.clone().addScaledVector(nx, Math.cos(an) * r).addScaledVector(by, Math.sin(an) * r); pos.push(q.x, q.y, q.z); col.push(cc.r, cc.g, cc.b); } }
      for (let a = 0; a < 2; a++) for (let j = 0; j < 3; j++) { const i0 = b0 + a * 3 + j, i1 = b0 + a * 3 + (j + 1) % 3; idx.push(i0, i1, i0 + 3, i1, i1 + 3, i0 + 3); }
      const e = p0.clone().addScaledVector(dir, len * 1.08), ei = pos.length / 3; pos.push(e.x, e.y, e.z); col.push(c1.r, c1.g, c1.b); for (let j = 0; j < 3; j++) idx.push(b0 + 6 + j, b0 + 6 + (j + 1) % 3, ei); };
    // fronds root on the shell itself: drop a ray onto the shell for each one and stand it on the surface
    shell.updateWorldMatrix(true, true); const sideWas = shM.side; shM.side = THREE.DoubleSide; const rc = new THREE.Raycaster(), inv = new THREE.Matrix4().copy(shell.matrixWorld).invert();
    const onShell = (x, z) => { const o = new THREE.Vector3(x, 2, z).applyMatrix4(shell.matrixWorld), d = new THREE.Vector3(x, -2, z).applyMatrix4(shell.matrixWorld).sub(o).normalize(); rc.set(o, d); const h = rc.intersectObject(sh, false)[0]; if (!h) return null;
      const n = h.face ? h.face.normal.clone().transformDirection(sh.matrixWorld).transformDirection(inv) : new THREE.Vector3(0, 1, 0); if (n.y < 0) n.negate(); return [h.point.clone().applyMatrix4(inv), n]; };
    for (let i = 0; i < 9; i++) { const cx = Math.sin(i * 2.4) * .05, cz = -.22 + i * .055;
      for (let k = 0; k < 26; k++) { const ra = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * .06, ox = Math.cos(ra) * rr, oz = Math.sin(ra) * rr, edge = rr / .06, hit = onShell(cx + ox, cz + oz); if (!hit) continue;
        const dir = hit[1].clone().multiplyScalar(.6).add(new THREE.Vector3(ox * 5 + (rnd() - .5) * .3, .8, oz * 5 + (rnd() - .5) * .3)).normalize(), shade = .75 + rnd() * .35;
        strand(hit[0].addScaledVector(hit[1], -.004), dir, (.045 + rnd() * .03) * (1 - edge * .45), .008, dark.clone().multiplyScalar(shade), tipC.clone().multiplyScalar(shade)); } }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); mg.setIndex(idx); mg.computeVertexNormals();
    const moss = new THREE.Mesh(mg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 })); moss.castShadow = false; moss.userData.mossCushion = true; shell.add(moss);
    const fl = [], stemC = new THREE.Color('#5d7a3a');
    ['#ff9ad1', '#fff1a0', '#ffffff'].forEach((fc, i) => { const fx = -.03 + i * .03, fz = -.1 + i * .09, hit = onShell(fx, fz), cx = fx, cy = (hit ? hit[0].y : .2) + .045, cz = fz, pc = new THREE.Color(fc), ctr = new THREE.Color('#f2b632');
      const stem = new THREE.CylinderGeometry(.003, .004, .05, 4, 1); stem.translate(cx, cy - .02, cz); fl.push([stem, stemC]);
      for (let k = 0; k < 5; k++) { const pg = new THREE.CircleGeometry(.016, 7); pg.scale(1, .55, 1); pg.translate(0, .017, 0); pg.rotateX(-Math.PI / 2 + .35); pg.rotateY(k / 5 * Math.PI * 2 + i); pg.translate(cx, cy + .006, cz); fl.push([pg, pc]); }
      const cg = new THREE.SphereGeometry(.008, 6, 4); cg.translate(cx, cy + .01, cz); fl.push([cg, ctr]); });
    const fg = mergeGeometries(fl.map(([g, cc]) => { const ng = g.index ? g.toNonIndexed() : g; ng.deleteAttribute('uv'); if (ng.attributes.normal) ng.deleteAttribute('normal'); const n = ng.attributes.position.count, ca = new Float32Array(n * 3); for (let j = 0; j < n; j++) { ca[j * 3] = cc.r; ca[j * 3 + 1] = cc.g; ca[j * 3 + 2] = cc.b; } ng.setAttribute('color', new THREE.BufferAttribute(ca, 3)); return ng; }));
    shM.side = sideWas; fg.computeVertexNormals(); const flowers = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: .06 })); flowers.castShadow = false; flowers.userData.shellFlowers = true; shell.add(flowers); }
  R.wet = c.a; R.slide = true; R.height = 1.2;
};
// turtle carapace: a dome split into raised plates (scutes) with deep grooves between them and
// fine growth rings, plus a scalloped rim of edge plates. Plates are real geometry, coloured per vertex.
function carapaceGeo(cA, cC) {
  const seeds = [[0, 0]], A = new THREE.Color(cA), C = new THREE.Color(cC), tmp = new THREE.Color();
  seeds.push([.62, 0], [.62, Math.PI], [1.18, 0], [1.18, Math.PI]);
  for (const a of [.62, 1.25, 1.9, 2.52]) seeds.push([.92, a], [.92, -a]);
  const sd = seeds.map(([p, a]) => new THREE.Vector3(Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)));
  const g = new THREE.SphereGeometry(1, 72, 28, 0, Math.PI * 2, 0, Math.PI * .5);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); const n = v.clone().normalize();
    let f1 = 9, f2 = 9; for (const q of sd) { const d = 1 - n.dot(q); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
    const edge = f2 - f1, lift = THREE.MathUtils.smoothstep(edge, 0, .05), low = n.y < .12 ? n.y / .12 : 1;
    v.multiplyScalar(1 + (.045 * lift - .01) * low); pos.setXYZ(i, v.x, v.y, v.z);
    tmp.copy(A).lerp(C, .25 * (1 - Math.min(1, f1 / .2)));
    const ring = .9 + .1 * Math.sin(Math.sqrt(f1) * 70);
    const sh = (.42 + .58 * THREE.MathUtils.smoothstep(edge, .004, .03)) * (lift > .9 ? ring : 1) * (1.06 - .1 * (1 - n.y));
    col[i * 3] = tmp.r * sh; col[i * 3 + 1] = tmp.g * sh; col[i * 3 + 2] = tmp.b * sh;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
function shellRimGeo(cA) {
  const g = new THREE.TorusGeometry(1, .085, 10, 132), pos = g.attributes.position, col = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  const A = new THREE.Color(cA).multiplyScalar(.85);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); const t = Math.atan2(v.y, v.x), sc = Math.abs(Math.sin(t * 11)), sw = 1 + .045 * Math.pow(sc, .5);
    v.x *= sw; v.y *= sw; pos.setXYZ(i, v.x, v.y, v.z);
    const sh = .5 + .5 * Math.pow(sc, .35);
    col[i * 3] = A.r * sh; col[i * 3 + 1] = A.g * sh; col[i * 3 + 2] = A.b * sh;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.rotateX(Math.PI / 2); g.computeVertexNormals(); return g;
}
// Pebbuck's tail and legs: the little cone tail becomes a real thick-based tail that tapers to a fine point and
// curls down at the tip, with a row of small raised scales along its top; the fronts of the forelegs get big
// overlapping shield scales laid like roof tiles, each lower edge lifted a little proud of the one beneath
let _tScaleG = null;
function turtleTailLegs(R, tail, c) {
  if (!_tScaleG) _tScaleG = new THREE.SphereGeometry(1, 12, 8);
  const pr = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pr.push(new THREE.Vector2(Math.max(.004, .085 * Math.pow(1 - t, 1.25) + .004), -t * .34)); }
  const tg = new THREE.LatheGeometry(pr, 16); tg.rotateX(Math.PI / 2); const p = tg.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), k = Math.max(0, -z - .1); p.setY(i, p.getY(i) - 1.1 * k * k); p.setX(i, p.getX(i) * (1 + .1 * (p.getY(i) < 0 ? 1 : 0))); }
  tg.computeVertexNormals();
  const tm = new THREE.Mesh(tg, M(c.b)); tm.castShadow = true; tm.position.z = .02; tail.add(tm);
  const ridgeC = new THREE.Color(c.b).multiplyScalar(.8).getStyle();
  for (let k = 0; k < 6; k++) { const t = (k + .6) / 7, z = -t * .34, kk = Math.max(0, -z - .1), r = .085 * Math.pow(1 - t, 1.25) + .004;
    const sc = new THREE.Mesh(_tScaleG, M(ridgeC, { rough: .7 })); sc.scale.set(r * .55, r * .38, r * .7); sc.position.set(0, r * .86 - 1.1 * kk * kk, z + .02); sc.rotation.x = -.35 - 2.2 * kk; sc.castShadow = false; tail.add(sc); }
  const shieldC = new THREE.Color(c.b).lerp(new THREE.Color(c.c), .25).getStyle();
  for (const l of R.legs.slice(0, 2)) for (let row = 0; row < 3; row++) for (let col = 0; col < 2 - (row === 2 ? 1 : 0); col++) {
    const nc = row === 2 ? 1 : 2, x = (col - (nc - 1) / 2) * .072 + (row === 1 ? .018 : 0), y = -.02 - row * .062;
    const sc = new THREE.Mesh(_tScaleG, M(shieldC, { rough: .65 })); sc.scale.set(.041, .036, .013); sc.rotation.order = 'YXZ'; sc.rotation.set(-.32, Math.asin(x / .1), 0); sc.position.set(x, y, Math.sqrt(.01 - x * x) + .001 + row * .002); sc.castShadow = false; sc.userData.legShield = true; l.add(sc); }
}
// a turtle's head is armoured with a mosaic of thin horny plates: a big frontal plate on the crown, pairs over
// the snout, the eyes, the back of the skull and the temples, each slightly domed with a darker rim, and the
// softer skin of the head showing in the narrow seams between them
let _scuteDirs = null;
function headScutes(head, c, rx, ry, rz) {
  if (!_scuteDirs) { const raw = [[0, 1, .35, 1], [0, 1, -.45, .8], [0, .75, -.85, .7], [0, .3, 1.1, .6]];
    for (const s of [-1, 1]) raw.push([s * .35, 1, -.12, .9], [s * .22, .82, .75, .75], [s * .62, .85, .32, .8], [s * .66, .7, -.38, .8], [s * .5, .45, -.8, .65], [s * .88, .42, -.08, .75], [s * .48, .55, .95, .55]);
    _scuteDirs = raw.map(r => ({ n: new THREE.Vector3(r[0], r[1], r[2]).normalize(), k: r[3] })); }
  const dirs = _scuteDirs, pos = [], col = [], idx = [];
  const lo = new THREE.Color(c.c).multiplyScalar(.62), hi = new THREE.Color(c.c).lerp(new THREE.Color('#ffffff'), .08), tmp = new THREE.Color();
  const surf = (n, out) => { const p = new THREE.Vector3(rx * n.x, ry * n.y, rz * n.z), g = new THREE.Vector3(n.x / rx, n.y / ry, n.z / rz).normalize(); return p.addScaledVector(g, out); };
  dirs.forEach((d, i) => { let near = 9; dirs.forEach((e, j) => { if (j !== i) near = Math.min(near, d.n.angleTo(e.n)); });
    const rho = Math.min(.42, near * .6), t1 = new THREE.Vector3().crossVectors(d.n, Math.abs(d.n.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), t2 = new THREE.Vector3().crossVectors(d.n, t1);
    const base = pos.length / 3, N = 7, ring = (frac, out, cc) => { for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2 + i, w = 1 + .12 * Math.sin(a * 2 + i * 1.7);
        const n = d.n.clone().addScaledVector(t1, Math.cos(a) * rho * frac * w).addScaledVector(t2, Math.sin(a) * rho * frac * w).normalize(); const p = surf(n, out); pos.push(p.x, p.y, p.z); col.push(cc.r, cc.g, cc.b); } };
    const cp = surf(d.n, .013); pos.push(cp.x, cp.y, cp.z); tmp.copy(hi).multiplyScalar(.96 + .08 * Math.sin(i * 3.1)); col.push(tmp.r, tmp.g, tmp.b);
    ring(.6, .01, tmp.clone().lerp(lo, .25)); ring(1, .005, lo); ring(1.04, -.003, lo);
    for (let k = 0; k < N; k++) { const k2 = (k + 1) % N; idx.push(base, base + 1 + k, base + 1 + k2);
      for (let r = 0; r < 2; r++) { const a0 = base + 1 + r * N + k, a1 = base + 1 + r * N + k2, b0 = a0 + N, b1 = a1 + N; idx.push(a0, b0, a1, a1, b0, b1); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 })); m.castShadow = false; m.userData.headScutes = true; head.add(m); return m;
}

B.turtle = (c, R) => {
  const body = R.body;
  blob(c.b, .5, .22, .58, 0, .38, 0, body);
  const shell = new THREE.Group(); shell.position.set(0, .48, 0); body.add(shell); R.shell = shell;
  const dome = new THREE.Mesh(carapaceGeo(c.a, c.c), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, side: THREE.DoubleSide }));
  dome.scale.set(.58, .5, .66); dome.position.y = -.02; dome.castShadow = true; shell.add(dome);
  const rim = new THREE.Mesh(shellRimGeo(c.a), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }));
  rim.scale.set(.58, .9, .66); rim.position.y = -.02; rim.castShadow = true; shell.add(rim);
  const head = new THREE.Group(); head.position.set(0, .55, .65); body.add(head); R.head = head;
  blob(c.b, .26, .23, .27, 0, 0, 0, head);
  headScutes(head, c, .26, .23, .27);
  R.eyes = [eye(head, -.13, .05, .19, .07, '#20303a', -.4), eye(head, .13, .05, .19, .07, '#20303a', .4)];
  blob('#3a2a20', .06, .02, .03, 0, -.08, .25, head);
  // beak-like upper lip and a wrinkled neck
  const lip = blob(c.c, .13, .05, .07, 0, -.04, .22, head, { rough: .7 }); lip.rotation.x = .3;
  // the horny beak ends in a small downward hook at the front, with a darker cutting edge along its lower rim
  { const bc = new THREE.Color(c.c).multiplyScalar(.7).getStyle(); const hk = cone(bc, .022, .05, 0, -.085, .262, head, { rough: .35 }); hk.rotation.x = Math.PI + .35; hk.castShadow = false; hk.userData.beakHook = true;
    const edge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([-1, -.5, 0, .5, 1].map(u => new THREE.Vector3(u * .12, -.07 - (1 - u * u) * .012, .2 + (1 - u * u) * .055))), 16, .006, 5), M('#2a2018', { rough: .4 })); edge.castShadow = false; head.add(edge); }
  for (let k = 0; k < 3; k++) { const w = new THREE.Mesh(new THREE.TorusGeometry(.19 - k * .02, .018, 6, 20), M(new THREE.Color(c.b).multiplyScalar(.88).getStyle())); w.rotation.x = Math.PI / 2 - .5; w.position.set(0, .5 + k * .025, .5 + k * .05); body.add(w); }
  R.legs = legs4(body, c.b, c.c, .38, .38, .34, .1, .16);
  // little claws on each foot
  for (const l of R.legs) for (let k = -1; k <= 1; k++) { const cl = cone('#e8dcc2', .018, .05, k * .045, -.26, .17, l, { rough: .4 }); cl.rotation.x = Math.PI / 2; cl.castShadow = false; }
  const tail = new THREE.Group(); tail.position.set(0, .35, -.6); body.add(tail); R.tail = tail;
  turtleTailLegs(R, tail, c);
  R.scaly = c.b; R.height = 1.15;
};
// a jelly tentacle: one smooth tube along a curve, tapering to a fine tip; keeps its rest shape and how far along
// the strand each vertex lies so the animation can ripple it (more toward the tip)
function tendrilGeo(pts, r0, r1) {
  const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), NS = 16, NR = 6, fr = cv.computeFrenetFrames(NS, false), pos = [], vv = [], idx = [];
  for (let i = 0; i <= NS; i++) { const u = i / NS, c0 = cv.getPointAt(u), r = r0 + (r1 - r0) * Math.pow(u, .8);
    for (let j = 0; j <= NR; j++) { const a = j / NR * Math.PI * 2, q = c0.clone().addScaledVector(fr.normals[i], Math.cos(a) * r).addScaledVector(fr.binormals[i], Math.sin(a) * r); pos.push(q.x, q.y, q.z); vv.push(u); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const e = cv.getPointAt(1), ei = pos.length / 3; pos.push(e.x, e.y, e.z); vv.push(1); for (let j = 0; j < NR; j++) idx.push(NS * (NR + 1) + j, ei, NS * (NR + 1) + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.userData.base = Float32Array.from(pos); g.userData.v = vv; return g;
}
B.jelly = (c, R) => {
  const body = R.body; R.fly = true;
  // a real bell: domed, flaring to a scalloped rim, see-through with a glowing edge
  const prof = [[0, 1.7], [.35, 1.65], [.65, 1.5], [.85, 1.25], [.97, .95], [1.02, .6], [1.05, .3], [1.08, .1], [1.0, 0], [.86, .06]].map(p => new THREE.Vector2(p[0], p[1]));
  const bg = new THREE.LatheGeometry(prof, 48), bp = bg.attributes.position;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), ph = Math.atan2(x, z), k = y < .4 ? 1 + .08 * Math.pow(Math.abs(Math.sin(ph * 6)), .6) * (1 - y / .4) : 1; bp.setXYZ(i, x * k, y - (y < .4 ? .06 * (1 - Math.abs(Math.sin(ph * 6))) * (1 - y / .4) : 0), z * k); }
  bg.computeVertexNormals();
  const bell = new THREE.Mesh(bg, M(c.a, { emissive: c.a, ei: .35, rough: .2, opacity: .82, side: THREE.DoubleSide }));
  bell.scale.set(.5, .42, .5); bell.position.y = .86; body.add(bell); R.bell = bell; bell.userData.jellyGlow = true;
  blob(c.b, .36, .26, .36, 0, 1.32, 0, body, { emissive: '#fff8c0', ei: .6, opacity: .75, noShadow: true });
  // glowing canals running from the crown down to the rim
  const canalM = M(c.c, { emissive: c.c, ei: .9 });
  for (let i = 0; i < 8; i++) { const ph = i / 8 * Math.PI * 2, pts = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8, y = 1.6 - t * 1.45, r = prof.reduce((a, p, j) => (j && y <= prof[j - 1].y && y >= p.y) ? prof[j - 1].x + (p.x - prof[j - 1].x) * (prof[j - 1].y - y) / (prof[j - 1].y - p.y) : a, .9) * .93; pts.push(new THREE.Vector3(Math.sin(ph) * r * .5, .86 + y * .42, Math.cos(ph) * r * .5)); }
    const cn = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, .008, 4), canalM); cn.castShadow = false; body.add(cn); }
  const head = new THREE.Group(); head.position.set(0, 1.08, .44); body.add(head); R.head = head;
  R.eyes = [eye(head, -.15, .05, 0, .085, '#3a2aa0', -.3), eye(head, .15, .05, 0, .085, '#3a2aa0', .3)];
  blob('#5a3a2a', .06, .025, .02, 0, -.1, .06, head);
  // glowing nodes along the scalloped rim
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + Math.PI / 12; blob(c.c, .035, .035, .035, Math.sin(a) * .56, .87, Math.cos(a) * .56, body, { emissive: c.c, ei: 1.3, noShadow: true, lo: true }); }
  // long fine tentacles from the rim, and frilly arms in the middle
  R.tendrils = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + .2, r = .5, len = .55 + (i % 3) * .1;
    // each tentacle is one smooth, tapering, glowing strand (no longer a string of beads) that ripples along its length
    const col = i % 2 ? c.c : c.a, t = new THREE.Group(); body.add(t);
    const tg = tendrilGeo([[Math.sin(a) * r, .86, Math.cos(a) * r], [Math.sin(a) * r * 1.05, .86 - len * .45, Math.cos(a) * r * 1.05], [Math.sin(a) * r * .9, .86 - len, Math.cos(a) * r * .9]], .02, .004);
    const tm = new THREE.Mesh(tg, M(col, { emissive: col, ei: .7, rough: .35 })); tm.castShadow = false; tm.userData.tendril = true; t.add(tm);
    t.userData.phase = a; t.userData.tube = tm; R.tendrils.push(t);
  }
  R.tails = [];
  const armM = M(c.b, { emissive: c.b, ei: .5, opacity: .8, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + .4, g = new THREE.Group(); body.add(g); const pts = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12, w = Math.sin(t * 12 + i) * .05 * (1 + t); pts.push(new THREE.Vector3(Math.sin(a) * (.08 + w), .95 - t * .6, Math.cos(a) * (.08 + w) + Math.cos(t * 12 + i) * .04)); }
    const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, .028, 5), armM); arm.scale.set(1, 1, .5); g.add(arm); R.tails.push(g); }
  // little crackles of static that flicker around the bell
  R.sparks = [];
  const spM = M('#fffbe0', { emissive: '#fff4a0', ei: 2 });
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, pts = [], r0 = .58;
    for (let k = 0; k <= 4; k++) pts.push(new THREE.Vector3(Math.sin(a + k * .08) * (r0 + (k % 2) * .06), 1.1 + k * .06 + (i % 2) * .15, Math.cos(a + k * .08) * (r0 + (k % 2) * .06)));
    const sp = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), 8, .007, 3), spM); sp.castShadow = false; sp.visible = false; body.add(sp); R.sparks.push(sp); }
  R.height = 1.7;
};
// a splayed webbed foot: toes fanned forward with round sticky pads and thin webbing between them
function webFoot(parent, col, webCol, x, y, z, s, size, n = 4) {
  const f = new THREE.Group(); f.position.set(x, y, z); parent.add(f);
  const tips = [];
  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * .42 + s * .12, L = size * (i === 1 || i === 2 ? 1 : .82);
    const tx = Math.sin(a) * L, tz = Math.cos(a) * L; tips.push([tx, tz]);
    const t = cap(col, size * .09, L * .8, tx / 2, 0, tz / 2, f); t.rotation.set(Math.PI / 2, 0, -a); t.castShadow = false;
    blob(webCol, size * .16, size * .1, size * .16, tx, size * .01, tz, f, { lo: true, noShadow: true, rough: .35 });
  }
  const pos = []; for (let i = 0; i < tips.length - 1; i++) { const [ax, az] = tips[i], [bx, bz] = tips[i + 1];
    pos.push(0, -size * .02, 0, ax * .86, -size * .02, az * .86, (ax + bx) * .36, -size * .02, (az + bz) * .36);
    pos.push(0, -size * .02, 0, (ax + bx) * .36, -size * .02, (az + bz) * .36, bx * .86, -size * .02, bz * .86); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const web = new THREE.Mesh(g, M(webCol, { side: THREE.DoubleSide, rough: .4 })); web.castShadow = false; f.add(web);
  return f;
}
B.frog = (c, R) => {
  const body = R.body;
  blob(c.a, .46, .36, .46, 0, .46, 0, body);
  blob(c.b, .34, .26, .28, 0, .4, .25, body);
  const throat = blob('#bff7e8', .2, .15, .15, 0, .45, .4, body, { emissive: '#7fffd8', ei: .3 }); R.throat = throat;
  const head = new THREE.Group(); head.position.set(0, .78, .2); body.add(head); R.head = head;
  blob(c.a, .38, .24, .32, 0, 0, 0, head);
  R.eyes = [];
  for (const s of [-1, 1]) {
    blob(c.a, .14, .13, .14, s * .2, .2, .05, head);
    const e = eye(head, s * .2, .23, .14, .085, '#c98a00', s * .25); R.eyes.push(e);
    const pupil = e.children[2]; if (pupil) pupil.scale.set(pupil.scale.x * 1.55, pupil.scale.y * .5, pupil.scale.z); // wide sideways pupil
    // round eardrum behind each eye
    const ear = new THREE.Group(); ear.position.set(s * .33, .07, -.1); ear.rotation.y = s * 1.25; head.add(ear);
    blob(new THREE.Color(c.a).multiplyScalar(.8).getStyle(), .055, .055, .012, 0, 0, 0, ear, { rough: .3, noShadow: true, lo: true });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.058, .01, 6, 20), M(new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .2).getStyle())); ear.add(rim);
    blob('#10201a', .018, .012, .01, s * .07, .07, .3, head, { noShadow: true, lo: true }); // nostril
  }
  // a frog's wide mouth: the upper jaw's rounded lip overhangs the lower one in a long seam that follows the
  // curve of the head from under one eye to the other, turning up slightly at the corners, with a dark shadowed
  // groove beneath the overhang and a paler lower lip
  { const hp = (a, y, out) => { const f = Math.sqrt(Math.max(0, 1 - (y / .24) ** 2)); return V3w((.38 * f + out) * Math.sin(a), y, (.32 * f + out) * Math.cos(a)); };
    const seam = (y0, lift, out) => new THREE.CatmullRomCurve3(Array.from({ length: 15 }, (_, k) => { const a = -1.3 + 2.6 * k / 14, e = Math.abs(a) / 1.3; return hp(a, y0 + lift * e * e * e, out); }));
    const lipU = new THREE.Mesh(new THREE.TubeGeometry(seam(-.045, .03, .002), 40, .013, 6), M(new THREE.Color(c.a).multiplyScalar(.9).getStyle(), { rough: .4 })); lipU.castShadow = false; lipU.userData.frogLip = true; head.add(lipU);
    const groove = new THREE.Mesh(new THREE.TubeGeometry(seam(-.06, .03, -.002), 40, .007, 5), M('#14302a', { rough: .7 })); groove.castShadow = false; head.add(groove);
    const lipL = new THREE.Mesh(new THREE.TubeGeometry(seam(-.074, .028, -.001), 40, .009, 5), M(new THREE.Color(c.b).lerp(new THREE.Color('#ffffff'), .15).getStyle(), { rough: .45 })); lipL.castShadow = false; head.add(lipL); }
  // two soft ridges running down the back, and a few small warts
  const ridgeCol = new THREE.Color(c.a).lerp(new THREE.Color(c.c), .5).getStyle();
  for (const s of [-1, 1]) { const rg = cap(ridgeCol, .025, .42, s * .2, .78, -.06, body); rg.rotation.set(Math.PI / 2 - .5, 0, s * .1); rg.castShadow = false; }
  for (let i = 0; i < 6; i++) blob(c.c, .035, .015, .035, Math.sin(i * 2) * .3, .84 + (i % 2) * .04, -.15 + i * .05, body, { lo: true });
  R.legs = [];
  for (const s of [-1, 1]) {
    const l = new THREE.Group(); l.position.set(s * .38, .22, -.12); body.add(l);
    blob(c.a, .2, .16, .28, 0, 0, 0, l); // thigh
    const shin = cap(c.a, .07, .22, s * .06, -.08, .14, l); shin.rotation.x = Math.PI / 2 - .3;
    webFoot(l, c.a, c.c, s * .08, -.19, .22, s, .2, 5);
    R.legs.push(l);
    const f = new THREE.Group(); f.position.set(s * .22, .18, .3); body.add(f);
    cap(c.a, .05, .1, 0, -.02, 0, f);
    webFoot(f, c.a, c.c, 0, -.13, .02, s, .12, 4);
  }
  R.wet = c.a; R.hop = true; R.height = 1.15;
};
// a smoky wisp: a smooth tube along a curve that tapers from base to tip, with a soft rounded base and its
// opacity fading toward the tip (vertex alpha); a little uneven along its length like drifting smoke
function wispGeo(pts, r0, r1) {
  const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), NS = 20, NR = 10, fr = cv.computeFrenetFrames(NS, false), pos = [], col = [], idx = [];
  for (let i = 0; i <= NS; i++) { const u = i / NS, c0 = cv.getPointAt(u), r = (r0 + (r1 - r0) * Math.pow(u, .7)) * (1 + .08 * Math.sin(u * 17)) * (i === 0 ? .55 : i === 1 ? .9 : 1), al = 1 - Math.pow(u, 2.2) * .85;
    for (let j = 0; j <= NR; j++) { const a = j / NR * Math.PI * 2, q = c0.clone().addScaledVector(fr.normals[i], Math.cos(a) * r).addScaledVector(fr.binormals[i], Math.sin(a) * r); pos.push(q.x, q.y, q.z); col.push(1, 1, 1, al); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const e = cv.getPointAt(1), ei = pos.length / 3; pos.push(e.x, e.y, e.z); col.push(1, 1, 1, .1); for (let j = 0; j < NR; j++) idx.push(NS * (NR + 1) + j, ei, NS * (NR + 1) + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
B.wisp = (c, R) => {
  const body = R.body; R.fly = true;
  const core = blob(c.a, .4, .48, .4, 0, 1.1, 0, body, { emissive: c.a, ei: .45, rough: .3 }); R.core = core; core.userData.shade = true;
  R.shadeT = { value: 0 }; R.smoke = [];
  // a smoky veil that hangs from the body and trails off into ragged, fading wisps
  const NI = 48, NJ = 22, pos = [], vv = [], idx = [];
  for (let j = 0; j <= NJ; j++) { const v = j / NJ;
    for (let i = 0; i <= NI; i++) { const th = i / NI * Math.PI * 2;
      const tongue = Math.pow(Math.max(0, Math.cos(th * 7 + .6)), 3) * .3 + Math.pow(Math.max(0, Math.cos(th * 4 - 1.1)), 4) * .12;
      const y = 1.06 - v * (.66 + tongue), r = (.37 - .15 * Math.sin(Math.min(1, v * 1.4) * Math.PI * .5) + .1 * v * v) * (1 - .55 * Math.pow(v, 3) * Math.min(1, tongue * 4));
      pos.push(Math.sin(th) * r, y, Math.cos(th) * r - v * v * .38); vv.push(v, th); } }
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const a = j * (NI + 1) + i, b2 = a + NI + 1; idx.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
  const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); vg.setAttribute('aV', new THREE.Float32BufferAttribute(vv, 2)); vg.setIndex(idx); vg.computeVertexNormals();
  const smokeMat = (side, alphaK) => new THREE.ShaderMaterial({ uniforms: { uT: R.shadeT, uA: { value: new THREE.Color(c.a) }, uB: { value: new THREE.Color(c.b) }, uK: { value: alphaK } },
    transparent: true, depthWrite: false, side,
    vertexShader: `uniform float uT; attribute vec2 aV; varying vec2 vV; varying vec3 vN; varying vec3 vVw; varying vec3 vP;
      void main() { vec3 p = position; float v = aV.x; p.x += sin(uT * 2.2 + v * 6.0 + aV.y * 3.0) * 0.05 * v; p.z += cos(uT * 1.7 + v * 5.0 + aV.y * 2.0) * 0.06 * v; p.y += sin(uT * 2.6 + aV.y * 5.0) * 0.025 * v;
        vV = aV; vP = p; vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vVw = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uT; uniform vec3 uA; uniform vec3 uB; uniform float uK; varying vec2 vV; varying vec3 vN; varying vec3 vVw; varying vec3 vP;
      float sh1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y); }
      void main() { float v = vV.x; vec2 q = vec2(vV.y * 2.0 + sin(v * 4.0 + uT) * 0.4, v * 3.0 - uT * 0.45);
        float n = sn(q * 3.0) * 0.6 + sn(q * 7.0 + 3.1) * 0.4; float fr = 1.0 - abs(dot(normalize(vN), normalize(vVw)));
        float a = (1.0 - smoothstep(0.45, 1.0, v + (n - 0.5) * 0.35)) * (0.45 + 0.55 * n) * (0.55 + 0.6 * fr) * uK;
        vec3 deep = uA * 0.35, mid = uA * 0.9; vec3 col = mix(mid, deep, smoothstep(0.1, 0.8, v));
        col = mix(col, uB, pow(fr, 2.5) * 0.6 + smoothstep(0.62, 0.8, n) * 0.25 * (1.0 - v));
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.92)); }` });
  const veilIn = new THREE.Mesh(vg, smokeMat(THREE.BackSide, .55)); veilIn.renderOrder = 2; veilIn.castShadow = false; body.add(veilIn); R.smoke.push(veilIn);
  const veil = new THREE.Mesh(vg, smokeMat(THREE.FrontSide, .9)); veil.renderOrder = 3; veil.castShadow = false; body.add(veil); R.smoke.push(veil);
  // a soft glowing haze around the head
  const halo = new THREE.Mesh(new THREE.SphereGeometry(.5, 28, 18), new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(c.b).lerp(new THREE.Color(c.c), .25) }, uT: R.shadeT },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    vertexShader: `varying vec3 vN; varying vec3 vVw; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vVw = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uC; uniform float uT; varying vec3 vN; varying vec3 vVw; void main() { float d = abs(dot(normalize(vN), normalize(vVw))); float g = pow(d, 3.0) * (0.85 + 0.15 * sin(uT * 3.0)); gl_FragColor = vec4(uC * g * 0.55, g * 0.55); }` }));
  halo.scale.set(1.02, 1.18, 1.02); halo.position.set(0, 1.12, 0); halo.renderOrder = 4; halo.castShadow = false; body.add(halo); R.smoke.push(halo);
  // a wispy curl rising off the crown
  // the curl off the crown and the two arms are smooth tapering wisps of smoke (no longer strings of overlapping
  // balls): solid near the body and thinning to a fading tip
  const wispM = (ei, op) => new THREE.MeshStandardMaterial({ color: c.a, emissive: c.a, emissiveIntensity: ei, roughness: .6, vertexColors: true, transparent: true, opacity: op, depthWrite: false });
  const curl = new THREE.Group(); body.add(curl);
  { const cm = new THREE.Mesh(wispGeo([[0, 1.5, -.02], [.03, 1.68, -.1], [-.02, 1.78, -.24], [-.1, 1.76, -.34], [-.13, 1.68, -.36]], .13, .012), wispM(.55, .85)); cm.castShadow = false; cm.renderOrder = 3; cm.userData.wisp = true; curl.add(cm); }
  R.curl = curl;
  // two smoky arms; the right one carries a little caged lantern
  R.arms = [];
  for (const sx of [-1, 1]) { const g = new THREE.Group(); g.position.set(sx * .32, 1.02, .08); body.add(g);
    { const am = new THREE.Mesh(wispGeo(sx < 0 ? [[0, 0, 0], [-.14, -.1, .1], [-.22, -.24, .14], [-.2, -.34, .2]] : [[0, 0, 0], [.12, -.06, .12], [.18, -.14, .2], [.2, -.16, .26]], .1, sx < 0 ? .012 : .03), wispM(.5, .9)); am.castShadow = false; am.renderOrder = 3; am.userData.wisp = true; g.add(am); }
    g.userData.sx = sx; R.arms.push(g); }
  const lamp = new THREE.Group(); lamp.position.set(.52, .86, .34); body.add(lamp); R.lamp = lamp; lamp.userData.y0 = .86;
  const iron = new THREE.MeshStandardMaterial({ color: '#2b2633', roughness: .45, metalness: .7 });
  const piece = (geo, x, y, z) => { const m = new THREE.Mesh(geo, iron); m.position.set(x, y, z); m.castShadow = false; lamp.add(m); return m; };
  const handle = piece(new THREE.TorusGeometry(.045, .007, 6, 16, Math.PI), 0, .02, 0);
  piece(new THREE.ConeGeometry(.072, .06, 16), 0, -.04, 0);
  piece(new THREE.TorusGeometry(.064, .008, 6, 20), 0, -.07, 0).rotation.x = Math.PI / 2;
  piece(new THREE.CylinderGeometry(.068, .062, .022, 18), 0, -.23, 0);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; piece(new THREE.CylinderGeometry(.006, .006, .15, 5), Math.cos(a) * .058, -.15, Math.sin(a) * .058); }
  blob(c.b, .055, .075, .055, 0, -.15, 0, lamp, { opacity: .28, emissive: c.b, ei: .7, noShadow: true, lo: true });
  R.lampFlame = blob(c.c, .028, .042, .028, 0, -.16, 0, lamp, { emissive: c.c, ei: 2.8, noShadow: true, lo: true });
  blob(c.c, .13, .13, .13, 0, -.15, 0, lamp, { opacity: .16, emissive: c.c, ei: 1.2, noShadow: true, lo: true });
  // face: glowing eyes with a soft halo behind each
  const head = new THREE.Group(); head.position.set(0, 1.18, .3); body.add(head); R.head = head;
  R.eyes = [eye(head, -.14, .02, 0, .1, '#ff5ac8', -.3), eye(head, .14, .02, 0, .1, '#ff5ac8', .3)];
  for (const sx of [-1, 1]) blob(c.c, .15, .13, .04, sx * .14, .02, -.03, head, { opacity: .22, emissive: c.c, ei: 1.4, noShadow: true, lo: true });
  // tiny cold motes drifting up around it
  R.motes = [];
  for (let k = 0; k < 8; k++) { const m = blob(c.b, .016, .016, .016, 0, 0, 0, body, { emissive: c.c, ei: 2.2, noShadow: true, tiny: true, opacity: .85 }); m.userData.ph = k / 8; R.motes.push(m); }
  R.height = 1.85;
};
// moth wing: a fan of rings and spokes from the root, so the colouring can carry veins, a darker
// scalloped border and a pale fringe. th0..th1 is the angle range, rf(th) the outline length.
function mothWingGeo(s, th0, th1, rf, cRoot, cA, cEdge, veins) {
  const NA = 44, NR = 9, pos = [], col = [], idx = [], A = new THREE.Color(cA), Rt = new THREE.Color(cRoot), E = new THREE.Color(cEdge), t = new THREE.Color();
  for (let j = 0; j <= NA; j++) {
    const th = th0 + (th1 - th0) * j / NA, r = rf(th) * (1 + .045 * Math.sin(th * 34));
    for (let i = 0; i <= NR; i++) {
      const u = i / NR;
      pos.push(s * Math.cos(th) * r * u, .05 * u * u - .02 * Math.sin(u * Math.PI), Math.sin(th) * r * u);
      t.copy(Rt).lerp(A, THREE.MathUtils.smoothstep(u, .05, .4));
      let v = 0; for (const vt of veins) v = Math.max(v, Math.exp(-Math.pow((th - vt) / .03, 2)));
      let k = 1 - .32 * v * THREE.MathUtils.smoothstep(u, .12, .45);
      if (u > .8) t.lerp(E, THREE.MathUtils.smoothstep(u, .8, .9));
      if (u > .96 && Math.sin(th * 70) > .3) { t.lerp(new THREE.Color('#fff6e8'), .55); k = 1; }
      col.push(t.r * k, t.g * k, t.b * k);
    }
  }
  for (let j = 0; j < NA; j++) for (let i = 0; i < NR; i++) { const a = j * (NR + 1) + i, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
B.moth = (c, R) => {
  const body = R.body; R.fly = true;
  const fuzz = new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .35).getStyle();
  cap(c.c, .14, .4, 0, 1.0, -.05, body).rotation.x = Math.PI / 2 - .3;
  // soft bands down the abdomen
  for (let k = 0; k < 4; k++) { const bd = new THREE.Mesh(new THREE.TorusGeometry(.13 - k * .018, .022, 6, 20), M(fuzz, { rough: .95 })); bd.position.set(0, 1.02 - k * .05, -.06 - k * .11); bd.rotation.x = -.3; bd.castShadow = false; body.add(bd); }
  blob(c.a, .2, .2, .2, 0, 1.08, .2, body, { lo: false });
  // fluffy collar of fuzz around the neck
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; const f = cone(fuzz, .045, .13, Math.sin(a) * .17, 1.12 + Math.cos(a) * .12, .26, body, { rough: .95 }); f.rotation.set(Math.PI / 2 - .2 + Math.cos(a) * .6, 0, -Math.sin(a) * .9); f.castShadow = false; }
  const head = new THREE.Group(); head.position.set(0, 1.18, .32); body.add(head); R.head = head;
  blob('#f5ecff', .2, .19, .19, 0, 0, 0, head);
  R.eyes = [eye(head, -.1, .03, .13, .075, '#2b1a55', -.4), eye(head, .1, .03, .13, .075, '#2b1a55', .4)];
  R.ears = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Group(); a.position.set(s * .07, .16, .05); head.add(a);
    const pts = [[0, 0, 0], [s * .08, .15, .05], [s * .2, .25, .02]];
    // a smooth, slender antenna shaft (no longer a string of beads) with feathery side barbs combed along it,
    // longest in the middle and finer toward the tip, merged into one light mesh
    const shaft = new THREE.Mesh(tendrilGeo(pts, .014, .009), M('#6d5a9e', { rough: .6 })); shaft.castShadow = false; shaft.userData.antennaShaft = true; a.add(shaft);
    const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), bparts = [], m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler();
    for (let k = 1; k < 14; k++) { const t = k / 14, p = cv.getPoint(t), tg = cv.getTangent(t), len = .075 * Math.sin(Math.PI * Math.min(1, t * 1.15 + .08)) + .012;
      for (const side of [-1, 1]) { const g = new THREE.ConeGeometry(.0045, len, 4, 1); g.translate(0, len / 2, 0); e4.set(side * 1.25, 0, Math.atan2(-tg.x, tg.y) + side * .25 - .35 * s);
        q4.setFromEuler(e4); m4.compose(new THREE.Vector3(p.x, p.y, p.z), q4, new THREE.Vector3(1, 1, 1)); g.applyMatrix4(m4); g.deleteAttribute('uv'); bparts.push(g); } }
    const barbs = new THREE.Mesh(mergeGeometries(bparts), M('#8a76c0', { rough: .85, side: THREE.DoubleSide })); barbs.castShadow = false; barbs.userData.antennaBarbs = true; a.add(barbs);
    blob(c.b, .05, .05, .05, s * .2, .25, .02, a, { emissive: c.b, ei: 1 }); R.ears.push(a);
  }
  R.wings = [];
  const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .85 }); wingMat.userData.mothWing = true;
  const root = new THREE.Color(c.c).lerp(new THREE.Color(c.a), .3).getStyle(), edge = new THREE.Color(c.c).multiplyScalar(.8).getStyle();
  for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(s * .1, 1.08, .05); body.add(w);
    const fore = (th) => .98 * Math.pow(Math.sin(Math.PI * (th + .3) / 1.15), .55) * (1 + .3 * (th - .15));
    const hind = (th) => .66 * Math.pow(Math.sin(Math.PI * (th + 1.15) / 1.0), .6);
    const fw = new THREE.Mesh(mothWingGeo(s, -.3, .85, fore, root, c.a, edge, [-.1, .1, .3, .5, .68]), wingMat); fw.position.y = .04; fw.castShadow = true; w.add(fw);
    const hw = new THREE.Mesh(mothWingGeo(s, -1.15, -.15, hind, root, new THREE.Color(c.a).lerp(new THREE.Color(c.b), .25).getStyle(), edge, [-.95, -.7, -.45]), wingMat); hw.castShadow = true; w.add(hw);
    // glowing eyespot ringed in dark on each forewing
    const th = .28, r = fore(th) * .6, ex = s * Math.cos(th) * r, ez = Math.sin(th) * r, ey = .04 + .05 * .36 - .02 * Math.sin(.6 * Math.PI) + .012;
    blob(c.b, .11, .02, .11, ex, ey, ez, w, { emissive: c.b, ei: .8, noShadow: true });
    const rg = new THREE.Mesh(new THREE.TorusGeometry(.12, .014, 6, 24), M(new THREE.Color(c.c).multiplyScalar(.6).getStyle())); rg.rotation.x = Math.PI / 2; rg.position.set(ex, ey, ez); w.add(rg);
    blob('#ffffff', .03, .02, .03, ex + s * .02, ey + .004, ez + .02, w, { emissive: '#ffffff', ei: .6, noShadow: true, lo: true });
    R.wings.push(w);
  }
  mothLegs(R, c);
  R.height = 1.6;
};
// Glimfly's legs: six slender jointed legs under the thorax, the front pair reaching forward, the middle pair
// out to the sides and the hind pair back, each with a fuzzy upper leg, a thin shin bent at the knee and a
// tiny clawed foot; in the air they hang and sway a little behind each wingbeat
function mothLegs(R, c) {
  const legC = new THREE.Color(c.c).lerp(new THREE.Color('#2a2238'), .45).getStyle(), fuzzC = new THREE.Color(c.a).lerp(new THREE.Color('#ffffff'), .25).getStyle();
  R.mothLegs = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
    const g = new THREE.Group(); g.position.set(sx * .06, .93, .3 - i * .12); R.body.add(g);
    const dz = [.1, 0, -.12][i], knee = V3w(sx * .17, .03, dz), foot = V3w(sx * .23, -.24, dz * 1.6);
    const femur = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(0, 0, 0), V3w(sx * .09, .04, dz * .5), knee), 6, .016, 6);
    const tibia = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(knee, knee.clone().lerp(foot, .5).add(V3w(sx * .03, 0, 0)), foot), 6, .009, 5);
    const kj = new THREE.SphereGeometry(.014, 8, 6); kj.translate(knee.x, knee.y, knee.z);
    const tar = new THREE.ConeGeometry(.007, .06, 5); tar.rotateX(Math.PI); tar.rotateZ(sx * .5); tar.translate(foot.x + sx * .012, foot.y - .022, foot.z);
    const lm = new THREE.Mesh(mergeGeometries([tibia, kj, tar].map(q => q.index ? q.toNonIndexed() : q)), M(legC, { rough: .55 })); lm.castShadow = false; g.add(lm);
    const fm = new THREE.Mesh(femur, M(fuzzC, { rough: .95 })); fm.castShadow = false; g.add(fm);
    g.userData.mothLeg = true; g.userData.i = i; g.userData.sx = sx; R.mothLegs.push(g);
  }
}
// Frostling's ice: no longer plain glassy prisms. Each crystal is clear toward the tip and frosted milky white
// at its foot, with fine fracture planes running through it that catch the light, cold blue depth where it is
// thickest, and tiny glints that flash from the facets as the view changes
let _rimeG = null; const _iceM = {};
function iceMat(base) {
  if (_iceM[base]) return _iceM[base];
  const m = new THREE.MeshStandardMaterial({ color: '#e4f8ff', roughness: .06, metalness: .15, emissive: '#9fdcff', emissiveIntensity: .35, transparent: true, opacity: .82 });
  m.userData.ice = true; m.userData.iceBase = base;
  return (_iceM[base] = m);
}
// applied after each Wildkin gets its own copies of its materials (copies don't keep shader hooks)
function applyIce(m) {
  if (m.userData.ice1) return; m.userData.ice1 = true; const base = !!m.userData.iceBase;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vIP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vIP = position;');
    sh.fragmentShader = `varying vec3 vIP;
      float ih(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float fr = 0.0;
        fr += smoothstep(0.92, 1.0, 1.0 - abs(fract(dot(vIP, vec3(0.6, 0.8, 0.2)) * 38.0) - 0.5) * 2.0) * step(0.55, ih(floor(vIP * 30.0)));
        fr += smoothstep(0.94, 1.0, 1.0 - abs(fract(dot(vIP, vec3(-0.7, 0.3, 0.65)) * 46.0) - 0.5) * 2.0) * step(0.6, ih(floor(vIP * 24.0) + 3.0));
        fr = min(fr, 1.0);
        ${base ? 'float frost = 1.0 - smoothstep(0.004, 0.04, vIP.y);' : 'float frost = 0.0;'}
        float depth = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.0), vec3(0.72, 0.88, 1.0), depth * 0.6), vec3(0.97, 0.99, 1.0), max(fr * 0.6, frost * 0.85));
        diffuseColor.a = mix(diffuseColor.a, 0.97, max(frost, fr * 0.5));
        roughnessFactor = mix(roughnessFactor, 0.6, frost) + 0.15 * fr; }
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      { vec3 rv = reflect(normalize(vViewPosition), normal); float gl = step(0.985, ih(floor(rv * 26.0)));
        totalEmissiveRadiance += vec3(0.85, 0.95, 1.0) * gl * 1.4; }
      #include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => 'ice1' + (base ? 'b' : '');
}
B.ferret = (c, R) => {
  const body = R.body;
  const b1 = blob(c.a, .3, .28, .66, 0, .5, 0, body);
  blob(c.b, .18, .14, .5, 0, .72, -.05, body, { emissive: '#d8f4ff', ei: .15 });
  const head = new THREE.Group(); head.position.set(0, .78, .62); body.add(head); R.head = head;
  blob(c.a, .27, .24, .27, 0, 0, 0, head);
  blob(c.a, .12, .1, .16, 0, -.05, .22, head);
  leatherNose(head, '#3a5068', 0, -.02, .38, .05);
  R.eyes = [eye(head, -.12, .06, .19, .07, '#1e3d66', -.4), eye(head, .12, .06, .19, .07, '#1e3d66', .4)];
  R.ears = [-1, 1].map(sx => roundEar(head, c.c, sx, .18, .2, -.02, .08, .08, .04));
  // clear ice crystals: a crown on the head, a few along the spine and a cluster at the tail tip
  const iceM = iceMat(false), iceBaseM = iceMat(true);
  if (!_rimeG) { const parts = []; for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, cg = new THREE.ConeGeometry(.28, 1.3, 4, 1);
      cg.applyMatrix4(new THREE.Matrix4().compose(V3w(Math.cos(a) * 1.15, .35, Math.sin(a) * 1.15), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(a) * .9, 0, -Math.cos(a) * .9)), V3w(1, 1, 1))); parts.push(cg); }
    _rimeG = mergeGeometries(parts); }
  const crystal = (parent, x, y, z, rx, rz, h, r) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(rx, 0, rz); parent.add(g);
    const sg = new THREE.CylinderGeometry(r, r * 1.1, h * .7, 6); sg.translate(0, h * .35, 0);
    const shaft = new THREE.Mesh(sg, iceBaseM); g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(r, h * .4, 6), iceM); tip.position.y = h * .9; g.add(tip);
    // a little collar of rime: needle-like frost spikes growing out around the foot of the crystal
    const rm = new THREE.Mesh(_rimeG, iceBaseM); rm.scale.setScalar(r); rm.rotation.y = h * 9; rm.castShadow = false; rm.userData.rime = true; g.add(rm);
    return g; };
  [[-.1, .24, -.1, -.5, .35, .16], [-.035, .27, -.12, -.6, .1, .22], [.035, .27, -.12, -.6, -.1, .2], [.1, .24, -.1, -.5, -.35, .15]].forEach(([x, y, z, rx, rz, h]) => crystal(head, x, y, z, rx, rz, h, .028));
  for (let k = 0; k < 3; k++) crystal(body, (k - 1) * .03, .74 - k * .02, .25 - k * .22, -.4, (k - 1) * .3, .14 - k * .02, .022);
  R.legs = legs4(body, c.a, c.c, .17, .4, .34, .07, .16); pawPads(R.legs, c.c, .07, .16);
  // long fluffy tail, frosted white toward the tip
  const tail = new THREE.Group(); tail.position.set(0, .55, -.62); body.add(tail); R.tail = tail;
  const tcv = new THREE.CatmullRomCurve3([V3w(0, 0, 0), V3w(0, .1, -.3), V3w(0, .3, -.5), V3w(0, .55, -.48)]);
  const NS = 30, NR = 14, tfr = tcv.computeFrenetFrames(NS, false), tp = [], tcl = [], ti = [], cA = new THREE.Color(c.a), cB = new THREE.Color(c.b).lerp(new THREE.Color('#ffffff'), .3), tt = new THREE.Color();
  for (let i = 0; i <= NS; i++) { const u = i / NS, q0 = tcv.getPointAt(u), r = .1 + .08 * Math.sin(Math.PI * Math.min(1, u * 1.1)) + .03 * u; tt.copy(cA).lerp(cB, THREE.MathUtils.smoothstep(u, .55, .85));
    for (let j = 0; j <= NR; j++) { const ph = j / NR * Math.PI * 2, tf = 1 + .07 * Math.sin(ph * 6 + u * 24) * u, q = q0.clone().addScaledVector(tfr.normals[i], Math.cos(ph) * r * tf).addScaledVector(tfr.binormals[i], Math.sin(ph) * r * tf);
      tp.push(q.x, q.y, q.z); const k = .93 + .09 * Math.sin(ph * 7 + u * 29); tcl.push(Math.min(1, tt.r * k), Math.min(1, tt.g * k), Math.min(1, tt.b * k)); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const p0 = i * (NR + 1) + j, p1 = p0 + NR + 1; ti.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); }
  const tgeo = new THREE.BufferGeometry(); tgeo.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tgeo.setAttribute('color', new THREE.Float32BufferAttribute(tcl, 3)); tgeo.setIndex(ti); tgeo.computeVertexNormals();
  const tm = new THREE.Mesh(tgeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 })); tm.castShadow = true; tail.add(tm);
  for (let k = 0; k < 3; k++) crystal(tail, (k - 1) * .04, .62, -.46 + (k % 2) * .03, -.3 + k * .15, (k - 1) * .5, .12, .02);
  // a little puff of cold breath now and then
  const br = blob('#f4fbff', .06, .06, .06, 0, -.04, .44, head, { opacity: .35, noShadow: true, tiny: false, lo: true, emissive: '#dff4ff', ei: .3 }); br.visible = false; R.breath = br;
  R.frost = [c.a, c.b];
  R.height = 1.25;
};
// Granitusk's ears: no longer flat discs but real pointed, cupped ears: a furred outer shell that hollows
// toward the front, a paler pinkish lining set inside the hollow, the tip folding forward a little under
// its own weight, and a fringe of coarse dark bristles along the rim
const _boarEarG = {};
function boarEarGeo(kw = 1, ky = 1, y0 = 0, dz = 0) {
  const key = kw + '_' + ky; if (_boarEarG[key]) return _boarEarG[key];
  const NU = 12, NV = 10, pos = [], idx = [];
  for (let i = 0; i <= NU; i++) { const u = i / NU, uu = (y0 + u * .29 * ky) / .29, w = Math.sin(Math.PI * Math.pow(Math.min(1, uu), .62)) * (1 - .25 * uu) + .02 * (1 - uu);
    for (let j = 0; j <= NV; j++) { const v = (j / NV * 2 - 1) * kw;
      pos.push(v * w * .085, uu * .29, -.05 * w * (1 - v * v) + .06 * uu * uu * uu - .012 * uu + dz); } }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return (_boarEarG[key] = g);
}
let _brG = null;
function boarEar(e, c) {
  const g = boarEarGeo(); if (!_brG) _brG = new THREE.ConeGeometry(1, 1, 5, 1);
  const shell = new THREE.Mesh(g, M(c.a, { rough: .88, side: THREE.DoubleSide })); shell.castShadow = true; e.add(shell);
  // the lining follows the inside of the hollow a few millimetres in front of the shell, stopping short of the rim
  const lin = new THREE.Mesh(boarEarGeo(.8, .84, .02, .004), M(new THREE.Color(c.a).lerp(new THREE.Color('#d9a3a0'), .5).getStyle(), { rough: .7 })); lin.castShadow = false; lin.userData.earLining = true; e.add(lin);
  const bm = M(new THREE.Color(c.c).multiplyScalar(.5).getStyle(), { rough: .95 }), p = g.attributes.position;
  const br = (x, y, z, rz, rx, r, h) => { const b = new THREE.Mesh(_brG, bm); b.scale.set(r, h, r); b.position.set(x, y, z); b.rotation.set(rx, 0, rz); b.castShadow = false; e.add(b); return b; };
  for (let k = 0; k < 8; k++) { const i = 3 + Math.floor(k / 2) * 2, sideJ = k % 2 ? 0 : 10, vi = i * 11 + sideJ;
    br(p.getX(vi) * 1.02, p.getY(vi), p.getZ(vi), (sideJ ? -1 : 1) * (.95 - i * .05), 0, .006, .05); }
  br(0, .29, p.getZ(12 * 11 + 5), 0, .5, .007, .06);
}
// Granitusk's tusks: one smooth curved shaft each instead of a string of balls, thick and rounded at the root,
// sweeping out and up to a sharp point; old yellowed ivory at the base turning cleaner and whiter toward the
// tip, with raised growth rings near the root and fine lengthwise grain, and a glossy, worn-smooth tip
function bristleCrestGeo(col, n) {
  const root = new THREE.Color(col), tip = root.clone().lerp(new THREE.Color('#b8ab98'), .45), pos = [], cols = [], idx = [], NS = 4, NR = 3;
  let rs = 7; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { const z = -.58 + i * (1.1 / (n - 1)), y0 = 1.17 + Math.sin(z * 2.5 + .6) * .05;
    for (let k = 0; k < 6; k++) { const side = (rnd() - .5) * 2, x0 = side * .08, len = .12 + rnd() * .09, lean = -.75 - rnd() * .3, splay = side * .55 + (rnd() - .5) * .3, r0 = .006 + rnd() * .003;
      const dir = new THREE.Vector3(Math.sin(splay), Math.cos(lean) * Math.cos(splay), Math.sin(lean)).normalize(), bend = new THREE.Vector3(0, -.35, -.5);
      const base = pos.length / 3, p0 = new THREE.Vector3(x0, y0, z);
      const ptAt = u => p0.clone().addScaledVector(dir, u * len).addScaledVector(bend, u * u * len * .45);
      for (let a = 0; a <= NS; a++) { const u = a / NS, c0 = ptAt(u), t1 = ptAt(Math.min(1, u + .01)).sub(ptAt(Math.max(0, u - .01))).normalize();
        const nx = new THREE.Vector3(1, 0, 0).cross(t1).normalize(), bx = t1.clone().cross(nx).normalize(), r = r0 * (1 - u * .85), cc = root.clone().lerp(tip, u * u);
        for (let j = 0; j < NR; j++) { const an = j / NR * Math.PI * 2, q = c0.clone().addScaledVector(nx, Math.cos(an) * r).addScaledVector(bx, Math.sin(an) * r); pos.push(q.x, q.y, q.z); cols.push(cc.r, cc.g, cc.b); } }
      for (let a = 0; a < NS; a++) for (let j = 0; j < NR; j++) { const i0 = base + a * NR + j, i1 = base + a * NR + (j + 1) % NR; idx.push(i0, i0 + NR, i1, i1, i0 + NR, i1 + NR); }
      const e = ptAt(1.06), ei = pos.length / 3; pos.push(e.x, e.y, e.z); cols.push(tip.r, tip.g, tip.b);
      for (let j = 0; j < NR; j++) idx.push(base + NS * NR + j, ei, base + NS * NR + (j + 1) % NR); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function tuskGeo(pts, r0, seed) {
  const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), NS = 22, NR = 12, fr = cv.computeFrenetFrames(NS, false);
  const pos = [], col = [], idx = [], base = new THREE.Color('#c9b48a'), mid = new THREE.Color('#ece1c4'), tip = new THREE.Color('#fffaf0'), tc = new THREE.Color();
  for (let i = 0; i <= NS; i++) { const u = i / NS, c0 = cv.getPointAt(u), ring = u < .4 ? Math.pow(.5 + .5 * Math.cos(u * 70 + seed), 6) * (1 - u / .4) : 0;
    const r = r0 * Math.pow(1 - u, .75) * (1 + .06 * ring) + .0015;
    for (let j = 0; j <= NR; j++) { const a = j / NR * Math.PI * 2, grain = .5 + .5 * Math.sin(a * 9 + u * 3 + seed), q = c0.clone().addScaledVector(fr.normals[i], Math.cos(a) * r).addScaledVector(fr.binormals[i], Math.sin(a) * r);
      pos.push(q.x, q.y, q.z); if (u < .5) tc.copy(base).lerp(mid, u / .5); else tc.copy(mid).lerp(tip, (u - .5) / .5); tc.multiplyScalar((1 - .12 * ring) * (.96 + .05 * grain)); col.push(tc.r, tc.g, tc.b); } }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  // a rounded cap closing the root end inside the head
  const ci = pos.length / 3, c0 = cv.getPointAt(0); pos.push(c0.x, c0.y, c0.z); col.push(base.r, base.g, base.b); for (let j = 0; j < NR; j++) idx.push(ci, j + 1, j);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
B.boar = (c, R) => {
  const body = R.body;
  blob(c.a, .52, .48, .72, 0, .75, 0, body, { rough: .85 });
  // heavy shoulders: the body itself rises toward the front (no separate dome sitting on the back)
  body.children[body.children.length - 1].scale.y *= 1.06;
  // a ridge of jagged stone plates down the spine with dark bristles between them
  const rocks = [], rockC = new THREE.Color(c.b), moss = new THREE.Color('#6f8a4a');
  for (let i = 0; i < 7; i++) {
    const g = new THREE.IcosahedronGeometry(.13 + (i === 3 ? .04 : (i % 3) * .015), 1), pp = g.attributes.position, v = new THREE.Vector3();
    for (let j = 0; j < pp.count; j++) { v.fromBufferAttribute(pp, j); const hsh = Math.sin(Math.round(v.x * 1e3) * 12.9898 + Math.round(v.y * 1e3) * 78.233 + Math.round(v.z * 1e3) * 37.719 + i * 3.1) * 43758.5453; const k = .78 + (hsh - Math.floor(hsh)) * .42; v.multiplyScalar(k); v.y *= 1.5; pp.setXYZ(j, v.x, v.y, v.z); }
    g.computeVertexNormals();
    const nn = g.attributes.normal, cc = new Float32Array(pp.count * 3), t = new THREE.Color();
    for (let j = 0; j < pp.count; j += 3) { const ny = nn.getY(j), hsh = Math.abs(Math.sin(j * 7.13 + i * 1.7)); t.copy(rockC).multiplyScalar(.75 + hsh * .35); if (ny > .55) t.lerp(moss, .35 * (ny - .55) / .45); for (let q = 0; q < 3; q++) { cc[(j + q) * 3] = t.r; cc[(j + q) * 3 + 1] = t.g; cc[(j + q) * 3 + 2] = t.b; } }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    g.rotateZ(Math.sin(i * 2.1) * .25); g.rotateX(-.35 + i * .02); g.translate(Math.sin(i * 1.7) * .07, 1.24 + Math.sin(i * Math.PI / 6) * .1, -.46 + i * .15);
    rocks.push(g);
  }
  const ridge = new THREE.Mesh(mergeGeometries(rocks), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 })); ridge.castShadow = true; body.add(ridge);
  const brist = new THREE.Color(c.c).multiplyScalar(.55).getStyle();
  // a coarse crest of real bristle hair between the plates: tufts of thin, wiry, curving strands that lean back
  // and splay outward, dark at the root and greying toward the split tips, a little ragged in length
  { const crest = new THREE.Mesh(bristleCrestGeo(brist, 22), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.DoubleSide }));
    crest.castShadow = false; crest.userData.bristleCrest = true; body.add(crest); }
  const head = new THREE.Group(); head.position.set(0, .82, .7); body.add(head); R.head = head;
  blob(c.a, .38, .34, .36, 0, 0, 0, head, { rough: .85 });
  blob('#c9b9a0', .2, .15, .14, 0, -.08, .32, head);
  // a proper boar snout: a flat, oval disc of moist pebbled leather with a soft rolled rim, two deep oval
  // nostrils set into its face, and a little groove between them
  { const pr = [[0, .02], [.07, .018], [.105, .008], [.122, -.012], [.128, -.04], [.12, -.075]].map(q => new THREE.Vector2(q[0], q[1]));
    const dg = new THREE.LatheGeometry(pr, 24); dg.rotateX(Math.PI / 2);
    const sm = M('#b9a48c', { rough: .25, nose: 1 }); sm.userData.nose = true;
    const disc = new THREE.Mesh(dg, sm); disc.scale.set(1, .78, 1); disc.position.set(0, -.075, .455); disc.castShadow = false; head.add(disc);
    for (const sx of [-1, 1]) { const nh = blob('#1e1312', .03, .038, .02, sx * .052, -.075, .468, head, { noShadow: true, lo: true, rough: .5 }); nh.rotation.z = sx * .35; nh.userData.nostril = sx;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(.034, .007, 5, 14), M('#8a7660', { rough: .5 })); rim.scale.set(.9, 1.15, .6); rim.rotation.z = sx * .35; rim.position.set(sx * .052, -.075, .472); rim.castShadow = false; head.add(rim); }
    const gv = blob('#7d6a56', .006, .04, .006, 0, -.077, .476, head, { noShadow: true, tiny: true }); }
  R.eyes = [eye(head, -.17, .1, .26, .07, '#7a2a1a', -.4), eye(head, .17, .1, .26, .07, '#7a2a1a', .4)];
  // curved ivory tusks, thick at the root with growth rings, sharp at the tip
  for (const s of [-1, 1]) {
    const tk = new THREE.Mesh(tuskGeo([[s * .17, -.13, .3], [s * .28, -.03, .45], [s * .29, .14, .52], [s * .24, .25, .5]], .07, s), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .32 }));
    tk.castShadow = true; tk.userData.tusk = true; head.add(tk);
  }
  R.ears = [];
  for (const s of [-1, 1]) { const e = new THREE.Group(); e.position.set(s * .26, .26, -.05); e.rotation.z = -s * .6; head.add(e); boarEar(e, c); R.ears.push(e); }
  R.legs = legs4(body, c.a, c.c, .32, .44, .5, .12, .3);
  // split hooves: a dark cleft down the front of each foot
  for (const l of R.legs) { const cl = blob('#1c1612', .012, .07, .05, 0, -.42, .19, l, { noShadow: true, lo: true }); cl.rotation.x = .25; }
  const tail = new THREE.Group(); tail.position.set(0, .9, -.72); body.add(tail); R.tail = tail;
  { const tl = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0, .1, -.1], [.05, .02, -.2]].map(p => new THREE.Vector3(...p))), 12, .032, 8), M(c.a, { rough: .85 })); tl.castShadow = true; tl.userData.smoothTail = true; tail.add(tl); }
  const tuftC = new THREE.Color(c.c).multiplyScalar(.55).getStyle();
  for (let k = 0; k < 5; k++) { const tf = cone(tuftC, .02, .09, .05 + Math.sin(k * 1.3) * .02, .02, -.22, tail, { rough: .95 }); tf.rotation.set(-1.6 + k * .15, 0, (k - 2) * .35); tf.castShadow = false; }
  R.height = 1.6;
};

// the skull: the head's own shapes at its middle, leaving out ears, horns, crests and fur that reach far out,
// so fur, crests and whiskers are placed on the face and crown rather than up between tall ears
// a zero-length normal lights its pixels with NaN, which the bloom smears into a black or glowing box: give any such
// vertex (the apex of a cone, a collapsed cap) a normal pointing outward from its mesh's middle instead
function fixZeroNormals(root) {
  root.traverse(q => { const g = q.geometry, n = g && g.attributes.normal; if (!n) return; let c = null;
    for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i); if (x * x + y * y + z * z > 1e-8) continue;
      if (!c) { if (!g.boundingBox) g.computeBoundingBox(); c = g.boundingBox.getCenter(new THREE.Vector3()); }
      const p = g.attributes.position, dx = p.getX(i) - c.x, dy = p.getY(i) - c.y, dz = p.getZ(i) - c.z, l = Math.hypot(dx, dy, dz) || 1;
      if (Math.hypot(dx, dy, dz) < 1e-6) n.setXYZ(i, 0, 1, 0); else n.setXYZ(i, dx / l, dy / l, dz / l); }
    if (c) n.needsUpdate = true; });
}
function headCore(head) {
  const b = new THREE.Box3(), tb = new THREE.Box3(); head.updateMatrix();
  for (const ch of head.children) { if (!ch.isMesh || ch.userData.crestTuft || ch.userData.furClump || ch.position.length() > .06) continue; const g = ch.geometry; if (!g.boundingBox) g.computeBoundingBox(); ch.updateMatrix(); tb.copy(g.boundingBox).applyMatrix4(ch.matrix); b.union(tb); }
  if (b.isEmpty()) { for (const ch of head.children) if (ch.isMesh) { const g = ch.geometry; if (!g.boundingBox) g.computeBoundingBox(); ch.updateMatrix(); tb.copy(g.boundingBox).applyMatrix4(ch.matrix); b.union(tb); } }
  return b;
}
export function buildCreature(spId) {
  const sp = SPECIES[spId];
  const root = new THREE.Group(); root.name = spId;
  const body = new THREE.Group(); root.add(body);
  const R = { root, body, eyes: [], ears: [], legs: [], wings: [], height: 1.4, sp: spId, t: Math.random() * 10, blinkT: 2 + Math.random() * 3 };
  (B[sp.shape] || B.bunny)(sp.col, R);
  // grown forms: bigger, with a soft crest of tufts on the head
  if (sp.size) {
    const sizer = new THREE.Group(); root.remove(body); sizer.add(body); root.add(sizer); sizer.scale.setScalar(sp.size); R.height *= sp.size; R.sizer = sizer;
    if (R.head) { const hc = headCore(R.head), top = new THREE.Vector3(0, hc.max.y, (hc.min.z + hc.max.z) / 2);
      // the crest grows from the top of the skull itself (not above the ears or horns)
      for (let i = 0; i < 3; i++) { const t = blob(i === 1 ? sp.col.c : sp.col.a, .07 - i * .012, .16 - i * .03, .07 - i * .012, 0, top.y + .02 - i * .03, top.z - .05 - i * .09, R.head); t.rotation.x = -.5 - i * .25; t.userData.crestTuft = true; } }
  }
  // grown forms get features of their own, not just a bigger body
  if (sp.grownFrom) {
    const c = sp.col, body = R.body;
    const bodyBox = () => { const bb = new THREE.Box3(); for (const ch of body.children) if (ch.isMesh) { ch.geometry.computeBoundingBox(); bb.union(ch.geometry.boundingBox.clone().applyMatrix4(ch.matrix)); } return bb; };
    if (spId === 'pyrevix' && R.head) {
      // a thick flowing mane around the neck, turning to the flame colour at the tips
      const hp = R.head.position; const tipC = new THREE.Color(c.c || c.b).getStyle();
      const mane = new THREE.Mesh(furCoatGeo(0, hp.y - .14, hp.z - .14, .27, .26, .24, 150, .17, .05, new THREE.Color(c.a).multiplyScalar(.9).getStyle(), tipC, 21, n => n.z > .4 || n.y < -.55), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide })); mane.castShadow = true; body.add(mane);
    }
    if (spId === 'torrentail') {
      // a tall dorsal fin of thin rays joined by a see-through membrane, running down the back
      const bb = bodyBox(), N = 9, pos = [], idx = [];
      for (let i = 0; i < N; i++) { const u = i / (N - 1), z = bb.max.z * .25 + (bb.min.z * .75 - bb.max.z * .25) * u, top = bb.max.y - .03 - u * u * .05, h = .22 * Math.sin(Math.PI * Math.min(1, u * 1.15 + .08));
        pos.push(0, top, z, -.002, top + h, z - .05 * u - .04); }
      for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setIndex(idx); fg.computeVertexNormals();
      const fin = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: new THREE.Color(c.b).lerp(new THREE.Color(c.a), .3), roughness: .3, transparent: true, opacity: .7, side: THREE.DoubleSide })); fin.castShadow = false; body.add(fin);
      const rayM = M(new THREE.Color(c.a).multiplyScalar(.75).getStyle(), { rough: .5 });
      for (let i = 1; i < N - 1; i++) { const b0 = new THREE.Vector3(pos[i * 6], pos[i * 6 + 1], pos[i * 6 + 2]), t0 = new THREE.Vector3(pos[i * 6 + 3], pos[i * 6 + 4], pos[i * 6 + 5]);
        const len = b0.distanceTo(t0); if (len < .02) continue; const ray = new THREE.Mesh(new THREE.CylinderGeometry(.003, .008, len, 4), rayM); ray.position.copy(b0).lerp(t0, .5); ray.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t0.clone().sub(b0).normalize()); body.add(ray); }
    }
    if (spId === 'bramblehart' && R.head) {
      // a shaggy mossy beard hanging from the chin, with a few tiny white flowers in it
      const mossC = ['#4f6b2e', '#5f7d36', '#3f5a26'];
      for (let k = 0; k < 9; k++) { const a = (k / 8 - .5) * 1.6, x0 = Math.sin(a) * .1, z0 = .2 + Math.cos(a) * .06, L = .12 + (k % 3) * .04;
        const pts = [V3w(x0, -.14, z0), V3w(x0 * 1.1, -.14 - L * .5, z0 - .01), V3w(x0 * 1.05 + Math.sin(k) * .01, -.14 - L, z0 - .02)];
        const st = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 5, .014 - (k % 2) * .003, 5), M(mossC[k % 3], { rough: .95 })); st.castShadow = false; R.head.add(st); }
      for (let k = 0; k < 4; k++) blob('#fbf7ea', .012, .006, .012, (k - 1.5) * .05, -.2 - (k % 2) * .04, .23, R.head, { noShadow: true, tiny: true });
    }
    if (spId === 'gustwing') {
      // two long streamer feathers trailing from the tail and a crest of three tall plumes
      const tipC = new THREE.Color(c.c).multiplyScalar(.72).getStyle();
      if (R.tail) featherMesh([-1, 1].map(s2 => placeFeather(featherGeo(.85, .045, c.a, tipC, 1, true, -.08), s2 * .03, -.01, 0, .08, s2 * .12)), R.tail);
      if (R.head) featherMesh([-1, 0, 1].map(k2 => placeFeather(featherGeo(.26 - Math.abs(k2) * .05, .035, c.a, tipC, 1, false, .2), k2 * .03, .2, -.02, -2.3 + Math.abs(k2) * .2, k2 * .3)), R.head);
    }
    if (spId === 'grovesnail' && R.shell) {
      // little mushrooms growing on the shell, with spotted caps and pale gills
      R.shell.updateMatrixWorld(true); const sb = new THREE.Box3(); R.shell.children.forEach(ch => { if (ch.isMesh) { ch.geometry.computeBoundingBox(); sb.union(ch.geometry.boundingBox.clone().applyMatrix4(ch.matrix)); } });
      const capC = '#b5482e', stemC = '#efe6d2';
      [[.0, .0, 1], [.08, -.06, .75], [-.07, .05, .6]].forEach(([dx, dz, sc]) => { const g = new THREE.Group(); g.position.set((sb.min.x + sb.max.x) / 2 + dx, sb.max.y - .03, (sb.min.z + sb.max.z) / 2 + dz); g.scale.setScalar(sc); R.shell.add(g);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(.018, .024, .1, 10), M(stemC, { rough: .8 })); stem.position.y = .05; g.add(stem);
        const prof = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI * .5; prof.push(new THREE.Vector2(Math.sin(a) * .065 + .001, Math.cos(a) * .045)); } prof.push(new THREE.Vector2(.02, .002));
        const cap = new THREE.Mesh(new THREE.LatheGeometry(prof, 18), M(capC, { rough: .55, side: THREE.DoubleSide })); cap.position.y = .095; g.add(cap);
        for (let k = 0; k < 5; k++) { const a = k * 1.3, r = .028 + (k % 2) * .012; blob('#fbf2dc', .009, .004, .009, Math.cos(a) * r, .095 + Math.sqrt(Math.max(0, .045 * .045 * (1 - (r * r) / (.065 * .065)))) + .002, Math.sin(a) * r, g, { noShadow: true, tiny: true }); } });
    }
  }
  // a little smile and blush on the friendlier faces
  const face = { fox: [.0, -.13, .3, .07], otter: [0, -.17, .33, .06], fawn: [0, -.12, .34, .05], bunny: [0, -.12, .29, .05], ferret: [0, -.1, .3, .05], turtle: [0, -.1, .24, .05], jelly: [0, -.12, .07, .06], wisp: [0, -.1, .02, .06], moth: [0, -.06, .17, .04] }[sp.shape];
  if (face && R.head) {
    const sm = new THREE.Mesh(new THREE.TorusGeometry(face[3], .012, 6, 18, Math.PI), M('#3a1e1e')); sm.rotation.z = Math.PI; sm.position.set(face[0], face[1], face[2]); R.head.add(sm); R.mouth = sm;
    R.mouthAt = new THREE.Vector3(face[0], face[1], face[2]);
    // a soft pink tongue that lolls out when panting after a run (fox, otter, fawn and ferret shapes)
    if ({ fox: 1, otter: 1, fawn: 1, ferret: 1 }[sp.shape]) {
      const tg = new THREE.Group(); tg.position.set(face[0], face[1] - .006, face[2] - .02); tg.visible = false; R.head.add(tg);
      const tm = new THREE.MeshStandardMaterial({ color: '#e46f86', roughness: .38, emissive: '#5a1020', emissiveIntensity: .15 });
      const tongue = new THREE.Mesh(SPH_LO, tm); tongue.scale.set(face[3] * .52, .011, .055); tongue.position.set(0, -.012, .045); tg.add(tongue);
      const groove = new THREE.Mesh(SPH_TINY, new THREE.MeshStandardMaterial({ color: '#b9485f', roughness: .5 })); groove.scale.set(.003, .004, .04); groove.position.set(0, -.002, .05); tg.add(groove);
      R.tongueG = tg;
    }
    if (!['jelly', 'wisp', 'turtle'].includes(sp.shape)) for (const sx of [-1, 1]) blob('#ff8fa8', .06, .035, .015, sx * (face[3] + .1), face[1] + .06, face[2] - .03, R.head, { opacity: .5, noShadow: true });
  }
  // each tuft of fur (cheek fluff, crown, chin ruff) is a real clump of fine locks rather than a smooth spike:
  // a few thin tapering strands rooted across the base, splaying a little and curling at the tips
  function furClumpGeo(r, h, seed) { const pos = [], idx = [], NS = 3, NR = 3; let rs = seed * 9973 % 2147483647 || 1; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + rnd(), d = k ? r * (.45 + rnd() * .4) : 0, bx = Math.cos(a) * d, bz = Math.sin(a) * d, len = h * (.8 + rnd() * .3), lean = (k ? .35 : 0) + rnd() * .1, sr = r * (.42 + rnd() * .12), curl = (rnd() - .5) * .6;
      const at = u => new THREE.Vector3(bx * (1 + u * lean * 2) + Math.sin(curl) * u * u * len * .25, -h / 2 + u * len, bz * (1 + u * lean * 2) + Math.cos(curl) * u * u * len * .12), base = pos.length / 3;
      for (let i = 0; i <= NS; i++) { const u = i / NS, c0 = at(u), tg = at(Math.min(1, u + .02)).sub(at(Math.max(0, u - .02))).normalize(), nx = new THREE.Vector3(0, 0, 1).cross(tg).normalize(), by = tg.clone().cross(nx), rr = sr * (1 - u * .82);
        for (let j = 0; j < NR; j++) { const an = j / NR * Math.PI * 2, q = c0.clone().addScaledVector(nx, Math.cos(an) * rr).addScaledVector(by, Math.sin(an) * rr); pos.push(q.x, q.y, q.z); } }
      for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const i0 = base + i * NR + j, i1 = base + i * NR + (j + 1) % NR; idx.push(i0, i1, i0 + NR, i1, i1 + NR, i0 + NR); }
      const e = at(1.08), ei = pos.length / 3; pos.push(e.x, e.y, e.z); for (let j = 0; j < NR; j++) idx.push(base + NS * NR + j, base + NS * NR + (j + 1) % NR, ei); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; }
  // fur detail on the furry ones: cheek fluff, a tuft on the crown, a soft ruff under the chin, whiskers
  const FURRY = { fox: 1, otter: 1, fawn: 1, bunny: 1, ferret: 1, boar: 1 };
  if (FURRY[sp.shape] && R.head) {
    root.updateMatrixWorld(true);
    const hcb = headCore(R.head), hmin = hcb.min.clone(), hmax = hcb.max.clone();
    const hs = Math.max(.12, (hmax.x - hmin.x) / 2), hy = (hmin.y + hmax.y) / 2, hz = (hmin.z + hmax.z) / 2;
    const furA = new THREE.Color(sp.col.a).lerp(new THREE.Color('#ffffff'), .08).getStyle(), furB = sp.col.b;
    const tuft = (col, r, h, x, y, z, rx, rz, parent) => { const t = cone(col, r, h, x, y, z, parent, { rough: .9 }); t.geometry = furClumpGeo(r, h, (R.tufts ? R.tufts.length : 0) + 1); t.userData.furClump = true; t.rotation.set(rx, 0, rz); t.castShadow = false; t.userData.r0 = t.rotation.clone(); (R.tufts || (R.tufts = [])).push(t); return t; };
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) tuft(k === 1 ? furB : furA, hs * .14, hs * .42, sx * hs * (.9 - k * .04), hy - hs * (.12 + k * .14), hz + hs * (.12 - k * .08), .2 + k * .2, sx * -(1.9 + k * .25), R.head);
    for (let k = -1; k <= 1; k++) tuft(furA, hs * .12, hs * .4, k * hs * .14, hmax.y - hs * .1, hz - hs * .1, -.5, k * -.35, R.head);
    if (sp.shape !== 'bunny') { const neckY = R.head.position.y + hmin.y + hs * .1, neckZ = R.head.position.z + hz * .6;
      for (let k = 0; k < 7; k++) { const a = (k - 3) * .28; tuft(furB, hs * .15, hs * .55, Math.sin(a) * hs * .75, neckY, neckZ + Math.cos(a) * hs * .35 + hs * .28, Math.PI - .85, -a * .8, R.body); } }
    if (sp.shape !== 'fawn' && sp.shape !== 'boar') {
      const wc = new THREE.Color(sp.col.a).getHSL({}).l < .45 ? '#f2ece0' : '#3a2a24', wm = M(wc, { rough: .5 });
      const tip = new THREE.Vector3(0, hy - hs * .2, hmax.z - hs * .12);
      // whisker pads: a soft puffed cushion either side of the muzzle, a touch paler than the face, dotted with
      // rows of tiny dark follicles where the whiskers grow; each pad finds the muzzle surface with a ray
      { R.head.updateWorldMatrix(true, true); const tg = [], ws = new THREE.Vector3(), inv = new THREE.Matrix4().copy(R.head.matrixWorld).invert();
        const anyM = []; root.updateWorldMatrix(true, true); root.traverse(o => { if (o.isMesh && !o.material.transparent && !o.userData.isShadow) anyM.push(o); });
        R.head.traverse(o => { if (!o.isMesh || o.material.transparent) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); o.getWorldScale(ws); if (o.geometry.boundingSphere.radius * Math.max(ws.x, ws.y, ws.z) > hs * .25) tg.push(o); });
        const padC = new THREE.Color(furB).lerp(new THREE.Color('#ffffff'), .14).getStyle(), dotC = new THREE.Color(sp.col.a).multiplyScalar(.3).getStyle();
        const rc = new THREE.Raycaster();
        for (const sx of [-1, 1]) { const o = V3w(sx * hs * .2, tip.y - hs * .07, hmax.z + 1).applyMatrix4(R.head.matrixWorld), d = V3w(sx * hs * .2, tip.y - hs * .07, hmax.z - 1).applyMatrix4(R.head.matrixWorld).sub(o).normalize();
          rc.set(o, d); const h = rc.intersectObjects(tg, false)[0]; if (!h) continue; const p = h.point.clone().applyMatrix4(inv);
          const rx = hs * .17, ry = hs * .13, rz = hs * .12, c = V3w(p.x + sx * hs * .02, p.y, p.z - rz * .45);
          const h2 = rc.intersectObjects(anyM, false)[0]; if (h2 && h2.point.clone().applyMatrix4(inv).z > c.z + rz * .7) continue; // cheek fluff already covers this spot
          const pad = blob(padC, rx, ry, rz, c.x, c.y, c.z, R.head, { noShadow: true, lo: true }); pad.rotation.y = sx * .35; pad.userData.whiskerPad = true;
          for (let r = 0; r < 2; r++) for (let q = 0; q < 3; q++) { const u = (q - 1) * .42 + sx * .15, v = (.5 - r) * .42, w = Math.sqrt(Math.max(0, 1 - u * u - v * v));
            const lp = V3w(u * rx, v * ry, w * rz).applyAxisAngle(V3w(0, 1, 0), sx * .35).add(c); blob(dotC, hs * .012, hs * .012, hs * .006, lp.x, lp.y, lp.z, R.head, { noShadow: true, tiny: true, rough: .8 }); } } }
      // each side's whiskers hang from a pivot at the muzzle so they can sweep forward, flick and droop
      R.whisk = [];
      for (const sx of [-1, 1]) { const pv = V3w(sx * hs * .14, tip.y - hs * .05, tip.z), wg = new THREE.Group(); wg.position.copy(pv); R.head.add(wg); R.whisk.push({ g: wg, sx });
        for (let k = 0; k < 3; k++) {
          const a = V3w(sx * hs * .14, tip.y - k * hs * .05, tip.z).sub(pv), b = V3w(sx * hs * .7, tip.y - k * hs * .09 + hs * .02, tip.z - hs * .12).sub(pv), e = V3w(sx * hs * 1.05, tip.y - k * hs * .2 - hs * .04, tip.z - hs * .2).sub(pv);
          const wh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, b, e), 8, .0045, 4), wm); wh.castShadow = false; wg.add(wh);
        } }
    }
  }
  // little brows that only show for battle expressions (fierce when attacking, worried when hit)
  R.brows = [];
  const browCol = new THREE.Color(sp.col.a).multiplyScalar(.42).getStyle();
  for (const e of R.eyes) {
    const er = e.children[0] ? e.children[0].scale.x : .08; const side = Math.sign(e.position.x) || 1;
    const bg = new THREE.Group(); bg.position.set(e.position.x, e.position.y + er * 1.3, e.position.z + er * .35); bg.rotation.y = e.rotation.y; e.parent.add(bg);
    blob(browCol, er * .85, er * .2, er * .22, 0, 0, 0, bg, { noShadow: true, lo: true }); bg.visible = false; bg.userData.side = side; R.brows.push(bg);
  }
  // give each creature its own materials so flashes and fades affect only it
  const furAmt = { jelly: .03, wisp: .03, turtle: .1, snail: .07, frog: .06, bird: .09, moth: .08 }[sp.shape] ?? .12;
  root.traverse(o => { if (o.isMesh) { own(o); const m = o.material; if (!m.transparent) addRim(m, .32, '1.0, 0.94, 0.82', (m.roughness < .3 || m.emissiveIntensity > .9 && m.emissive.getHex()) ? 0 : furAmt); } });
  root.traverse(o => { if (o.isMesh && o.material.userData.ice) applyIce(o.material); });
  // feathers: a pale glossy shaft down the middle of each feather, fine barbs angling off it toward the tip
  // with tiny gaps where they part, and a soft sheen along the vane
  root.traverse(o => { if (!o.isMesh || !o.material.userData.feather || o.material.userData.feather1 || !o.geometry.attributes.aFU) return; const m = o.material; m.userData.feather1 = true;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
      shd.vertexShader = 'attribute vec2 aFU;\nvarying vec2 vFU;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFU = aFU;');
      shd.fragmentShader = 'varying vec2 vFU;\n' + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { float av = abs(vFU.y), shaft = 1.0 - smoothstep(0.03, 0.1, av);
          float bq = av * 26.0 - vFU.x * 34.0, vis = 1.0 - smoothstep(0.4, 1.0, length(fwidth(vec2(bq))));
          float barb = pow(0.5 + 0.5 * sin(bq * 6.2832), 3.0) * vis * (1.0 - shaft);
          float split = step(0.93, fract(sin(floor(bq * 0.5) * 12.9898) * 43758.5)) * smoothstep(0.5, 0.9, av) * vis;
          diffuseColor.rgb *= (0.9 + 0.16 * barb) * (1.0 - 0.35 * split);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + vec3(0.06), shaft * 0.7);
          roughnessFactor = mix(roughnessFactor, 0.35, shaft) - 0.12 * barb; }
        #include <lights_physical_fragment>`); };
    m.customProgramCacheKey = () => key + '_feather1'; });
  // frog skin: wet and glossy, darker blotches with darker rims scattered over the back, a fine grain of
  // tiny granules, and a paler, softer belly; only the main skin colour gets it (not the throat or eardrums)
  if (sp.shape === 'frog') { const skinC = new THREE.Color(sp.col.a);
    root.traverse(o => { if (!o.isMesh || o.material.userData.frog1 || o.material.transparent) return; const m = o.material; if (!m.color || Math.abs(m.color.r - skinC.r) + Math.abs(m.color.g - skinC.g) + Math.abs(m.color.b - skinC.b) > .03 || (m.emissiveIntensity > .2 && m.emissive.getHex())) return;
      m.userData.frog1 = true; const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
        shd.vertexShader = 'varying vec3 vFP;\nvarying vec3 vFN;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFP = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vFN = normal;');
        shd.fragmentShader = `varying vec3 vFP;
          varying vec3 vFN;
          float frogH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          float frogN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(frogH(i), frogH(i + vec3(1, 0, 0)), f.x), mix(frogH(i + vec3(0, 1, 0)), frogH(i + vec3(1, 1, 0)), f.x), f.y),
                       mix(mix(frogH(i + vec3(0, 0, 1)), frogH(i + vec3(1, 0, 1)), f.x), mix(frogH(i + vec3(0, 1, 1)), frogH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
          ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
          { float up = vFN.y, dors = smoothstep(-0.15, 0.45, up), belly = smoothstep(-0.2, -0.65, up);
            float n = frogN(vFP * 9.0) * 0.7 + frogN(vFP * 21.0) * 0.3;
            float spot = smoothstep(0.6, 0.66, n) * dors, ring = (smoothstep(0.55, 0.6, n) - smoothstep(0.62, 0.66, n)) * dors;
            float vis = 1.0 - smoothstep(0.35, 0.9, length(fwidth(vFP * 160.0)));
            float gran = frogN(vFP * 160.0) * vis;
            vec3 c = diffuseColor.rgb;
            c = mix(c, c * 0.62, spot); c *= 1.0 - 0.28 * ring;
            c = mix(c, mix(c, vec3(0.93, 0.92, 0.8), 0.55), belly);
            c *= 0.95 + 0.1 * gran;
            diffuseColor.rgb = c;
            roughnessFactor = mix(0.16, 0.4, belly) + 0.12 * gran * (1.0 - belly) + 0.08 * spot; }
          #include <lights_physical_fragment>`); };
      m.customProgramCacheKey = () => key + '_frog1'; }); }
  // snail shell: fine growth lines laid down whorl by whorl, brown zigzag flame markings across the outer face,
  // a glossy coat, and a pearly sheen that shifts colour inside the lip
  root.traverse(o => { if (!o.isMesh || !o.material.userData.snailShell || o.material.userData.shell1 || !o.geometry.attributes.aSU) return; const m = o.material; m.userData.shell1 = true;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
      shd.vertexShader = 'attribute vec3 aSU;\nvarying vec3 vSU;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSU = aSU;');
      shd.fragmentShader = 'varying vec3 vSU;\nfloat sgh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { float th = vSU.x, ph = vSU.y, u = vSU.z;
          float gv = 1.0 - smoothstep(0.35, 0.9, fwidth(th * 14.3));
          float growth = smoothstep(0.75, 1.0, sin(th * 90.0 + sin(ph * 6.2832) * 0.6)) * gv;
          float outer = smoothstep(0.15, 0.4, abs(ph - 0.5));
          float zig = fract(th * 1.6 + abs(fract(ph * 4.0) - 0.5) * 0.9 + sgh(floor(vec2(th * 1.6, ph * 4.0))) * 0.3);
          float flame = smoothstep(0.12, 0.05, zig) * outer * (1.0 - smoothstep(0.93, 0.99, u));
          diffuseColor.rgb *= (1.0 - 0.09 * growth) * mix(1.0, 0.58, flame * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.6, 0.45), flame * 0.5);
          float lip = smoothstep(0.955, 0.99, u);
          float vd = dot(normal, normalize(vViewPosition));
          vec3 pearl = 0.82 + 0.18 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vd * 1.6 + ph * 2.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.9, 0.88) * pearl, lip * 0.6);
          roughnessFactor = mix(0.22, 0.5, growth * 0.5) - 0.1 * lip; }
        #include <lights_physical_fragment>`); };
    m.customProgramCacheKey = () => key + '_shell1'; });
  // pebbled, glossy nose leather (the nose material is tagged in leatherNose and shaded here, after the clone)
  root.traverse(o => { if (!o.isMesh || !o.material.userData.nose || o.material.userData.nose1) return; const m = o.material; m.userData.nose1 = true;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
      shd.vertexShader = 'varying vec3 vNP;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vNP = position;');
      shd.fragmentShader = `varying vec3 vNP;
        vec3 nh3(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
        ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { vec3 q = vNP * 13.0, qi = floor(q), qf = fract(q); float d = 1.0;
          for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) { vec3 o = vec3(float(a), float(b), float(c)); vec3 rr = o + nh3(qi + o) - qf; d = min(d, dot(rr, rr)); }
          float cell = smoothstep(0.05, 0.55, d) * (1.0 - smoothstep(0.35, 0.9, length(fwidth(q))));
          diffuseColor.rgb *= 1.0 - 0.38 * cell; roughnessFactor = mix(0.1, 0.55, cell); }
        #include <lights_physical_fragment>`); };
    m.customProgramCacheKey = () => key + '_nose1'; });
  // moth wings are covered in tiny overlapping scales, rows of them, each a touch lighter at its tip, and they
  // throw a soft shimmer that shifts colour from violet to teal as the wing tilts to the light
  root.traverse(o => { if (!o.isMesh || !o.material.userData.mothWing || o.material.userData.wing1) return; const m = o.material; m.userData.wing1 = true;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
      shd.vertexShader = 'varying vec3 vWS;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWS = position;');
      shd.fragmentShader = 'varying vec3 vWS;\n' + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { vec2 q = vWS.xz * 90.0; float rowI = floor(q.y); vec2 cl = fract(vec2(q.x + 0.5 * mod(rowI, 2.0), q.y));
          float vis = 1.0 - smoothstep(0.4, 1.0, length(fwidth(q)));
          float tip = smoothstep(0.15, 0.95, cl.y) * (1.0 - smoothstep(0.35, 0.5, abs(cl.x - 0.5)) * 0.6);
          diffuseColor.rgb *= 1.0 - 0.16 * vis + 0.22 * vis * tip; roughnessFactor = mix(roughnessFactor, 0.55, tip * vis); }
        #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
        { float vd = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          vec3 ir = 0.5 + 0.5 * cos(6.2832 * (vd * 1.4 + vec3(0.55, 0.75, 0.95)));
          totalEmissiveRadiance += ir * vec3(0.55, 0.5, 0.75) * pow(1.0 - vd, 1.4) * 0.22; }
        #include <lights_fragment_begin>`); };
    m.customProgramCacheKey = () => key + '_wing1'; });
  // thin ears let the light through: with the sun behind them they glow a warm translucent red-pink,
  // brightest in tall bunny and fawn ears (shader only, no extra shapes)
  if (!['snail', 'moth', 'wisp', 'jelly', 'turtle', 'frog'].includes(sp.shape)) for (const eg of R.ears) eg.traverse(o => {
    if (!o.isMesh || o.material.transparent || o.material.userData.ear1 || (o.material.emissive && o.material.emissive.getHex() && o.material.emissiveIntensity > .3)) return;
    const m = o.material; m.userData.ear1 = true; const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    const k = ({ bunny: 1.1, fawn: .9 })[sp.shape] ?? .75;
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r); shd.fragmentShader = shd.fragmentShader.replace('#include <lights_fragment_begin>', `#if NUM_DIR_LIGHTS > 0
      { float tr = pow(clamp(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(1.0, 0.55, 0.5), 0.35) * vec3(1.0, 0.34, 0.24) * tr * ${k.toFixed(2)} * directionalLights[0].color; }
      #endif
      #include <lights_fragment_begin>`); };
    m.customProgramCacheKey = () => key + '_ear1'; });
  // fur clumps and feather tips stir in the breeze, ruffle more on the move and fly about in a shake
  R.furU = { uT: { value: 0 }, uA: { value: .006 } };
  root.traverse(o => { if (!o.isMesh || !o.geometry.attributes.aFurTip) return; const m = o.material; if (m.userData.fur1) return; m.userData.fur1 = true;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r); shd.uniforms.uFT = R.furU.uT; shd.uniforms.uFA = R.furU.uA;
      shd.vertexShader = 'attribute float aFurTip;\nuniform float uFT;\nuniform float uFA;\n' + shd.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 p = position * 9.0; float g = 0.65 + 0.35 * sin(uFT * 0.45 + p.x * 0.2);
          transformed += vec3(sin(uFT * 2.3 + p.x + p.z * 0.8), 0.35 * sin(uFT * 3.4 + p.y * 1.3), cos(uFT * 1.9 + p.z + p.y * 0.6)) * uFA * g * aFurTip; }`);
      // fur locks carry the coat's own outward normal: light them by it from both faces, so the back of a lock
      // never shows as a dark patch
      if (m.side === THREE.DoubleSide) shd.fragmentShader = shd.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal *= faceDirection;'); };
    const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_fur1'; });
  // see-through jelly bell: brighter at the edges, like light caught in glass
  root.traverse(o => { if (!o.isMesh || !o.userData.jellyGlow) return; const m = o.material, cg = new THREE.Color(sp.col.a);
    const bt = R.bellT || (R.bellT = { value: 0 });
    m.onBeforeCompile = (shd) => { shd.uniforms.uBT = bt;
      shd.vertexShader = 'varying vec3 vJP;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vJP = position;');
      shd.fragmentShader = 'uniform float uBT;\nvarying vec3 vJP;\n' + shd.fragmentShader.replace('#include <lights_fragment_begin>', `
      // fine rings of swimming muscle around the lower bell, faint lines fanning out from the crown, and a soft
      // glow that runs down from the top in time with each pulse
      { float ph = atan(vJP.x, vJP.z); float vis = 1.0 - smoothstep(0.4, 1.0, length(fwidth(vJP * 60.0)));
        float rings = smoothstep(0.55, 1.0, sin(vJP.y * 62.0)) * smoothstep(1.45, 0.9, vJP.y) * smoothstep(0.0, 0.25, vJP.y) * vis;
        float rays = pow(abs(sin(ph * 24.0)), 10.0) * smoothstep(0.3, 1.2, vJP.y) * vis;
        float wave = exp(-(((1.72 - vJP.y) - fract(uBT * 0.4775) * 2.1)*((1.72 - vJP.y) - fract(uBT * 0.4775) * 2.1)) * 28.0);
        diffuseColor.rgb *= 1.0 - 0.18 * rings; diffuseColor.a = min(1.0, diffuseColor.a + 0.12 * rings + 0.08 * rays);
        totalEmissiveRadiance += vec3(${cg.r.toFixed(3)}, ${cg.g.toFixed(3)}, ${cg.b.toFixed(3)}) * (0.25 * rays + 0.9 * wave); }
      { float jf = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2); totalEmissiveRadiance += vec3(${cg.r.toFixed(3)}, ${cg.g.toFixed(3)}, ${cg.b.toFixed(3)}) * jf * 1.4; diffuseColor.a = mix(diffuseColor.a * 0.7, 1.0, jf); }
      #include <lights_fragment_begin>`); };
    m.customProgramCacheKey = () => 'jelly2'; });
  // frosted fur: cool blue at the edges and tiny ice glints that twinkle as the view changes
  if (R.frost) { const hs = R.frost.map(h => new THREE.Color(h).getHex());
    root.traverse(o => { if (!o.isMesh || o.userData.isShadow) return; const m = o.material; if (!m.color || !hs.includes(m.color.getHex()) || m.transparent) return;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
        shd.vertexShader = 'varying vec3 vFR;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFR = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));');
        shd.fragmentShader = `varying vec3 vFR;
        float fr3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        ` + shd.fragmentShader.replace('#include <lights_fragment_begin>', `
        { vec3 q = vFR * 34.0; vec3 id = floor(q); float h = fr3(id); vec3 f = fract(q) - 0.5;
          float tw = fr3(id + floor(normalize(vViewPosition) * 6.0));
          float glint = step(0.93, h) * step(0.5, tw) * smoothstep(0.2, 0.04, length(f));
          float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
          totalEmissiveRadiance += vec3(0.8, 0.93, 1.0) * glint * 1.1 + vec3(0.45, 0.7, 1.0) * edge * 0.3; }
        #include <lights_fragment_begin>`); };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_frost1'; }); }
  // sleek wet fur: fur lies in streaks along the body, a glossy sheen and tiny water droplets that glint
  if (R.sleek) { const hs = R.sleek.map(h => new THREE.Color(h).getHex());
    root.traverse(o => { if (!o.isMesh || o.userData.isShadow) return; const m = o.material; if (!m.color || !hs.includes(m.color.getHex()) || m.transparent) return;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
        shd.vertexShader = 'varying vec3 vSL;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSL = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));');
        shd.fragmentShader = `varying vec3 vSL;
        float sl3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float sn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(sl3(i), sl3(i + vec3(1,0,0)), f.x), mix(sl3(i + vec3(0,1,0)), sl3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(sl3(i + vec3(0,0,1)), sl3(i + vec3(1,0,1)), f.x), mix(sl3(i + vec3(0,1,1)), sl3(i + vec3(1,1,1)), f.x), f.y), f.z); }
        ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { float st = sn3(vSL * vec3(70.0, 9.0, 70.0)); diffuseColor.rgb *= 0.86 + 0.24 * st; roughnessFactor = 0.3 + 0.2 * st; }
        #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
        { vec3 q = vSL * 26.0; vec3 id = floor(q); float h = sl3(id); vec3 f = fract(q) - 0.5;
          float drop = (h > 0.9 ? 1.0 : 0.0) * smoothstep(0.22, 0.05, length(f)) * smoothstep(0.0, 0.5, inverseTransformDirection(normal, viewMatrix).y + 0.3);
          totalEmissiveRadiance += vec3(0.85, 0.95, 1.0) * drop * 0.9; }
        #include <lights_fragment_begin>`); };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_sleek1'; }); }
  // pebbly scales on scaly skin: small cells with darker seams and a slight tint change per scale
  if (R.scaly) { const sc = new THREE.Color(R.scaly).getHex(), skin = new THREE.Color(R.scaly).multiplyScalar(.88).getHex();
    root.traverse(o => { if (!o.isMesh || o.userData.isShadow) return; const m = o.material; if (!m.color || (m.color.getHex() !== sc && m.color.getHex() !== skin)) return;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
        shd.vertexShader = 'varying vec3 vSP;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSP = position;');
        shd.fragmentShader = `varying vec3 vSP;
        vec3 sh3(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
        ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { vec3 q = vSP * 9.0; vec3 ip = floor(q), fp = fract(q); float d1 = 8.0, d2 = 8.0; vec3 cid = vec3(0.0);
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 o = vec3(float(x), float(y), float(z)); vec3 h = sh3(ip + o); vec3 dd = o + h - fp; float d = dot(dd, dd); if (d < d1) { d2 = d1; d1 = d; cid = h; } else if (d < d2) d2 = d; }
          float seam = smoothstep(0.0, 0.22, sqrt(d2) - sqrt(d1));
          diffuseColor.rgb *= (0.62 + 0.38 * seam) * (0.93 + 0.14 * cid.x); roughnessFactor = mix(roughnessFactor, 0.45, seam * 0.4); }
        #include <lights_physical_fragment>`); };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_scale1'; }); }
  // wet skin: glossy, with darker irregular blotches and tiny bumps
  if (R.wet) { const wh = new THREE.Color(R.wet).getHex();
    root.traverse(o => { if (!o.isMesh || o.userData.isShadow) return; const m = o.material; if (!m.color || m.color.getHex() !== wh) return;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r);
        shd.vertexShader = 'varying vec3 vWS;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWS = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));');
        shd.fragmentShader = `varying vec3 vWS;
        float wh3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float wn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(wh3(i), wh3(i + vec3(1,0,0)), f.x), mix(wh3(i + vec3(0,1,0)), wh3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(wh3(i + vec3(0,0,1)), wh3(i + vec3(1,0,1)), f.x), mix(wh3(i + vec3(0,1,1)), wh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
        ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { float bl = wn3(vWS * 7.0) * 0.65 + wn3(vWS * 16.0) * 0.35; float spot = smoothstep(0.6, 0.66, bl);
          float bump = wn3(vWS * 70.0);
          diffuseColor.rgb *= mix(1.0, 0.5, spot) * (0.92 + 0.12 * bump);
          roughnessFactor = 0.22 + 0.14 * bump; }
        #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
        { float wv = inverseTransformDirection(normal, viewMatrix).y; vec3 hv = normalize(normalize(vViewPosition) + vec3(0.3, 0.8, 0.4));
          totalEmissiveRadiance += vec3(0.85, 0.95, 1.0) * pow(max(dot(normal, hv), 0.0), 40.0) * 0.35 * smoothstep(-0.2, 0.6, wv); }
        #include <lights_fragment_begin>`); };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_wet1'; }); }
  // eyes: a streaked iris with a dark outer ring and a lighter ring round the pupil, a pupil shaped to the
  // animal (slits for the foxes, a wide bar for the boar), a clear wet dome over the front and a soft lid crease
  const PUPIL = { fox: 'slit', turtle: 'slit', boar: 'bar' }[sp.shape];
  R.pupilShape = PUPIL || (sp.shape === 'frog' ? 'bar' : 'round');
  const creaseC = new THREE.Color(sp.col.a).multiplyScalar(.62);
  R.eyes.forEach(e => {
    const sc = e.children[0], ir = e.children[1], pu = e.children[2]; if (!sc || !ir || !pu) return; const r = sc.scale.x;
    const im = new THREE.MeshStandardMaterial({ color: ir.material.color.clone(), roughness: .12, emissive: ir.material.emissive ? ir.material.emissive.clone() : new THREE.Color(0), emissiveIntensity: ir.material.emissiveIntensity || 0 });
    im.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vCI;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCI = position;');
      sh.fragmentShader = 'varying vec3 vCI;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float ang = atan(vCI.y, vCI.x), rr = length(vCI.xy);
        float streak = 0.5 + 0.25 * sin(ang * 19.0 + 1.9 * sin(ang * 5.0)) + 0.25 * sin(ang * 37.0 + 2.1 * sin(ang * 3.0));
        float limbal = smoothstep(0.7, 0.97, rr), collar = exp(-(((rr - 0.48) / 0.11)*((rr - 0.48) / 0.11))), lid = smoothstep(0.1, 0.9, vCI.y);
        diffuseColor.rgb *= (0.74 + 0.46 * streak) * (1.0 - 0.62 * limbal) * (1.0 - 0.28 * lid);
        diffuseColor.rgb += diffuseColor.rgb * collar * 0.55 + vec3(0.05, 0.045, 0.03) * collar; }
      #include <lights_physical_fragment>`); };
    im.customProgramCacheKey = () => 'ciris1'; ir.material = im;
    if (PUPIL === 'slit') { pu.scale.x *= .34; pu.scale.y *= 1.3; } else if (PUPIL === 'bar') { pu.scale.x *= 1.45; pu.scale.y *= .42; }
    const cornea = new THREE.Mesh(SPH_LO, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .03, metalness: 0, transparent: true, opacity: .16, depthWrite: false }));
    cornea.scale.set(ir.scale.x * 1.06, ir.scale.y * 1.06, ir.scale.z * 1.25); cornea.position.copy(ir.position).add(new THREE.Vector3(0, 0, r * .05)); cornea.castShadow = false; cornea.renderOrder = 2; e.add(cornea);
    const crease = new THREE.Mesh(new THREE.TorusGeometry(r * .96, r * .085, 5, 18, Math.PI * .9), new THREE.MeshStandardMaterial({ color: creaseC, roughness: .8 }));
    crease.rotation.z = Math.PI * .05; crease.position.set(0, r * .04, r * .3); crease.scale.z = .5; crease.castShadow = false; e.add(crease);
    if (sp.shape !== 'snail') eyeLids(e, sc, r, sp);
  });
  // shade body: slow swirling dark bands inside and a pale glow at the edges
  if (R.shadeT) { root.traverse(o => { if (!o.isMesh || !o.userData.shade) return; const m = o.material, cb = new THREE.Color(sp.col.b);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shd, r) => { if (prev) prev(shd, r); shd.uniforms.uShT = R.shadeT; shd.uniforms.uShB = { value: cb };
        shd.vertexShader = 'varying vec3 vShP;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vShP = position;');
        shd.fragmentShader = `varying vec3 vShP; uniform float uShT; uniform vec3 uShB;
        float shh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float shn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(shh(i), shh(i + vec3(1,0,0)), f.x), mix(shh(i + vec3(0,1,0)), shh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(shh(i + vec3(0,0,1)), shh(i + vec3(1,0,1)), f.x), mix(shh(i + vec3(0,1,1)), shh(i + vec3(1,1,1)), f.x), f.y), f.z); }
        ` + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
        { float an = atan(vShP.x, vShP.z); vec3 q = vec3(sin(an * 2.0 + vShP.y * 4.0 - uShT * 0.6), vShP.y * 3.0 + uShT * 0.25, cos(an * 2.0 + vShP.y * 4.0 - uShT * 0.6)) * 2.2;
          float sw = shn(q) * 0.65 + shn(q * 2.3 + 4.0) * 0.35; diffuseColor.rgb *= mix(0.55, 1.08, smoothstep(0.3, 0.75, sw)); }
        #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
        { float fe = 1.0 - max(dot(normal, normalize(vViewPosition)), 0.0); totalEmissiveRadiance += uShB * pow(fe, 3.0) * 0.55; }
        #include <lights_fragment_begin>`); };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_shade1'; }); }
  const sh = contactShadow(R.fly ? .45 : .62, R.fly ? .22 : .38); root.add(sh); R.shadow = sh;
  if (sp.size) sh.scale.multiplyScalar(sp.size);
  // a little living aura by type: embers rising from flames, leaves drifting off leaf types, drips falling from
  // water types, twinkling frost crystals round frost types and swirling breeze streaks round gale types
  const AURA = { Ember: 'ember', Leaf: 'leaf', Tide: 'drip', Frost: 'frost', Gale: 'gust', Wild: 'fluff', Stone: 'grit' }[sp.types && sp.types[0]];
  if (AURA) {
    root.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(body); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(); bb.applyMatrix4(inv);
    const col = { ember: ['#ffb347', '#ff7a1a', 2.4], leaf: ['#7cc456', '#3f8a2c', .2], drip: ['#bfe8ff', '#6ac8ff', .6], frost: ['#f4fbff', '#bfe6ff', 1.6], gust: ['#ffffff', '#dff4ff', .5], fluff: ['#fffaf2', '#fff3dc', .35], grit: ['#8f877c', '#000000', 0] }[AURA];
    const am = new THREE.MeshStandardMaterial({ color: col[0], emissive: col[1], emissiveIntensity: col[2], roughness: .4, transparent: AURA !== 'leaf' && AURA !== 'grit', opacity: AURA === 'gust' ? .45 : AURA === 'drip' ? .8 : AURA === 'fluff' ? .85 : 1, depthWrite: AURA === 'leaf' || AURA === 'grit', roughness: AURA === 'grit' ? .95 : .4, side: THREE.DoubleSide });
    const n = { ember: 7, leaf: 3, drip: 4, frost: 8, gust: 5, fluff: 5, grit: 5 }[AURA];
    R.aura = { kind: AURA, top: bb.max.y, bot: bb.min.y, rad: Math.max(.18, Math.min(.6, (bb.max.x - bb.min.x) / 2)), parts: [] };
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(SPH_TINY, am); m.castShadow = false; m.userData.off = i / n + Math.sin(i * 12.9898) * .07; m.userData.seed = (Math.sin(i * 78.233) * 43758.5453) % 1; root.add(m); R.aura.parts.push(m); }
  }
  root.userData.rig = R;
  fixZeroNormals(root);
  return R;
}

// state: 'idle' | 'walk' | 'happy'; speed 0..1
let _zzzTex = null; const _aV = new THREE.Vector3();
// night: Wildkin eyes show eyeshine after dark, like animals caught in lamplight
let _night = 0; export function setNight(v) { _night = v;
  // skin on the realistic bodies: a soft floor of sky light in shade by day, less after dark, plus a faint cool
  // edge of moonlight at night so faces (darker skin above all) never turn into flat black shapes
  MH_SKIN.fill.value = .5 - .15 * v; MH_SKIN.rim.value = .4 * v; }
const _sunD = new THREE.Vector3(0, 1, 0), _hFwd = new THREE.Vector3(); export function setSun(d) { _sunD.copy(d); }
const SHINE = { fox: '#c6ff73', ferret: '#c6ff73', boar: '#ffcf6a', fawn: '#a8e8ff' };
function zzzTex() {
  if (_zzzTex) return _zzzTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  if (g && g.fillText) { g.font = '700 50px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = 'rgba(30,50,80,.8)'; g.strokeText('z', 32, 34); g.fillStyle = '#f4f8ff'; g.fillText('z', 32, 34); }
  _zzzTex = new THREE.CanvasTexture(c); return _zzzTex;
}
export function animateCreature(R, dt, state = 'idle', speed = 0) {
  { const far = HQ.tier === 0 && !R.battle && R.root.parent && R.root.getWorldPosition(_hqV).distanceToSquared(HQ.cam) > 680, k = HQ.tier * 2 + (far ? 1 : 0);
    if (R._hq !== k) { R._hq = k; R.root.traverse(o => { if (!o.isMesh && !o.isPoints && !o.isSprite) return; if (!far && !o.userData.fine && o.userData.lm0 === undefined) return;
      if (o.userData.lm0 === undefined) o.userData.lm0 = o.layers.mask; o.layers.mask = far || (o.userData.fine && HQ.tier === 0) ? 1 << 30 : o.userData.lm0; }); } }
  R.t += dt; const t = R.t;
  if (R.furU) { R.furU.uT.value = t; const fa = .006 + (state === 'walk' ? .012 + speed * .012 : 0) + (state === 'happy' ? .012 : 0) + (R.act === 'shake' ? .045 : 0) + (R.fly ? .006 : 0) - (R.napK || 0) * .003; R.furU.uA.value += (fa - R.furU.uA.value) * Math.min(1, dt * 5); }
  if (R.tufts && R.furU) { const ta = R.furU.uA.value * 6; R.tufts.forEach((tf, i) => { const r0 = tf.userData.r0; tf.rotation.x = r0.x + Math.sin(t * 2.4 + i * 1.7) * ta; tf.rotation.z = r0.z + Math.cos(t * 2.1 + i * 2.3) * ta; }); }
  const b = R.body;
  const moving = state === 'walk';
  const k = moving ? 10 + speed * 6 : 2.2;
  if (R.fly) {
    b.position.y = .15 + Math.sin(t * 1.8) * .12;
    b.rotation.z = Math.sin(t * 1.1) * .06;
  } else if (R.hop && moving) {
    b.position.y = Math.abs(Math.sin(t * 7)) * .28;
    b.rotation.x = -Math.cos(t * 7) * .12;
  } else if (R.slide) {
    b.scale.z = 1 + Math.sin(t * (moving ? 6 : 1.5)) * .05;
    b.position.y = 0;
  } else {
    b.position.y = moving ? Math.abs(Math.sin(t * k * .5)) * .06 : Math.sin(t * k) * .025;
    b.rotation.x = 0;
  }
  if (state === 'happy') { b.position.y = Math.abs(Math.sin(t * 9)) * .3; }
  if (R.head) {
    R.lookT = (R.lookT ?? 3) - dt; if (R.lookT < 0) { R.lookT = 2.5 + Math.random() * 4; R.lookTo = moving ? 0 : (Math.random() - .5) * 1.1; R.tiltTo = (Math.random() - .5) * .35; }
    R.lookY = (R.lookY || 0) + ((R.lookTo || 0) - (R.lookY || 0)) * Math.min(1, dt * 3); R.tilt = (R.tilt || 0) + ((R.tiltTo || 0) - (R.tilt || 0)) * Math.min(1, dt * 3);
    // looking up at someone (the partner watching you): the head turns to them and tips up, with a curious tilt
    const wt = R.watch && !moving && !R.mood && !(R.napK > .3) ? 1 : 0; R.watchK = (R.watchK || 0) + (wt - (R.watchK || 0)) * Math.min(1, dt * 4);
    if (R.watchK > .01 && R.watch) { const dx = R.watch.x - R.root.position.x, dz = R.watch.z - R.root.position.z; let yw = Math.atan2(dx, dz) - R.root.rotation.y; yw = Math.atan2(Math.sin(yw), Math.cos(yw)); yw = Math.max(-1.2, Math.min(1.2, yw));
      R.lookY = R.lookY * (1 - R.watchK) + yw * R.watchK; R.tilt = R.tilt * (1 - R.watchK) + (R.watchTilt || .22) * R.watchK; }
    R.head.rotation.y = R.lookY + Math.sin(t * .7) * .08; R.head.rotation.x = Math.sin(t * 1.3) * .05 - .28 * (R.watchK || 0); R.head.rotation.z = R.tilt * (moving ? .3 : 1);
  }
  if (!R.slide) { const br = 1 + Math.sin(t * 2.4) * .018; b.scale.set(1 / Math.sqrt(br), br, 1 / Math.sqrt(br)); }
  R.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(t * k + (i % 2 === (i < 2 ? 0 : 1) ? 0 : Math.PI)) * .6 : 0; });
  // bounding through tall grass: walking Wildkin spring up in arcs to see over the blades, nose lifting on the
  // way up, front paws reaching ahead and back legs pushing off, tucking in as they land; two-legged ones hop
  R.boundK = (R.boundK || 0) + ((R.inGrass && moving && !R.fly && !R.slide && !R.hop && (SPECIES[R.sp] || {}).shape !== 'turtle' ? 1 : 0) - (R.boundK || 0)) * Math.min(1, dt * 5);
  if (R.boundK > .01) { const g = R.boundK; R.bPh = (R.bPh || 0) + dt * (5.5 + speed * 2.5); const sn = Math.sin(R.bPh), up = Math.max(0, sn);
    if (R._bs > 0 && sn <= 0) R.landed = (R.landed || 0) + 1; R._bs = sn;
    b.position.y += up * .22 * g; b.rotation.x += -Math.cos(R.bPh) * .2 * g;
    if (R.legs.length >= 4) R.legs.forEach((l, i) => { const tg = i < 2 ? -.75 * up + .25 * (1 - up) : .65 * up - .25 * (1 - up); l.rotation.x += (tg - l.rotation.x) * g; });
    else R.legs.forEach(l => { l.rotation.x += (-.35 * up + .1 * (1 - up) - l.rotation.x) * g; }); }
  // ears: each one flicks on its own now and then (a quick twitch back and a little sideways shiver), and
  // both swivel round to follow footsteps or a voice close by, easing back to the front when it goes quiet
  if (!R.earFl) R.earFl = R.ears.map(() => ({ t: 1 + Math.random() * 5, k: 0 }));
  let swT = 0; if (R.listen && !(R.napK > .3)) { const dx = R.listen.x - R.root.position.x, dz = R.listen.z - R.root.position.z;
    let ang = Math.atan2(dx, dz) - R.root.rotation.y; ang = Math.atan2(Math.sin(ang), Math.cos(ang)); swT = Math.max(-1, Math.min(1, ang / 1.6)) * (Math.abs(ang) > 2.6 ? .5 : 1); }
  R.earSw = (R.earSw || 0) + (swT - (R.earSw || 0)) * Math.min(1, dt * 5);
  R.ears.forEach((e, i) => { const fl = R.earFl[i]; fl.t -= dt; if (fl.t < 0 && !(R.napK > .5)) { fl.t = 2 + Math.random() * 6; fl.k = 1; } fl.k = Math.max(0, fl.k - dt * 4.5);
    const fk = Math.sin(fl.k * Math.PI);
    e.rotation.x = Math.sin(t * 2.3 + i) * .08 + .45 * fk + .22 * (R.watchK || 0);
    if (e.userData.y0 === undefined) e.userData.y0 = e.rotation.y;
    e.rotation.y = e.userData.y0 + R.earSw * .55 + Math.sin(fl.k * Math.PI * 4) * .12 * fl.k; });
  R.tailPh = (R.tailPh || 0) + dt * (moving ? 9 : 2.6 + 9 * (R.watchK || 0));
  if (R.tail) { R.tail.rotation.y = Math.sin(R.tailPh) * (.35 + .15 * (R.watchK || 0)); R.tail.rotation.x = Math.sin(t * 1.7) * .08; }
  R.wings.forEach((w, i) => { const s = i ? 1 : -1; w.rotation.z = s * (R.fly ? Math.sin(t * 9) * .55 : (moving ? Math.sin(t * 14) * .4 : Math.sin(t * 2) * .05)); });
  if (R.flame) { const f = 1 + Math.sin(t * 17) * .12 + Math.sin(t * 29) * .06; R.flame.scale.set(1 / f, f, 1 / f); }
  if (R.breath) { const ph = (t * .35) % 1; const on = ph < .3; R.breath.visible = on; if (on) { const k = ph / .3; R.breath.position.set(0, -.04 - k * .03, .44 + k * .25); R.breath.scale.setScalar(.04 + k * .12); R.breath.material.opacity = .35 * (1 - k); } }
  if (R.flameU) R.flameU.forEach(fl => { const u = fl.material.uniforms; if (u && u.uT) u.uT.value = t + fl.rotation.y; });
  if (R.embers) R.embers.forEach((em, k) => { const ph = (t * .45 + em.userData.ph) % 1; em.position.set(Math.sin(t * 2 + k * 2.1) * .07 * ph, .95 + ph * .55, -.2 + Math.cos(t * 1.7 + k) * .05 * ph); em.scale.setScalar(.018 * (1 - ph) + .002); });
  if (R.tendrils) R.tendrils.forEach(g => { const tm = g.userData.tube;
    if (tm) { const pa = tm.geometry.attributes.position, b0 = tm.geometry.userData.base, vv = tm.geometry.userData.v, ph = g.userData.phase;
      for (let k = 0; k < pa.count; k++) { const v = vv[k], w = v * v;
        pa.setXYZ(k, b0[k * 3] + Math.sin(t * 2.6 + ph - v * 5) * .045 * w, b0[k * 3 + 1] + Math.sin(t * 1.9 + ph * 2 - v * 4) * .012 * w, b0[k * 3 + 2] + Math.cos(t * 2.2 + ph - v * 4.5) * .04 * w); }
      pa.needsUpdate = true; }
    g.rotation.y = Math.sin(t * .9) * .2; });
  if (R.bell) { const s = 1 + Math.sin(t * 3) * .05; R.bell.scale.set(.5 * s, .42 / s, .5 * s); if (R.bellT) R.bellT.value = t; }
  if (R.sparks) R.sparks.forEach((sp, i) => { sp.visible = Math.sin(t * 19 + i * 7.1) * Math.sin(t * 7.3 + i * 2.3) > .55; });
  if (R.throat) { const s = 1 + Math.max(0, Math.sin(t * 2.5)) * .5; R.throat.scale.set(.2 * s, .15 * s, .15 * s); }
  if (R.nose) { const tw = Math.sin(t * 9) > .2 && Math.sin(t * .8) > -.2 ? Math.sin(t * 38) * .5 + .5 : 0; R.nose.position.y = -.035 + tw * .006; R.nose.scale.set(1 + tw * .08, 1 - tw * .1, 1); }
  if (R.clouds) R.clouds.forEach((g, k) => { const ph = (t * .08 + g.userData.ph) % 1, a = g.userData.ph * Math.PI * 2 + t * .3; g.position.set(Math.sin(a) * (.55 + ph * .2), .12 + Math.sin(t * 1.3 + k) * .05 + ph * .3, Math.cos(a) * (.55 + ph * .2) - .1); g.scale.setScalar(1 - ph * .5); const cm = g.userData.mesh; if (cm) cm.material.opacity = .62 * Math.min(1, ph * 7) * (1 - ph * ph); });
  if (R.lamp) { R.lamp.position.y = (R.lamp.userData.y0 ?? 1.0) + Math.sin(t * 2.2) * .08; if (R.lamp.userData.y0 !== undefined) { R.lamp.rotation.z = Math.sin(t * 1.9) * .18; R.lamp.rotation.x = Math.sin(t * 1.3 + 1) * .1; } }
  if (R.shadeT) { R.shadeT.value = t; if (R.smoke) R.smoke.forEach(m => { const u = m.material.uniforms; if (u && u.uT) u.uT.value = t; }); }
  if (R.lampFlame) { const f = .85 + Math.sin(t * 13) * .08 + Math.sin(t * 7.3) * .07; R.lampFlame.scale.set(.028 * f, .042 * f * (1 + Math.sin(t * 9) * .1), .028 * f); }
  if (R.arms) R.arms.forEach((g, i) => { const sx = g.userData.sx; if (sx === undefined) { g.rotation.x = moving ? Math.sin(t * k + i * Math.PI) * .45 : Math.sin(t * 1.2 + i) * .05; return; } g.rotation.z = sx * (.12 + Math.sin(t * 1.6 + i * 2) * .14); g.rotation.x = Math.sin(t * 1.3 + i) * .15; });
  if (R.curl) R.curl.rotation.x = Math.sin(t * 1.4) * .12;
  if (R.motes) R.motes.forEach((m, k) => { const ph = (t * .22 + m.userData.ph) % 1; const a = k * 2.4 + t * .5; m.position.set(Math.sin(a) * (.45 + .2 * ph), .45 + ph * 1.5, Math.cos(a) * (.45 + .2 * ph) - .1); m.scale.setScalar(.016 * (1 - ph * .85)); });
  if (R.tails) R.tails.forEach((g, i) => { g.rotation.y = Math.sin(t * 2 + i) * .3; });
  if (R.leaves) R.leaves.forEach((l, i) => { l.rotation.x = Math.sin(t * 2 + i) * .15; });
  // idle habits when standing about: sniffing the ground, a full-body shake, a big yawn, perking up
  // at a sound, a play-bow stretch, a quick scratch with a back foot, or a little loop in the air
  R.actT = (R.actT ?? (5 + Math.random() * 8)) - dt;
  if (!R.act && R.actT < 0) { R.actT = 8 + Math.random() * 9;
    if (state === 'idle' && !R.mood && !(R.napK > .05) && !(R.pantK > .05)) { const o = ['sniff', 'yawn', 'perk', 'sneeze']; if (R.nightCall) o.push('call'); if (R.nearWater && !R.fly) o.push('drink', 'drink', 'drink'); if (R.wings.length && !R.fly) o.push('preen', 'wingstretch'); if (R.tongueG) o.push('lick', 'lick');
      if (R.fly) o.push('loop', 'loop'); else { o.push('shake'); if (R.legs.length >= 4) { o.push('bow', 'scratch'); if ((SPECIES[R.sp] || {}).shape !== 'turtle') o.push('pounce', 'roll'); if (R.tail && (SPECIES[R.sp] || {}).shape !== 'turtle') o.push('chase'); } else if (R.legs.length >= 2) o.push('bow'); }
      R.act = o[Math.floor(Math.random() * o.length)]; R.actP = 0; R.actLen = { call: 2.2, swat: 1.3, drink: 4, sniff: 2.4, yawn: 2.2, perk: 2.6, sneeze: 1.3, pounce: 2.4, roll: 3.4, chase: 2.6, preen: 2.8, wingstretch: 2.4, shake: 1.1, bow: 2.4, scratch: 1.8, loop: 1.6, lick: 1.5 }[R.act]; } }
  R.lapK = 0; let actK = 0; if (!R.fly) b.rotation.z = 0; if (R.slide) b.rotation.x = 0;
  if (R.act) { R.actP += dt / R.actLen;
    if (R.actP >= 1 || state !== 'idle' || R.mood) R.act = null;
    else { actK = Math.min(1, Math.sin(Math.PI * R.actP) * 1.8); const a = R.act, h = R.head;
      // a sneeze: the head tips up with the eyes squeezing and the mouth parting as it builds, then snaps
      // down with a jolt through the body and the ears flicking back, and a little shake of the head after
      if (a === 'sneeze') { const p = R.actP, up = THREE.MathUtils.smoothstep(p, .05, .55) * (p < .6 ? 1 : 0), sn = p >= .55 && p < .8 ? Math.sin((p - .55) / .25 * Math.PI) : 0, after = p >= .8 ? Math.sin((p - .8) / .2 * Math.PI) : 0;
        if (h) { h.rotation.x += -.38 * up + .6 * sn; h.rotation.z += Math.sin(t * 30) * .12 * after; } b.rotation.x += .14 * sn; b.position.y -= .035 * sn;
        R.ears.forEach(e => { e.rotation.x -= .4 * sn; }); R.sneezeM = 1.2 * up + .6 * sn; R.sneezeEye = Math.max(.5 * up, .95 * sn, .3 * after); }
      // a play pounce: it drops into a low crouch with the front down and eyes locked ahead, wiggles its rear
      // with the tail twitching, then springs forward in a little arc with the front paws out and lands back
      else if (a === 'pounce') { const p = R.actP, cr = THREE.MathUtils.smoothstep(p, 0, .25) * (p < .62 ? 1 : 0), wg = p > .3 && p < .62 ? Math.sin((p - .3) / .32 * Math.PI) : 0, lp = p >= .62 && p < .86 ? (p - .62) / .24 : 0, back = p >= .86 ? 1 - (p - .86) / .14 : 0;
        if (b.userData.pz0 === undefined) b.userData.pz0 = b.position.z;
        b.rotation.x += .22 * cr - .18 * Math.sin(lp * Math.PI); b.position.y += -.07 * cr + Math.sin(lp * Math.PI) * .2; b.rotation.z += Math.sin(t * 26) * .09 * wg;
        b.position.z = b.userData.pz0 + .4 * (lp > 0 ? lp : back);
        if (R.legs.length >= 4) R.legs.forEach((l, i) => { l.rotation.x += ((i < 2 ? -.35 * cr - .8 * Math.sin(lp * Math.PI) : .3 * cr + .6 * Math.sin(lp * Math.PI)) - l.rotation.x) * Math.max(cr, Math.sin(lp * Math.PI)); });
        if (h) h.rotation.x -= .18 * cr; if (R.tail) R.tail.rotation.y += Math.sin(t * 18) * .3 * wg; R.ears.forEach(e => { e.rotation.x -= .15 * cr; }); }
      // a happy roll: it lies down, rolls right over onto its back with its paws in the air, wriggles side to
      // side with the legs paddling and the head tipped back, then rolls back over and gets up
      else if (a === 'roll') { const p = R.actP, sd = R.rollSide ?? (R.rollSide = Math.random() < .5 ? -1 : 1);
        const dn = THREE.MathUtils.smoothstep(p, 0, .15) * (1 - THREE.MathUtils.smoothstep(p, .88, 1)), ov = THREE.MathUtils.smoothstep(p, .15, .38) * (1 - THREE.MathUtils.smoothstep(p, .72, .9)), wr = p > .38 && p < .72 ? Math.sin((p - .38) / .34 * Math.PI) : 0;
        b.rotation.z = sd * (2.75 * ov + Math.sin(t * 9) * .22 * wr); b.rotation.x *= 1 - dn; b.position.y -= .15 * dn - .02 * ov;
        R.legs.forEach((l, i) => { const fold = i < 2 ? -1.1 : 1.0; l.rotation.x += (fold * dn * (1 - ov * .6) + Math.sin(t * 11 + i * 1.7) * .5 * wr - l.rotation.x) * Math.max(dn, ov); });
        if (h) { h.rotation.x -= .35 * ov; h.rotation.z += Math.sin(t * 9 + 1) * .2 * wr; } if (R.tail) R.tail.rotation.y += Math.sin(t * 12) * .5 * wr; }
      // feathered Wildkin groom: preening turns the head right round to one wing, which lifts a little, and the
      // beak nibbles through the feathers; a wing stretch fans one wing out and back with the leg on that side
      // stretching back behind and the body leaning the other way
      else if (a === 'preen' || a === 'wingstretch') { const sd = R.rollSide ?? (R.rollSide = Math.random() < .5 ? -1 : 1), wi = sd > 0 ? 1 : 0, w = R.wings[wi], ws = wi ? 1 : -1;
        if (a === 'preen') { if (h) { h.rotation.y += (sd * 2.0 - h.rotation.y) * actK; h.rotation.x += (.35 + Math.sin(t * 22) * .08) * actK; h.rotation.z += sd * .2 * actK; } if (w) w.rotation.z += ws * (.3 + Math.sin(t * 7) * .05) * actK; }
        else { if (w) { w.rotation.z += ws * 1.15 * actK; w.rotation.y = (w.userData.y0 ?? (w.userData.y0 = w.rotation.y)) - ws * .45 * actK; } const lg = R.legs[wi]; if (lg) lg.rotation.x += .65 * actK; b.rotation.z -= ws * .08 * actK; if (h) h.rotation.x -= .1 * actK; if (R.tail) R.tail.rotation.y += ws * .3 * actK; } }
      // drinking at the water's edge: the head goes right down to the water with the front dipping and the
      // ears relaxed, and it laps with quick bobs of the head (the tongue flicking out on those that have one)
      else if (a === 'drink') { if (h) h.rotation.x += (.8 + Math.sin(t * 9) * .06) * actK; b.rotation.x += .16 * actK; b.position.y -= .03 * actK;
        if (R.legs.length >= 4) { R.legs[0].rotation.x -= .15 * actK; R.legs[1].rotation.x -= .15 * actK; } R.ears.forEach(e => { e.rotation.x -= .12 * actK; }); R.lapK = actK; }
      // batting at a firefly or butterfly: four-legged ones rear up onto the hind legs and bat with the front
      // paws, the rest snap the head up at it with a hop and a flap of the wings
      else if (a === 'swat') { const p = R.actP, up = Math.sin(Math.min(1, p) * Math.PI);
        if (R.legs.length >= 4) { b.rotation.x -= .55 * up; b.position.y += .1 * up; R.legs.forEach((l, i) => { if (i < 2) l.rotation.x = -.9 * up + Math.sin(t * 16 + i * 2) * .5 * up + l.rotation.x * (1 - up); else l.rotation.x += .35 * up; }); }
        else { b.position.y += Math.abs(Math.sin(p * Math.PI * 2)) * .12 * up; R.wings.forEach((w, i) => { w.rotation.z += (i ? 1 : -1) * Math.sin(t * 20) * .5 * up; }); }
        if (h) h.rotation.x -= .25 * up; if (R.mouth) R.sneezeM = .8 * up; R.ears.forEach(e => { e.rotation.x -= .2 * up; }); }
      // a call into the night: the head lifts high with the mouth wide open, ears back and the chest swelling,
      // holding the call a moment before settling
      else if (a === 'call') { const p = R.actP, ck = Math.min(1, Math.sin(p * Math.PI) * 1.8);
        if (h) h.rotation.x -= .65 * ck; if (!R.fly) b.rotation.x -= .12 * ck; R.ears.forEach(e => { e.rotation.x -= .3 * ck; }); R.sneezeM = 1.6 * ck * (p > .15 && p < .8 ? 1 : .3);
        if (R.tail) R.tail.rotation.x -= .25 * ck; b.scale.y *= 1 + .03 * ck; }
      else if (a === 'sniff') { if (h) { h.rotation.x += .5 * actK; h.rotation.y += Math.sin(t * 6) * .12 * actK; } if (!R.fly) b.rotation.x += .1 * actK; if (R.nose) R.nose.scale.y *= 1 - Math.max(0, Math.sin(t * 40)) * .12 * actK; }
      else if (a === 'yawn') { if (h) h.rotation.x -= .38 * actK; if (R.mouth) { R.mouth.scale.y = 1 + 3 * actK; R.mouth.scale.x = 1 - .2 * actK; } }
      else if (a === 'perk') { if (h) { h.rotation.y = (R.perkY ?? (R.perkY = (Math.random() < .5 ? -1 : 1) * .7)) * actK + h.rotation.y * (1 - actK); h.rotation.x -= .12 * actK; } R.ears.forEach(e => { e.rotation.x = -.2 * actK; }); if (R.tail) R.tail.rotation.y *= 1 - actK; }
      else if (a === 'shake') { const sh = Math.sin(t * 34) * actK; b.rotation.z = sh * .16; if (h) h.rotation.z += sh * .25; R.ears.forEach((e, i) => { e.rotation.z = (e.userData.z0 ?? (e.userData.z0 = e.rotation.z)) + sh * .35 * (i ? 1 : -1); }); if (R.tail) R.tail.rotation.y += sh * .5; }
      else if (a === 'bow') { b.rotation.x += .2 * actK; b.position.y -= .04 * actK; if (R.legs.length >= 4) { R.legs[0].rotation.x = -.5 * actK; R.legs[1].rotation.x = -.5 * actK; } if (R.tail) R.tail.rotation.x -= .4 * actK; if (h) h.rotation.x -= .15 * actK; }
      else if (a === 'scratch') { const leg = R.legs[R.legs.length - 1]; leg.rotation.x = -.9 * actK + Math.sin(t * 28) * .35 * actK; if (h) { h.rotation.z += .35 * actK; h.rotation.y += .3 * actK; } b.rotation.z += .08 * actK; }
      // chasing its own tail: it twists round after the tail, spinning on the spot twice in quick little steps
      // with the head turned in, the tail swinging just out of reach, then stops and gives a startled sit-back
      else if (a === 'chase') { const p = R.actP, sd = R.rollSide ?? (R.rollSide = Math.random() < .5 ? -1 : 1), spin = THREE.MathUtils.smoothstep(p, .05, .85);
        b.rotation.y = sd * spin * Math.PI * 4; const sp = p > .05 && p < .85 ? 1 : 0;
        if (h) { h.rotation.y += sd * .7 * sp; h.rotation.x += .15 * sp; } if (R.tail) R.tail.rotation.y += -sd * (.6 + Math.sin(t * 16) * .2) * sp;
        b.rotation.z += sd * .12 * sp; b.position.y += Math.abs(Math.sin(t * 18)) * .03 * sp;
        R.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 20 + i * Math.PI * .5) * .45 * sp + l.rotation.x * (1 - sp); });
        if (p >= .85) { const sb = Math.sin((p - .85) / .15 * Math.PI); b.rotation.x -= .15 * sb; if (h) h.rotation.x -= .2 * sb; } }
      else if (a === 'loop') { b.rotation.y = R.actP * Math.PI * 2; b.position.y += Math.sin(R.actP * Math.PI) * .25; }
    }
    if (!R.act) { R.perkY = null; R.rollSide = null; R.wings.forEach(w => { if (w.userData.y0 !== undefined) w.rotation.y = w.userData.y0; }); if (b.userData.pz0 !== undefined) { b.position.z = b.userData.pz0; b.userData.pz0 = undefined; } b.rotation.y = 0; R.ears.forEach(e => { if (e.userData.z0 !== undefined) e.rotation.z = e.userData.z0; }); }
  }
  // gait: paws lift clear of the ground on the forward swing, the body rolls a little with each step
  // and the head bobs; hoppers tuck their front paws, kick out with the back feet and lay their ears back in the air
  if (moving && !R.fly) {
    if (R.legs.length && R.legs[0].userData.y0 === undefined) R.legs.forEach(l => { l.userData.y0 = l.position.y; });
    if (R.head && R.head.userData.y0 === undefined) R.head.userData.y0 = R.head.position.y;
    if (R.hop) { const c = Math.cos(t * 7), air = Math.abs(Math.sin(t * 7));
      R.legs.forEach((l, i) => { const hind = R.legs.length >= 4 ? i >= 2 : true; l.rotation.x = hind ? .75 * Math.max(0, c) - .2 * Math.max(0, -c) : -.55 * Math.max(0, -c) + .15 * Math.max(0, c); });
      R.ears.forEach(e => { e.rotation.x = -.45 * air; });
    } else if (!R.slide) {
      R.legs.forEach((l, i) => { const ph = t * k + (i % 2 === (i < 2 ? 0 : 1) ? 0 : Math.PI); l.position.y = l.userData.y0 + Math.max(0, Math.cos(ph)) * .045; });
      b.rotation.z = Math.sin(t * k * .5) * .035;
      if (R.head) R.head.position.y = R.head.userData.y0 + Math.sin(t * k) * .012;
    }
  } else if (R.legs.length && R.legs[0].userData.y0 !== undefined) {
    R.legs.forEach(l => { l.position.y += (l.userData.y0 - l.position.y) * Math.min(1, dt * 10); });
    if (R.head && R.head.userData.y0 !== undefined) R.head.position.y += (R.head.userData.y0 - R.head.position.y) * Math.min(1, dt * 10);
  }
  // blink
  R.blinkT -= dt;
  let open = 1;
  if (R.blinkT < 0) { open = Math.max(.08, Math.abs(R.blinkT + .08) / .08); if (R.blinkT < -.16) R.blinkT = 2 + Math.random() * 4; }
  // battle expressions: fierce, hurt, happy
  if (R.moodT > 0) { R.moodT -= dt; if (R.moodT <= 0) R.mood = null; }
  const md = R.mood, mk = Math.min(1, (R.moodT || 0) * 4);
  let ey = open, ex = 1;
  // the crest shows how it feels: raised high when alert, fierce or happy, laid flat back when hurt or asleep,
  // otherwise half up and bobbing a little with each step and stirring in the breeze
  if (R.crest) { const alert = R.act === 'perk' || R.act === 'call' ? 1 : 0, want = md === 'hurt' ? -.45 : md === 'fierce' ? .4 : state === 'happy' ? .35 : alert ? .45 : (R.napK || 0) > .3 ? -.35 : 0;
    R.crestA = (R.crestA || 0) + (want - (R.crestA || 0)) * Math.min(1, dt * (want > (R.crestA || 0) ? 7 : 3));
    R.crest.rotation.x = R.crestA + Math.sin(t * 2.3) * .04 + (state === 'walk' ? Math.abs(Math.sin(t * 9)) * .08 : 0); R.crest.rotation.z = Math.sin(t * 1.7 + 1) * .05; }
  if (md === 'hurt') { ey = .12; ex = 1.15; } else if (md === 'fierce') ey = Math.min(open, .6); else if (state === 'happy') ey = Math.min(open, .3);
  else if (R.act === 'yawn') ey = Math.min(open, 1 - .85 * actK); else if (R.act === 'perk') ey = Math.min(open * 1.15, 1 + .15 * actK);
  R.eyes.forEach(e => { e.scale.y = ey; e.scale.x = ex; });
  if (R.sneezeEye > .01) R.eyes.forEach(e => { e.scale.y *= 1 - R.sneezeEye; }); R.sneezeEye = 0;
  // body language: fierce pins the ears back, drops into a forward crouch with the tail raised and lashing;
  // hurt flattens and droops the ears, tucks the tail and flinches back with a shiver; happy pricks the ears up and wags fast
  const bt = { f: md === 'fierce' ? 1 : 0, h: md === 'hurt' ? 1 : 0, j: state === 'happy' ? 1 : 0 };
  R.bl = R.bl || { f: 0, h: 0, j: 0 }; const ease = Math.min(1, dt * 7);
  for (const k of ['f', 'h', 'j']) R.bl[k] += (bt[k] - R.bl[k]) * ease;
  const { f: fk, h: hk, j: jk } = R.bl;
  if (fk + hk + jk > .01) {
    R.ears.forEach((e, i) => { const s = (e.position.x || (i ? 1 : -1)) > 0 ? 1 : -1; e.rotation.x += -.55 * fk - .35 * hk + .12 * jk; e.rotation.z = (e.userData.z0 ?? (e.userData.z0 = e.rotation.z)) - s * (.35 * hk - .1 * fk); });
    if (R.tail) { R.tail.rotation.x += -.35 * fk + .55 * hk - .2 * jk; R.tail.rotation.y = R.tail.rotation.y * (1 - fk * .6 - hk * .8) + Math.sin(t * 13) * .18 * fk + Math.sin(t * 16) * .5 * jk; }
    if (!R.fly) { b.rotation.x += .1 * fk - .08 * hk; b.position.y -= .035 * fk + .02 * hk; b.position.z = (b.userData.z0 ?? (b.userData.z0 = b.position.z)) - .05 * hk + .03 * fk; }
    b.rotation.z += Math.sin(t * 47) * .025 * hk;
    const hd = R.head; if (hd) { hd.rotation.x += .1 * fk - .06 * hk; hd.rotation.z += .08 * jk * Math.sin(t * 3); }
  } else if (b.userData.z0 !== undefined) b.position.z = b.userData.z0;
  // eyes dart between points and lead the head when it turns; locked forward and wide in a battle mood
  if (R.eyes.length) {
    if (R.eyes[0].userData.y0 === undefined) R.eyes.forEach(e => { e.userData.y0 = e.rotation.y; e.userData.x0 = e.rotation.x; });
    R.sacT = (R.sacT ?? Math.random()) - dt;
    if (R.sacT < 0) { R.sacT = .4 + Math.random() * 1.8; R.gx = (Math.random() - .5) * .36; R.gy = (Math.random() - .5) * .16; }
    const lockOn = !!md || R.act === 'perk';
    const tx = lockOn ? 0 : (R.gx || 0) + Math.max(-.15, Math.min(.15, ((R.lookTo || 0) - (R.lookY || 0)) * .8)), ty = lockOn ? 0 : (R.gy || 0) + (R.act === 'sniff' ? .12 : 0);
    R.eyeX = (R.eyeX || 0) + (tx - (R.eyeX || 0)) * Math.min(1, dt * 20); R.eyeY = (R.eyeY || 0) + (ty - (R.eyeY || 0)) * Math.min(1, dt * 20);
    const gx = Math.max(-.24, Math.min(.24, R.eyeX)), gy = Math.max(-.12, Math.min(.14, R.eyeY));
    R.eyes.forEach(e => { e.rotation.y = e.userData.y0 + gx; e.rotation.x = e.userData.x0 + gy; });
    // pupils narrow in a fierce look, widen when hurt or happy, and breathe a little otherwise
    const pf = md === 'fierce' ? .72 : md === 'hurt' ? 1.25 : state === 'happy' ? 1.15 : 1 + Math.sin(t * .5 + (R.sacT || 0) * 0) * .05;
    R.pupilK = (R.pupilK || 1) + (pf - (R.pupilK || 1)) * Math.min(1, dt * 6);
    // and they follow the light: in bright daylight slit pupils close to thin vertical slits, bar pupils to a thin
    // horizontal line and round ones shrink a little; after dark they open wide, slits swelling almost to ovals
    { const nk = Math.max(0, Math.min(1, (_night - .2) / .6)); R.litK = (R.litK ?? nk) + (nk - (R.litK ?? nk)) * Math.min(1, dt * 1.2);
      const lk = R.litK, sh = R.pupilShape || 'round', lx = sh === 'slit' ? .6 + 1.5 * lk : sh === 'bar' ? .95 + .1 * lk : .82 + .36 * lk, ly = sh === 'slit' ? .92 + .1 * lk : sh === 'bar' ? .62 + 1.0 * lk : lx;
      R.eyes.forEach(e => { const pu = e.children[2]; if (!pu) return; if (!pu.userData.s0) pu.userData.s0 = pu.scale.clone(); pu.scale.set(pu.userData.s0.x * R.pupilK * lx, pu.userData.s0.y * R.pupilK * ly, pu.userData.s0.z); }); }
  }
  if (R.brows) R.brows.forEach(bw => { const on = md === 'fierce' || md === 'hurt'; bw.visible = on; if (on) { bw.rotation.z = bw.userData.side * (md === 'fierce' ? -.5 : .45); bw.scale.setScalar(.6 + .4 * mk); } });
  if (R.head && md === 'hurt') R.head.rotation.x -= .3 * mk;
  if (R.mouth && !(R.act === 'yawn' && !md)) { R.mouth.scale.y = md === 'hurt' ? 2.6 : md === 'fierce' ? .55 : state === 'happy' ? 2.2 : 1 + Math.max(0, Math.sin(t * 1.3)) * .25; R.mouth.scale.x = md === 'hurt' ? .75 : md === 'fierce' ? 1.2 : 1; }
  if (R.sneezeM > .01 && R.mouth) R.mouth.scale.y *= 1 + R.sneezeM; R.sneezeM = 0;
  // naps: a Wildkin left resting for a while lies down (four-legged ones in a sphinx pose, two-legged ones sit,
  // flyers land), tucks its tail, lowers its head and ears, closes its eyes and breathes slow; little z's drift up
  if (R.canNap) {
    R.idleT = state === 'idle' && !R.mood ? (R.idleT || 0) + dt : 0;
    const want = R.idleT > (R.napAfter || 25) ? 1 : 0; R.napK = (R.napK || 0) + (want - (R.napK || 0)) * Math.min(1, dt * (want ? .8 : 5));
    const nk = R.napK;
    // sitting: a four-legged Wildkin left standing for a few seconds sits back on its haunches, chest up and
    // front legs straight, back legs folded under and the tail curled round, until it moves or lies down to nap
    const n4s = R.legs.length >= 4 && !R.fly && !R.slide && (SPECIES[R.sp] || {}).shape !== 'turtle';
    const sw = n4s && R.idleT > 6 && (!R.act || R.act === 'sniff' || R.act === 'yawn' || R.act === 'perk' || R.act === 'sneeze') ? 1 : 0;
    R.sitK = (R.sitK || 0) + (sw - (R.sitK || 0)) * Math.min(1, dt * (sw ? 2.2 : 6));
    const sk = (R.sitK || 0) * (1 - nk);
    if (sk > .005) { b.rotation.x -= .42 * sk; b.position.y -= .07 * sk;
      R.legs.forEach((l, i) => { const tg = i < 2 ? .42 : -1.05; l.rotation.x += (tg - l.rotation.x) * sk; });
      if (R.head) R.head.rotation.x += .3 * sk; if (R.tail) { R.tail.rotation.y += .75 * sk; R.tail.rotation.x += .3 * sk; } }
    if (nk > .002) {
      const n4 = R.legs.length >= 4;
      if (R.fly) b.position.y = b.position.y * (1 - nk) + .02 * nk; else if (!R.slide) b.position.y -= (n4 ? .14 : .1) * nk;
      b.rotation.x *= 1 - nk; b.rotation.z *= 1 - nk;
      if (!R.slide) R.legs.forEach((l, i) => { const want2 = n4 ? (i < 2 ? -1.25 : 1.15) : -1.15; l.rotation.x = l.rotation.x * (1 - nk) + want2 * nk; });
      R.wings.forEach((w, i) => { w.rotation.z *= 1 - nk * .9; });
      if (R.head) { R.head.rotation.x += .38 * nk; R.head.rotation.y *= 1 - nk * .8; R.head.rotation.z = R.head.rotation.z * (1 - nk) + .18 * nk; }
      R.ears.forEach(e => { e.rotation.x -= .35 * nk; });
      if (R.tail) { R.tail.rotation.y = R.tail.rotation.y * (1 - nk) + .95 * nk + Math.sin(t * .6) * .05 * nk; R.tail.rotation.x += .25 * nk; }
      b.scale.y = 1 + Math.sin(t * 1.3) * .035 * nk;
      R.eyes.forEach(e => { e.scale.y *= 1 - .94 * nk; });
      if (R.mouth) R.mouth.scale.y *= 1 - .3 * nk;
      if (R.flame) R.flame.scale.multiplyScalar(1 - .35 * nk);
    } else if (b.scale.y !== 1 && R.napK !== undefined) b.scale.y = 1;
    // drifting z's
    if (nk > .6 && typeof document !== 'undefined') {
      if (!R.zzz) { R.zzz = [0, 1, 2].map(i => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzzTex(), transparent: true, depthWrite: false, opacity: 0 })); sp.renderOrder = 5; R.root.add(sp); return sp; }); }
      const hp = new THREE.Vector3(); if (R.head) { R.head.getWorldPosition(hp); R.root.worldToLocal(hp); } else hp.set(0, R.height * .7, .2);
      R.zzz.forEach((z, i) => { const ph = ((t * .35 + i / 3) % 1); z.visible = true; z.position.set(hp.x + .12 + ph * .25 + Math.sin(ph * 6 + i) * .05, hp.y + .25 + ph * .7, hp.z); z.scale.setScalar((.12 + ph * .16) / (R.root.scale.x || 1)); z.material.opacity = Math.sin(Math.PI * ph) * Math.min(1, (nk - .6) * 4) * .9; });
    } else if (R.zzz) R.zzz.forEach(z => { z.visible = false; });
  }
  // out of breath after a run: mouth open, tongue out and bobbing, chest pumping; on the snowy slope their breath shows
  {
    R.exert = Math.max(0, Math.min(1, (R.exert || 0) + (state === 'walk' && speed > .55 ? dt * .2 : -dt * .09)));
    const pk = (R.exert > .2 && state !== 'walk' && !R.mood && !(R.napK > .3)) ? Math.min(1, (R.exert - .2) * 2.5) : 0;
    R.pantK = (R.pantK || 0) + (pk - (R.pantK || 0)) * Math.min(1, dt * 6);
    const pkk = R.pantK, beat = Math.sin(t * 12);
    if (R.tongueG) { const lap = (R.lapK || 0) > .2 ? Math.max(0, Math.sin(t * 9)) : 0, on = pkk > .03 || lap > .05; R.tongueG.visible = on; if (on) { const z = Math.max(pkk, lap * .9); R.tongueG.scale.set(1, 1, z); R.tongueG.rotation.x = .25 + z * .45 + beat * .08 * pkk + .2 * lap; } }
    // licking its lips and nose: the tongue slips out, curls up over the nose and sweeps across in two quick
    // licks, the mouth parting a little and the head tipping up into it, then it tucks away again
    if (R.tongueG && R.act === 'lick' && !(pkk > .03)) { const p = R.actP || 0, lk = Math.max(0, Math.sin(Math.min(1, p / .42) * Math.PI)) + Math.max(0, Math.sin(Math.max(0, Math.min(1, (p - .5) / .42)) * Math.PI));
      if (lk > .02) { R.tongueG.visible = true; R.tongueG.scale.set(1, 1, .35 + .75 * lk); R.tongueG.rotation.set(.15 - 1.05 * lk, Math.sin(p * Math.PI * 4) * .55 * lk, 0); if (R.mouth) R.mouth.scale.y *= 1 + .7 * lk; if (R.head) R.head.rotation.x -= .08 * lk; }
      else R.tongueG.visible = false; }
    else if (R.tongueG && !(pkk > .03) && !((R.lapK || 0) > .2)) R.tongueG.rotation.y = 0;
    if (pkk > .03) { if (R.mouth && R.act !== 'yawn') R.mouth.scale.y *= 1 + 1.4 * pkk * (.8 + .2 * beat); b.scale.y = (R.napK > .002 ? b.scale.y : 1) * (1 + beat * .022 * pkk); if (R.head) R.head.rotation.x += beat * .025 * pkk; R._panting = true; }
    else if (R._panting) { R._panting = false; if (!(R.napK > .002)) b.scale.y = 1; }
    // cold breath clouds on Rimecrest
    const wp = R.root.position, cold = R.head && !R.fly ? Math.max(0, Math.min(1, (80 - Math.hypot(wp.x - 100, wp.z + 150)) / 30)) : 0;
    if (cold > .05 && typeof document !== 'undefined') {
      if (!R.puff) { R.puff = new THREE.Mesh(SPH_LO, new THREE.MeshStandardMaterial({ color: '#f2f7fb', roughness: 1, transparent: true, opacity: 0, depthWrite: false, emissive: '#dfeaf2', emissiveIntensity: .25 })); R.puff.castShadow = false; R.head.add(R.puff); }
      const per = pkk > .3 ? .9 : 2.2, ph = ((t + (R.sp ? R.sp.length * .37 : 0)) % per) / per, on = ph < .45 && !(R.napK > .6); R.puff.visible = on;
      if (on) { const k = ph / .45, m = R.mouthAt || new THREE.Vector3(0, -.1, .3); R.puff.position.set(m.x, m.y - .01 + k * .03, m.z + .03 + k * .22); R.puff.scale.setScalar(.03 + k * .09); R.puff.material.opacity = cold * .38 * Math.sin(Math.PI * k); }
    } else if (R.puff) R.puff.visible = false;
  }
  // type aura
  if (R.aura) {
    const A = R.aura, sl = R.napK > .5 ? .35 : 1;
    if (A.kind === 'ember' && R.flame) { R.flame.getWorldPosition(_aV); R.root.worldToLocal(_aV); } else _aV.set(0, A.top, 0);
    A.parts.forEach((m, i) => { const o = m.userData.off, sd = Math.abs(m.userData.seed);
      if (A.kind === 'ember') { const ph = (t * .7 + o) % 1; m.position.set(_aV.x + Math.sin(ph * 7 + i) * .06, _aV.y + .05 + ph * .55, _aV.z + Math.cos(ph * 5 + i * 2) * .05); m.scale.setScalar(.014 * (1 - ph) * sl); }
      else if (A.kind === 'leaf') { const ph = (t * .12 + o) % 1, a = i * 2.1 + ph * 5; m.position.set(Math.cos(a) * A.rad * (.6 + ph * .5), A.top - ph * (A.top - .02) + .05, Math.sin(a) * A.rad * (.6 + ph * .5)); m.scale.set(.034, .005, .02).multiplyScalar(Math.min(1, Math.sin(Math.PI * ph) * 3) * sl); m.rotation.set(ph * 9 + i, ph * 4, Math.sin(ph * 11) * .8); }
      else if (A.kind === 'drip') { const ph = (t * .45 + o) % 1, a = i * 1.7 + sd * 6; m.position.set(Math.cos(a) * A.rad * .55, A.bot + (A.top - A.bot) * .35 - ph * ph * ((A.top - A.bot) * .35 + A.bot), Math.sin(a) * A.rad * .55); m.scale.set(.011, .016, .011).multiplyScalar((ph < .9 ? 1 : (1 - ph) * 10) * sl); }
      else if (A.kind === 'frost') { const a = t * .5 + i * .785, h = A.bot + (A.top - A.bot) * (.3 + (i % 4) * .2); m.position.set(Math.cos(a) * (A.rad + .18), h + Math.sin(t * 1.3 + i) * .05, Math.sin(a) * (A.rad + .18)); m.scale.setScalar(.013 * Math.pow(Math.max(0, Math.sin(t * 3.1 + i * 1.9)), 3) * sl); }
      else if (A.kind === 'fluff') { const ph = (t * .1 + o) % 1, a = i * 2.5 + sd * 3; const r = A.rad * (.5 + ph * 1.6); m.position.set(Math.cos(a + ph * 1.5) * r, A.top * .8 + ph * .9 + Math.sin(t * 1.7 + i) * .05, Math.sin(a + ph * 1.5) * r); m.scale.setScalar(.022 * Math.min(1, Math.sin(Math.PI * ph) * 2.5) * sl); m.rotation.y = t + i; }
      else if (A.kind === 'grit') { const mv = R.gritK = (R.gritK || 0) + ((state === 'walk' ? 1 : .25) - (R.gritK || 0)) * Math.min(1, dt * 2); const ph = (t * (.35 + .5 * mv) + o) % 1, a = i * 1.9 + sd * 5; const fall = Math.min(1, ph * 1.6);
        m.position.set(Math.cos(a) * A.rad * .7, Math.max(.015, A.bot + (A.top - A.bot) * .3 * (1 - fall * fall) - fall * A.bot), Math.sin(a) * A.rad * .7); m.scale.set(.016, .011, .014).multiplyScalar((ph < .85 ? 1 : (1 - ph) / .15) * (.5 + .5 * mv) * sl); m.rotation.set(sd * 6 + ph * 3, i, 0); }
      else if (A.kind === 'gust') { const ph = (t * .5 + o) % 1, a = t * 3.2 + i * 1.26; const r = A.rad + .2 + Math.sin(i) * .08; m.position.set(Math.cos(a) * r, A.bot + (A.top - A.bot) * (.2 + ph * .8), Math.sin(a) * r); m.rotation.set(0, -a, 0); m.scale.set(.006, .006, .07).multiplyScalar(Math.sin(Math.PI * ph) * sl); }
    });
  }
  // a full gallop when racing to catch up: the stride lengthens into bounds with the body rocking front to back,
  // ears pinned back in the wind and the tail streaming out straight behind
  { const gw = state === 'walk' && speed > .8 && !R.fly && !R.slide && !R.hop && !(R.boundK > .3) ? THREE.MathUtils.smoothstep(speed, .8, 1) : 0;
    R.gallopK = (R.gallopK || 0) + (gw - (R.gallopK || 0)) * Math.min(1, dt * 4); const gk = R.gallopK;
    if (gk > .01) { R.gPh = (R.gPh || 0) + dt * 13; const s2 = Math.sin(R.gPh); b.position.y += Math.max(0, s2) * .1 * gk; b.rotation.x += Math.cos(R.gPh) * .12 * gk;
      if (R.legs.length >= 4) R.legs.forEach((l, i) => { l.rotation.x += ((i < 2 ? 1 : -1) * Math.sin(R.gPh + (i % 2) * .4) * .85 - l.rotation.x) * gk; });
      R.ears.forEach(e => { e.rotation.x -= .45 * gk; }); if (R.tail) { R.tail.rotation.x -= .35 * gk; R.tail.rotation.y *= 1 - .7 * gk; } if (R.head) R.head.rotation.x += .1 * gk; } }
  // nose to the ground: ambling along slowly, a four-legged Wildkin now and then drops its nose to follow a scent,
  // head sweeping side to side and ears forward, then lifts it again
  if (R.legs.length >= 4 && !R.fly && !R.slide && !R.mood) { const slow = state === 'walk' && speed < .55 ? 1 : 0;
    R.trackT = (R.trackT ?? 3 + Math.random() * 4) - dt * slow; if (R.trackT < 0 && slow) { R.trackT = 4 + Math.random() * 6; R.trackP = 0; }
    if (R.trackP !== undefined && R.trackP < 1) { R.trackP += dt / 2.2; const tk = Math.min(1, Math.sin(Math.min(1, R.trackP) * Math.PI) * 2) * slow;
      if (R.head && tk > .01) { R.head.rotation.x += .55 * tk; R.head.rotation.y += Math.sin(t * 5) * .25 * tk; } b.rotation.x += .06 * tk; if (R.tail) R.tail.rotation.x -= .15 * tk; } }
  // cold on the snowy slope: standing still on Rimecrest a Wildkin hunches with its fur puffed out, a fine shiver
  // running through it, ears back and tail tucked in; Frost and Ember types don't feel it
  { const ty = (SPECIES[R.sp] || {}).types || []; const want = !ty.includes('Frost') && !ty.includes('Ember') && state !== 'walk' && !R.mood ? (R.cold || 0) : 0;
    R.coldK = (R.coldK || 0) + (want - (R.coldK || 0)) * Math.min(1, dt * 2); const ck = R.coldK * (1 - (R.napK || 0) * .6);
    if (ck > .01) { b.rotation.z += Math.sin(t * 46) * .012 * ck; b.position.y -= .025 * ck; if (!R.slide) { b.scale.x *= 1 + .05 * ck; b.scale.z *= 1 + .05 * ck; }
      if (R.head) R.head.rotation.x += .12 * ck; R.ears.forEach(e => { e.rotation.x -= .25 * ck; }); if (R.tail) { R.tail.rotation.x += .4 * ck; R.tail.rotation.y += .3 * ck; } } }
  // banking into turns: walking or flying round a bend the body tilts in toward the turn, flyers much more,
  // with the wings dipping on the inside, and the head stays a little more upright
  { const yaw = R.root.rotation.y, py = R.prevYaw ?? yaw; let dy = yaw - py; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); R.prevYaw = yaw;
    const mv = state === 'walk' ? 1 : 0, lim = R.fly ? .45 : R.slide ? .08 : .2;
    const want = Math.max(-lim, Math.min(lim, -(dy / Math.max(dt, 1e-3)) * mv * (R.fly ? .2 : .08) * (.5 + speed)));
    R.bank = (R.bank || 0) + (want - (R.bank || 0)) * Math.min(1, dt * 5);
    if (Math.abs(R.bank) > .002) { b.rotation.z += R.bank; if (R.head) R.head.rotation.z -= R.bank * .4; if (R.fly) R.wings.forEach((w, i) => { w.rotation.z += (i ? 1 : -1) * R.bank * .6; }); } }
  // pulling up and setting off: stopping short from a run the Wildkin plants its front paws and dips forward
  // with the rear lifting, setting off it sinks back on its haunches to push, then settles level
  if (!R.fly && !R.slide) { const sp = state === 'walk' ? speed : 0, acc = (sp - (R.prevSp ?? sp)) / Math.max(dt, 1e-3); R.prevSp = sp;
    const want = Math.max(-.14, Math.min(.18, -acc * .1)); R.accV = (R.accV || 0) + ((want - (R.accLean || 0)) * 60 - (R.accV || 0) * 9) * Math.min(.05, dt);
    R.accLean = (R.accLean || 0) + R.accV * Math.min(.05, dt); if (Math.abs(R.accLean) > .002) { b.rotation.x += R.accLean; if (R.head) R.head.rotation.x -= R.accLean * .5; if (R.tail) R.tail.rotation.x -= R.accLean * .8; } }
  // eyeshine: after dark the pupils catch the light with a soft glow, green-gold for foxes and ferrets, amber for others
  if (Math.abs(_night - (R._shineN ?? -1)) > .02 || (R._shineN === undefined)) { R._shineN = _night; const k = Math.max(0, (_night - .35) / .65);
    if (!R._shineC) R._shineC = new THREE.Color(SHINE[(SPECIES[R.sp] || {}).shape] || '#ffd36a');
    R.eyes.forEach(e => { const pu = e.children[2]; if (!pu || !pu.material || !pu.material.emissive) return; pu.material.emissive.copy(R._shineC); pu.material.emissiveIntensity = 1.6 * k; }); }
  // snow caked in the fur: walking through the drifts on Rimecrest, little clumps of snow ball up on the feet and
  // lower legs and then along the belly, growing the longer it walks, until a shake or the warmth clears them
  { const sn = Math.max(0, Math.min(1, R.snow || 0));
    if (sn > .004 && !R._snowC && !R.fly && !R.slide) { R._snowC = []; const g = new THREE.SphereGeometry(1, 6, 5), m = new THREE.MeshStandardMaterial({ color: '#f3f7ff', roughness: .85, emissive: '#c9dcff', emissiveIntensity: .08 });
      const boxIn = (grp, deep) => { grp.updateMatrixWorld(true); const inv = grp.matrixWorld.clone().invert(), bb = new THREE.Box3();
        grp.traverse(o => { if (!o.isMesh || o.userData.isShadow || (!deep && o.parent !== grp)) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld))); }); return bb; };
      let k = 0; const add = (par, x, y, z, r) => { const c = new THREE.Mesh(g, m); c.castShadow = false; c.userData.snow = true; c.position.set(x, y, z);
        c.userData.r = r * (.8 + Math.sin(k * 7.3) * .2); c.userData.th = Math.min(.8, (k % 7) / 7 * .75 + (par === R.body ? .25 : 0)); c.userData.sq = .7 + (k % 3) * .12; c.scale.setScalar(0); par.add(c); R._snowC.push(c); k++; };
      for (const l of R.legs) { const bb = boxIn(l, true); if (bb.isEmpty()) continue; const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2, w = Math.max(.02, Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * .42), h = bb.max.y - bb.min.y;
        for (let i = 0; i < 3; i++) { const a = i * 2.1 + l.position.x * 5; add(l, cx + Math.sin(a) * w, bb.min.y + h * (.06 + i * .1), cz + Math.cos(a) * w, Math.max(.018, w * .55)); } }
      const bb = boxIn(R.body, false); if (!bb.isEmpty()) { const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2, hx = (bb.max.x - bb.min.x) / 2, hz = (bb.max.z - bb.min.z) / 2, hy = (bb.max.y - bb.min.y) / 2, cy = (bb.min.y + bb.max.y) / 2;
        for (let i = 0; i < 6; i++) { const u = ((i % 3) - 1) * .45, v = (Math.floor(i / 3) - .5) * .7; add(R.body, cx + u * hx, cy - hy * Math.sqrt(Math.max(.05, 1 - u * u - v * v)) + .01, cz + v * hz, Math.max(.02, Math.min(hx, hz) * .16)); } } }
    if (R._snowC) for (const c of R._snowC) { const s = THREE.MathUtils.smoothstep(sn, c.userData.th, c.userData.th + .2), r = c.userData.r * s; c.visible = s > .01; c.scale.set(r, r * c.userData.sq, r); } }
  // a soaked coat: after wading at the lake shore the fur, skin or scales turn darker and glossy, drying back slowly
  const wet = Math.max(0, Math.min(1, R.wet || 0));
  if (Math.abs(wet - (R._wetN ?? 0)) > .015 || (wet === 0 && R._wetN > 0)) { R._wetN = wet;
    if (!R._wetMats) { const skip = new Set(); R.eyes.forEach(e => e.traverse(o => skip.add(o))); const seen = new Set(); R._wetMats = [];
      R.root.traverse(o => { if (!o.isMesh || skip.has(o) || o.userData.isShadow || o.userData.snow) return; const m = o.material; if (!m || seen.has(m) || m.transparent || !m.color || m.roughness === undefined) return;
        if (m.emissive && m.emissiveIntensity > .5 && m.emissive.getHex()) return; seen.add(m); R._wetMats.push({ m, c: m.color.clone(), r: m.roughness }); }); }
    for (const w of R._wetMats) { w.m.color.copy(w.c).multiplyScalar(1 - .3 * wet); w.m.roughness = w.r * (1 - .55 * wet); } }
  // whiskers: swept forward and quivering while it sniffs, a quick flick now and then, laid back a little at a run,
  // and drooping when it naps
  if (R.whisk) { const sn = R.act === 'sniff' ? 1 : 0; R.whSn = (R.whSn || 0) + (sn - (R.whSn || 0)) * Math.min(1, dt * 6);
    R.whT = (R.whT ?? 1 + Math.random() * 4) - dt; if (R.whT < 0) { R.whF = 1; R.whT = 2 + Math.random() * 5; } R.whF = Math.max(0, (R.whF || 0) - dt * 5);
    const fl = Math.sin((1 - R.whF) * Math.PI) * (R.whF > 0 ? 1 : 0), nap = R.napK || 0, run = moving ? Math.min(1, speed) : 0;
    for (const w of R.whisk) { const fwd = .38 * R.whSn + Math.sin(t * 31 + w.sx) * .08 * R.whSn + .22 * fl - .14 * run;
      w.g.rotation.y = -w.sx * fwd * (1 - nap); w.g.rotation.z = -w.sx * (.28 * nap + Math.sin(t * 1.3 + w.sx) * .02); } }
  // nostrils: they flare and flutter in quick little pulls while it sniffs, open wide with each breath when it
  // pants after a run, and barely stir otherwise; the whole nose twitches up and side to side as it sniffs
  if (R.nostrils === undefined && R.head) { R.nostrils = []; R.noseGs = []; R.head.traverse(o => { if (o.userData.nostril) { o.userData.ns0 = o.scale.clone(); R.nostrils.push(o); } if (o.userData.noseG) { o.userData.np0 = o.position.clone(); R.noseGs.push(o); } }); }
  if (R.nostrils && R.nostrils.length) { const sn = R.whSn ?? (R.act === 'sniff' ? 1 : 0), pant = Math.max(R.pantK || 0, moving ? Math.min(1, speed) * .6 : 0), nap = R.napK || 0;
    const fl = sn * (.55 + .45 * Math.sin(t * 19)) + pant * (.35 + .35 * Math.sin(t * 7.5)) + (1 - sn) * (1 - pant) * (.06 + .06 * Math.sin(t * (1.4 - nap * .6)));
    for (const n of R.nostrils) { const s0 = n.userData.ns0; n.scale.set(s0.x * (1 + .4 * fl), s0.y * (1 + .3 * fl), s0.z); }
    for (const g of R.noseGs) { const p0 = g.userData.np0; g.position.set(p0.x + Math.sin(t * 23) * .004 * sn, p0.y + Math.max(0, Math.sin(t * 19)) * .006 * sn, p0.z); } }
  // turning: as it swings round, the body banks in toward the turn, the head leads with a look the way it's
  // going, and the tail trails behind the turn, then swings back past the middle and settles
  { const yaw = R.root.rotation.y; if (R._yaw0 === undefined) R._yaw0 = yaw; let dy = yaw - R._yaw0; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); R._yaw0 = yaw;
    const rate = dt > 0 ? Math.max(-6, Math.min(6, dy / dt)) : 0; R.turnV = (R.turnV || 0) + (rate - (R.turnV || 0)) * Math.min(1, dt * 8);
    const asleep = R.napK > .3, mv = moving ? Math.min(1, .5 + speed * .5) : .35, tv = asleep ? 0 : R.turnV * mv; R.turnK = tv;
    if (!R.fly) b.rotation.z += Math.max(-.16, Math.min(.16, -tv * .07));
    if (R.head) R.head.rotation.y += Math.max(-.35, Math.min(.35, tv * .14));
    if (R.tail) { const h = Math.min(dt, .05), want = -tv * .22; R.tailSwV = (R.tailSwV || 0) + ((want - (R.tailSw || 0)) * 40 - (R.tailSwV || 0) * 4) * h; R.tailSw = (R.tailSw || 0) + R.tailSwV * h;
      R.tail.rotation.y += Math.max(-.7, Math.min(.7, R.tailSw)); } }
  if (R.mothLegs) R.mothLegs.forEach(g => { const ph = t * 6.5 + g.userData.i * .9 + (g.userData.sx > 0 ? .4 : 0); g.rotation.x = Math.sin(ph) * .12 - .05 * g.userData.i; g.rotation.z = g.userData.sx * Math.sin(ph * .5) * .06; });
  // upper lids: however the eye was narrowed this frame (blink, nap, sneeze, squint), bring the lid down over
  // it by that much and keep only a little of the squash
  for (const e of R.eyes) { const ul = e.userData.ulid; if (!ul) continue; const sy = e.scale.y;
    const shut = Math.max(0, Math.min(1, (1 - sy) / .9)); ul.rotation.x = UL_OPEN + (UL_SHUT - UL_OPEN) * shut; if (sy < 1) e.scale.y = 1 - (1 - sy) * .35; }
}

export function setFlash(R, amount, color = '#ffffff') {
  R.root.traverse(o => {
    if (!o.isMesh || o.userData.isShadow || !o.material.emissive) return;
    const m = o.material;
    if (m.userData.baseE === undefined) { m.userData.baseE = m.emissive.clone(); m.userData.baseEI = m.emissiveIntensity; }
    if (amount <= 0) { m.emissive.copy(m.userData.baseE); m.emissiveIntensity = m.userData.baseEI; }
    else { m.emissive.set(color); m.emissiveIntensity = amount; }
  });
}
export function setOpacity(R, a) {
  R.root.traverse(o => {
    if (!o.isMesh || o.userData.isShadow) return;
    const m = o.material;
    if (m.isShaderMaterial) { o.visible = a > .5; return; }
    if (m.userData.baseO === undefined) { m.userData.baseO = m.opacity; m.userData.baseT = m.transparent; }
    m.transparent = a < 1 || m.userData.baseT; m.opacity = m.userData.baseO * a;
  });
}

// ---------- people ------------------------------------------------------------
export const LOOKS = {
  player: { skin: '#f1c7a5', eyes: '#5a3a22', hair: '#4a2d1c', shirt: '#2f8f6b', shirt2: '#f4efe4', pants: '#34445e', shoes: '#c94a3a', hat: '#e8eef2', hatBand: '#2f8f6b', bag: '#d9a441' },
  hazel:  { age: true, skin: '#e8b996', labDetails: true, eyes: '#5d7a48', hair: '#b6b0a8', shirt: '#f4f4ef', shirt2: '#6aa3c8', pants: '#5b4b3c', shoes: '#3a2a20', coat: true, glasses: true, bun: true },
  rival:  { skin: '#c98c64', eyes: '#3e5f8f', hair: '#1f1a2a', shirt: '#2a2a33', jacket: '#c2413c', shirt2: '#1f1a2a', pants: '#2a2a33', shoes: '#f2f2f2', spiky: true, bag: '#1f1a2a' },
  camper: { skin: '#f0c19c', freckles: true, eyes: '#6a5a2a', hair: '#c47a2c', shirt: '#e0a43a', shirt2: '#5b7a3a', pants: '#5b7a3a', shoes: '#6b4a2a', hat: '#5b7a3a', hatBand: '#e0a43a', bag: '#8b5a2b' },
  picnic: { sunhat: true, skin: '#d9a07a', eyes: '#4a6a3a', hair: '#7a3a2a', shirt: '#f28fb0', shirt2: '#ffffff', pants: '#f7e8c8', shoes: '#c94a6a', bun: true, skirt: true },
  hiker:  { skin: '#e2b08c', eyes: '#3a4a6a', hair: '#3a2a1a', shirt: '#8a5a3a', shirt2: '#d9c9a8', pants: '#5a5a48', shoes: '#4a3020', hat: '#a0522d', hatBand: '#3a2a1a', bag: '#5a7a3a', beard: true },
  grunt:  { skin: '#e9c3a6', eyes: '#5a4a6a', hair: '#20202a', shirt: '#2b2a3a', shirt2: '#c9b26a', pants: '#2b2a3a', shoes: '#15151c', hood: '#3b3956', mask: true, gloves: '#1c1b26' },
  warden: { age: true, skin: '#a8714f', eyes: '#4a6a7a', hair: '#e8e2d6', shirt: '#7a6a52', shirt2: '#c9a66b', pants: '#4b4237', shoes: '#2a221c', coat: '#6b5a44', beard: true, wardenGear: { cape: '#4a3a2c', trim: '#d9b25a', emblem: 'stone' } },
  mom:    { apron: true, skin: '#f1c7a5', eyes: '#5a3a22', hair: '#6a3a24', shirt: '#7fb3d5', shirt2: '#ffffff', pants: '#4a5a7a', shoes: '#6a4a3a', bun: true, skirt: true },
  trader: { vest: '#4a3a6a', skin: '#c9946a', eyes: '#3a2a1a', hair: '#2a1c14', shirt: '#d9653a', shirt2: '#f4d38a', pants: '#3a3a4a', shoes: '#2a221c', hat: '#f4d38a', hatBand: '#d9653a' },
  kid:    { skin: '#f0c9a8', freckles: true, eyes: '#4a7aa8', hair: '#e0b04a', shirt: '#5aa0e0', shirt2: '#ffffff', pants: '#e07a5a', shoes: '#ffffff', kid: true },
  maren:  { skin: '#d9a07a', eyes: '#2a7a8a', hair: '#1f3a4a', shirt: '#2a6a9a', shirt2: '#e8f4ff', pants: '#26384a', shoes: '#1f2a33', coat: '#3a7aa8', bun: true, wardenGear: { cape: '#1d4466', trim: '#eaf4fb', emblem: 'ripple' } },
  elder:  { age: true, skin: '#e8bfa0', eyes: '#6a7a8a', hair: '#f0f0f0', shirt: '#8a7aa8', shirt2: '#e8e0d0', pants: '#5a5a6a', shoes: '#3a2a20', coat: true, bun: true },
};


// fold the many small static parts of each body piece into one mesh per material (far fewer draw calls)
// stitching: a fine dashed thread line along a curve (alpha-tested dashes, so no transparency sorting)
const _stitchM = new Map(); let _dashT = null;
function stitchMat(col) { if (_stitchM.has(col)) return _stitchM.get(col);
  if (!_dashT) { const d = new Uint8Array(8 * 4); for (let k = 0; k < 8; k++) d.set(k < 5 ? [255, 255, 255, 255] : [0, 0, 0, 255], k * 4);
    _dashT = new THREE.DataTexture(d, 8, 1); _dashT.wrapS = _dashT.wrapT = THREE.RepeatWrapping; _dashT.magFilter = THREE.NearestFilter; _dashT.minFilter = THREE.NearestFilter; _dashT.needsUpdate = true; }
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .75, alphaMap: _dashT, alphaTest: .5 }); m.userData.noRimSwap = true; _stitchM.set(col, m); return m; }
function stitchLine(pts, col, parent, closed = false, r = .0016) {
  const c = new THREE.CatmullRomCurve3(pts, closed), g = new THREE.TubeGeometry(c, Math.max(8, Math.min(pts.length * 3, 48)), r, 3, closed), uv = g.attributes.uv, n = Math.max(2, Math.round(c.getLength() / .011));
  for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * n);
  const m = new THREE.Mesh(g, stitchMat(col)); m.castShadow = false; parent.add(m); return m; }
function mergeStatic(root, skip) {
  const groups = []; root.traverse(o => { if (!o.isMesh) groups.push(o); });
  for (const g of groups) {
    const byMat = new Map();
    for (const c of g.children) if (c.isMesh && !c.children.length && !skip.has(c) && !c.material.transparent && !c.userData.isShadow) { if (!byMat.has(c.material)) byMat.set(c.material, []); byMat.get(c.material).push(c); }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const geos = list.map(c => { c.updateMatrix(); const gg = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(); gg.applyMatrix4(c.matrix);
        for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
        if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2)); gg.clearGroups(); return gg; });
      const merged = mergeGeometries(geos); if (!merged) continue;
      const m = new THREE.Mesh(merged, mat); m.castShadow = true; list.forEach(c => g.remove(c)); g.add(m);
    }
  }
}
let SOLE_G = null;
const V3w = (x, y, z) => new THREE.Vector3(x, y, z);

// hair: fine strands that follow the head, darker at the roots, with a soft sheen band
const _hairCache = new Map();
// fine stray hairs over the crown and at the hairline: they catch the light and stir in the breeze, more when running
function flyaways(cap, L, P) {
  const geos = [], N = L.hat ? 12 : 20; let seed = 0; for (const ch of String(L.hair) + (L.skin || '')) seed = (seed * 31 + ch.charCodeAt(0)) % 9973;
  const rnd = () => { seed = (seed * 16807 + 11) % 2147483647; return (seed % 10000) / 10000; };
  for (let i = 0; i < N; i++) {
    const th = rnd() * Math.PI * 2, ph = L.hat ? 1.15 + rnd() * .45 : .12 + rnd() * 1.35;
    const n = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
    const root = n.clone().multiplyScalar(.211), len = .045 + rnd() * .07;
    const out = n.clone().multiplyScalar(.35 + rnd() * .5).add(new THREE.Vector3((rnd() - .5) * .8, -.35 - rnd() * .3, (rnd() - .5) * .8)).normalize();
    const side = new THREE.Vector3().crossVectors(out, n).normalize().multiplyScalar((rnd() - .5) * .9);
    const pts = [root, root.clone().addScaledVector(n, .006).addScaledVector(out, len * .3), root.clone().addScaledVector(out, len * .65).addScaledVector(side, len * .25), root.clone().addScaledVector(out, len).addScaledVector(side, len * .55).addScaledVector(n, -len * .15)];
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 5, .0016, 3, false);
    const cnt = g.attributes.position.count, tip = new Float32Array(cnt), sd = new Float32Array(cnt);
    for (let v = 0; v < cnt; v++) { tip[v] = Math.floor(v / 4) / 5; sd[v] = i * 1.37; }
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1)); geos.push(g);
  }
  const col = new THREE.Color(L.hair).lerp(new THREE.Color('#f3e2c0'), .2);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .55, metalness: 0 });
  m.userData.hair = true; m.userData.uT = { value: 0 }; m.userData.uA = { value: .004 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = m.userData.uT; sh.uniforms.uA = m.userData.uA;
    sh.vertexShader = 'attribute float aTip;\nattribute float aSeed;\nuniform float uT;\nuniform float uA;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float tk = aTip * aTip;
      transformed += vec3(sin(uT * 2.7 + aSeed * 6.0) * .5 + sin(uT * 5.3 + aSeed * 3.0) * .25, sin(uT * 3.1 + aSeed) * .3, cos(uT * 2.3 + aSeed * 5.0) * .4) * uA * tk;`);
  };
  m.customProgramCacheKey = () => 'fly1';
  const mesh = new THREE.Mesh(mergeGeometries(geos), m); mesh.castShadow = false; cap.add(mesh); return mesh;
}
// beards and moustaches: coarse, slightly wiry strands growing downward and curling a little, with relief
// that catches the light, a scatter of lighter wiry hairs, and a soft sheen; replaces the flat beard colour
const _beardCache = new Map();
function beardMat(color) {
  if (_beardCache.has(color)) return _beardCache.get(color);
  const m = new THREE.MeshStandardMaterial({ color, roughness: .78, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBP = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));`);
    sh.fragmentShader = `varying vec3 vBP;
      float bh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float bn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float ba = atan(vBP.x, vBP.z), curl = bn(vBP.xy * 38.0) * 1.6 + sin(vBP.y * 70.0 + ba * 9.0) * 0.35;
        vec2 sc = vec2(ba * 150.0 + curl, vBP.y * 22.0);
        float str = bn(sc) * 0.65 + bn(sc * vec2(2.3, 1.7) + 4.1) * 0.35;
        float bv = 1.0 - smoothstep(0.6, 1.6, length(fwidth(sc)));
        diffuseColor.rgb *= mix(1.0, 0.7 + 0.5 * str, bv);
        float wiry = step(0.955, bh(floor(sc * vec2(0.8, 0.5)))) * bv;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.55 + vec3(0.07, 0.065, 0.06), wiry * 0.6);
        float bhgt = str * 0.0016 + wiry * 0.0008;
        vec3 bsp = -vViewPosition, bdx = dFdx(bsp), bdy = dFdy(bsp), bb1 = cross(bdy, normal), bb2 = cross(normal, bdx);
        float bdet = dot(bdx, bb1); vec3 bgr = sign(bdet) * (dFdx(bhgt) * bb1 + dFdy(bhgt) * bb2);
        if (abs(bdet) > 1e-12) normal = normalize(mix(normal, normalize(abs(bdet) * normal - bgr), bv));
        roughnessFactor = clamp(roughnessFactor - 0.12 * str * bv, 0.4, 1.0); }
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      { float bUp = inverseTransformDirection(normal, viewMatrix).y;
        totalEmissiveRadiance += diffuseColor.rgb * exp(-(((bUp - 0.35) / 0.2)*((bUp - 0.35) / 0.2))) * 0.18; }
      #include <lights_fragment_begin>`);
  };
  addRim(m, .2);
  const key = m.customProgramCacheKey ? m.customProgramCacheKey() : ''; m.customProgramCacheKey = () => key + '_beard1';
  m.userData.noRimSwap = true; m.userData.beard = true;
  _beardCache.set(color, m); return m;
}
function hairMat(color) {
  if (_hairCache.has(color)) return _hairCache.get(color);
  const m = new THREE.MeshStandardMaterial({ color, roughness: .62, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vHP;\nvarying vec3 vSWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHP = position; vSWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vHP;
      varying vec3 vSWP;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float hn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      float ha = atan(vHP.z, vHP.x);
      float strand = hn(vec2(ha * 34.0 + hn(vHP.xy * 6.0) * 3.0, vHP.y * 2.0)) * .6 + hn(vec2(ha * 90.0, vHP.y * 5.0)) * .4;
      float hUp = inverseTransformDirection(normal, viewMatrix).y;
      diffuseColor.rgb *= (.74 + strand * .38) * mix(.62, 1.06, smoothstep(-.7, .5, hUp));
      // sun-lightened streaks through the top layer, warmer and lighter than the rest
      float hStreak = smoothstep(.6, .85, hn(vec2(ha * 11.0 + hn(vHP.xz * 4.0) * 2.0, vHP.y * .9))) * smoothstep(-.25, .55, hUp);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.28, 1.16, 1.0) + vec3(.035, .028, .015), hStreak * .55);
      float sheen = exp(-(((hUp - .5) / .16)*((hUp - .5) / .16))) * (.55 + strand * .6);
      float sheen2 = exp(-(((hUp - .22) / .11)*((hUp - .22) / .11))) * (.4 + strand * .5);
      { float sd = length(vSWP.xz - vec2(100.0, -150.0)); float sz = 1.0 - smoothstep(42.0, 66.0, sd);
        if (sz > 0.001) { float sn = hn(vSWP.xz * 9.0 + vSWP.y * 3.0) * .6 + hn(vSWP.xz * 30.0) * .4;
          float cov = smoothstep(.3, .85, hUp) * smoothstep(.62 - .4 * sz, .75 - .3 * sz, sn) * sz;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .96, 1.0), cov * .8); sheen *= 1.0 - cov; sheen2 *= 1.0 - cov; roughnessFactor = mix(roughnessFactor, .9, cov); } }
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      totalEmissiveRadiance += diffuseColor.rgb * sheen * .32 + vec3(1.0, .96, .9) * sheen * .05;
      totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * sheen2 * .55;
      float hRim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
      totalEmissiveRadiance += vec3(1.0, 0.94, 0.82) * hRim * .18;
      // backlit: with the sun behind, light shines through the thin hair at the edges in a warm halo
      #if NUM_DIR_LIGHTS > 0
      { float hb = pow(clamp(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0, 1.0), 4.0);
        totalEmissiveRadiance += (diffuseColor.rgb * .6 + vec3(.35, .25, .12)) * hb * (.25 + hRim * 1.3) * directionalLights[0].color; }
      #endif
      #include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => 'hair3'; m.userData.hair = true; m.userData.rim = true;
  _hairCache.set(color, m); return m;
}
// iris: radial streaks, a darker limbal ring at the edge and a lighter collarette near the pupil
const _irisCache = new Map();
function irisMat(color) {
  if (_irisCache.has(color)) return _irisCache.get(color);
  const m = new THREE.MeshStandardMaterial({ color, roughness: .12 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vIP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vIP = position;');
    sh.fragmentShader = `varying vec3 vIP;
      float ih(float x) { return fract(sin(x * 127.1) * 43758.5453); }
      float in1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(ih(i), ih(i + 1.0), f); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float ang = atan(vIP.y, vIP.x), rr = length(vIP.xy);
        float streak = 0.5 + 0.25 * sin(ang * 17.0 + 1.7 * sin(ang * 6.0)) + 0.25 * sin(ang * 31.0 + 2.3 * sin(ang * 4.0));
        float limbal = smoothstep(0.72, 0.98, rr), collar = exp(-(((rr - 0.5) / 0.1)*((rr - 0.5) / 0.1)));
        diffuseColor.rgb *= (0.78 + 0.4 * streak) * (1.0 - 0.6 * limbal);
        diffuseColor.rgb += diffuseColor.rgb * collar * 0.45 + vec3(0.04, 0.035, 0.02) * collar;
        // a warmer golden-brown ring round the pupil fading out into the iris's own colour, small dark crypts
        // (pits in the iris fibres) scattered through the middle, faint contraction furrows circling the outer
        // part, and a darker frill at the pupil's edge
        float inner = 1.0 - smoothstep(0.56, 0.76, rr);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.1, 0.72) + vec3(0.05, 0.03, 0.0), inner * 0.38);
        vec2 cc = vec2(ang * 6.0, rr * 14.0); vec2 ci = floor(cc), cf = fract(cc) - 0.5;
        float crypt = (1.0 - smoothstep(0.12, 0.32, length(cf * vec2(1.0, 1.6)))) * step(0.58, ih(ci.x * 13.1 + ci.y * 7.7)) * smoothstep(0.6, 0.66, rr) * (1.0 - smoothstep(0.8, 0.88, rr));
        diffuseColor.rgb *= 1.0 - 0.42 * crypt;
        float furrow = smoothstep(0.82, 0.98, sin(rr * 70.0 + in1(ang * 3.0) * 2.5)) * smoothstep(0.8, 0.86, rr) * (1.0 - smoothstep(0.94, 0.99, rr));
        diffuseColor.rgb *= 1.0 - 0.22 * furrow;
        float frill = exp(-(((rr - 0.6) / 0.035)*((rr - 0.6) / 0.035))) * (0.6 + 0.4 * sin(ang * 26.0));
        diffuseColor.rgb *= 1.0 - 0.3 * frill; }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'iris2'; m.userData.noRimSwap = true;
  _irisCache.set(color, m); return m;
}
// skin: a warm glow where light turns to shadow (light passing through skin), a soft warm rim,
// gentle colour variation and fine pores that fade when too small to see; optional freckles
const _skinCache = new Map();
function skinMat(src, freckles, face = false, age = false) {
  age = !!(face && age);
  const key = src.uuid + (freckles ? 'f' : '') + (face ? 'F' : '') + (age ? 'A' : ''); if (_skinCache.has(key)) return _skinCache.get(key);
  const m = src.clone();
  const ear = !!src.userData.ear; const hand = !!src.userData.hand;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vKP;\nvarying vec3 vKN;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vKP = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vKN = normal;`);
    if (face) sh.uniforms.uSweat = { value: 0 };
    sh.fragmentShader = `varying vec3 vKP;
      varying vec3 vKN;${face ? '\n      uniform float uSweat;' : ''}
      float kh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float kn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(kh(i), kh(i + vec3(1,0,0)), f.x), mix(kh(i + vec3(0,1,0)), kh(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(kh(i + vec3(0,0,1)), kh(i + vec3(1,0,1)), f.x), mix(kh(i + vec3(0,1,1)), kh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float blush = kn(vKP * 9.0); diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, 0.96, 0.95), blush * 0.6);
        vec3 pp = vKP * 420.0; float fw = length(fwidth(pp)); float pv = 1.0 - smoothstep(0.6, 1.6, fw);
        diffuseColor.rgb *= 1.0 - kn(pp) * 0.07 * pv;
        ${freckles ? `float fr = smoothstep(0.78, 0.84, kn(vKP * 140.0)) * (1.0 - smoothstep(0.6, 1.6, length(fwidth(vKP * 140.0))));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.56, 0.44), fr * 0.7);` : ''}
        roughnessFactor = 0.55 + 0.1 * kn(vKP * 60.0);
        ${face ? `// face zones (head space; the head sphere is centred 0.1 up): a natural sheen over the forehead,
          // down the bridge of the nose and on the chin, rosier cheeks, a faintly cooler shadow under each eye
          // and a touch darker along the jaw
          { vec3 q = vKP - vec3(0.0, 0.1, 0.0); float fr2 = smoothstep(0.08, 0.17, q.z), ax = abs(q.x);
            float fh = smoothstep(0.06, 0.1, q.y) * (1.0 - smoothstep(0.16, 0.2, q.y)) * (1.0 - smoothstep(0.05, 0.09, ax));
            float br = (1.0 - smoothstep(0.012, 0.03, ax)) * smoothstep(-0.07, -0.03, q.y) * (1.0 - smoothstep(0.03, 0.06, q.y));
            float ch = (1.0 - smoothstep(0.03, 0.06, ax)) * (1.0 - smoothstep(-0.16, -0.12, q.y));
            float tz = max(fh, max(br, ch)) * fr2 * (0.75 + 0.5 * kn(vKP * 80.0));
            roughnessFactor -= 0.22 * tz;
            float rose = exp(-((((ax - 0.1) / 0.045)*((ax - 0.1) / 0.045)) + (((q.y + 0.045) / 0.04)*((q.y + 0.045) / 0.04)))) * fr2;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.9, 0.89), rose * 0.55);
            float ue = exp(-((((ax - 0.068) / 0.03)*((ax - 0.068) / 0.03)) + (((q.y - 0.012) / 0.011)*((q.y - 0.012) / 0.011)))) * fr2;
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.9, 0.95), ue * 0.7);
            float jaw = smoothstep(-0.07, -0.13, q.y) * smoothstep(0.07, 0.13, ax);
            diffuseColor.rgb *= 1.0 - 0.06 * jaw;
            // nose and mouth: a warmer, slightly glossy tip of the nose, a soft crease running from each side of the
            // nose down past the corners of the mouth, and a faint groove from the nose to the upper lip
            float nt = exp(-dot(q - vec3(0.0, -0.032, 0.232), q - vec3(0.0, -0.032, 0.232)) / 0.00045);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 0.9, 0.88), nt * 0.5); roughnessFactor -= 0.15 * nt;
            float fy = clamp((-0.05 - q.y) / 0.05, 0.0, 1.0), fx = 0.036 + 0.022 * fy;
            float fold = exp(-(((ax - fx) / 0.0045)*((ax - fx) / 0.0045))) * smoothstep(-0.03, -0.05, q.y) * (1.0 - smoothstep(-0.095, -0.11, q.y)) * fr2;
            diffuseColor.rgb *= 1.0 - 0.09 * fold;
            float phil = exp(-((ax / 0.006)*(ax / 0.006))) * smoothstep(-0.055, -0.06, q.y) * (1.0 - smoothstep(-0.078, -0.082, q.y)) * fr2;
            diffuseColor.rgb *= 1.0 - 0.05 * phil;
            ${age ? `// age: the older faces get fine horizontal lines across the forehead, crow's feet fanning out from the
            // outer corner of each eye, deeper creases from nose to mouth, soft bags under the eyes and a few faint
            // age spots on the forehead and temples
            { float av = 1.0 - smoothstep(0.5, 1.4, length(fwidth(vKP * 260.0)));
              float fz2 = smoothstep(0.065, 0.095, q.y) * (1.0 - smoothstep(0.16, 0.19, q.y)) * (1.0 - smoothstep(0.06, 0.1, ax));
              float fl = pow(0.5 + 0.5 * sin(q.y * 270.0 + kn(vKP * 25.0) * 2.0 + ax * 8.0), 10.0) * fz2 * fr2;
              vec2 cd = vec2(ax - 0.1, q.y - 0.014); float cr = length(cd);
              float crow = pow(0.5 + 0.5 * sin(atan(cd.y, cd.x) * 13.0 + kn(vKP * 60.0) * 1.5), 8.0) * exp(-cr * cr / 0.00045) * smoothstep(0.004, 0.012, cr) * step(0.0, cd.x) * fr2;
              float bag = exp(-((((ax - 0.07) / 0.028)*((ax - 0.07) / 0.028)) + (((q.y + 0.006) / 0.008)*((q.y + 0.006) / 0.008)))) * fr2;
              float spot = smoothstep(0.86, 0.9, kn(vKP * 38.0)) * max(fz2, exp(-(((ax - 0.12) / 0.03)*((ax - 0.12) / 0.03))) * smoothstep(0.02, 0.06, q.y)) * fr2;
              diffuseColor.rgb *= 1.0 - (0.11 * fl + 0.12 * crow) * av - 0.07 * fold - 0.05 * bag;
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.76, 0.66), spot * 0.45);
              roughnessFactor += 0.06 * (fl + crow) * av; }` : ''}
            // sweat: after a long run on a warm day the forehead, temples, nose and upper lip take on a wet sheen,
            // and tiny beads of sweat stand out on the brow, each a glossy, slightly darker dot that catches the light
            if (uSweat > 0.001) { float fz = smoothstep(0.04, 0.09, q.y) * (1.0 - smoothstep(0.18, 0.22, q.y)) * (1.0 - smoothstep(0.08, 0.13, ax));
              float tmp = exp(-((((ax - 0.115) / 0.03)*((ax - 0.115) / 0.03)) + (((q.y - 0.06) / 0.04)*((q.y - 0.06) / 0.04))));
              float lip = (1.0 - smoothstep(0.02, 0.035, ax)) * smoothstep(-0.085, -0.06, q.y) * (1.0 - smoothstep(-0.05, -0.04, q.y));
              float zone = clamp(max(max(fz, tmp), max(nt * 1.2, lip)) * fr2, 0.0, 1.0) * uSweat;
              float bv = 1.0 - smoothstep(0.5, 1.4, length(fwidth(vKP * 600.0)));
              float bead = smoothstep(0.84, 0.9, kn(vKP * 600.0)) * fz * fr2 * bv * smoothstep(0.35, 0.8, uSweat);
              roughnessFactor -= 0.3 * zone + 0.35 * bead; diffuseColor.rgb *= 1.0 - 0.06 * zone - 0.1 * bead; } }` : ''}
        ${hand ? `{ float palm = smoothstep(-0.1, 0.75, normalize(vKN).z);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.74, 0.66), palm * 0.38); diffuseColor.rgb *= mix(vec3(1.0), vec3(1.03, 0.97, 0.97), palm);
          float cr = smoothstep(0.82, 0.9, kn(vec3(vKP.x * 260.0, vKP.y * 40.0, vKP.z * 40.0))) * palm * (1.0 - smoothstep(0.6, 1.4, length(fwidth(vKP * 260.0))));
          diffuseColor.rgb *= 1.0 - 0.12 * cr;
          // back of the hand and fingers: faint branching veins showing bluish through the skin, soft lengthwise
          // tendon ridges, and fine criss-cross skin lines over the knuckles
          float back = smoothstep(0.1, -0.6, normalize(vKN).z);
          float vfw = 1.0 - smoothstep(0.5, 1.4, length(fwidth(vKP * 90.0)));
          float vn = kn(vec3(vKP.x * 70.0, vKP.y * 26.0, vKP.z * 70.0)) * 0.7 + kn(vKP * 150.0) * 0.3;
          float vein = smoothstep(0.86, 0.97, 1.0 - abs(vn * 2.0 - 1.0)) * back * vfw;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.86, 1.02), vein * 0.5);
          float ten = pow(0.5 + 0.5 * sin(vKP.x * 230.0 + kn(vKP * 40.0) * 2.0), 6.0) * back * vfw;
          diffuseColor.rgb *= 1.0 + 0.04 * ten;
          float wf = 1.0 - smoothstep(0.5, 1.4, length(fwidth(vKP * 520.0)));
          float wl = max(smoothstep(0.92, 0.99, sin(vKP.y * 520.0 + vKP.x * 300.0)), smoothstep(0.92, 0.99, sin(vKP.y * 520.0 - vKP.x * 300.0)));
          diffuseColor.rgb *= 1.0 - 0.07 * wl * back * wf * kn(vKP * 60.0);
          roughnessFactor += 0.06 * vein; }` : ''} }
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      #if NUM_DIR_LIGHTS > 0
      { float nl = dot(normal, directionalLights[0].direction);
        float band = smoothstep(-0.35, 0.05, nl) * (1.0 - smoothstep(0.05, 0.5, nl));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.55, 0.16, 0.08) * band * 0.45 * directionalLights[0].color; }
      #endif
      { float kr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.5, 0.2, 0.14) * kr * 0.35; }
      ${ear ? `#if NUM_DIR_LIGHTS > 0
      { float tr = pow(clamp(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.3, 0.18) * tr * 0.85 * directionalLights[0].color; }
      #endif` : ''}
      #include <lights_fragment_begin>`);
  };
  addRim(m, .14, '1.0, 0.82, 0.72');
  m.customProgramCacheKey = () => 'skin1' + (freckles ? 'f' : '') + (ear ? 'e' : '') + (hand ? 'h2' : '') + (age ? 'A' : '') + (face ? 'F2' : ''); m.userData.noRimSwap = true; m.userData.skinSrc = src;
  _skinCache.set(key, m); return m;
}
// cap fabric: six panels with sunken seams running from the brim up to the button, a line of stitching
// either side of every seam, and a fine diagonal twill weave
const _capMatCache = new Map();
function capMat(col) {
  if (_capMatCache.has(col)) return _capMatCache.get(col);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .75 });
  const thr = new THREE.Color(col).getHSL({}).l > .6 ? new THREE.Color('#8a8a88') : new THREE.Color('#efe9dc');
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vCAP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCAP = position;');
    sh.fragmentShader = 'varying vec3 vCAP;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { vec3 q = normalize(vCAP); float ph = atan(q.z, q.x), el = asin(clamp(q.y, -1.0, 1.0));
        float fs = fract(ph * 6.0 / 6.2832 + 0.5), sd = min(fs, 1.0 - fs) * max(0.15, cos(el));
        float sv = 1.0 - smoothstep(0.4, 1.0, fwidth(fs) * 60.0);
        float seam = (1.0 - smoothstep(0.0, 0.012, sd)) * sv;
        float stitch = smoothstep(0.016, 0.02, sd) * (1.0 - smoothstep(0.026, 0.03, sd)) * step(0.0, sin(el * 140.0)) * sv * step(el, 1.35);
        float tw = (0.5 + 0.5 * sin((vCAP.x + vCAP.y * 1.3 + vCAP.z) * 900.0)) * (1.0 - smoothstep(0.4, 1.0, length(fwidth(vCAP * 900.0))));
        vec3 c = diffuseColor.rgb * (0.93 + 0.09 * tw) * (1.0 - 0.3 * seam);
        c = mix(c, vec3(${thr.r.toFixed(3)}, ${thr.g.toFixed(3)}, ${thr.b.toFixed(3)}), stitch * 0.7);
        diffuseColor.rgb = c; roughnessFactor = clamp(roughnessFactor + 0.1 * seam - 0.05 * tw, 0.3, 1.0); }
      #include <lights_physical_fragment>`);
  };
  addRim(m, .2);
  m.customProgramCacheKey = () => 'cap1' + thr.getHexString(); m.userData.noRimSwap = true; _capMatCache.set(col, m); return m;
}
// shoe leather: fine pebbled grain, creases across the top where the foot bends, the toe scuffed lighter and
// matte from wear, and a soft polished sheen elsewhere (the upper's local z runs heel -1 to toe +1, y up)
const _shoeCache = new Map();
function shoeMat(col) {
  if (_shoeCache.has(col)) return _shoeCache.get(col);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .5 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vSHP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSHP = position;');
    sh.fragmentShader = `varying vec3 vSHP;
      float shh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float shn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(shh(i), shh(i + vec3(1,0,0)), f.x), mix(shh(i + vec3(0,1,0)), shh(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(shh(i + vec3(0,0,1)), shh(i + vec3(1,0,1)), f.x), mix(shh(i + vec3(0,1,1)), shh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { vec3 q = vSHP; float top = smoothstep(-0.1, 0.5, q.y);
        float gv = 1.0 - smoothstep(0.4, 1.0, length(fwidth(q * 40.0)));
        float grain = shn(q * 40.0) * gv;
        float flex = smoothstep(0.1, 0.3, q.z) * (1.0 - smoothstep(0.55, 0.75, q.z)) * top;
        float cv = 1.0 - smoothstep(0.4, 1.0, fwidth(q.z * 9.0));
        float crease = smoothstep(0.8, 1.0, sin(q.z * 55.0 + shn(q * 6.0) * 4.0 + q.x * q.x * 6.0)) * flex * cv;
        float toe = smoothstep(0.72, 0.95, q.z) * (0.5 + 0.5 * shn(q * 9.0));
        vec3 c = diffuseColor.rgb;
        c *= 0.95 + 0.08 * grain;
        c *= 1.0 - 0.22 * crease;
        c = mix(c, c * 1.18 + vec3(0.05), toe * 0.55);
        diffuseColor.rgb = c;
        roughnessFactor = clamp(roughnessFactor * (0.76 + 0.24 * grain + 0.5 * crease + 0.6 * toe), 0.05, 1.0); }
      #include <lights_physical_fragment>`);
  };
  addRim(m, .18);
  m.customProgramCacheKey = () => 'shoe1'; m.userData.noRimSwap = true; _shoeCache.set(col, m); return m;
}
// shirt collar: two collar leaves folded down over the band, running from the back of the neck round to
// pointed tips at the front, rolled a little at the fold and fitted to the shirt with rays so they lie on it
function shirtCollar(hips, L) {
  hips.updateWorldMatrix(true, true);
  const tg = []; hips.children.forEach(o => { if (o.isMesh && !o.material.transparent && (o.geometry.type === 'LatheGeometry' || (o.geometry.type === 'TorusGeometry' && o.geometry.parameters.radius === .12))) tg.push(o); });
  if (!tg.length) return;
  const rc = new THREE.Raycaster(), o = new THREE.Vector3(), t = new THREE.Vector3();
  const surf = (a, y, def) => { o.set(Math.sin(a) * .5, y, Math.cos(a) * .5).applyMatrix4(hips.matrixWorld); t.set(0, y, 0).applyMatrix4(hips.matrixWorld); rc.set(o, t.sub(o).normalize()); const h = rc.intersectObjects(tg, false)[0]; return h ? .5 - h.distance : def; };
  const N = 22, pos = [], idx = [], ss = (e0, e1, x) => { const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
  for (const sx of [-1, 1]) { const base = pos.length / 3;
    for (let i = 0; i <= N; i++) { const a = .24 + (Math.PI - .28) * (1 - i / N), tipK = ss(.8, .24, a);
      const yi = .676, yo = .618 - .032 * tipK, ym = (yi + yo) / 2 + .006;
      const ri = surf(a, yi, .13) + .004, ro = surf(a, yo, .17) + .006 + .01 * tipK, rm = Math.max(ri, ro) * .5 + Math.min(ri, ro) * .5 + .012;
      for (const [r, y] of [[ri, yi], [rm, ym], [ro, yo]]) pos.push(sx * Math.sin(a) * r, y, Math.cos(a) * r); }
    for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const p0 = base / 1 + i * 3 + j, p1 = p0 + 3; if (sx > 0) idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); else idx.push(p0, p0 + 1, p1, p1, p0 + 1, p1 + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const col = L.shirt2 || L.shirt, m = new THREE.Mesh(g, M(col, { side: THREE.DoubleSide })); m.castShadow = true; m.userData.shirtCollar = true; hips.add(m);
  // a fine stitch line just inside the outer edge of each leaf
  const thr = new THREE.Color(col).lerp(new THREE.Color(L.shirt), .5).getStyle();
  for (const sx of [-1, 1]) stitchLine(Array.from({ length: 14 }, (_, k) => { const a = .3 + (Math.PI - .4) * (k / 13), tipK = ss(.8, .24, a), y = .624 - .028 * tipK, r = surf(a, y, .17) + .008 + .009 * tipK; return V3w(sx * Math.sin(a) * r, y + .002, Math.cos(a) * r); }), thr, hips);
  return m;
}
// shirt buttons: real sewn-on buttons sitting on the shirt front, each a rounded disc with a raised rim and a
// dished middle, four thread holes and a cross of thread through them; each button finds the shirt surface
// with a ray so it sits right on the fabric and faces out along it
let _btnGeo = null;
function btnGeo() {
  if (!_btnGeo) { const pr = [[0, -.0025], [.0135, -.0025], [.0158, -.0015], [.0164, .0008], [.0154, .0028], [.0128, .0032], [.0098, .0022], [.006, .0016], [0, .0015]].map(q => new THREE.Vector2(q[0], q[1]));
    _btnGeo = new THREE.LatheGeometry(pr, 20); _btnGeo.rotateX(Math.PI / 2); }
  return _btnGeo;
}
// rolled sleeves: the plain ring that sat on the wrist is gone; sleeves are now rolled up to just below the
// elbow in two soft folds with a groove between them, the hem edge stitched, and on shirts a little tab
// buttoned onto the roll on the outer side of the arm to hold it up
let _cuffGeo = null;
function sleeveCuff(el, s, col, shirt, L) {
  if (!_cuffGeo) { const pr = [[.053, .026], [.06, .03], [.0665, .027], [.0705, .019], [.0712, .009], [.0668, .0], [.0702, -.008], [.0714, -.017], [.0688, -.024], [.0615, -.0275], [.054, -.025]].map(q => new THREE.Vector2(q[0], q[1]));
    _cuffGeo = new THREE.LatheGeometry(pr, 22); }
  const g = new THREE.Group(); g.position.y = -.042; el.add(g);
  const band = new THREE.Mesh(_cuffGeo, M(col)); band.castShadow = true; g.add(band);
  const thr = new THREE.Color(col).lerp(new THREE.Color(L.shirt || col), .4).lerp(new THREE.Color('#efe9dc'), .3).getStyle();
  stitchLine(Array.from({ length: 16 }, (_, k) => { const a = k / 16 * Math.PI * 2; return V3w(Math.sin(a) * .0704, -.0215, Math.cos(a) * .0704); }), thr, g, true, .0012);
  if (!shirt) return;
  const a = s * Math.PI / 2, nx = Math.sin(a), nz = Math.cos(a);
  const tab = blob(col, .011, .02, .0042, nx * .0716, .004, nz * .0716, g, { noShadow: true, lo: true }); tab.rotation.y = a;
  const btnC = new THREE.Color(col).lerp(new THREE.Color('#f2ece0'), .2).getStyle();
  const b = new THREE.Mesh(btnGeo(), M(btnC, { rough: .3 })); b.castShadow = false; b.scale.setScalar(.72); b.position.set(nx * .0762, .009, nz * .0762); b.rotation.y = a; g.add(b);
}
function shirtButtons(hips, L) {
  btnGeo();
  hips.updateWorldMatrix(true, true);
  const targets = [], ws = new THREE.Vector3(); hips.traverseVisible(o => { if (!o.isMesh || o.material.transparent) return; const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); o.getWorldScale(ws);
    if (g.boundingSphere.radius * Math.max(ws.x, ws.y, ws.z) > .05) targets.push(o); }); // the shirt and anything big lying on it, not beads or stitches
  const btnC = new THREE.Color(L.shirt2).lerp(new THREE.Color('#f2ece0'), .15).getStyle(), thrC = new THREE.Color(L.shirt).lerp(new THREE.Color('#f4efe6'), .55).getStyle();
  const rc = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(), inv = new THREE.Matrix4().copy(hips.matrixWorld).invert();
  const hitZ = (y) => { o.set(0, y, .6).applyMatrix4(hips.matrixWorld); d.set(0, y, -1).applyMatrix4(hips.matrixWorld).sub(o).normalize(); rc.set(o, d);
    const h = rc.intersectObjects(targets, false)[0]; return h ? h.point.clone().applyMatrix4(inv).z : null; };
  let z0 = null;
  for (let i = 0; i < 3; i++) { const y = .2 + i * .12;
    const z = hitZ(y); if (z === null) continue; if (z0 === null) z0 = z; else if (z > z0 + .03 || z < z0 - .04) continue; // something else in front (a strap or scarf)
    const za = hitZ(y + .012), zb = hitZ(y - .012); const slope = (za !== null && zb !== null && Math.abs(za - zb) < .01) ? (za - zb) / .024 : 0;
    const n = new THREE.Vector3(0, -slope, 1).normalize();
    const g = new THREE.Group(); g.position.set(0, y, z).addScaledVector(n, .0018); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); hips.add(g);
    const b = new THREE.Mesh(_btnGeo, M(btnC, { rough: .3 })); b.castShadow = false; g.add(b);
    for (const hx of [-1, 1]) for (const hy of [-1, 1]) blob('#1d1a17', .0011, .0011, .0005, hx * .0029, hy * .0029, .0018, g, { tiny: true, noShadow: true, rough: .9 });
    for (const sd of [-1, 1]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(.00065, .00065, .0092, 5), M(thrC, { rough: .9 })); t.rotation.z = sd * Math.PI / 4; t.position.z = .0023; t.castShadow = false; g.add(t); }
  }
}
// eyebrows: fine individual hairs instead of a solid patch, angled upward at the inner end and sweeping out
// flat toward the tail, fuller at the head and thinning toward the tail, with a soft, broken edge where the
// hairs give way to skin
const _browCache = new Map();
function browMat(hair, skin, side) {
  const key = hair + skin + side; if (_browCache.has(key)) return _browCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: hair, roughness: .7 });
  const sk = new THREE.Color(skin);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBP = position;');
    sh.fragmentShader = `varying vec3 vBP;
      float bh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float t = clamp((1.0 + ${side.toFixed(1)} * vBP.x) * 0.5, 0.0, 1.0), ang = mix(1.15, 0.12, t);
        vec2 d = vec2(${side.toFixed(1)} * cos(ang), sin(ang)), pr = vec2(-d.y, d.x), P = vec2(vBP.x * 0.045, vBP.y * 0.012);
        float q = dot(P, pr) * 1500.0, row = floor(q), jit = bh(vec2(row, 3.1));
        float hairL = pow(1.0 - abs(fract(q) - 0.5) * 2.0, 2.5) * step(0.25, jit);
        float vis = 1.0 - smoothstep(0.5, 1.2, length(fwidth(vec2(q))));
        float edge = smoothstep(0.5, 0.98, length(vBP.xy) + (bh(floor(vBP.xy * 22.0)) - 0.5) * 0.25) + t * t * 0.45;
        vec3 skinC = vec3(${sk.r.toFixed(3)}, ${sk.g.toFixed(3)}, ${sk.b.toFixed(3)});
        float cover = clamp(1.0 - edge * 0.85, 0.0, 1.0) * mix(1.0, 0.55 + 0.45 * hairL, vis);
        diffuseColor.rgb = mix(skinC, diffuseColor.rgb * (0.85 + 0.3 * hairL), cover);
        roughnessFactor = mix(0.6, 0.75, cover); }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'brow1' + side; m.userData.noRimSwap = true;
  _browCache.set(key, m); return m;
}
// eye whites: not pure white but a soft warm ivory, shading to a cooler grey toward the edges and corners
// where the lids shadow them, a faint pink in the inner and outer corners with a few fine red capillaries
// creeping in from the sides, and a wet gloss
let _scleraM = null;
// fingernails: a pink nail bed, a pale half-moon at the base, a thin skin fold over the base, a creamy
// free edge at the tip, faint lengthwise ridges and a clean gloss (the nail blob's local y runs base +1 to tip -1)
const _nailCache = new Map();
function nailMat(col) {
  if (_nailCache.has(col)) return _nailCache.get(col);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .18 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vNP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vNP = position;');
    sh.fragmentShader = 'varying vec3 vNP;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float y = vNP.y, ax = abs(vNP.x);
        float bed = smoothstep(0.75, -0.2, y) * smoothstep(-0.95, -0.45, y);
        float moon = smoothstep(0.32, 0.5, y + ax * ax * 0.35) * (1.0 - smoothstep(0.78, 0.86, y));
        float fold = smoothstep(0.8, 0.92, y + ax * ax * 0.2);
        float edge = smoothstep(-0.55, -0.72, y);
        float side = smoothstep(0.72, 0.95, ax);
        float vis = 1.0 - smoothstep(0.4, 1.0, length(fwidth(vNP.xy * 40.0)));
        float ridge = (0.5 + 0.5 * sin(vNP.x * 44.0 + sin(y * 6.0) * 0.4)) * vis;
        vec3 c = diffuseColor.rgb;
        c = mix(c, c * vec3(1.04, 0.86, 0.86), bed * 0.55);
        c = mix(c, vec3(0.96, 0.93, 0.9), moon * 0.55);
        c = mix(c, vec3(0.97, 0.94, 0.86), edge * 0.8);
        c = mix(c, c * vec3(0.86, 0.74, 0.7), fold * 0.6 + side * 0.25);
        c *= 0.97 + 0.05 * ridge;
        diffuseColor.rgb = c;
        roughnessFactor = mix(roughnessFactor, 0.5, fold + side * 0.4) + 0.06 * ridge * (1.0 - fold); }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'nail1'; m.userData.noRimSwap = true; m.userData.nail = true; _nailCache.set(col, m); return m;
}
function scleraMat() {
  if (_scleraM) return _scleraM;
  const m = new THREE.MeshStandardMaterial({ color: '#f6f2ea', roughness: .12 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vSP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSP = position;');
    sh.fragmentShader = `varying vec3 vSP;
      float sh1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sn1(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float side = smoothstep(0.35, 0.95, abs(vSP.x)), front = smoothstep(0.1, 0.85, vSP.z), rimS = 1.0 - front;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.82, 0.86), rimS * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.0, 0.82, 0.8), side * 0.35);
        float vis = 1.0 - smoothstep(0.4, 1.0, length(fwidth(vSP.xy * 30.0)));
        float cap = smoothstep(0.88, 0.97, 1.0 - abs(sn1(vec2(vSP.y * 9.0 + sn1(vSP.xy * 7.0) * 1.6, vSP.x * 2.5)) * 2.0 - 1.0)) * side * vis;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.3, 0.3), cap * 0.45); }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'sclera1'; m.userData.noRimSwap = true; _scleraM = m; return m;
}
// teeth: separate teeth with fine dark gaps between them (wider front incisors, narrower toward the back), a
// faintly see-through bluish biting edge with tiny notches between the teeth, and the pink gum line above them
const _toothCache = new Map();
function toothMat(col, upper) {
  const key = col + (upper ? 'U' : 'L'); if (_toothCache.has(key)) return _toothCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .22 });
  const bounds = upper ? [.2, .37, .53, .69, .84, 1.0, 1.18, 1.38] : [.15, .29, .43, .58, .74, .9, 1.06, 1.24];
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vTP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTP = position;');
    sh.fragmentShader = 'varying vec3 vTP;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float th = abs(atan(vTP.x, vTP.z)), d = th, idx = 0.0;
        ${bounds.map((b, i) => `if (abs(th - ${b.toFixed(2)}) < d) { d = abs(th - ${b.toFixed(2)}); } if (th > ${b.toFixed(2)}) idx = ${(i + 1).toFixed(1)};`).join('\n        ')}
        float h = vTP.y / ${upper ? '0.0045' : '0.003'} * ${upper ? '1.0' : '-1.0'};
        float gap = 1.0 - smoothstep(0.0, 0.03, d), edge = smoothstep(-0.35, -0.95, h), gum = smoothstep(0.55, 0.85, h);
        diffuseColor.rgb *= 1.0 - 0.45 * gap * (0.6 + 0.4 * edge) - 0.05 * fract(sin(idx * 12.9898) * 43758.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.88, 0.95), edge * 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.0, 0.97, 0.88), smoothstep(2.0, 4.0, idx) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.42, 0.42), gum);
        roughnessFactor = mix(0.2, 0.45, gum + gap * 0.5); }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'tooth1' + (upper ? 'U' : 'L'); m.userData.noRimSwap = true;
  _toothCache.set(key, m); return m;
}
// lips: fine vertical lip lines, a soft lighter border along the upper lip, a little darker toward the inside,
// and a moist gloss that catches a highlight on the fullest part of the lower lip
const _lipCache = new Map();
function lipMat(col, lower) {
  const key = col + (lower ? 'L' : 'U'); if (_lipCache.has(key)) return _lipCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: .3 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vLP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLP = position;');
    sh.fragmentShader = 'varying vec3 vLP;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { float fw = length(fwidth(vLP.x * 34.0)), vis = 1.0 - smoothstep(0.5, 1.2, fw);
        float ln = pow(abs(sin(vLP.x * 34.0 + sin(vLP.x * 7.0) * 0.6)), 10.0) * smoothstep(0.95, 0.2, abs(vLP.y)) * vis;
        diffuseColor.rgb *= 1.0 - 0.16 * ln;
        ${lower ? `float full = smoothstep(0.1, 0.65, vLP.y) * smoothstep(0.9, 0.2, abs(vLP.x)) * smoothstep(0.0, 0.5, vLP.z);
        diffuseColor.rgb *= mix(0.9, 1.04, smoothstep(-0.6, 0.3, vLP.y)); roughnessFactor = mix(0.34, 0.14, full) + 0.25 * ln;`
        : `diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.05, 1.04), smoothstep(0.55, 0.9, vLP.y) * 0.8);
        diffuseColor.rgb *= mix(1.0, 0.88, smoothstep(0.0, -0.8, vLP.y)); roughnessFactor = 0.32 + 0.25 * ln;`} }
      #include <lights_physical_fragment>`);
  };
  addRim(m, .1, '1.0, 0.8, 0.75'); m.customProgramCacheKey = () => 'lip1' + (lower ? 'L' : 'U'); m.userData.noRimSwap = true;
  _lipCache.set(key, m); return m;
}
// cloth: a fine woven grain on clothes that fades out when it is too small to see (no shimmer on phones).
// kind 0 = cotton plain weave, 1 = denim twill, 2 = wool coat. Uses the mesh's own scaled position so the
// weave stays put on the cloth as people move.
const _clothCache = new Map();
// woven straw for the sun hat: plaited rows coiling outward (brim, kind 1) or down from the top (crown, kind 0)
const _strawCache = {};
function strawMat(kind) {
  if (_strawCache[kind]) return _strawCache[kind];
  const m = new THREE.MeshStandardMaterial({ color: '#e6cf8e', roughness: .88, side: kind ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vStP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vStP = position;');
    sh.fragmentShader = 'varying vec3 vStP;\nfloat sthash(float n) { return fract(sin(n * 91.37) * 43758.5453); }\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float rad = length(vStP.xz), ang = atan(vStP.z, vStP.x);
        float t = ${kind ? 'rad' : 'acos(clamp(vStP.y / 0.2, -1.0, 1.0)) * 0.2'};
        float row = t / 0.017, f = fract(row), rid = floor(row);
        float along = ang * max(rad, 0.02) / 0.011 + rid * 0.37;
        float chev = fract(along + abs(f - 0.5) * 1.7 * (mod(rid, 2.0) < 1.0 ? 1.0 : -1.0));
        float plait = smoothstep(0.0, 0.18, chev) * smoothstep(1.0, 0.72, chev);
        float groove = smoothstep(0.0, 0.14, f) * smoothstep(1.0, 0.86, f);
        float tone = 0.93 + 0.12 * sthash(rid + ${kind ? '11.0' : '3.0'});
        diffuseColor.rgb *= tone * (0.7 + 0.3 * plait) * (0.62 + 0.38 * groove);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.0, 0.86), plait * groove * 0.5); }`);
  };
  m.customProgramCacheKey = () => 'straw1_' + kind; m.userData.straw = true; m.userData.noRimSwap = true;
  return (_strawCache[kind] = m);
}
function clothMat(src, kind) {
  const key = src.uuid + '_' + kind; if (_clothCache.has(key)) return _clothCache.get(key);
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vCP;\nvarying vec3 vSWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vCP = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vSWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = `varying vec3 vCP;
      varying vec3 vSWP;
      float ch(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float cn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }
      ` + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { vec3 p = vCP * ${kind === 1 ? '260.0' : kind === 2 ? '150.0' : '330.0'};
        float fw = length(fwidth(p)); float vis = 1.0 - smoothstep(0.5, 1.4, fw);
        float w;
        ${kind === 1
          ? 'w = 0.5 + 0.5 * sin((p.x + p.y * 1.6 + p.z) * 1.2); w = w * w;'
          : kind === 2
          ? 'w = 0.5 + 0.5 * sin(p.y * 1.3 + abs(fract(p.x * 0.12 + p.z * 0.12) - 0.5) * 18.0);'
          : 'w = (0.5 + 0.5 * sin(p.x + p.z)) * (0.5 + 0.5 * sin(p.y * 1.1));'}
        float mot = cn(vCP * 18.0) * 0.6 + cn(vCP * 55.0) * 0.4;
        diffuseColor.rgb *= mix(1.0, ${kind === 1 ? '0.8 + 0.32 * w' : '0.86 + 0.2 * w'}, vis) * (0.93 + 0.12 * mot);
        ${kind === 1 ? 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.08, 1.14), vis * w * 0.25);' : ''} }
      // wear: worn cloth fades and pills where it rounds over tight edges and corners (cuffs, collars, hems,
      // seams, the bend of a shoulder), going a little paler, greyer and fuzzier there, broken up so it looks rubbed
      // rather than painted; measured from how fast the surface curves on screen, so it needs no extra maps
      { vec3 wp = -vViewPosition, ex = dFdx(wp), ey = dFdy(wp);
        float den = dot(ex, ex) + dot(ey, ey);
        float kv = den > 1e-14 ? (dot(dFdx(normal), ex) + dot(dFdy(normal), ey)) / den : 0.0;
        float wvis = 1.0 - smoothstep(0.004, 0.02, sqrt(den));
        float rub = cn(vCP * 40.0) * 0.65 + cn(vCP * 140.0) * 0.35;
        float wear = smoothstep(16.0, 55.0, kv) * smoothstep(0.3, 0.7, rub) * wvis;
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(lum), diffuseColor.rgb, 0.55) * 1.22 + 0.02, wear * 0.4);
        roughnessFactor = min(1.0, roughnessFactor + wear * 0.15); }
      // snow: out in the snowfield, flakes settle on whatever faces up (shoulders, the top of a hat or bag, the
      // crown of the head) in a patchy white dusting that thickens the further in you go and sparkles a little
      { float sd = length(vSWP.xz - vec2(100.0, -150.0)); float sz = 1.0 - smoothstep(42.0, 66.0, sd);
        if (sz > 0.001) { float sup = inverseTransformDirection(normal, viewMatrix).y;
          float sn = cn(vSWP * 9.0) * 0.6 + cn(vSWP * 31.0) * 0.4;
          float cov = smoothstep(0.3, 0.85, sup) * smoothstep(0.62 - 0.4 * sz, 0.75 - 0.3 * sz, sn) * sz;
          float spk = step(0.93, cn(vSWP * 160.0)) * cov * (1.0 - smoothstep(0.004, 0.02, length(fwidth(vSWP))));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 1.0), cov * 0.85) + spk * 0.25;
          roughnessFactor = mix(roughnessFactor, 0.9, cov); } }
      // folds: soft drape folds hanging down the cloth, and here and there a cluster of finer wavy creases
      // where it bunches; both bend the lighting (a bump worked out on screen) and shade the valleys
      { vec3 q = vCP;
        float drape = cn(vec3(q.x * 13.0, q.y * 2.6, q.z * 13.0)) * 0.7 + cn(vec3(q.x * 27.0 + 3.1, q.y * 5.0, q.z * 27.0)) * 0.3;
        float wav = q.y * ${kind === 2 ? '48.0' : '70.0'} + 2.2 * cn(q * 9.0) + 1.3 * sin((q.x + q.z) * 31.0);
        float cluster = smoothstep(0.55, 0.85, cn(q * 6.5 + 7.7));
        float crease = pow(0.5 + 0.5 * sin(wav), 3.0) * cluster;
        float fh = drape * ${kind === 2 ? '0.010' : '0.007'} + crease * 0.0035;
        float fvis = 1.0 - smoothstep(0.004, 0.02, length(fwidth(q)));
        vec3 sp = -vViewPosition, dpx = dFdx(sp), dpy = dFdy(sp), r1 = cross(dpy, normal), r2 = cross(normal, dpx);
        float det = dot(dpx, r1); vec3 grad = sign(det) * (dFdx(fh) * r1 + dFdy(fh) * r2);
        if (abs(det) > 1e-12) normal = normalize(mix(normal, normalize(abs(det) * normal - grad), fvis));
        diffuseColor.rgb *= 1.0 - fvis * (0.16 * (1.0 - smoothstep(0.25, 0.6, drape)) + 0.1 * crease); }
      #include <lights_physical_fragment>`).replace('#include <lights_fragment_begin>', `
      { float cf = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * cf * ${kind === 2 ? '0.35' : '0.18'}; }
      #include <lights_fragment_begin>`);
  };
  addRim(m, .22);
  m.customProgramCacheKey = () => 'cloth4_' + kind; m.userData.cloth = true;
  _clothCache.set(key, m); return m;
}
const WATCH = { player: '#3a2a20', hazel: '#2a3a4a', trader: '#6a4a2a', rival: '#222228' };
const CANE_LEN = 1.06;
const JEWEL = { mom: { ear: 'stud', pendant: 'locket' }, picnic: { ear: 'stud', pendant: 'flower' }, maren: { ear: 'hoop' } };
export function buildPerson(look) {
  const L = typeof look === 'string' ? LOOKS[look] : look; const lookId = typeof look === 'string' ? look : '';
  MID = true;
  const root = new THREE.Group();
  const P = { root, t: Math.random() * 5, blinkT: 2, walk: 0 };
  P.skinC = new THREE.Color(L.skin);
  P.noTuck = !!L.beard;
  P.hasHat = !!L.hat;
  P.kid = !!L.kid;
  P.skirt = !!L.skirt;
  const sc = L.kid ? .78 : 1;
  const body = new THREE.Group(); body.scale.setScalar(sc); root.add(body); P.body = body;
  const hips = new THREE.Group(); hips.position.y = .92; body.add(hips); P.hips = hips;
  // torso as a lathe for a smooth tapered shape
  const prof = [[0, 0], [.2, .02], [.24, .14], [.23, .32], [.27, .5], [.25, .6], [.14, .66], [0, .68]].map(p => new THREE.Vector2(p[0], p[1]));
  const torsoG = new THREE.LatheGeometry(prof, 28);
  const torso = new THREE.Mesh(torsoG, M(L.shirt)); torso.scale.z = .72; torso.castShadow = true; hips.add(torso); P.torso = torso;
  const chest = new THREE.Group(); chest.position.y = .5; hips.add(chest); P.chest = chest;
  // a fine chain necklace lying on the chest, with a locket or a little flower pendant
  { const J = JEWEL[typeof look === 'string' ? look : '']; if (J && J.pendant) {
    const half = (sx) => [V3w(sx * .1, .665, .05), V3w(sx * .09, .62, .207), V3w(sx * .05, .58, .257), V3w(0, .565, .272)];
    const pts = half(-1).concat(half(1).reverse().slice(1));
    const chain = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, .0028, 4), M('#d9b45a', { metal: .85, rough: .25 })); chain.castShadow = false; torso.add(chain);
    if (J.pendant === 'locket') { const lk = new THREE.Mesh(new THREE.CylinderGeometry(.016, .016, .006, 18), M('#d9b45a', { metal: .85, rough: .2 })); lk.rotation.x = Math.PI / 2 - .25; lk.position.set(0, .548, .276); torso.add(lk); }
    else { for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; const pt = blob('#ffffff', .007, .009, .004, Math.sin(a) * .008, .55 + Math.cos(a) * .008, .277, torso, { noShadow: true, tiny: true }); pt.rotation.z = -a; }
      blob('#f2c94a', .005, .005, .004, 0, .55, .28, torso, { noShadow: true, tiny: true }); }
  } }
  blob(L.shirt2, .2, .08, .09, 0, .1, .1, chest);
  const coatC = L.coat === true ? '#f6f4ee' : (L.coat || L.jacket);
  if (L.coat) { const c = new THREE.Mesh(new THREE.CylinderGeometry(.27, .34, .62, 26, 4, true), M(coatC, { side: THREE.DoubleSide })); c.scale.z = .78; c.position.y = .02; c.castShadow = true; hips.add(c); P.coatM = c; }
  if (L.skirt) { const s = new THREE.Mesh(new THREE.ConeGeometry(.34, .36, 26, 3, true), M(L.pants, { side: THREE.DoubleSide })); s.position.y = -.05; s.scale.z = .8; s.castShadow = true; hips.add(s); P.skirtM = s; }
  if (L.bag) { const bg = new THREE.Group(); bg.position.set(0, .6, -.2); hips.add(bg); P.bagG = bg;
    blob(L.bag, .18, .22, .1, 0, -.2, 0, bg); blob(L.bag, .14, .06, .08, 0, -.32, -.07, bg);
    // flap, buckle and a rolled blanket strapped on top
    const flap = blob(new THREE.Color(L.bag).multiplyScalar(.85).getStyle(), .17, .08, .04, 0, -.06, -.08, bg); flap.rotation.x = .25;
    blob('#d9c27a', .025, .02, .01, 0, -.12, -.115, bg, { metal: .6, rough: .3, noShadow: true, tiny: true });
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .3, 14), M('#7a5a8a', { rough: .9 })); roll.rotation.z = Math.PI / 2; roll.position.set(0, .03, -.02); bg.add(roll); }
  if (L.mask || L.hood) { blob(L.hood || L.shirt, .26, .1, .2, 0, .64, -.05, hips); }
  // head
  const head = new THREE.Group(); head.position.y = .82; hips.add(head); P.head = head;
  blob(L.skin, .07, .08, .07, 0, -.1, 0, head);
  blob(L.skin, .2, .22, .2, 0, .1, 0, head);
  // ears get their own skin material so they can glow warm red when the sun shines through them from behind
  M(L.skin, { ear: 1 }).userData.ear = true;
  blob(L.skin, .04, .05, .03, -.19, .1, 0, head, { ear: 1 }); blob(L.skin, .04, .05, .03, .19, .1, 0, head, { ear: 1 });
  const skinDk = new THREE.Color(L.skin).multiplyScalar(.8).getStyle();
  for (const sx of [-1, 1]) { blob(skinDk, .022, .032, .012, sx * .205, .1, .008, head, { noShadow: true, lo: true }); const rim = new THREE.Mesh(new THREE.TorusGeometry(.036, .009, 6, 16, Math.PI * 1.25), M(L.skin, { ear: 1 })); rim.position.set(sx * .203, .102, .002); rim.rotation.set(0, sx * Math.PI / 2, -Math.PI * .1); head.add(rim); }
  for (const sx of [-1, 1]) blob('#6a3a2e', .009, .006, .007, sx * .013, .05, .214, head, { noShadow: true, lo: true });
  blob(new THREE.Color(L.skin).multiplyScalar(.9).getStyle(), .028, .008, .01, 0, .027, .2, head, { noShadow: true, lo: true });
  blob(L.skin, .035, .03, .03, 0, .07, .2, head);
  P.eyes = [eye(head, -.07, .13, .16, .038, L.eyes || '#3a2a1a', -.2), eye(head, .07, .13, .16, .038, L.eyes || '#3a2a1a', .2)];
  // eyes: an iris with fine streaks, a dark outer ring and a lighter inner ring; lashes along the lids
  for (const e of P.eyes) { const ir = e.children[1]; if (ir) ir.material = irisMat(L.eyes || '#3a2a1a'); }
  for (const e of P.eyes) { const sc = e.children[0]; if (sc) sc.material = scleraMat(); }
  // a clear wet dome over each iris, a pink inner corner and a soft line under the eye; the eyes
  // themselves turn to look around, darting now and then and leading the head when it turns
  const corneaM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .03, transparent: true, opacity: .14, depthWrite: false });
  for (const e of P.eyes) { e.userData.y0 = e.rotation.y; const ir = e.children[1];
    const co = new THREE.Mesh(SPH_TINY, corneaM); co.scale.set(ir.scale.x * 1.06, ir.scale.y * 1.06, ir.scale.z * 1.3); co.position.copy(ir.position).add(new THREE.Vector3(0, 0, .002)); co.castShadow = false; co.renderOrder = 2; e.add(co);
    const sx = Math.sign(e.position.x) || 1;
    blob('#d88a8a', .007, .006, .005, sx * .036, .128, .175, head, { noShadow: true, tiny: true, rough: .3 });
    const ll = new THREE.Mesh(new THREE.TorusGeometry(.036, .0035, 4, 14, Math.PI * .8), M(new THREE.Color(L.skin).multiplyScalar(.86).getStyle())); ll.rotation.set(.35, sx * .2, Math.PI * 1.1); ll.position.set(e.position.x, .124, .168); ll.castShadow = false; head.add(ll); }
  const lashM = M(new THREE.Color(L.hair).multiplyScalar(.45).lerp(new THREE.Color('#120c0a'), .5).getStyle(), { rough: .7 });
  for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) {
    const a = (k / 5 - .5) * 1.5, out = (a * sx + .75) / 1.5;
    const b0 = V3w(sx * .07 + Math.sin(a) * .0397, .132 + (1 - Math.cos(a)) * .012, .1645 + Math.cos(a) * .0385);
    const tip = b0.clone().add(V3w(Math.sin(a) * .01 + sx * .005 * out, .011 + .004 * out, .006));
    const midp = b0.clone().lerp(tip, .5).add(V3w(0, -.002, .006));
    const ls = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(b0, midp, tip), 3, .0022, 3), lashM); ls.castShadow = false; head.add(ls);
  }
  for (const sx of [-1, 1]) { const lid = new THREE.Mesh(new THREE.SphereGeometry(.041, 16, 8, 0, Math.PI * 2, 0, Math.PI * .42), M(L.skin)); lid.position.set(sx * .07, .132, .162); lid.rotation.set(.25, sx * .2, 0); head.add(lid); }
  const bridge = blob(L.skin, .022, .045, .026, 0, .1, .19, head, { noShadow: true }); bridge.rotation.x = -.25;
  // lips: a shaped upper lip with a soft bow, a fuller lower lip, the groove above and a rounded chin
  const lipC = new THREE.Color(L.skin).lerp(new THREE.Color(L.lips || '#b85a56'), .5).getStyle(), lipM = { noShadow: true, lo: true, rough: .45 };
  blob(lipC, .033, .0075, .011, 0, .019, .191, head, lipM).material = lipMat(lipC, false);
  for (const sx of [-1, 1]) { const bw = blob(lipC, .014, .0065, .009, sx * .011, .0225, .1925, head, lipM); bw.rotation.z = sx * -.35; bw.material = lipMat(lipC, false); }
  P.lipLow = blob(new THREE.Color(lipC).lerp(new THREE.Color('#ffffff'), .04).getStyle(), .029, .0095, .012, 0, .0035, .1915, head, lipM);
  P.lipLow.material = lipMat(new THREE.Color(lipC).lerp(new THREE.Color('#ffffff'), .04).getStyle(), true);
  blob(new THREE.Color(L.skin).multiplyScalar(.93).getStyle(), .006, .014, .006, 0, .044, .1985, head, { noShadow: true, lo: true });
  P.chin = blob(L.skin, .04, .026, .028, 0, -.035, .168, head, { noShadow: true, lo: true });
  P.corners = [-1, 1].map(sx => blob(new THREE.Color(L.skin).lerp(new THREE.Color('#5a2a24'), .45).getStyle(), .0045, .0045, .004, sx * .036, .013, .186, head, { noShadow: true, tiny: true }));
  // brows and cheeks move for expressions (happy, surprised, fierce, sad)
  P.brows = [-1, 1].map(s => { const bg = new THREE.Group(); bg.position.set(s * .075, .19, .185); bg.userData.s = s; head.add(bg); const b = blob(L.hair, .045, .012, .015, 0, 0, 0, bg); b.rotation.z = s * .1; b.material = browMat(L.hair, L.skin, s); return bg; });
  // a flush in the cheeks after running (and a touch in the cold), and a breath cloud on cold slopes
  P.blush = [-1, 1].map(s => { const b = new THREE.Mesh(SPH_LO, new THREE.MeshStandardMaterial({ color: '#df5f66', roughness: .7, transparent: true, opacity: 0, depthWrite: false })); b.scale.set(.04, .024, .012); b.position.set(s * .078, .086, .182); b.castShadow = false; b.renderOrder = 2; head.add(b); return b; });
  P.breathM = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#f2f7fb', transparent: true, opacity: 0, depthWrite: false })); P.breathM.visible = false; head.add(P.breathM); // a soft puff, not a ball
  P.cheeks = [-1, 1].map(s => blob(new THREE.Color(L.skin).multiplyScalar(.98).getStyle(), .042, .022, .02, s * .075, .082, .172, head, { noShadow: true, lo: true }));
  // the line where the lips meet: a gentle curve that deepens into a smile
  const mg = new THREE.TorusGeometry(.036, .0045, 6, 18, Math.PI); mg.scale(1, .3, 1);
  const mouth = new THREE.Mesh(mg, M('#5e2a26')); mouth.rotation.z = Math.PI; mouth.position.set(0, .0135, .1935); head.add(mouth); P.mouth = mouth;
  const mouthIn = blob('#4a1c1a', .03, .012, .01, 0, .011, .186, head, { noShadow: true, lo: true }); mouthIn.visible = false; P.mouthIn = mouthIn;
  // teeth and tongue, seen when talking, smiling wide or gasping
  P.teeth = new THREE.Mesh(new THREE.CylinderGeometry(.026, .026, .009, 18, 1, true, -Math.PI * .45, Math.PI * .9), toothMat('#f2ece0', true)); P.teeth.position.set(0, .016, .166); P.teeth.visible = false; head.add(P.teeth);
  P.teethLow = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .006, 16, 1, true, -Math.PI * .4, Math.PI * .8), toothMat('#e9e2d4', false)); P.teethLow.position.set(0, .004, .166); P.teethLow.visible = false; head.add(P.teethLow);
  P.tongue = blob('#c4615e', .02, .007, .016, 0, .004, .176, head, { noShadow: true, lo: true, rough: .5 }); P.tongue.visible = false;
  // hair
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(.215, 22, 12, 0, Math.PI * 2, 0, Math.PI * .55), M(L.hair, { rough: .8 }));
  hairCap.position.set(0, .12, -.012); hairCap.rotation.x = -.25; hairCap.castShadow = true; head.add(hairCap);
  blob(L.hair, .19, .13, .1, 0, .08, -.12, head, { rough: .8 });
  if (!L.hood) P.fly = flyaways(hairCap, L, P);
  if (!L.spiky && !L.hood) for (let i = 0; i < 9; i++) {
    const a = Math.PI * (.15 + i / 8 * .7); const x = Math.cos(a) * .19, z = -Math.sin(a) * .17;
    const len = (L.bun ? .16 : .12) + (i % 3) * .025;
    const lk = new THREE.Group(); lk.position.set(x, .15, z - .02); lk.rotation.set(-.25 + Math.sin(a) * .15, -a + Math.PI / 2, x * 1.2); head.add(lk);
    lk.userData.base = lk.rotation.clone(); lk.userData.i = i; (P.locks || (P.locks = [])).push(lk);
    blob(L.hair, .045, len, .03, 0, -len * .55, 0, lk, { rough: .8, noShadow: true });
  }
  const hem = new THREE.Mesh(new THREE.TorusGeometry(.225, .024, 8, 30), M(new THREE.Color(L.shirt).multiplyScalar(.9).getStyle())); hem.rotation.x = Math.PI / 2; hem.scale.set(1, .74, 1); hem.position.y = .1; if (!L.coat) hips.add(hem);
  if (L.spiky) for (let i = 0; i < 7; i++) { const s = cone(L.hair, .06, .18, (i - 3) * .05, .3, -.02 - Math.abs(i - 3) * .02, head, { rough: .8 }); s.rotation.x = -.5; s.rotation.z = (i - 3) * .2; }
  if (L.bun) { const bn = new THREE.Group(); bn.position.set(0, .22, -.1); head.add(bn); P.bunG = bn;
    // a coiled bun: a thick twist of hair wound round and round on itself, tighter and higher toward the
    // middle, over a soft core, with a hair tie at its base and a bobby pin tucked in at the side
    blob(L.hair, .066, .062, .066, 0, .04, -.03, bn, { rough: .8 });
    const cg = new THREE.Group(); cg.position.set(0, .042, -.031); cg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, .89, -.45)); bn.add(cg);
    const pts = []; const N = 40, turns = 2.4; for (let i = 0; i <= N; i++) { const u = i / N, th = u * turns * Math.PI * 2, r = .074 - .05 * u; pts.push(new THREE.Vector3(Math.cos(th) * r, .012 + .05 * u, Math.sin(th) * r)); }
    const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, .025, 7), M(L.hair, { rough: .8 })); coil.castShadow = true; cg.add(coil);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(.074, .0085, 6, 28), M(new THREE.Color(L.hair).multiplyScalar(.35).lerp(new THREE.Color(L.shirt2 || '#3a2a2a'), .35).getStyle(), { rough: .55 })); tie.rotation.x = Math.PI / 2; tie.position.y = -.004; cg.add(tie);
    const pinM = M('#3c3c42', { metal: .7, rough: .35 });
    for (const dz of [-.0045, .0045]) { const pn = new THREE.Mesh(new THREE.CylinderGeometry(.0018, .0018, .07, 5), pinM); pn.rotation.z = 1.25; pn.position.set(.075, .03, dz); pn.castShadow = false; cg.add(pn); } }
  if (L.beard) {
    // a full beard following the jaw and chin, a moustache and sideburns, all with hair strands
    const bm = beardMat(L.hair);
    const shape = (g) => { const pp = g.attributes.position; for (let i = 0; i < pp.count; i++) { let x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i); if (y < -.45) { const k = (-.45 - y); y -= k * .45; z += k * .25 * Math.max(0, z); } pp.setXYZ(i, x, y, z); } g.computeVertexNormals(); return g; };
    const parts = [shape(new THREE.SphereGeometry(1, 14, 8, Math.PI / 2 - .42, .84, 1.95, .75))];
    for (const [ps, pl] of [[Math.PI / 2 + .3, 1.25], [Math.PI / 2 - 1.55, 1.25]]) parts.push(shape(new THREE.SphereGeometry(1, 12, 8, ps, pl, 1.5, 1.15)));
    for (const g of parts) { const bd = new THREE.Mesh(g, bm); bd.scale.set(.218, .245, .222); bd.position.set(0, .1, .002); bd.castShadow = true; head.add(bd); }
    for (const sx of [-1, 1]) {
      const mo = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(sx * .006, .043, .205), V3w(sx * .04, .045, .2), V3w(sx * .068, .006, .178)), 8, .013, 6), bm); head.add(mo);
      const sb = blob(L.hair, .03, .07, .035, sx * .188, .12, .03, head, { rough: .8, noShadow: true }); sb.rotation.z = sx * .1; sb.material = bm;
    }
  }
  if (L.age) {
    // lines of age: forehead creases, crow's feet at the eyes and soft smile lines
    const wm = M(new THREE.Color(L.skin).multiplyScalar(.84).getStyle(), { rough: .7 });
    for (let k = 0; k < 2; k++) { const y = .195 + k * .018, dy = (y - .1) / .22, zc = .2 * Math.sqrt(1 - dy * dy) + .003, ze = .2 * Math.sqrt(Math.max(0, 1 - .1225 - dy * dy)) + .003;
      const fl = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(-.07, y, ze), V3w(0, y + .006, zc + .004), V3w(.07, y, ze)), 10, .0026, 3), wm); fl.castShadow = false; head.add(fl); }
    for (const sx of [-1, 1]) {
      for (let k = -1; k <= 1; k++) { const cf = cap(new THREE.Color(L.skin).multiplyScalar(.84).getStyle(), .0025, .022, sx * .118, .132 + k * .011, .155, head, { rough: .7 }); cf.rotation.set(0, sx * .9, Math.PI / 2 + sx * k * .45); cf.castShadow = false; }
      const sl = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3w(sx * .042, .075, .196), V3w(sx * .068, .045, .19), V3w(sx * .07, .012, .182)), 6, .003, 3), wm); head.add(sl);
    }
  }
  P._hp0 = head.children.length; // head props from here to the cap: glasses, jewellery, mask, hood, sun hat
  if (L.glasses) { const gl = new THREE.Group(); head.add(gl); P.glassesG = gl;
    // reading glasses: thin rounded rims, clear lenses that catch the light, a bridge, hinges and arms back to the ears
    const fm = M('#4a3a30', { metal: .35, rough: .35 }), lm = new THREE.MeshStandardMaterial({ color: '#dfe8ee', roughness: .04, metalness: .1, transparent: true, opacity: .2, depthWrite: false });
    for (const s of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(.04, .0045, 6, 24), fm); rim.scale.set(1.12, .86, 1); rim.position.set(s * .072, .13, .202); rim.rotation.y = s * .12; gl.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(.04, 20), lm); lens.scale.set(1.12, .86, 1); lens.position.set(s * .072, .13, .2015); lens.rotation.y = s * .12; lens.renderOrder = 2; lens.castShadow = false; gl.add(lens);
      blob('#4a3a30', .006, .007, .006, s * .118, .135, .193, gl, { noShadow: true, tiny: true, metal: .35 });
      const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3w(s * .118, .135, .19), V3w(s * .19, .132, .12), V3w(s * .205, .128, .03), V3w(s * .198, .1, -.012)]), 10, .003, 4), fm); arm.castShadow = false; gl.add(arm);
    }
    const br = new THREE.Mesh(new THREE.TorusGeometry(.017, .0035, 5, 12, Math.PI), fm); br.position.set(0, .132, .205); gl.add(br);
  }
  // small jewellery for some townsfolk: pearl studs or silver hoops in the ears
  const J = JEWEL[lookId];
  if (J && J.ear) for (const s of [-1, 1]) {
    if (J.ear === 'hoop') { const h = new THREE.Mesh(new THREE.TorusGeometry(.012, .0025, 5, 16), M('#d8dde3', { metal: .85, rough: .2 })); h.position.set(s * .202, .04, .006); h.rotation.y = Math.PI / 2; head.add(h); }
    else blob('#f6f1e6', .008, .008, .008, s * .204, .052, .006, head, { noShadow: true, tiny: true, rough: .15 });
  }
  if (L.mask) {
    // Hush half mask: shaped over nose and mouth, with two round filters and vent slits
    const mk = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 10, Math.PI / 2 - .95, 1.9, 1.5, .9), M('#1a1a22', { rough: .45, side: THREE.DoubleSide }));
    mk.scale.set(.214, .236, .214); mk.position.set(0, .1, .004); head.add(mk);
    for (const sx of [-1, 1]) { const fg = new THREE.Group(); fg.position.set(sx * .125, .015, .155); fg.rotation.set(Math.PI / 2, 0, 0); fg.rotation.y = sx * .1; head.add(fg);
      const can = new THREE.Mesh(new THREE.CylinderGeometry(.034, .036, .03, 16), M('#2c2b38', { rough: .4, metal: .3 })); can.rotation.z = -sx * .75; fg.add(can);
      for (let k = 0; k < 2; k++) { const gr = new THREE.Mesh(new THREE.TorusGeometry(.022 - k * .01, .0035, 4, 14), M('#6a6880', { metal: .5, rough: .3 })); gr.rotation.set(Math.PI / 2, 0, -sx * .75); gr.position.set(-sx * .012, .016, 0); fg.add(gr); } }
    for (let k = 0; k < 3; k++) { const sl = blob('#08080c', .03, .004, .006, 0, .005 - k * .014, .214, head, { noShadow: true, tiny: true }); sl.rotation.x = -.15; }
  }
  if (L.hood) { const h = new THREE.Mesh(new THREE.SphereGeometry(.25, 26, 16, 0, Math.PI * 2, 0, Math.PI * .62), M(L.hood)); h.position.set(0, .1, -.03); h.rotation.x = -.35; head.add(h);
    const hin = new THREE.Mesh(new THREE.SphereGeometry(.244, 22, 12, 0, Math.PI * 2, 0, Math.PI * .62), M(new THREE.Color(L.hood).multiplyScalar(.45).getStyle(), { side: THREE.BackSide })); hin.position.copy(h.position); hin.rotation.copy(h.rotation); head.add(hin);
    // thick rolled edge around the face and a soft point falling at the back
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.2, .028, 8, 30), M(new THREE.Color(L.hood).multiplyScalar(.88).getStyle())); rim.position.set(0, .105, .085); rim.rotation.x = -.35 - .95; rim.scale.set(1, 1.08, 1); head.add(rim);
    const tipC = cone(L.hood, .09, .22, 0, .2, -.27, head, { rough: .85 }); tipC.rotation.x = -2.3; }
  if (L.sunhat) {
    // a woven straw sun hat: rows of plaited straw braid coiled round and round, each row a run of little
    // chevrons with darker grooves between rows and a slightly different tone from its neighbours; the wide
    // brim is soft, drooping toward the edge in a gentle wave instead of a flat disc
    const strawB = strawMat(1), strawC = strawMat(0);
    const bg = new THREE.LatheGeometry([[.17, .004], [.2, .004], [.24, .002], [.28, -.002], [.32, -.008], [.355, -.016]].map(q => new THREE.Vector2(q[0], q[1])), 48), bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x), k = Math.max(0, (r - .19) / .17); bp.setY(i, bp.getY(i) - .022 * k * k + .014 * k * k * Math.sin(a * 5 + 1.3) - .012 * k * k * Math.max(0, -Math.sin(a))); }
    bg.computeVertexNormals();
    const brim = new THREE.Mesh(bg, strawB); brim.position.set(0, .2, .01); brim.rotation.x = -.08; brim.userData.strawBrim = true; head.add(brim);
    const crownS = new THREE.Mesh(new THREE.SphereGeometry(.2, 24, 10, 0, Math.PI * 2, 0, Math.PI * .5), strawC); crownS.position.set(0, .19, -.01); crownS.scale.y = .75; head.add(crownS);
    const rib = new THREE.Mesh(new THREE.TorusGeometry(.2, .018, 6, 30), M('#f28fb0', { rough: .6 })); rib.rotation.x = Math.PI / 2; rib.position.set(0, .215, -.01); head.add(rib);
    const fl = new THREE.Group(); fl.position.set(.15, .23, .1); fl.rotation.set(-.3, .8, 0); head.add(fl);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; blob('#ffffff', .022, .012, .008, Math.cos(a) * .022, Math.sin(a) * .022, 0, fl, { tiny: true, noShadow: true }); }
    blob('#f6c94a', .012, .012, .01, 0, 0, .004, fl, { tiny: true, noShadow: true });
  }
  P._headProps = head.children.slice(P._hp0);
  if (L.hat) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(.22, 28, 16, 0, Math.PI * 2, 0, Math.PI * .5), capMat(L.hat)); crown.position.set(0, .17, 0); crown.castShadow = true; head.add(crown);
    // a proper cap: six stitched panels meeting at a covered button on top, a small stitched air hole in each
    // panel, and a brim that curves down at the sides with a rolled edge and rows of stitching along the front
    blob(L.hat, .024, .011, .024, 0, .388, 0, head, { rough: .7, noShadow: true });
    const holeM = M(new THREE.Color(L.hat).multiplyScalar(.6).getStyle(), { rough: .6 });
    for (let k = 0; k < 6; k++) { const ph = (k + .5) / 6 * Math.PI * 2, el = .95, r = .2205; const ring = new THREE.Mesh(new THREE.TorusGeometry(.0065, .0022, 3, 8), holeM);
      ring.position.set(Math.cos(el) * Math.cos(ph) * r, .17 + Math.sin(el) * r, Math.cos(el) * Math.sin(ph) * r); ring.lookAt(ring.position.clone().multiplyScalar(2).sub(new THREE.Vector3(0, .17, 0))); ring.castShadow = false; head.add(ring); }
    const bend = (x) => -1.3 * x * x;
    const bg = new THREE.RingGeometry(.0001, .165, 40, 5); bg.rotateX(-Math.PI / 2); { const bp = bg.attributes.position; for (let i = 0; i < bp.count; i++) { const x = bp.getX(i); bp.setY(i, bend(x)); bp.setZ(i, bp.getZ(i) * 1.1); } bg.computeVertexNormals(); }
    const brim = new THREE.Mesh(bg, M(L.hat, { side: THREE.DoubleSide })); brim.position.set(0, .18, .16); brim.castShadow = true; head.add(brim);
    const edge = []; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, x = Math.cos(a) * .165; edge.push(V3w(x, .18 + bend(x), .16 + Math.sin(a) * .165 * 1.1)); }
    const em = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 48, .006, 4, true), M(new THREE.Color(L.hat).multiplyScalar(.9).getStyle())); em.castShadow = false; head.add(em);
    const thr = new THREE.Color(L.hat).getHSL({}).l > .6 ? '#8a8a88' : '#efe9dc';
    for (const rr of [.148, .13]) stitchLine(Array.from({ length: 16 }, (_, k) => { const a = .25 + k / 15 * (Math.PI - .5), x = Math.cos(a) * rr; return V3w(x, .18 + bend(x) + .0012, .16 + Math.sin(a) * rr * 1.1); }), thr, head);
    const band = new THREE.Mesh(new THREE.TorusGeometry(.215, .018, 8, 32), M(L.hatBand || L.shirt)); band.rotation.x = Math.PI / 2; band.position.y = .19; head.add(band);
  }
  // finer details: collar, buttons, belt, straps, cheeks, bangs
  const collar = new THREE.Mesh(new THREE.TorusGeometry(.12, .035, 10, 24), M((L.coat || L.jacket) ? coatC : L.shirt2)); collar.rotation.x = Math.PI / 2; collar.position.y = .655; collar.scale.set(1, .8, 1); hips.add(collar);
  if (L.coat) { for (const sx of [-1, 1]) { const lp = blob('#e8e4da', .05, .16, .02, sx * .07, .5, .19, hips, { noShadow: true }); lp.rotation.z = sx * .35; } }
  if (!L.skirt) {
    // a flat leather belt with rounded edges and a stitched line along each edge, threaded through belt loops,
    // fastened with an open metal buckle frame and prong, the strap end tucked under the first loop
    const bc = '#3a2a20', R0 = .215, thr = '#c9a878', lpC = new THREE.Color(L.pants).multiplyScalar(.82).getStyle();
    const band = (r0, h, phS, phL, segs) => { const pr = [[r0 - .005, -h], [r0 + .004, -h], [r0 + .007, -h + .004], [r0 + .007, h - .004], [r0 + .004, h], [r0 - .005, h], [r0 - .005, -h]].map(q => new THREE.Vector2(q[0], q[1]));
      return new THREE.LatheGeometry(pr, segs, phS, phL); };
    const belt = new THREE.Mesh(band(R0, .021, 0, Math.PI * 2, 40), M(bc, { rough: .55 })); belt.scale.z = .74; belt.position.y = .05; hips.add(belt);
    const ell = (ph, r, y) => V3w(Math.sin(ph) * r, y, Math.cos(ph) * r * .74);
    for (const dy of [-.0145, .0145]) stitchLine(Array.from({ length: 48 }, (_, k) => ell(k / 48 * Math.PI * 2, R0 + .0083, .05 + dy)), thr, hips, true);
    const tip = new THREE.Mesh(band(R0 + .0075, .019, -.52, .5, 8), M(bc, { rough: .55 })); tip.scale.z = .74; tip.position.y = .05; hips.add(tip);
    stitchLine(Array.from({ length: 8 }, (_, k) => ell(-.52 + k / 7 * .48, R0 + .0158, .05 + .0125)), thr, hips);
    for (const ph of [-.53, .52, -1.4, 1.4, -2.35, 2.35, Math.PI]) { const lp = new THREE.Mesh(band(R0 + .011, .03, ph - .03, .06, 2), M(lpC)); lp.scale.z = .74; lp.position.y = .05; hips.add(lp); }
    const bz = (R0 + .009) * .74 + .004, gm = M('#d9b45a', { metal: .8, rough: .25 }), w = .027, h = .023, rr = .008;
    const frame = []; for (let k = 0; k < 4; k++) { const cx = (k === 0 || k === 3 ? 1 : -1) * (w - rr), cy = (k < 2 ? 1 : -1) * (h - rr), a0 = k * Math.PI / 2;
      for (let q = 0; q <= 3; q++) { const a = a0 + q / 3 * Math.PI / 2; frame.push(V3w(cx + Math.cos(a) * rr, .05 + cy + Math.sin(a) * rr, bz)); } }
    const fr = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(frame, true), 24, .0042, 5, true), gm); fr.castShadow = false; hips.add(fr);
    const prong = new THREE.Mesh(new THREE.CylinderGeometry(.0022, .0022, w * 1.05, 6), gm); prong.rotation.z = Math.PI / 2; prong.position.set(-w * .45, .05, bz + .001); hips.add(prong);
    blob(gm.color.getStyle(), .0048, .0035, .003, -w + .002, .05, bz + .0015, hips, { metal: .8, rough: .25, noShadow: true, tiny: true });
  }
  if (L.bag) for (const sx of [-1, 1]) { const st = cap(L.bag, .022, .34, sx * .13, .44, .15, hips); st.rotation.x = .18; }
  for (const sx of [-1, 1]) blob('#ff8f8f', .035, .02, .01, sx * .11, .065, .185, head, { opacity: .45, noShadow: true });
  if (!L.spiky && !L.hood) for (let i = 0; i < 4; i++) { const b = blob(L.hair, .055, .085, .035, -.1 + i * .065, .23, .15 - Math.abs(i - 1.5) * .02, head, { rough: .8, noShadow: true }); b.rotation.z = (i - 1.5) * .35; b.rotation.x = -.5; }
  if (!L.hat && !L.hood) for (const sx of [-1, 1]) blob(L.hair, .045, .09, .05, sx * .19, .08, .02, head, { rough: .8, noShadow: true });
  // arms
  P.arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * .29, .6, 0); hips.add(sh);
    blob(L.jacket || L.shirt, .09, .08, .09, 0, 0, 0, sh);
    cap((L.coat || L.jacket) ? coatC : L.shirt, .065, .2, 0, -.14, 0, sh);
    for (let k = 0; k < 2; k++) { const sf = new THREE.Mesh(new THREE.TorusGeometry(.066, .011, 6, 18), M(new THREE.Color((L.coat || L.jacket) ? coatC : L.shirt).multiplyScalar(.9).getStyle())); sf.rotation.set(Math.PI / 2 + (k ? .3 : -.25), 0, k * 1.1); sf.position.y = -.19 - k * .04; sh.add(sf); }
    const el = new THREE.Group(); el.position.y = -.27; sh.add(el);
    blob((L.coat || L.jacket) ? coatC : L.shirt, .066, .066, .066, 0, 0, 0, el, { lo: true });
    cap(L.skin, .055, .18, 0, -.11, 0, el);
    const handC = L.gloves || L.skin, ho = L.gloves ? {} : { hand: 1 };
    // bare hands get their own skin material so the palms and the inner fingers can be lighter and pinker
    if (!L.gloves) M(L.skin, ho).userData.hand = true;
    blob(handC, .055, .06, .036, 0, -.24, .01, el, ho);
    if (L.gloves) { const gc = new THREE.Mesh(new THREE.CylinderGeometry(.064, .058, .07, 16, 1, true), M(L.gloves, { side: THREE.DoubleSide })); gc.position.y = -.2; el.add(gc); }
    const nailC = new THREE.Color(L.skin).lerp(new THREE.Color('#ffeee8'), .45).getStyle(), knuckC = new THREE.Color(L.skin).multiplyScalar(.93).getStyle();
    el.userData.fingers = [];
    for (let f = 0; f < 4; f++) {
      const fg = new THREE.Group(); fg.position.set((f - 1.5) * .024, -.285, .012); fg.rotation.x = .35 + f * .05; el.add(fg);
      cap(handC, .0115, .035 - Math.abs(f - 1.5) * .006, 0, -.02, 0, fg, ho);
      const tg = new THREE.Group(); tg.position.set(0, -.038, 0); fg.add(tg); fg.userData.tip = tg;
      const tip = cap(handC, .0105, .02, 0, -.007, .006, tg, ho); tip.rotation.x = .5;
      if (!L.gloves) blob(nailC, .0075, .0095, .0035, 0, -.012, -.004, tg, { noShadow: true, tiny: true, rough: .25 }).material = nailMat(nailC); // fingernail
      blob(L.gloves ? new THREE.Color(L.gloves).multiplyScalar(1.3).getStyle() : knuckC, .011, .008, .007, (f - 1.5) * .024, -.274, -.02, el, { noShadow: true, tiny: true }); // knuckle
      el.userData.fingers.push(fg);
    }
    const thg = new THREE.Group(); thg.position.set(-s * .04, -.22, .03); thg.rotation.z = s * .55; el.add(thg); el.userData.thumb = thg;
    { const tb = blob(handC, .02, .038, .02, 0, -.015, .005, thg, { noShadow: true, ...ho }); if (!L.gloves) tb.material.userData.hand = true; }
    if (!L.gloves) blob(nailC, .009, .011, .004, -s * .004, -.045, -.006, thg, { noShadow: true, tiny: true, rough: .25 }).material = nailMat(nailC);
    sleeveCuff(el, s, (L.coat || L.jacket) ? coatC : L.shirt2, !(L.coat || L.jacket), L);
    // a wristwatch on the left wrist for those who keep to a schedule
    if (s < 0 && WATCH[lookId] && !L.gloves) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(.05, .008, 6, 20), M(WATCH[lookId], { rough: .55 })); band.rotation.x = Math.PI / 2; band.position.y = -.213; el.add(band);
      const caseM = M('#c8ccd2', { metal: .8, rough: .25 });
      const face = new THREE.Mesh(new THREE.CylinderGeometry(.021, .021, .01, 20), caseM); face.rotation.z = Math.PI / 2; face.position.set(s * .052, -.213, 0); el.add(face);
      const dial = new THREE.Mesh(new THREE.CircleGeometry(.017, 20), M('#f4f1e6', { rough: .3 })); dial.rotation.y = s * Math.PI / 2; dial.position.set(s * .058, -.213, 0); el.add(dial);
      for (const [len, ang] of [[.011, .5], [.014, 2.2]]) { const hd = new THREE.Mesh(new THREE.CylinderGeometry(.0009, .0009, len, 4), M('#1d1d22')); hd.position.set(s * .0585, -.213 + Math.cos(ang) * len / 2, Math.sin(ang) * len / 2); hd.rotation.x = -ang; el.add(hd); }
    }
    sh.userData.elbow = el; P.arms.push(sh);
  }
  P.legs = [];
  for (const s of [-1, 1]) {
    const hp = new THREE.Group(); hp.position.set(s * .11, .02, 0); hips.add(hp);
    cap(L.pants, .085, .3, 0, -.2, 0, hp);
    if (!L.skirt) {
      // trouser details: a curved front pocket opening, a stitched patch pocket at the back and a stitched outer seam
      const sr = .0868, on = (th, y, d = 0) => V3w(s * Math.sin(th) * (sr + d), y, Math.cos(th) * (sr + d)), thr = new THREE.Color(L.pants).lerp(new THREE.Color('#d9b27a'), .55).getStyle();
      const po = [on(.28, -.052), on(.42, -.1), on(.75, -.138), on(1.18, -.152)];
      const pm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(po), 12, .0026, 4), M(new THREE.Color(L.pants).multiplyScalar(.6).getStyle(), { rough: .8 })); pm.castShadow = false; hp.add(pm);
      stitchLine([on(.36, -.055), on(.5, -.106), on(.8, -.15), on(1.18, -.166)], thr, hp);
      const bc0 = Math.PI - .5, bk = [on(bc0 - .38, -.065), on(bc0 - .38, -.14), on(bc0, -.165), on(bc0 + .38, -.14), on(bc0 + .38, -.065)];
      stitchLine(bk, thr, hp); stitchLine([on(bc0 - .38, -.065), on(bc0, -.066), on(bc0 + .38, -.065)], thr, hp);
      stitchLine([on(Math.PI / 2, -.055), on(Math.PI / 2, -.2), on(Math.PI / 2, -.34)], thr, hp);
    }
    const kn = new THREE.Group(); kn.position.y = -.42; hp.add(kn);
    blob(L.skirt ? L.skin : L.pants, .078, .078, .078, 0, 0, 0, kn, { lo: true });
    const pc = new THREE.Mesh(new THREE.TorusGeometry(.072, .016, 8, 20), M(L.skirt ? L.skin : new THREE.Color(L.pants).multiplyScalar(.85).getStyle())); pc.rotation.x = Math.PI / 2; pc.position.y = -.33; kn.add(pc);
    cap(L.skirt ? L.skin : L.pants, .07, .3, 0, -.18, 0, kn);
    if (!L.skirt) { const r2 = .0718, thr = new THREE.Color(L.pants).lerp(new THREE.Color('#d9b27a'), .55).getStyle(); stitchLine([V3w(s * r2, -.03, 0), V3w(s * r2, -.18, 0), V3w(s * r2, -.31, 0)], thr, kn); }
    // shoe: shaped upper, toe cap, heel counter, padded collar, tongue, crossed laces and a real footprint sole
    const shoeStart = kn.children.length;
    const shoeDk = new THREE.Color(L.shoes).multiplyScalar(.72).getStyle(), shoeLt = new THREE.Color(L.shoes).lerp(new THREE.Color('#ffffff'), .18).getStyle();
    blob(L.shoes, .078, .068, .13, 0, -.395, .05, kn).material = shoeMat(L.shoes);
    blob(shoeLt, .07, .05, .065, 0, -.41, .14, kn, { lo: true });
    blob(shoeDk, .074, .066, .06, 0, -.39, -.045, kn, { lo: true });
    const collarS = new THREE.Mesh(new THREE.TorusGeometry(.062, .016, 8, 20), M(shoeDk)); collarS.rotation.x = Math.PI / 2 + .15; collarS.position.set(0, -.345, -.005); kn.add(collarS);
    const tongue = blob(L.shoes, .038, .055, .018, 0, -.35, .075, kn, { noShadow: true, lo: true }); tongue.rotation.x = -.45;
    for (let k = 0; k < 3; k++) for (const sx of [-1, 1]) { const lc = blob(L.shoes === '#f2f2f2' || L.shoes === '#ffffff' ? '#3a3a40' : '#f4f1ea', .007, .03, .007, 0, -.365 - k * .018, .085 + k * .025, kn, { noShadow: true, lo: true, sm: true }); lc.rotation.set(-.9, 0, sx * .9); }
    if (!SOLE_G) { const fp = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const t = i / 40 * Math.PI * 2, c = Math.cos(t); const w = .066 + .016 * c; const x = Math.sin(t) * w, y = .045 + c * .15; if (i === 0) fp.moveTo(x, y); else fp.lineTo(x, y); }
      SOLE_G = new THREE.ExtrudeGeometry(fp, { depth: .022, bevelEnabled: true, bevelThickness: .008, bevelSize: .008, bevelSegments: 2, curveSegments: 4 }); SOLE_G.rotateX(Math.PI / 2); }
    const sole = new THREE.Mesh(SOLE_G, M('#2a221c', { rough: .95 })); sole.position.y = -.44; kn.add(sole);
    const welt = new THREE.Mesh(SOLE_G, M('#f4f1ea', { rough: .8 })); welt.scale.set(1.02, .35, 1.01); welt.position.y = -.432; kn.add(welt);
    // the shoe hangs from an ankle joint, so the foot can roll from heel to toe as people walk
    { const ank = new THREE.Group(); ank.position.y = -.36; const parts = kn.children.slice(shoeStart); kn.add(ank);
      for (const c of parts) { kn.remove(c); c.position.y += .36; ank.add(c); } hp.userData.ankle = ank; }
    // soft folds where the trousers bunch above the shoe and behind the knee
    if (!L.skirt) for (let k = 0; k < 2; k++) { const fo = new THREE.Mesh(new THREE.TorusGeometry(.071 - k * .002, .011, 6, 18), M(new THREE.Color(L.pants).multiplyScalar(.9).getStyle())); fo.rotation.set(Math.PI / 2 + (k ? .25 : -.2), 0, k * .8); fo.position.set(0, -.26 - k * .035, 0); kn.add(fo); }
    if (L.mask) { const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.078, .07, .16, 18, 1, true), M(L.shoes, { rough: .5, side: THREE.DoubleSide })); shaft.position.y = -.27; kn.add(shaft);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(.078, .009, 4, 20), M('#2e2d38', { rough: .6 })); strap.rotation.x = Math.PI / 2; strap.position.y = -.22; kn.add(strap);
      blob('#9a98b0', .014, .012, .006, s * .05, -.22, .062, kn, { metal: .6, rough: .3, noShadow: true, tiny: true }); }
    hp.userData.knee = kn; P.legs.push(hp);
  }
  // Rival's open zip jacket: popped collar, zip edges with metal teeth, a chest pocket and cuffs
  if (L.jacket) {
    const jk = new THREE.Mesh(new THREE.CylinderGeometry(.285, .275, .5, 30, 1, true, .32, Math.PI * 2 - .64), M(L.jacket, { side: THREE.DoubleSide })); jk.scale.z = .8; jk.position.y = .33; jk.castShadow = true; hips.add(jk);
    const jkHem = new THREE.Mesh(new THREE.TorusGeometry(.28, .022, 6, 30, Math.PI * 2 - .64), M(new THREE.Color(L.jacket).multiplyScalar(.85).getStyle())); jkHem.rotation.set(Math.PI / 2, 0, Math.PI / 2 + .32); jkHem.scale.set(1, .8, 1); jkHem.position.y = .085; hips.add(jkHem);
    const teethM = M('#c9ccd4', { metal: .7, rough: .3 });
    for (const sx of [-1, 1]) {
      const ex = sx * Math.sin(.32) * .28, ez = Math.cos(.32) * .28 * .8;
      const zip = cap('#1c1c22', .009, .44, ex, .33, ez + .004, hips); zip.castShadow = false;
      for (let k = 0; k < 14; k++) { const tb = blob('#c9ccd4', .006, .004, .005, ex - sx * .006, .12 + k * .032, ez + .012, hips, { tiny: true, noShadow: true, metal: .7, rough: .3 }); }
      const flap = blob(L.jacket, .07, .09, .02, sx * .11, .66, .1, hips); flap.rotation.set(-.5, sx * .5, sx * .4);
    }
    const pk = blob(new THREE.Color(L.jacket).multiplyScalar(.9).getStyle(), .055, .04, .012, -.15, .44, .2, hips, { noShadow: true }); pk.rotation.y = -.55;
    blob('#c9ccd4', .008, .012, .006, -.12, .47, .21, hips, { tiny: true, noShadow: true, metal: .7, rough: .3 });
  }
  // Dr. Hazel's lab coat: hip pockets, a breast pocket with two pens and an ID badge
  if (L.labDetails) {
    const pkC = new THREE.Color(L.coat === true ? '#f6f4ee' : L.coat).multiplyScalar(.94).getStyle();
    for (const sx of [-1, 1]) { const hp = blob(pkC, .075, .06, .014, sx * .17, -.1, .235, hips, { noShadow: true }); hp.rotation.y = sx * .6; }
    const bp = blob(pkC, .05, .045, .012, .13, .22, .218, hips, { noShadow: true }); bp.rotation.y = .5;
    [['#2a5ab0', .11], ['#c23a3a', .145]].forEach(([pc, x]) => { const pen = cap(pc, .008, .07, x, .29, .214, hips); pen.castShadow = false; blob('#d8d8de', .003, .02, .004, x, .3, .224, hips, { tiny: true, metal: .7, rough: .3, noShadow: true }); });
    const badge = blob('#ffffff', .03, .04, .006, -.13, .24, .22, hips, { noShadow: true }); badge.rotation.y = -.5;
    blob('#6aa3c8', .026, .01, .007, -.13, .265, .222, hips, { noShadow: true, tiny: true });
    blob('#e8b996', .01, .012, .007, -.133, .235, .224, hips, { noShadow: true, tiny: true });
  }
  // townsfolk outfits: Mom's apron, the trader's vest, scarf and coin purse, the picnicker's sun hat
  const fitProf = (pts) => pts.map(([r, y]) => new THREE.Vector2(r, y));
  if (L.apron) {
    const ap = new THREE.Mesh(new THREE.LatheGeometry(fitProf([[.285, .52], [.252, .33], [.258, .13], [.3, 0], [.375, -.22]]), 16, -.55, 1.1), M('#f6f1e6', { side: THREE.DoubleSide })); ap.scale.z = .8; ap.castShadow = true; hips.add(ap);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(.262, .012, 4, 28), M('#e8dfcc')); tie.rotation.x = Math.PI / 2; tie.scale.set(1, .78, 1); tie.position.y = .12; hips.add(tie);
    for (const sx of [-1, 1]) { const lp = new THREE.Mesh(new THREE.TorusGeometry(.03, .009, 4, 12), M('#e8dfcc')); lp.position.set(sx * .03, .12, -.21); lp.rotation.set(0, sx * .4, Math.PI / 2); hips.add(lp);
      const tl = cap('#e8dfcc', .008, .08, sx * .02, .06, -.215, hips); tl.rotation.z = sx * .25; tl.castShadow = false;
      const st = cap('#e8dfcc', .01, .3, sx * .1, .63, .02, hips); st.rotation.set(-.3, 0, sx * .15); st.castShadow = false; }
    const pk = blob('#eae3d2', .085, .055, .012, 0, -.05, .258, hips, { noShadow: true }); pk.rotation.x = -.15;
  }
  if (L.vest) {
    const vs = new THREE.Mesh(new THREE.LatheGeometry(fitProf([[.27, .6], [.29, .5], [.255, .32], [.262, .14], [.27, .06]]), 24, .35, Math.PI * 2 - .7), M(L.vest, { side: THREE.DoubleSide })); vs.scale.z = .8; vs.castShadow = true; hips.add(vs);
    for (const sx of [-1, 1]) { const ex = sx * Math.sin(.35), ez = Math.cos(.35) * .8; const pts = [[.27, .6], [.29, .5], [.255, .32], [.262, .14], [.27, .06]].map(([r, y]) => V3w(ex * (r + .004), y, ez * (r + .004)));
      hips.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, .008, 4), M('#d9b25a', { metal: .5, rough: .35 }))); }
    const sc = new THREE.Mesh(new THREE.TorusGeometry(.12, .035, 8, 22), M('#e8a040', { rough: .85 })); sc.rotation.x = Math.PI / 2; sc.scale.set(1, .85, 1); sc.position.y = .66; hips.add(sc);
    const tailS = blob('#e8a040', .04, .1, .02, .06, .55, .16, hips, { rough: .85 }); tailS.rotation.z = -.2;
    const purse = blob('#7a4a2a', .055, .07, .04, .2, .0, .12, hips, { rough: .7 });
    const ds = new THREE.Mesh(new THREE.TorusGeometry(.03, .006, 4, 12), M('#d9b25a', { metal: .5, rough: .35 })); ds.rotation.x = Math.PI / 2; ds.position.set(.2, .055, .12); hips.add(ds);
  }
  // Hush agents: an emblem on the chest (a closed eye over a hushing line) and tall buckled boots
  if (L.mask) {
    const em = new THREE.Group(); em.position.set(.1, .5, .18); em.rotation.y = .35; hips.add(em);
    const gold = M(L.shirt2, { metal: .55, rough: .35 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.04, .006, 6, 24), gold); em.add(ring);
    const lid = new THREE.Mesh(new THREE.TorusGeometry(.022, .005, 4, 16, Math.PI), gold); lid.rotation.z = Math.PI; lid.position.y = .008; em.add(lid);
    for (let k = -2; k <= 2; k++) { const ls = cap(L.shirt2, .003, .008, k * .009, -.004 - Math.abs(k) * -.002, 0, em, { metal: .55, rough: .35 }); ls.rotation.z = k * .3; ls.castShadow = false; }
    const bar = cap(L.shirt2, .004, .03, 0, -.022, 0, em, { metal: .55, rough: .35 }); bar.rotation.z = Math.PI / 2; bar.castShadow = false;
  }
  // Warden outfit: a short shoulder cape with a trimmed hem, a sash across the chest with their Crest
  // medallion, and leather bracers on the forearms
  if (L.wardenGear) {
    const W = L.wardenGear, ts = Math.PI * .62, tl = Math.PI * .76;
    const cape = new THREE.Group(); cape.position.y = .65; hips.add(cape); P.cape = cape; P._sash0 = hips.children.length;
    const cg = new THREE.CylinderGeometry(.25, .38, .66, 30, 6, true, ts, tl), cp = cg.attributes.position;
    for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), th = Math.atan2(x, z), low = (.33 - y) / .66, k = 1 + Math.sin(th * 9) * .045 * low * low;
      cp.setXYZ(i, x * k, y - Math.abs(Math.sin(th * 4.5)) * .02 * low, z * k); }
    cg.computeVertexNormals();
    const cm = new THREE.Mesh(cg, M(W.cape, { side: THREE.DoubleSide, rough: .8 })); cm.position.y = -.33; cm.scale.set(.9, 1, .82); cm.castShadow = true; cape.add(cm);
    cg.userData.base = Float32Array.from(cp.array); P.capeCloth = cm;
    const hemPts = []; for (let i = 0; i <= 40; i++) { const th = ts + tl * i / 40, k = 1 + Math.sin(th * 9) * .045; hemPts.push(new THREE.Vector3(Math.sin(th) * .38 * .9 * k, -.66 - Math.abs(Math.sin(th * 4.5)) * .02, Math.cos(th) * .38 * .82 * k)); }
    const hem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hemPts), 60, .012, 5), M(W.trim, { rough: .5 })); cape.add(hem);
    hem.geometry.userData.base = Float32Array.from(hem.geometry.attributes.position.array); P.capeHem = hem;
    const mantle = new THREE.Mesh(new THREE.TorusGeometry(.2, .045, 8, 28, Math.PI * 1.3), M(W.cape, { rough: .8 })); mantle.rotation.set(Math.PI / 2, 0, Math.PI * .85); mantle.scale.set(1, .85, 1); mantle.position.y = -.01; cape.add(mantle);
    // sash over the right shoulder to the left hip, following the torso
    const prof = [[0, 0], [.02, .2], [.14, .24], [.32, .23], [.5, .27], [.6, .25], [.66, .14]];
    const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i][0]) { const [y0, r0] = prof[i - 1], [y1, r1] = prof[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0); } return .14; };
    const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14, y = .64 - t * .56, x = .17 - t * .37, r = rAt(y) + .02; pts.push(new THREE.Vector3(x, y, Math.sqrt(Math.max(.0004, r * r - x * x)) * .72 + .012)); }
    const backPts = pts.map(p => new THREE.Vector3(p.x, p.y, -p.z)).reverse();
    for (const ps of [pts, backPts]) hips.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ps), 30, .02, 6), M(W.trim === '#eaf4fb' ? '#2f6f9f' : '#8a3a2a', { rough: .7 })));
    const mid = pts[5], med = new THREE.Group(); med.position.set(mid.x, mid.y, mid.z + .012); med.rotation.y = Math.atan2(mid.x, .3) * .6; hips.add(med);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .014, 24), M('#d9b25a', { metal: .7, rough: .3 })); disc.rotation.x = Math.PI / 2; med.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.05, .007, 6, 24), M('#f2d27a', { metal: .7, rough: .25 })); med.add(ring);
    if (W.emblem === 'stone') { const hx = new THREE.Mesh(new THREE.CylinderGeometry(.03, .032, .01, 6), M('#8a8578', { rough: .8 })); hx.rotation.x = Math.PI / 2; hx.position.z = .01; med.add(hx); }
    else for (let k = 0; k < 3; k++) { const rr = new THREE.Mesh(new THREE.TorusGeometry(.012 + k * .011, .0035, 4, 20), M('#7fc8f0', { emissive: '#3aa0e0', ei: .25 })); rr.position.z = .009; med.add(rr); }
    P._sashParts = hips.children.slice(P._sash0);
    for (const arm of P.arms) { const el = arm.userData.elbow;
      const br = new THREE.Mesh(new THREE.CylinderGeometry(.066, .061, .1, 18), M('#5a3a24', { rough: .55 })); br.position.y = -.13; el.add(br);
      for (const yy of [-.085, -.175]) { const st = new THREE.Mesh(new THREE.TorusGeometry(.064, .005, 4, 18), M('#c9a66b', { rough: .6 })); st.rotation.x = Math.PI / 2; st.position.y = yy; el.add(st); } }
  }
  // every piece drawn in the hair colour (but not brows or beard) gets the strand material
  const hairHex = new THREE.Color(L.hair).getHex();
  root.traverse(o => { const m = o.material; if (o.isMesh && m && m.isMeshStandardMaterial && !m.transparent && m.roughness === .8 && m.color.getHex() === hairHex) o.material = hairMat(L.hair); });
  // woven cloth grain on shirts, trousers and coats (and their folds)
  const clothKinds = new Map(); const addK = (c, k) => { if (!c || c === true) return; const h = new THREE.Color(c).getHex(); if (!clothKinds.has(h)) clothKinds.set(h, k); clothKinds.set(new THREE.Color(c).multiplyScalar(.9).getHex(), k); };
  addK(L.coat ? (L.coat === true ? '#f6f4ee' : L.coat) : null, 2); addK(L.jacket, 1); addK(L.pants, L.skirt ? 0 : 1); addK(L.shirt, 0); addK(L.hood, 2);
  // the rest of the fabric gets the same treatment: second-colour shirt panels, collars, cuffs and aprons (cotton),
  // satchels and backpacks (heavy twill canvas), and vests and capes (soft wool), so no cloth reads as plain plastic
  addK(L.shirt2, 0); addK(L.bag, 1); addK(L.vest, 2); if (L.wardenGear) addK(L.wardenGear.cape, 2);
  root.traverse(o => { const m = o.material; if (!o.isMesh || !m || !m.isMeshStandardMaterial || m.transparent || m.userData.hair || m.metalness > 0 || m.roughness !== .62) return; const k = clothKinds.get(m.color.getHex()); if (k !== undefined) o.material = clothMat(m, k); });
  // Warden capes and their mantles are drawn rougher than other cloth, so they are matched by their own colour
  if (L.wardenGear && L.wardenGear.cape) { const ch = new THREE.Color(L.wardenGear.cape).getHex();
    root.traverse(o => { const m = o.material; if (o.isMesh && m && m.isMeshStandardMaterial && !m.userData.cloth && !m.transparent && m.color.getHex() === ch) o.material = clothMat(m, 2); }); }
  // warm living skin on face, ears, neck, arms and hands
  const skinHex = new THREE.Color(L.skin).getHex();
  root.traverse(o => { const m = o.material; if (!o.isMesh || !m || !m.isMeshStandardMaterial || m.transparent || m.metalness > 0 || m.userData.noRimSwap || m.userData.cloth || m.userData.hair || m.roughness !== .62 || m.color.getHex() !== skinHex) return; o.material = skinMat(m, !!L.freckles); });
  // coat tails and skirts ripple at the hem in the breeze and flare out more when walking or running
  P.clothU = { uT: { value: 0 }, uA: { value: .01 } };
  for (const cm of [P.coatM, P.skirtM]) { if (!cm || !cm.material) continue;
    const src = cm.material, m = src.clone(); m.userData = { ...src.userData }; const prev = src.onBeforeCompile, pkey = src.customProgramCacheKey ? src.customProgramCacheKey() : '';
    const top = cm === P.coatM ? .31 : .18, len = cm === P.coatM ? .62 : .36;
    m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); sh.uniforms.uCT = P.clothU.uT; sh.uniforms.uCA = P.clothU.uA;
      sh.vertexShader = 'uniform float uCT;\nuniform float uCA;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { float hem = clamp((${top.toFixed(2)} - position.y) / ${len.toFixed(2)}, 0.0, 1.0); hem *= hem;
          float a = atan(position.z, position.x);
          float w = sin(uCT * 2.4 + a * 3.0) * 0.6 + sin(uCT * 3.7 - a * 5.0) * 0.4;
          vec2 rad = normalize(position.xz + vec2(1e-4));
          transformed.xz += rad * (w * 0.5 + 0.6) * uCA * hem; transformed.y += w * uCA * 0.3 * hem; }`); };
    m.customProgramCacheKey = () => pkey + '_hem1'; cm.material = m; }
  // buttons go on last, once everything that lies on the shirt front is in place
  if (!L.coat && !L.jacket) shirtButtons(hips, L);
  // the collar is built last, after the fabric pass, so it gets its own cotton weave here to match the shirt
  if (!L.coat && !L.jacket && !L.hood) { const sc = shirtCollar(hips, L); if (sc && sc.material && sc.material.isMeshStandardMaterial && !sc.material.userData.cloth) sc.material = clothMat(sc.material, 0); }
  const keep = new Set(); for (const v of Object.values(P)) for (const o of [].concat(v)) if (o && o.isObject3D) keep.add(o);
  mergeStatic(root, keep);
  // the face gets its own skin variant (forehead and chin sheen, rosy cheeks, under-eye shade) on the merged head skin
  for (const o of P.head.children) { const m = o.material; if (!o.isMesh || !m || !m.userData.skinSrc || m.userData.ear || m.userData.hand || o.geometry.type !== 'BufferGeometry') continue;
    const src = m.userData.skinSrc; if (src.userData.ear || src.userData.hand) continue; const base = skinMat(src, !!L.freckles, true, !!L.age);
    // each person gets their own copy of the face material (same shader program) so sweat can build up on one face only
    const fm = base.clone(); P.sweatU = { value: 0 }; fm.onBeforeCompile = (sh, r) => { base.onBeforeCompile(sh, r); sh.uniforms.uSweat = P.sweatU; };
    fm.customProgramCacheKey = base.customProgramCacheKey; fm.userData = { noRimSwap: true, skinSrc: src, rim: true, sweat: true }; o.material = fm; }
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; if (!o.material.transparent && o.material.isMeshStandardMaterial && !o.material.userData.hair && !o.material.userData.cloth && !o.material.userData.noRimSwap) o.material = rimShared(o.material); } });
  root.add(contactShadow(.5 * sc, .34));
  MID = false;
  root.userData.rig = P;
  // the old ranger leans on a carved wooden walking cane held in the left hand
  if (lookId === 'elder') { const el = P.arms[0].userData.elbow, cane = new THREE.Group(); cane.position.set(0, -.25, .035); el.add(cane); P.cane = cane;
    const wood = M('#6a4a2e', { rough: .7 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.013, .011, CANE_LEN, 8), wood); shaft.position.y = -CANE_LEN / 2 + .02; cane.add(shaft);
    const crook = new THREE.Mesh(new THREE.TorusGeometry(.04, .013, 6, 14, Math.PI * 1.1), wood); crook.position.set(0, .03, .035); crook.rotation.y = Math.PI / 2; cane.add(crook);
    for (let k = 0; k < 3; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(.0135, .003, 4, 12), M('#4a3220', { rough: .6 })); ring.rotation.x = Math.PI / 2; ring.position.y = -.12 - k * .2; cane.add(ring); }
    blob('#2a2420', .014, .012, .014, 0, -CANE_LEN + .02, 0, cane, { noShadow: true, tiny: true }); }
  P.hasWatch = !!(WATCH[lookId] && !L.gloves);
  // a hand lantern carried after dark: brass cap and base, a warm glowing glass with a flame inside, a wire handle and a soft halo
  if (LANTERN[lookId]) {
    const el = P.arms[1].userData.elbow, lg = new THREE.Group(); lg.position.set(0, -.255, .04); el.add(lg); lg.visible = false; P.lantern = lg;
    const brass = new THREE.MeshStandardMaterial({ color: '#b08a3e', metalness: .75, roughness: .35 });
    const bail = new THREE.Mesh(new THREE.TorusGeometry(.03, .003, 5, 16, Math.PI), brass); bail.position.y = -.03; lg.add(bail);
    const capP = []; for (let i = 0; i <= 8; i++) { const a = i / 8; capP.push(new THREE.Vector2(.004 + Math.sin(a * Math.PI * .5) * .036, -.03 - a * .03)); }
    const cap = new THREE.Mesh(new THREE.LatheGeometry(capP, 16), brass); lg.add(cap);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(.034, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#ffb347', emissiveIntensity: 1.4, transparent: true, opacity: .82, roughness: .1 })); glass.scale.set(1, 1.25, 1); glass.position.y = -.1; lg.add(glass); P.lanternGlass = glass;
    const flame = new THREE.Mesh(SPH_TINY, new THREE.MeshBasicMaterial({ color: '#fff2c4' })); flame.scale.set(.008, .016, .008); flame.position.y = -.1; lg.add(flame); P.lanternFlame = flame;
    for (let k = 0; k < 4; k++) { const ba = new THREE.Mesh(new THREE.CylinderGeometry(.0025, .0025, .085, 5), brass); const a = k / 4 * Math.PI * 2; ba.position.set(Math.cos(a) * .036, -.1, Math.sin(a) * .036); lg.add(ba); }
    const base = new THREE.Mesh(new THREE.TorusGeometry(.03, .006, 6, 18), brass); base.rotation.x = Math.PI / 2; base.position.y = -.145; lg.add(base);
    const baseD = new THREE.Mesh(new THREE.CylinderGeometry(.03, .026, .012, 16), brass); baseD.position.y = -.15; lg.add(baseD);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffcf7a', transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(.55); halo.position.y = -.1; lg.add(halo); P.lanternHalo = halo;
    lg.traverse(o => { if (o.isMesh) o.castShadow = false; });
  }
  // the ranger's folded paper map, taken out now and then to check the way
  if (lookId === 'player') {
    const geo = new THREE.PlaneGeometry(.36, .26, 6, 2), pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) { const col = Math.round((pa.getX(i) + .18) / .06); pa.setZ(i, (col % 2) * .012 + Math.abs(pa.getY(i)) * .03); }
    geo.computeVertexNormals();
    const mp = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: paperMapTex(), roughness: .9, side: THREE.DoubleSide }));
    mp.position.set(0, .4, .3); mp.rotation.x = -1.0; mp.castShadow = false; mp.visible = false; hips.add(mp); P.paperMap = mp;
  }
  if (MH.ready && MH_LOOKS[lookId]) attachMH(P, L, lookId);
  return P;
}
// the realistic body: the old figure stays as an invisible rig that every pose still drives, and the props it
// carries move onto the new body's bones
const _mhKind = { shirt: 0, pants: 1, shoes: 0, coat: 2 };
function attachMH(P, L, lookId) {
  let H = null;
  try { H = buildMH(L, lookId, (hex, kind) => { const m = M(hex, { rough: kind === 'shoes' ? .55 : .85 }).clone(); m.side = THREE.DoubleSide; return kind === 'shoes' ? m : clothMat(m, _mhKind[kind]); }); }
  catch (e) { console.warn('people: realistic body failed, keeping the old figure', e); return; }
  if (!H) return;
  H.k = 1; P.mh = H; P.mhOld = { hips: P.hips.position.clone(), armQ: [new THREE.Quaternion(), new THREE.Quaternion()] };
  const keep = new Set([P.bagG, P.paperMap, P.lantern].filter(Boolean));
  const hideIn = (o) => { if (keep.has(o)) return; if (o.isMesh || o.isSprite || o.isLine || o.isPoints) { o.layers.set(31); o.castShadow = false; } for (const c of o.children) hideIn(c); };
  hideIn(P.hips);
  P.body.add(H.B.root);
  const p = H.parts, J = (n) => H.B.shape.joints[H.B.sk.BI[n]];
  const put = (o, bone, x, y, z) => { if (!o) return; o.parent && o.parent.remove(o); o.position.set(x, y, z); bone.add(o); };
  // backpack against the shoulder blades, the folded map in front of the chest, the lantern in the right hand
  if (P.bagG) { const sj = J('spine'), sh = J('L.sh'); put(P.bagG, p.spine, 0, sh.y - sj.y - .06, -.15); P.bagY0 = P.bagG.position.y; P.bagG.scale.setScalar(.8); }
  if (P.paperMap) { const hj = J('hips'), sh = J('L.sh'); put(P.paperMap, p.hips, 0, sh.y - hj.y - .18, .3); P.paperMap.scale.setScalar(.85); }
  if (P.lantern) { const wj = J('R.wr'), ej = J('R.el'); put(P.lantern, p.R.el, 0, wj.y - ej.y - .03, .03); }
  if (P.breathM && H.B.globes && H.B.globes.length === 2) { const gy = H.B.globes[0].position.y, gz = H.B.globes[0].position.z, bf = new THREE.Group(); bf.scale.setScalar(.5); bf.position.set(0, gy - .075, gz - .085); p.head.add(bf); P.breathM.layers.set(0); P.breathM.parent && P.breathM.parent.remove(P.breathM); bf.add(P.breathM); }
  // the elder's walking cane goes into the new left hand
  if (P.cane) { const wj = J('L.wr'), ej = J('L.el'); put(P.cane, p.L.el, 0, wj.y - ej.y - .035, .03); P.cane.scale.y = (wj.y - .015) / CANE_LEN; P.cane.traverse(q => { if (q.isMesh) { q.layers.set(0); q.castShadow = true; } }); }
  // head props (glasses, mask, hood, sun hat, earrings) were made for the old round head: they move onto the new
  // head in a frame that maps the old eye line and face onto this face, so they sit where the eyes and nose are
  const G = H.B.globes; if (P._headProps && P._headProps.length && G && G.length === 2) {
    const ey = (G[0].position.y + G[1].position.y) / 2, ez = (G[0].position.z + G[1].position.z) / 2, ex = Math.abs(G[0].position.x - G[1].position.x) / 2;
    const sx = ex / .07, sy = .5, sz = .5, fr = new THREE.Group(); fr.name = 'headProps';
    fr.scale.set(sx, sy, sz); fr.position.set(0, ey - .13 * sy, ez - .16 * sz); p.head.add(fr);
    for (const o of P._headProps) { o.parent && o.parent.remove(o); fr.add(o); o.traverse(q => { if (q.isMesh || q.isSprite) { q.layers.set(0); q.castShadow = q.castShadow && q.geometry && q.geometry.boundingSphere ? true : q.castShadow; } }); }
    if (P.glassesG && P.glassesG.parent === fr) { /* glasses keep their own slide for the push-up idle */ }
  }
  // the Warden cape, sash and Crest medallion: moved onto the new body's hips, shrunk to its shoulders and chest
  if (P.cape) { const wrap = new THREE.Group(); wrap.name = 'wardenGear'; const hj = J('hips'), sh = J('L.sh'); const ky = (sh.y - hj.y + .03) / .62; wrap.scale.set(.66, ky, .64); wrap.position.set(0, -.04 * ky, .005); p.hips.add(wrap);
    const items = [P.cape].concat((P._sashParts || []).filter(o => o !== P.cape));
    for (const o of items) { if (!o) continue; o.parent && o.parent.remove(o); wrap.add(o); o.traverse(q => { if (q.isMesh) q.layers.set(0); }); } }
}
const LANTERN = { player: 1, elder: 1, mom: 1, trader: 1, camper: 1, hiker: 1 };
let _paperTex = null;
function paperMapTex() {
  if (_paperTex) return _paperTex; const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (c) { c.width = 128; c.height = 96; const g = c.getContext('2d');
    if (g && g.fillRect) { g.fillStyle = '#e8dbb4'; g.fillRect(0, 0, 128, 96);
      const blot = (x, y, r, col) => { g.fillStyle = col; g.beginPath && g.beginPath(); if (g.ellipse) { g.ellipse(x, y, r, r * .7, .4, 0, Math.PI * 2); g.fill(); } };
      blot(84, 58, 18, '#9ec5d8'); blot(30, 30, 16, '#a9c98a'); blot(50, 74, 12, '#a9c98a'); blot(100, 20, 10, '#c9c2b0');
      if (g.setLineDash) g.setLineDash([4, 3]); g.strokeStyle = '#8a5a34'; g.lineWidth = 2; if (g.beginPath) { g.beginPath(); g.moveTo(10, 80); g.lineTo(40, 60); g.lineTo(60, 40); g.lineTo(96, 24); g.stroke(); }
      g.strokeStyle = 'rgba(120,90,50,.35)'; g.lineWidth = 1; if (g.setLineDash) g.setLineDash([]); for (let x = 21; x < 128; x += 21) { g.beginPath && g.beginPath(); g.moveTo && g.moveTo(x, 0); g.lineTo && g.lineTo(x, 96); g.stroke && g.stroke(); } } }
  _paperTex = c ? new THREE.CanvasTexture(c) : new THREE.Texture(); return _paperTex;
}
let _haloTex = null;
function haloTex() {
  if (_haloTex) return _haloTex; const c = typeof document !== 'undefined' ? document.createElement('canvas') : null; if (c) { c.width = c.height = 64; const g = c.getContext('2d'); if (g && g.createRadialGradient) { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,230,170,1)'); gr.addColorStop(.35, 'rgba(255,190,110,.45)'); gr.addColorStop(1, 'rgba(255,170,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } }
  _haloTex = c ? new THREE.CanvasTexture(c) : new THREE.Texture(); return _haloTex;
}
// speed: 0 stand, ~0.5 walk, 1 run
const AK = [.5, .7, -1.2, -.75];
const STRAP = [.05, -.6, -.2, -1.9];
const CLASP = [-.1, 1, .65, -.3];
const COUGH = [-1.9, -.4, -.55, -1.1];
const SPECS = [-2.5, -.3, -.55, -.4];
export function animatePerson(P, dt, speed = 0, extra = {}) {
  // light headset step: small add-ons only within a few metres, and people past 26 m (deep in the haze, with the far
  // view cut at 150 m) left out entirely; the player is always drawn in full
  { const d2 = P === HQ.player ? 0 : P.root.position.distanceToSquared(HQ.cam), near = HQ.tier > 0 || d2 < 30, far = HQ.tier === 0 && d2 > 680, k = HQ.tier * 4 + (near ? 1 : 0) + (far ? 2 : 0);
    if (P._hq !== k) { P._hq = k; P.root.traverse(o => { if (!o.isMesh && !o.isSprite) return; const det = o.userData.mhDetail || o.name === 'hair-cards'; if (!far && !det && o.userData.lm0 === undefined) return;
      if (o.userData.lm0 === undefined) o.userData.lm0 = o.layers.mask; o.layers.mask = far || (det && !near) ? 1 << 30 : o.userData.lm0; }); } }
  P.t += dt;
  if (P.lantern) { const on = !!P.lanternOn && extra.throw == null && !extra.wave; P.lanternK = (P.lanternK || 0) + ((on ? 1 : 0) - (P.lanternK || 0)) * Math.min(1, dt * 4); P.lantern.visible = P.lanternK > .02;
    if (P.lantern.visible) { const fl = .85 + Math.sin(P.t * 17) * .08 + Math.sin(P.t * 29) * .05; P.lanternGlass.material.emissiveIntensity = 1.4 * fl; P.lanternFlame.scale.set(.008, .016 * fl, .008); P.lanternHalo.material.opacity = .5 * fl * P.lanternK; P.lanternHalo.scale.setScalar(.5 + .06 * fl); P.lantern.scale.setScalar(Math.min(1, P.lanternK * 1.3)); } }
  if (P.clothU) { P.clothU.uT.value = P.t; const ca = .008 + Math.min(1, speed) * .03; P.clothU.uA.value += (ca - P.clothU.uA.value) * Math.min(1, dt * 4); }
  // soaked below the knee: wading at the lake shore darkens trouser legs, socks and shoes and gives them a wet
  // sheen; bare legs stay as they are; it dries back slowly once out of the water
  // dusty shoes: a long walk on dry trails and dirt leaves the shoes and sole edges coated in pale dust, matte
  // and lighter; wading at the shore washes it off, and wet shoes stay clean
  const pw = Math.max(0, Math.min(1, P.wet || 0)), pd = Math.max(0, Math.min(1, P.dust || 0));
  if (Math.abs(pw - (P._wetN ?? 0)) > .015 || Math.abs(pd - (P._dustN ?? 0)) > .015 || (pw === 0 && P._wetN > 0) || (pd === 0 && P._dustN > 0)) { P._wetN = pw; P._dustN = pd;
    if (!P._wetMats) { P._wetMats = []; const cache = new Map();
      P.legs.forEach(lg => { const kn = lg.userData.knee; if (kn) kn.traverse(o => { if (!o.isMesh || o.userData.isShadow) return; const m = o.material;
        if (!m || m.transparent || !m.color || m.roughness === undefined) return;
        if (Math.abs(m.color.r - P.skinC.r) + Math.abs(m.color.g - P.skinC.g) + Math.abs(m.color.b - P.skinC.b) < .03) return;
        let shoe = false; for (let q = o; q && q !== kn; q = q.parent) if (q === lg.userData.ankle) shoe = true;
        const ck = m.uuid + (shoe ? 's' : ''); let c = cache.get(ck); if (!c) { c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; cache.set(ck, c); P._wetMats.push({ m: c, c: m.color.clone(), r: m.roughness, shoe }); }
        o.material = c; }); }); }
    const dk = pd * (1 - pw); if (!P._dustC) P._dustC = new THREE.Color('#bba98a');
    for (const w of P._wetMats) { w.m.color.copy(w.c).multiplyScalar(1 - .32 * pw); w.m.roughness = w.r * (1 - .5 * pw);
      if (dk > 0) { const a = (w.shoe ? .42 : .12) * dk; w.m.color.lerp(P._dustC, a); w.m.roughness += (1 - w.m.roughness) * a; } } }
  if (P.fly) { const fm = P.fly.material.userData; fm.uT.value = P.t; fm.uA.value += ((.004 + Math.min(1, speed) * .011) - fm.uA.value) * Math.min(1, dt * 3); }
  P.walk += dt * (4 + speed * 7) * (speed > .02 ? 1 : 0);
  const w = P.walk, a = Math.min(1, speed * 1.4);
  const sw = Math.sin(w);
  // running form: longer strides with a high knee drive on the swing leg, arms pumping with elbows bent
  // near a right angle, loose fists, and the head held steady while the hips swing
  const run = THREE.MathUtils.smoothstep(speed, .6, .95); P.runK = run;
  const legAmp = (.7 + .25 * run) * a, kneeAmp = (.9 + .55 * run) * a;
  P.legs[0].rotation.x = sw * legAmp; P.legs[1].rotation.x = -sw * legAmp;
  P.legs[0].userData.knee.rotation.x = Math.max(0, -Math.cos(w)) * kneeAmp + run * .25 * Math.max(0, -sw);
  P.legs[1].userData.knee.rotation.x = Math.max(0, Math.cos(w)) * kneeAmp + run * .25 * Math.max(0, sw);
  // knees stay soft under the body's weight instead of locking straight, a little more when running
  P.legs.forEach(lg => { lg.userData.knee.rotation.x += a * (.1 + .14 * run); });
  const armAmp = (.6 + .35 * run) * a;
  P.arms[0].rotation.x = -sw * armAmp; P.arms[1].rotation.x = sw * armAmp;
  P.arms[0].rotation.z = -.08 - (1 - a) * .02; P.arms[1].rotation.z = .08 + (1 - a) * .02;
  // elbows bend more on the forward swing and open out on the back swing
  P.arms.forEach((arm, i) => arm.userData.elbow.rotation.x = -.25 - a * (.32 + .5 * Math.max(0, i ? -sw : sw)) * (1 - run) - run * (1.35 + .2 * Math.max(0, i ? -sw : sw)));
  // backpack straps: walking along with a backpack on, people now and then hook their hands round the shoulder
  // straps at the chest for a while, elbows down at their sides, instead of swinging their arms
  if (P.bagG) { P.strapT = (P.strapT ?? 4 + Math.random() * 6) - dt; if (P.strapT < 0) { P.strapT = 6 + Math.random() * 9; P.strapOn = !P.strapOn && Math.random() < .7; }
    const want = P.strapOn && a > .25 && run < .3 ? 1 : 0; P.strapK = (P.strapK || 0) + (want - (P.strapK || 0)) * Math.min(1, dt * 4);
    if (P.strapK > .01) { const k = P.strapK, ex = Math.sin(w * 2) * .03;
      P.arms.forEach((arm, i) => { const sg = i ? 1 : -1, E = arm.userData.elbow, j = i && P.cane ? 0 : 1;
        arm.rotation.x += (STRAP[0] + ex - arm.rotation.x) * k * j; arm.rotation.y += (sg * STRAP[1] - arm.rotation.y) * k * j; arm.rotation.z += (arm.rotation.z + sg * STRAP[2] - arm.rotation.z) * k * j; E.rotation.x += (STRAP[3] - E.rotation.x) * k * j; }); } }
  // standing still: breathing, a slow shift of weight from foot to foot, relaxed arm sway
  const idle = 1 - a, t = P.t, ph = P.phase ?? (P.phase = Math.random() * 6.28);
  const shift = Math.sin(t * .45 + ph);
  P.hips.position.y = .92 + Math.abs(Math.cos(w)) * .05 * a + Math.sin(t * 1.7) * .005 * idle - Math.abs(shift) * .008 * idle - a * (.01 + .018 * (P.runK || 0)); // sits down into the soft knees
  P.hips.position.x = shift * .018 * idle;
  P.hips.rotation.z = -shift * .025 * idle;
  P.hips.rotation.x = .14 * run;
  P.hips.rotation.y = sw * (.08 + .06 * run) * a;
  // turning on the spot: standing still and turning, people step round with small alternating steps (each foot
  // lifting a little in turn), the hips lag a touch behind the turn and the head leads into it
  { const ry = P.root.rotation.y; let dy = ry - (P._ry ?? ry); dy = Math.atan2(Math.sin(dy), Math.cos(dy)); P._ry = ry;
    const rate = dt > 1e-4 ? dy / dt : 0, want = a < .15 ? Math.min(1, Math.max(0, (Math.abs(rate) - .7) / 2.3)) : 0;
    P.turnK = (P.turnK || 0) + (want - (P.turnK || 0)) * Math.min(1, dt * (want > (P.turnK || 0) ? 14 : 6));
    if (Math.abs(rate) > .7) P.turnSg = Math.sign(rate);
    if (P.turnK > .01) { P.turnPh = (P.turnPh || 0) + dt * 10.5; const sp = Math.sin(P.turnPh), k = P.turnK, sg = P.turnSg || 1;
      for (let i = 0; i < 2; i++) { const lift = Math.max(0, i ? -sp : sp); P.legs[i].userData.knee.rotation.x += lift * .6 * k; P.legs[i].rotation.x -= lift * .3 * k; }
      P.hips.rotation.y -= sg * .14 * k; P.hips.position.y -= Math.abs(sp) * .006 * k; P.turnLead = sg * .2 * k; } else { P.turnPh = 0; P.turnLead = 0; } }
  // children skip instead of walking: a bouncy step-hop with the knees lifting high and the arms swinging wide,
  // and standing about they bounce up onto their toes now and then
  if (P.kid) { const sk = a * (1 - run * .5);
    if (sk > .02) { P.hips.position.y += Math.max(0, Math.sin(w * 2 + .6)) * .07 * sk; P.legs.forEach((lg, i) => { lg.userData.knee.rotation.x += Math.max(0, i ? Math.cos(w) : -Math.cos(w)) * .45 * sk; lg.rotation.x -= Math.max(0, i ? Math.cos(w) : -Math.cos(w)) * .2 * sk; });
      P.arms.forEach((arm, i) => { arm.rotation.x *= 1 + .5 * sk; arm.rotation.z += (i ? 1 : -1) * (.15 + Math.abs(Math.sin(w)) * .12) * sk; }); }
    P.toeT = (P.toeT ?? 3) - dt * idle; if (P.toeT < 0) { P.toeT = 3 + Math.random() * 4; P.toeP = 0; }
    if (P.toeP !== undefined && P.toeP < 1) { P.toeP += dt / .9; const tb = Math.max(0, Math.sin(Math.min(1, P.toeP) * Math.PI * 2)) * idle; P.hips.position.y += .035 * tb; P.legs.forEach(lg => { if (lg.userData.ankle) lg.userData.ankle.rotation.x += .5 * tb; }); } }
  // leaning into turns: moving round a bend the whole body banks in toward the turn, more when running, with
  // the head held a little more level than the body
  { const yaw = P.root.rotation.y, py = P.prevYaw ?? yaw; let dy = yaw - py; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); P.prevYaw = yaw;
    const want = Math.max(-.22, Math.min(.22, -(dy / Math.max(dt, 1e-3)) * a * (.05 + .07 * run)));
    P.bank = (P.bank || 0) + (want - (P.bank || 0)) * Math.min(1, dt * 6); if (P.body) P.body.rotation.z = P.bank; }
  // starting and stopping: the body tips forward from the feet to push off when speeding up and rocks back to
  // brake when pulling up from a run, then settles upright with a small sway
  { const acc = (speed - (P.prevSpeed ?? speed)) / Math.max(dt, 1e-3); P.prevSpeed = speed;
    const want = Math.max(-.16, Math.min(.12, acc * .09)); P.accV = (P.accV || 0) + ((want - (P.accLean || 0)) * 60 - (P.accV || 0) * 9) * Math.min(.05, dt);
    P.accLean = (P.accLean || 0) + P.accV * Math.min(.05, dt); if (P.body) P.body.rotation.x = P.accLean; }
  if (idle > .01) {
    P.legs[shift > 0 ? 1 : 0].userData.knee.rotation.x += Math.abs(shift) * .16 * idle;
    P.arms[0].rotation.x += Math.sin(t * 1.1 + ph) * .035 * idle; P.arms[1].rotation.x += Math.sin(t * 1.1 + ph + 1.3) * .035 * idle;
    P.arms[0].rotation.z -= (Math.sin(t * 1.7) * .5 + .5) * .02 * idle; P.arms[1].rotation.z += (Math.sin(t * 1.7) * .5 + .5) * .02 * idle;
  }
  // feet: kept level with the ground at rest; walking, the toe lifts as the heel strikes in front
  // and the heel peels up to push off behind
  P.legs.forEach(lg => { const an = lg.userData.ankle; if (!an) return; const hr = lg.rotation.x, kr = lg.userData.knee.rotation.x;
    an.rotation.x = -(hr + kr) * .75 - a * (.3 * Math.max(0, -hr) / .7 + .42 * Math.max(0, hr) / .7 * (1 - Math.min(1, kr * 1.5))); }); // the leading foot reaches heel first, toes up, never pointed
  // things that swing a beat behind the body: hair locks, a bun, the backpack, coat and skirt hems
  const hTurn = (P.head.rotation.y - (P.prevHeadY ?? P.head.rotation.y)) / Math.max(dt, 1e-3); P.prevHeadY = P.head.rotation.y;
  P.hairSwing = (P.hairSwing || 0) + ((-hTurn * .04) - (P.hairSwing || 0)) * Math.min(1, dt * 6);
  // loose hair has weight: each lock springs toward where the walk and turns push it, so it overshoots and
  // settles when someone stops or turns, bounces a little on each footfall, and stirs in passing gusts of breeze
  if (P.locks) { const h = Math.min(dt, .05), gust = Math.max(0, Math.sin(t * .37 + (P.phase || 0)) * Math.sin(t * .91 + 1.3)) * (.6 + .4 * Math.sin(t * 5.3));
    const step = a > .05 ? Math.max(0, -Math.cos(w * 2)) : 0;
    P.locks.forEach(lk => { const b0 = lk.userData.base, i = lk.userData.i, u = lk.userData;
      const tx = b0.x - a * .22 + Math.sin(w * 2 + i * .4) * .05 * a + Math.sin(t * 1.4 + i) * .02 - step * .06 * a - gust * .05;
      const tz = b0.z + Math.max(-.3, Math.min(.3, P.hairSwing)) + Math.sin(w + i) * .03 * a + gust * .07 * Math.sin(i * 1.7 + t * 2.1);
      if (u.rx === undefined) { u.rx = tx; u.rz = tz; u.vx = 0; u.vz = 0; }
      const k = 70 - (i % 3) * 12, d = 7;
      u.vx += ((tx - u.rx) * k - u.vx * d) * h; u.rx += u.vx * h; u.vz += ((tz - u.rz) * k - u.vz * d) * h; u.rz += u.vz * h;
      u.rx = Math.max(b0.x - .9, Math.min(b0.x + .6, u.rx)); u.rz = Math.max(b0.z - .6, Math.min(b0.z + .6, u.rz));
      lk.rotation.x = u.rx; lk.rotation.z = u.rz; }); }
  if (P.bunG) { P.bunG.position.y = .22 + Math.abs(Math.sin(w)) * .008 * a; P.bunG.rotation.z = Math.max(-.2, Math.min(.2, P.hairSwing)) * .6; }
  if (P.bagG) { P.bagG.rotation.z = 0; P.bagG.rotation.x = -Math.abs(Math.sin(w)) * .14 * a - a * .05; P.bagG.position.y = (P.bagY0 ?? .6) + Math.abs(Math.cos(w)) * .012 * a; }
  if (P.coatM) { P.coatM.scale.set(1 + a * .03, 1, .78 * (1 + a * .07)); P.coatM.rotation.z = Math.sin(w) * .035 * a; }
  if (P.skirtM) { P.skirtM.scale.set(1 + a * .04, 1, .8 * (1 + a * .05)); P.skirtM.rotation.z = Math.sin(w) * .05 * a; }
  if (P.cape) P.cape.rotation.x = a * .32 + Math.sin(t * (2.2 + a * 5) + ph) * (.025 + a * .05);
  // the cape is soft cloth, not a stiff shell: ripples run round and down it, growing toward the hem, a lazy
  // stir in the breeze standing still and quick rolling waves as they walk; the trimmed hem rides the same waves
  if (P.capeCloth && P.capeCloth.visible) { const amp = .012 + a * .03 + run * .02, sp = 1.6 + a * 4 + run * 3, tt = t * sp + ph;
    const wave = (th, low) => { const l2 = low * low; return [1 + l2 * amp * 2.2 * Math.sin(th * 6 - tt * 1.3) + l2 * amp * Math.sin(th * 11 + tt * .7), l2 * amp * .9 * Math.sin(th * 7 - tt * 1.1 + 1.3)]; };
    for (const [m, yOff, sx, sz] of [[P.capeCloth, -.33, 1, 1], [P.capeHem, 0, .9, .82]]) { if (!m) continue; const g = m.geometry, b = g.userData.base, pa = g.attributes.position, ar = pa.array;
      for (let i = 0; i < ar.length; i += 3) { const x = b[i], y = b[i + 1], z = b[i + 2], low = Math.max(0, Math.min(1.05, -(y + yOff) / .66)), w = wave(Math.atan2(x / sx, z / sz), low); ar[i] = x * w[0]; ar[i + 1] = y + w[1]; ar[i + 2] = z * w[0]; }
      pa.needsUpdate = true; if (m === P.capeCloth) g.computeVertexNormals(); } }
  if (P.torso) P.torso.scale.y = 1 + Math.sin(t * 1.7) * .014 * (idle + a * .3 + (P.puff || 0));
  P.puff = Math.max(0, (P.puff || 0) - dt * .12) + (speed > .8 ? dt * .25 : 0); if (P.puff > 1) P.puff = 1;
  // where the head looks: a person nearby if given, otherwise a glance around now and then
  P.lookT = (P.lookT ?? 2) - dt;
  if (P.lookT < 0) { P.lookT = 2.5 + Math.random() * 4; P.lookTo = Math.random() < .45 ? 0 : (Math.random() - .5) * 1.2; P.tiltTo = (Math.random() - .5) * .2; }
  const want = extra.lookAt != null ? Math.max(-1.1, Math.min(1.1, extra.lookAt)) : (P.lookTo || 0) * idle;
  P.lookY = (P.lookY || 0) + (want - (P.lookY || 0)) * Math.min(1, dt * 4);
  // looking back over the shoulder: past the neck's reach the shoulders and hips turn with it
  P.twistK = (P.twistK || 0) + ((extra.twist != null ? Math.sign(extra.twist) * Math.min(.4, Math.max(0, Math.abs(extra.twist) - 1.1)) : 0) - (P.twistK || 0)) * Math.min(1, dt * 5); P.hips.rotation.y += P.twistK;
  P.tilt = (P.tilt || 0) + (((extra.lookAt != null ? 0 : P.tiltTo) || 0) * idle - (P.tilt || 0)) * Math.min(1, dt * 3);
  P.head.rotation.y = -sw * .06 * a * (1 - run) - P.hips.rotation.y * run + (extra.look || 0) + P.lookY;
  P.head.rotation.z = P.tilt - (P.bank || 0) * .5;
  P.head.rotation.y += P.turnLead || 0;
  P.head.rotation.x = extra.lookAt != null ? -.05 : Math.sin(t * .6 + ph) * .03 * idle;
  // a small greeting nod
  // wiping the brow: having stopped after a hard run in the warm daytime, the back of the hand sweeps across the
  // forehead once, the head dipping a little and then lifting with a breath out (not in the snow, once per run)
  if ((P.puff || 0) < .15) P.wiped = false;
  { const wp = P.root.position, cold = Math.hypot(wp.x - 100, wp.z + 150) < 70;
    if (!P.wiped && P.puff > .55 && speed < .05 && _night < .3 && !cold && extra.throw == null && !extra.talk && !extra.wave && !(P.cheerT > 0) && !((P.lanternK || 0) > .3)) { P.wiped = true; P.wipeT = 1.4; } }
  if (P.wipeT > 0) { P.wipeT -= dt; const wp2 = 1 - Math.max(0, P.wipeT) / 1.4, k = Math.min(1, Math.sin(Math.PI * wp2) * 2.2), sw = THREE.MathUtils.smoothstep(wp2, .3, .7), R1 = P.arms[1], e1 = R1.userData.elbow;
    R1.rotation.x += (-2.35 - R1.rotation.x) * k; R1.rotation.z += (.75 - .55 * sw - R1.rotation.z) * k; e1.rotation.x += (-2.25 - e1.rotation.x) * k;
    P.head.rotation.x += (.12 * (1 - sw) - .1 * sw) * k; P.head.rotation.z -= .06 * k * (1 - sw); }
  // stargazing: on a clear night someone standing about now and then tips the head right back to look up at the
  // stars for a few seconds, eyes drifting across the sky, then looks back down
  P.starT = (P.starT ?? 6 + Math.random() * 10) - dt * (_night > .6 && speed < .05 && !extra.talk && extra.lookAt == null ? 1 : 0);
  if (P.starT < 0) { P.starT = 12 + Math.random() * 14; P.starP = 0; }
  if (P.starP !== undefined && P.starP < 1) { P.starP += dt / 4.5; const sk = Math.min(1, Math.sin(Math.min(1, P.starP) * Math.PI) * 2) * idle * (_night > .5 ? 1 : 0);
    P.head.rotation.x -= .55 * sk; P.head.rotation.y += Math.sin(t * .7) * .15 * sk; P.hips.rotation.x -= .04 * sk; P.starK = sk; } else P.starK = 0;
  // sleepy late at night: standing about after dark someone now and then rubs an eye with the knuckles of the
  // free hand in small circles, eyes shut, head dipping a little, then blinks it away
  P.rubT = (P.rubT ?? 10 + Math.random() * 12) - dt * (_night > .7 && speed < .05 && !extra.talk && extra.throw == null && !extra.wave && !(P.starK > .05) ? 1 : 0);
  if (P.rubT < 0) { P.rubT = 18 + Math.random() * 20; P.rubP = 0; P.rubArm = P.lantern && P.lantern.visible ? 0 : (P.cane ? 1 : (Math.random() < .5 ? 0 : 1)); if (P.rubArm === 0 && P.cane) P.rubP = 1; }
  if (P.rubP !== undefined && P.rubP < 1) { P.rubP += dt / 2.4; const rk = Math.min(1, Math.sin(Math.min(1, P.rubP) * Math.PI) * 2) * idle, A = P.arms[P.rubArm], E = A.userData.elbow, sg = P.rubArm ? 1 : -1;
    A.rotation.x += (-1.85 + Math.sin(t * 9) * .05 - A.rotation.x) * rk; A.rotation.z += (-sg * .57 - A.rotation.z) * rk; E.rotation.x += (-1.2 + Math.cos(t * 9) * .05 - E.rotation.x) * rk;
    const fs = E.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (1.2 - f.rotation.x) * rk; }); P.head.rotation.x += .1 * rk; P.head.rotation.z -= sg * .06 * rk; P.rubK = rk; } else P.rubK = 0;
  // a greeting nod from someone in a hat comes with a tip of the brim: the hand rises, pinches the brim and
  // dips it with the nod, then drops back (the free hand if the other holds a lantern or a cane)
  if (P.hasHat && P.nodT > .6 && !(P.tipT > 0) && extra.throw == null && !extra.talk) P.tipT = 1.15;
  if (P.nodT > 0) { P.nodT -= dt; const nk = 1 - Math.max(0, P.nodT) / .65; P.head.rotation.x += Math.sin(nk * Math.PI) * .2; }
  if (P.tipT > 0) { P.tipT -= dt; const tp = 1 - Math.max(0, P.tipT) / 1.15, k = Math.min(1, Math.sin(Math.PI * tp) * 1.8), ci = P.lantern && P.lantern.visible ? 0 : 1;
    if (!(ci === 0 && P.cane)) { const arm = P.arms[ci], el = arm.userData.elbow, sg = ci ? 1 : -1, dip = Math.max(0, Math.sin((tp - .3) / .4 * Math.PI)) * (tp > .3 && tp < .7 ? 1 : 0);
      arm.rotation.x += (-2.45 + .15 * dip - arm.rotation.x) * k; arm.rotation.z += (sg * .32 - arm.rotation.z) * k; el.rotation.x += (-2.05 - .12 * dip - el.rotation.x) * k;
      const fs = el.userData.fingers; if (fs) fs.forEach((f, j) => { f.rotation.x += ((j < 2 ? .9 : .5) - f.rotation.x) * k; });
      if (P.hatG) P.hatG.rotation.x = .12 * dip * k; } }
  // now and then, standing still: a stretch, rubbing the neck, shading the eyes to look far off,
  // a glance at the watch, or folding the arms for a while
  // shivering in the cold on Rimecrest: arms hugged tight and rubbing, shoulders hunched, a fine tremble
  { const wp = P.root.position, cold = Math.max(0, Math.min(1, (60 - Math.hypot(wp.x - 100, wp.z + 150)) / 25));
    const want = cold > .3 && idle > .8 && !extra.talk && extra.throw == null && !extra.wave ? cold : 0; P.shiverK = (P.shiverK || 0) + (want - (P.shiverK || 0)) * Math.min(1, dt * 3);
    const k = P.shiverK; if (k > .01) { const L0 = P.arms[0], R1 = P.arms[1], e0 = L0.userData.elbow, e1 = R1.userData.elbow, rub = Math.sin(t * 8.5) * .1;
      L0.rotation.x -= .55 * k; L0.rotation.z += .42 * k; e0.rotation.x -= (1.85 + rub) * k; R1.rotation.x -= .5 * k; R1.rotation.z -= .42 * k; e1.rotation.x -= (1.85 - rub) * k;
      P.hips.rotation.z += Math.sin(t * 47) * .007 * k; P.head.rotation.x += .1 * k; P.head.rotation.z += Math.sin(t * 43) * .012 * k;
      // every few seconds the hands come up cupped in front of the mouth to blow warm breath into them
      P.warmT = (P.warmT ?? 3) - dt; if (P.warmT < -2.4) P.warmT = 4 + Math.random() * 3;
      const wk = k * (P.warmT < 0 ? Math.min(1, Math.sin(Math.min(1, -P.warmT / 2.4) * Math.PI) * 2) : 0); P.warmK = wk;
      if (wk > .01) { [[R1, e1, 1], [L0, e0, -1]].forEach(([A, E, sg]) => { A.rotation.x += (-1.05 - A.rotation.x) * wk; A.rotation.z += (-sg * .78 - A.rotation.z) * wk; E.rotation.x += (-1.5 - E.rotation.x) * wk;
          const fs = E.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (.7 - f.rotation.x) * wk; }); }); P.head.rotation.x += .06 * wk; } } else P.warmK = 0; }
  const busyHands = extra.talk || extra.throw != null || extra.wave || extra.lookAt != null || (P.lanternK || 0) > .5 || (P.shiverK || 0) > .3;
  P.actT = (P.actT ?? (6 + Math.random() * 8)) - dt;
  if (!P.act && P.actT < 0) { P.actT = 7 + Math.random() * 9;
    if (idle > .95 && !busyHands) { const opts = ['stretch', 'neck', 'shade', 'cross', 'chin', 'scratch', 'yawn']; if (P.hasWatch) opts.push('watch', 'watch'); if (P.locks && P.locks.length && !P.noTuck) opts.push('tuck', 'tuck'); opts.push('pockets', 'akimbo', 'clasp'); if (!P.cane) opts.push('tap'); opts.push('cough'); if (P.glassesG) opts.push('specs', 'specs'); if (P.paperMap) opts.push('map'); if (P.bagG) opts.push('bag'); if (P.facingWater) opts.push('skip', 'skip', 'skip'); if (!P.cane && !P.skirt) opts.push('lace'); P.act = opts[Math.floor(Math.random() * opts.length)]; P.actP = 0; P.actLen = P.act === 'bag' ? 2.6 : P.act === 'skip' ? 2.2 : P.act === 'map' ? 5 : P.act === 'lace' ? 5.5 : P.act === 'pockets' ? 6 : P.act === 'akimbo' ? 4.5 : P.act === 'clasp' ? 5.5 : P.act === 'tap' ? 4.2 : P.act === 'cough' ? 2.4 : P.act === 'specs' ? 2.2 : P.act === 'tuck' ? 2.2 : P.act === 'cross' ? 4.5 : P.act === 'chin' ? 3.6 : P.act === 'watch' || P.act === 'scratch' ? 2.2 : 2.8; } }
  P.yawnK = 0; P.thinkK = 0;
  if (P.paperMap && P.act !== 'map') P.paperMap.visible = false;
  if (P.act) {
    P.actP += dt / P.actLen; if (P.actP >= 1 || busyHands) { P.act = null; P.akSide = undefined; }
    else { const k = Math.min(1, Math.sin(Math.PI * P.actP) * 1.7) * idle, L0 = P.arms[0], R1 = P.arms[1], e0 = L0.userData.elbow, e1 = R1.userData.elbow;
      if (P.act === 'stretch') { L0.rotation.z -= 2.5 * k; R1.rotation.z += 2.5 * k; e0.rotation.x -= .35 * k; e1.rotation.x -= .35 * k; P.head.rotation.x -= .22 * k; P.hips.rotation.x -= .05 * k; if (P.torso) P.torso.scale.y *= 1 + .03 * k; }
      else if (P.act === 'neck') { R1.rotation.x -= 2.3 * k; R1.rotation.z += .55 * k; e1.rotation.x -= 1.75 * k; P.head.rotation.x += .14 * k; P.head.rotation.z += .14 * k; }
      else if (P.act === 'shade') { R1.rotation.x -= 2.05 * k; R1.rotation.z += .15 * k; e1.rotation.x -= 2.0 * k; P.head.rotation.y += .35 * k; P.head.rotation.x -= .06 * k; }
      else if (P.act === 'watch') { L0.rotation.x -= 1.05 * k; L0.rotation.z += .35 * k; e0.rotation.x -= 1.55 * k; P.head.rotation.x += .32 * k; P.head.rotation.y -= .22 * k; }
      else if (P.act === 'chin') { R1.rotation.x -= 1.45 * k; R1.rotation.z += .12 * k; e1.rotation.x -= 2.25 * k; L0.rotation.x -= .5 * k; L0.rotation.z += .3 * k; e0.rotation.x -= 1.6 * k; P.head.rotation.z += .1 * k; P.head.rotation.x += .04 * k; P.head.rotation.y -= .12 * k; P.thinkK = k; }
      else if (P.act === 'scratch') { R1.rotation.x -= 2.65 * k; R1.rotation.z += .45 * k; e1.rotation.x -= (1.95 + Math.sin(t * 15) * .14) * k; P.head.rotation.z -= .12 * k; P.head.rotation.x += .08 * k; }
      else if (P.act === 'yawn') { R1.rotation.x -= 1.4 * k; R1.rotation.z += .08 * k; e1.rotation.x -= 2.2 * k; P.head.rotation.x -= .16 * k; P.yawnK = k; if (P.torso) P.torso.scale.y *= 1 + .02 * k; }
      // tucking the hair back: the hand comes up beside the face, the fingers sweep the side locks back behind
      // the ear with a small head tilt the other way, and the hair settles where it was pushed
      else if (P.act === 'tuck') { const sw = THREE.MathUtils.smoothstep(P.actP, .25, .6);
        R1.rotation.x -= 2.2 * k; R1.rotation.z += (.55 - .2 * sw) * k; e1.rotation.x -= (2.3 - .25 * sw) * k; P.head.rotation.z -= .1 * k; P.head.rotation.y += .1 * k;
        const fs = e1.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x = .25 * k + f.rotation.x * (1 - k); });
        P.locks.forEach(lk => { if (lk.position.x > .02) { lk.rotation.x -= .35 * sw * k; lk.rotation.z += .45 * sw * k; } }); }
      // hands in the pockets: both hands slide into the front pockets, elbows bent back a little and shoulders easy,
      // with a relaxed lean onto one foot (only the free hand for someone holding a cane)
      // hands on hips: both hands come to rest on the hips with the elbows out to the sides, a slight lean back,
      // the weight settling onto one leg and a small tilt of the head, held for a few seconds
      // pushing the glasses back up: a fingertip comes up to the bridge and nudges them up the nose, the head
      // tipping down a touch into it, then the hand drops and the glasses slowly slide back down a little
      else if (P.act === 'specs') { const p = P.actP, hk = Math.min(1, Math.sin(Math.PI * Math.min(1, p * 1.1)) * 2) * idle;
        R1.rotation.x += (SPECS[0] - R1.rotation.x) * hk; R1.rotation.y += (SPECS[1] - R1.rotation.y) * hk; R1.rotation.z += (SPECS[2] - R1.rotation.z) * hk; e1.rotation.x += (SPECS[3] - e1.rotation.x) * hk;
        const fs = e1.userData.fingers; if (fs) fs.forEach((f, j) => { f.rotation.x += ((j === 0 ? .05 : 1.1) - f.rotation.x) * hk; });
        P.head.rotation.x += .07 * hk; P.specsLift = Math.max(P.specsLift || 0, THREE.MathUtils.smoothstep(p, .38, .52)); }
      // a cough: the hand comes up loosely fisted in front of the mouth, two quick coughs jolt the head and
      // shoulders forward, then a little clearing of the throat and the hand drops back
      else if (P.act === 'cough') { const p = P.actP, hk = Math.min(1, Math.sin(Math.PI * Math.min(1, p * 1.15)) * 2.2) * idle;
        const jolt = Math.exp(-Math.pow((p - .34) / .035, 2)) + Math.exp(-Math.pow((p - .52) / .035, 2)) * .85 + Math.exp(-Math.pow((p - .72) / .04, 2)) * .3;
        R1.rotation.x += (COUGH[0] - R1.rotation.x) * hk; R1.rotation.y += (COUGH[1] - R1.rotation.y) * hk; R1.rotation.z += (COUGH[2] - R1.rotation.z) * hk; e1.rotation.x += (COUGH[3] - e1.rotation.x) * hk;
        const fs = e1.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (1.0 - f.rotation.x) * hk; });
        P.head.rotation.x += .16 * jolt; P.hips.rotation.x += .045 * jolt; if (P.torso) P.torso.scale.y *= 1 - .015 * jolt; P.coughK = jolt * idle; }
      // waiting about: one foot taps its toe up and down with the heel planted, in little bursts, while the
      // fingers of that hand drum on the thigh one after another and the head bobs faintly with the beat
      else if (P.act === 'tap') { const sd = P.akSide ?? (P.akSide = Math.random() < .5 ? 0 : 1), lg = P.legs[sd], an = lg.userData.ankle, tt = P.actP * P.actLen;
        const burst = Math.sin(tt * 1.3) > -.35 ? 1 : 0, beat = Math.max(0, Math.sin(tt * 11)) * burst * k;
        if (an) an.rotation.x -= beat * .38; P.hips.rotation.z += (sd ? -1 : 1) * .02 * k; P.head.rotation.x += beat * .025;
        const A = P.arms[sd], E = A.userData.elbow, fs = E.userData.fingers; A.rotation.z += (sd ? 1 : -1) * .06 * k;
        if (fs) fs.forEach((f, j) => { const ph = Math.max(0, Math.sin(tt * 11 - j * .9)); f.rotation.x += (.25 + ph * .55 * burst - f.rotation.x) * k; }); }
      // hands clasped behind the back: chin up, chest out, rocking gently from heel to toe while looking about
      else if (P.act === 'clasp') { const rk = Math.sin(P.actP * P.actLen * 1.7) * Math.min(1, k * 1.5);
        [[L0, e0, -1], [R1, e1, 1]].forEach(([A, E, sg], j) => { if (j === 0 && P.cane) return; A.rotation.x += (CLASP[0] - A.rotation.x) * k; A.rotation.y += (-sg * CLASP[1] - A.rotation.y) * k; A.rotation.z += (-sg * CLASP[2] - A.rotation.z) * k; E.rotation.x += (CLASP[3] - E.rotation.x) * k;
          const fs = E.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (.95 - f.rotation.x) * k; }); });
        P.hips.rotation.x += (-.03 + rk * .025) * k; P.hips.position.z += rk * .012 * k; P.head.rotation.x -= .07 * k; P.head.rotation.y += Math.sin(P.actP * 5.2) * .25 * k; }
      else if (P.act === 'akimbo') { const sd = P.akSide ?? (P.akSide = Math.random() < .5 ? -1 : 1);
        [[L0, e0, -1], [R1, e1, 1]].forEach(([A, E, sg], j) => { if (j === 0 && P.cane) return; A.rotation.z += sg * AK[0] * k; A.rotation.x += AK[1] * k; A.rotation.y += sg * AK[2] * k; E.rotation.x += (AK[3] - E.rotation.x) * k;
          const fs = E.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (.55 - f.rotation.x) * k; }); });
        P.hips.rotation.x -= .04 * k; P.hips.rotation.z += sd * .035 * k; P.hips.position.x += sd * .015 * k; P.head.rotation.z -= sd * .06 * k; }
      else if (P.act === 'pockets') { [[R1, e1, 1], [L0, e0, -1]].forEach(([A, E, sg], j) => { if (j === 1 && P.cane) return;
          A.rotation.x += .25 * k; A.rotation.z -= sg * .1 * k; E.rotation.x -= .5 * k;
          const fs = E.userData.fingers; if (fs) fs.forEach(f => { f.rotation.x += (1.1 - f.rotation.x) * k; }); });
        P.hips.position.x += .02 * k; P.hips.rotation.z -= .03 * k; P.head.rotation.z += .04 * k; }
      // tying a shoelace: down on one knee with the other foot forward, leaning over it with the head down and both
      // hands at the shoe, fingers working the laces, then back up
      else if (P.act === 'lace') { const kk = Math.min(1, Math.sin(Math.PI * P.actP) * 1.6) * idle, lean = .85 * kk;
        P.hips.position.y -= .46 * kk; P.hips.rotation.x += lean;
        const FL = P.legs[1], BL = P.legs[0];
        FL.rotation.x += (-1.45 - lean - FL.rotation.x) * kk; FL.userData.knee.rotation.x += (1.45 - FL.userData.knee.rotation.x) * kk;
        BL.rotation.x += (.1 - lean - BL.rotation.x) * kk; BL.userData.knee.rotation.x += (1.68 - BL.userData.knee.rotation.x) * kk;
        if (BL.userData.ankle) BL.userData.ankle.rotation.x += (.55 - BL.userData.ankle.rotation.x) * kk; if (FL.userData.ankle) FL.userData.ankle.rotation.x += (0 - FL.userData.ankle.rotation.x) * kk;
        [[R1, e1, 1], [L0, e0, -1]].forEach(([A, E, sg]) => { A.rotation.x += (-1.2 - A.rotation.x) * kk; A.rotation.z += (sg * .08 - A.rotation.z) * kk; E.rotation.x += (-.22 + Math.sin(t * 9 + sg) * .1 - E.rotation.x) * kk;
          const fs = E.userData.fingers; if (fs) fs.forEach((f, j) => { f.rotation.x += (.6 + Math.sin(t * 14 + j + sg) * .3 - f.rotation.x) * kk; }); });
        P.head.rotation.x -= .05 * kk; }
      // checking the paper map: it comes out and unfolds between both hands held at chest height, the head
      // tips down to read it with the eyes moving over it, then it folds away again
      else if (P.act === 'map') { R1.rotation.x -= .2 * k; R1.rotation.z -= .4 * k; e1.rotation.x -= 1.25 * k; L0.rotation.x -= .2 * k; L0.rotation.z += .4 * k; e0.rotation.x -= 1.25 * k;
        P.head.rotation.x += .38 * k; P.head.rotation.y += Math.sin(t * 1.3) * .08 * k; P.paperMap.visible = k > .2; P.paperMap.scale.set(Math.max(.05, (k - .2) / .8), 1, 1); }
      // skipping a stone across the lake: a low sidearm wind-up with the hips turned away and the knees bent,
      // then a quick whip of the arm across the body as the hips turn through, the stone let go flat and low
      else if (P.act === 'skip') { const p = P.actP, wind = THREE.MathUtils.smoothstep(p, 0, .42) * (p < .5 ? 1 : 0), whip = p >= .45 && p < .62 ? (p - .45) / .17 : 0, fol = p >= .62 ? 1 - THREE.MathUtils.smoothstep(p, .62, 1) : 0, fw = Math.max(whip, fol);
        R1.rotation.z += .95 * wind + .5 * whip * (1 - whip) * 2; R1.rotation.x += .45 * wind - 1.1 * fw; e1.rotation.x -= .55 * wind + .25 * fw;
        P.hips.rotation.y += -.4 * wind + .35 * fw; P.hips.position.y -= .06 * Math.max(wind, fw); P.legs.forEach(lg => { lg.userData.knee.rotation.x += .22 * Math.max(wind, fw); });
        L0.rotation.z -= .3 * wind; L0.rotation.x -= .25 * Math.max(wind, fw); P.head.rotation.y += .2 * wind;
        if (!P.skipDone && p >= .52) { P.skipDone = true; P.skipRelease = true; } if (p < .1) P.skipDone = false; }
      // checking the backpack: one hand reaches round behind to pat and rummage in the pack while the head turns
      // to look over the shoulder at it, the pack bumping as it is felt for
      else if (P.act === 'bag') { R1.rotation.x += (1.45 - R1.rotation.x) * k; R1.rotation.z += (-.4 - R1.rotation.z) * k; e1.rotation.x += (-1.6 + Math.sin(t * 10) * .12 - e1.rotation.x) * k; P.head.rotation.y += .7 * k; P.head.rotation.x += .1 * k; P.hips.rotation.y += .15 * k;
        if (P.bagG) P.bagG.rotation.z = Math.sin(t * 10) * .04 * k; }
      else if (P.act === 'cross') { L0.rotation.x -= .45 * k; L0.rotation.z += .32 * k; e0.rotation.x -= 1.75 * k; R1.rotation.x -= .55 * k; R1.rotation.z -= .32 * k; e1.rotation.x -= 1.75 * k; }
    } }
  if (P.mouth) {
    // speech: instead of a steady flapping, talking runs in syllables grouped into words and phrases with short
    // gaps and longer pauses between phrases, each syllable shaping the mouth: open "ah", wide "ee", rounded
    // "oh" and "oo", and lips pressed shut for m, b and p; the jaw, lower lip and chin follow the open sounds
    if (extra.talk) { const S = P.speech || (P.speech = { t: 0, syl: 0, word: 0, v: 5, mx: 1, my: 1, op: 0 });
      S.t -= dt;
      if (S.t <= 0) {
        if (S.syl > 0) { S.syl--; const r = Math.random(); S.v = r < .28 ? 0 : r < .48 ? 1 : r < .62 ? 2 : r < .74 ? 3 : r < .9 ? 4 : 0; S.t = .09 + Math.random() * .08; S.stress = Math.random() < .25; }
        else if (S.word > 0) { S.word--; S.syl = 1 + Math.floor(Math.random() * 3); S.v = 5; S.t = .06 + Math.random() * .07; }
        else { S.word = 2 + Math.floor(Math.random() * 5); S.syl = 0; S.v = 5; S.t = .28 + Math.random() * .4; } }
      const VIS = [[.95, 2.1, 1], [1.28, 1.0, .35], [.72, 1.7, .75], [.58, 1.15, .3], [1.0, .35, 0], [1, 1, 0]][S.v];
      const k = Math.min(1, dt * 24); S.mx += (VIS[0] - S.mx) * k; S.my += (VIS[1] - S.my) * k; S.op += (VIS[2] * (S.stress ? 1.15 : 1) - S.op) * k;
      P.mouth.scale.set(S.mx, S.my, 1); P.mouthIn.visible = S.op > .12; P.mouthIn.scale.set(.03 * Math.min(1.25, S.mx), .012 + S.op * .02, .01);
      if (S.stress && S.v === 0) P.head.rotation.x += .03 * S.op;
    } else { if (P.speech) { P.speech.op = 0; P.speech.syl = 0; P.speech.word = 0; } P.mouth.scale.set(1, 1, 1); P.mouthIn.visible = false; P.mouthIn.scale.set(.03, .012, .01); }
    // out of breath: having stopped after a hard run, people breathe hard for a while through a slightly open
    // mouth, the lips parting on each breath in and the shoulders lifting with it, slowing as they recover
    { const want = !extra.talk && speed < .1 && !(P.act === 'yawn') ? THREE.MathUtils.smoothstep(P.puff || 0, .35, .8) : 0;
      P.pantK = (P.pantK || 0) + (want - (P.pantK || 0)) * Math.min(1, dt * 3);
      if (P.pantK > .02) { const k = P.pantK; P.pantPh = (P.pantPh || 0) + dt * (3.2 + 3.5 * k); const br = .5 + .5 * Math.sin(P.pantPh);
        P.mouth.scale.set(1 - .12 * k, 1 + (.6 + 1.1 * br) * k, 1); P.mouthIn.visible = true; P.mouthIn.scale.set(.026, .012 + (.006 + .014 * br) * k, .01);
        P.arms.forEach(A => { if (A.userData.py0 === undefined) A.userData.py0 = A.position.y; A.position.y = A.userData.py0 + .007 * br * k; });
        P.head.rotation.x -= .03 * br * k; P.pantBr = br; }
      else P.arms.forEach(A => { if (A.userData.py0 !== undefined) A.position.y = A.userData.py0; }); }
    if (P.glassesG) { if (P.act !== 'specs') P.specsLift = Math.max(0, (P.specsLift || 0) - dt / 25); const sl = P.specsLift || 0; P.glassesG.position.set(0, .007 * sl - .003, .003 * sl); }
    if (P.act === 'cough' && P.coughK > .05 && !extra.talk) { const ck = Math.min(1, P.coughK); P.mouth.scale.set(1 - ck * .2, 1 + ck * 1.6, 1); P.mouthIn.visible = true; P.mouthIn.scale.set(.026, .012 + ck * .016, .01); }
    if (P.act === 'yawn' && P.yawnK > .05 && !extra.talk) { const yk = P.yawnK; P.mouth.scale.set(1 - yk * .3, 1 + yk * 3.2, 1); P.mouthIn.visible = true; P.mouthIn.scale.set(.026, .012 + yk * .03, .01); }
    // talking hands: people move between a few gestures as they speak: explaining with one hand, both hands open,
    // a hand to the chest, offering a hand forward, and a quick shrug with raised brows and a head tilt
    if (extra.talk) {
      P.tgT = (P.tgT ?? 0) - dt;
      if (P.tgT <= 0) { const G = ['explain', 'explain', 'both', 'chest', 'offer', 'shrug']; let n = G[Math.floor(Math.random() * G.length)]; if (n === P.tg) n = 'explain' === n ? 'both' : 'explain'; P.tg = n; P.tgT = n === 'shrug' ? 1.2 : 1.6 + Math.random() * 1.4; }
      const gk = Math.sin(t * 2.2) * .5 + .5, R1 = P.arms[1], L0 = P.arms[0];
      const TG = { explain: [[-.55 - gk * .35, .25, -1.1 - gk * .2], null], both: [[-.5 - gk * .08, .36, -1.25], [-.5 - gk * .08, -.36, -1.25]], chest: [[-.32, -.22, -1.95], null],
        offer: [[-1.05 - gk * .12, .12, -.4], null], shrug: [[-.22, .52, -1.45], [-.22, -.52, -1.45]] }[P.tg];
      const lr = (a, b) => a.map((v, i) => v + (b[i] - v) * Math.min(1, dt * 7));
      P.tgR = lr(P.tgR || [R1.rotation.x, R1.rotation.z, R1.userData.elbow.rotation.x], TG[0]);
      R1.rotation.x = P.tgR[0]; R1.rotation.z = P.tgR[1]; R1.userData.elbow.rotation.x = P.tgR[2];
      if (P.cane) TG[1] = null; // the cane hand stays on the cane
      P.tgLk = (P.tgLk || 0) + ((TG[1] ? 1 : 0) - (P.tgLk || 0)) * Math.min(1, dt * 7);
      if (TG[1]) P.tgL = lr(P.tgL || TG[1], TG[1]);
      if (P.tgL && P.tgLk > .01) { const k = P.tgLk; L0.rotation.x = L0.rotation.x * (1 - k) + P.tgL[0] * k; L0.rotation.z = L0.rotation.z * (1 - k) + P.tgL[1] * k; L0.userData.elbow.rotation.x = L0.userData.elbow.rotation.x * (1 - k) + P.tgL[2] * k; }
      P.head.rotation.x += Math.sin(t * 4.1) * .04 + (P.tg === 'chest' ? .06 : 0);
      P.shrugK = (P.shrugK || 0) + ((P.tg === 'shrug' ? 1 : 0) - (P.shrugK || 0)) * Math.min(1, dt * 8); P.head.rotation.z += .12 * P.shrugK;
    } else { P.tgR = null; P.tgLk = 0; P.shrugK = 0; }
  }
  if (extra.throw != null) { const k = extra.throw; P.arms[1].rotation.x = -2.6 + k * 3.2; P.arms[1].rotation.z = .2; }
  if (extra.wave) { P.arms[1].rotation.z = 2.6 + Math.sin(P.t * 8) * .3; P.arms[1].rotation.x = 0; }
  // hands: relaxed curl, a fist while winding up a throw then fingers flick open, spread for a wave,
  // an open hand while talking, and the odd small finger movement at rest
  P.arms.forEach((arm, ai) => { const el = arm.userData.elbow, fs = el.userData.fingers; if (!fs) return;
    let curl = .38 + Math.sin(t * .9 + ai * 2 + ph) * .04 * idle, spread = 0;
    if ((P.strapK || 0) > .02) curl += (1.0 - curl) * P.strapK;
    if (ai === 1 && extra.throw != null) curl = extra.throw < .55 ? 1.35 : -.05;
    else if (ai === (P.cheerArm ?? 1) && (P.cheerK || 0) > .3) curl = 1.35;
    else if (ai === 1 && extra.wave) { curl = .05; spread = .14; }
    else if (ai === 1 && extra.talk) { if (P.tg === 'chest') { curl = .25; spread = .02; } else if (P.tg === 'both' || P.tg === 'offer' || P.tg === 'shrug') { curl = .06; spread = .12; } else { curl = .18 + Math.sin(t * 2.2) * .08; spread = .06; } }
    else if (ai === 0 && extra.talk && P.tgLk > .5) { curl = .08; spread = .1; }
    else if (a > .7) curl = .55 + .6 * (P.runK || 0);
    fs.forEach((fg, f) => { const want = curl + f * .05 * (curl > .2 ? 1 : 0); fg.rotation.x += (want - fg.rotation.x) * Math.min(1, dt * 12); fg.rotation.z = (f - 1.5) * spread; fg.userData.tip.rotation.x = Math.max(0, fg.rotation.x) * .9; });
    if (el.userData.thumb) el.userData.thumb.rotation.x = curl > 1 ? .7 : 0; });
  // blinks: a quick close and a slower reopening rather than a snap, now and then two in a row, and an
  // extra blink when the head swings round quickly (as people do when they turn to look)
  P.blinkT -= dt; let open = 1;
  if (P.blinkPh == null && Math.abs(hTurn) > 2.2 && P.blinkT > .4 && (P.turnBlinkCd ?? 0) <= 0) { P.blinkT = 0; P.turnBlinkCd = 1.5; }
  P.turnBlinkCd = (P.turnBlinkCd ?? 0) - dt;
  if (P.blinkT < 0 && P.blinkPh == null) P.blinkPh = 0;
  if (P.blinkPh != null) { P.blinkPh += dt; const ph = P.blinkPh, c1 = .065, hold = .03, o1 = .16;
    let shut; if (ph < c1) { const k = ph / c1; shut = k * k; } else if (ph < c1 + hold) shut = 1; else { const k = Math.min(1, (ph - c1 - hold) / o1); shut = 1 - (1 - (1 - k) * (1 - k)); }
    open = 1 - .92 * shut;
    if (ph >= c1 + hold + o1) { P.blinkPh = null; if (!P.dblDone && Math.random() < .15) { P.blinkT = .06; P.dblDone = true; } else { P.blinkT = 2 + Math.random() * 4; P.dblDone = false; } } }
  // facial expression: eases in and out so faces never snap
  if (P.exprT > 0) { P.exprT -= dt; if (P.exprT <= 0) P.expr = null; }
  const ex = P.expr || (extra.talk ? 'chat' : null);
  P.exprK = (P.exprK || 0) + ((ex ? 1 : 0) - (P.exprK || 0)) * Math.min(1, dt * 8);
  if (ex) P.exprShown = ex;
  const xe = P.exprShown, xk = P.exprK;
  let eyeY = 1, eyeX = 1, browY = 0, browR = 0, cheek = 0, mouthX = 1, mouthY = 1, frown = false, oh = 0;
  if (xe === 'happy') { eyeY = .55; cheek = 1; mouthX = 1.25; mouthY = 1.8; browY = .012; }
  else if (xe === 'surprised') { eyeY = 1.25; eyeX = 1.1; browY = .03; browR = -.1; mouthX = .55; oh = 1; }
  else if (xe === 'fierce') { eyeY = .7; browY = -.012; browR = .42; mouthX = 1.15; mouthY = .35; }
  else if (xe === 'sad') { eyeY = .8; browY = .008; browR = -.38; frown = true; mouthX = .9; }
  else if (xe === 'chat') { browY = .006 + Math.max(0, Math.sin(P.t * 3.1)) * .012; cheek = .4; }
  const lerp = (v) => 1 + (v - 1) * xk;
  // the upper lids follow the eyes down: looking down, the eyes narrow a little as the lids come with them
  const lidDown = 1 - .22 * Math.max(0, Math.min(1, -(P.eyeY || 0) / .12));
  P.eyes.forEach(e => { e.scale.y = (open < 1 ? Math.min(open, lerp(eyeY)) : lerp(eyeY)) * lidDown; e.scale.x = lerp(eyeX); });
  if (P.yawnK > .05) P.eyes.forEach(e => { e.scale.y *= 1 - .8 * P.yawnK; });
  if (P.rubK > .05) P.eyes.forEach(e => { e.scale.y *= 1 - .9 * P.rubK; });
  // light in the eyes: pupils open wide after dark and close down in daylight (and widen in surprise);
  // facing a low bright sun, people squint with the brows drawn down and the cheeks pushed up
  P.head.getWorldDirection(_hFwd);
  const sunK = (1 - _night) * THREE.MathUtils.smoothstep(_hFwd.dot(_sunD), .25, .85) * (1 - (P.yawnK || 0));
  P.squintK = (P.squintK || 0) + (sunK - (P.squintK || 0)) * Math.min(1, dt * 3);
  const pupT = (.8 + .62 * THREE.MathUtils.smoothstep(_night, .3, .9) - .1 * P.squintK) * (xe === 'surprised' ? 1 + .22 * xk : 1);
  P.pupilK = (P.pupilK ?? pupT) + (pupT - (P.pupilK ?? pupT)) * Math.min(1, dt * 1.5);
  P.eyes.forEach(e => { const pu = e.children[2]; if (pu) { if (!pu.userData.s0) pu.userData.s0 = pu.scale.clone(); pu.scale.set(pu.userData.s0.x * P.pupilK, pu.userData.s0.y * P.pupilK, pu.userData.s0.z); }
    if (P.squintK > .02 && open >= 1) e.scale.y *= 1 - .3 * P.squintK; });
  // gaze: small quick darts between points, eyes leading where the head is about to turn
  P.sacT = (P.sacT ?? 1) - dt;
  if (P.sacT < 0) { P.sacT = .5 + Math.random() * 2; const far = extra.lookAt != null ? .06 : .2; P.gx = (Math.random() - .5) * 2 * far; P.gy = (Math.random() - .5) * far * .8; }
  const lead = extra.lookAt != null ? 0 : Math.max(-.15, Math.min(.15, ((P.lookTo || 0) * idle - (P.lookY || 0)) * .9));
  P.eyeX = (P.eyeX || 0) + (((P.gx || 0) + lead) - (P.eyeX || 0)) * Math.min(1, dt * 22); P.eyeY = (P.eyeY || 0) + ((P.gy || 0) + ((P.thinkK || 0) + (P.starK || 0)) * .11 - (P.eyeY || 0)) * Math.min(1, dt * 22);
  const ex2 = Math.max(-.26, Math.min(.26, P.eyeX)); P.eyes.forEach(e => { e.rotation.y = (e.userData.y0 || 0) + ex2; e.rotation.x = -Math.max(-.12, Math.min(.12, P.eyeY)); });
  if (P.brows) P.brows.forEach(bg => { bg.position.y = .19 + browY * xk + .012 * (P.shrugK || 0); bg.rotation.z = bg.userData.s * browR * xk - bg.userData.s * .12 * (P.shrugK || 0); });
  if (P.squintK > .02 && P.brows) P.brows.forEach(bg => { bg.position.y -= .007 * P.squintK; bg.rotation.z += bg.userData.s * .16 * P.squintK; });
  const ck = Math.max(cheek * xk, .45 * (P.squintK || 0));
  if (P.cheeks) P.cheeks.forEach(c => { c.position.y = .082 + ck * .018; c.scale.set(.042 * (1 + ck * .25), .022 * (1 + ck * .5), .02 + ck * .008); });
  if (P.mouth && xe && xe !== 'chat') {
    const fk = frown ? xk : 0;
    P.mouth.rotation.z = Math.PI * (1 - (fk > .5 ? 1 : 0)); P.mouth.position.y = fk > .5 ? .006 : .0135;
    P.mouth.scale.x *= lerp(mouthX); P.mouth.scale.y *= lerp(mouthY);
    if (oh * xk > .3) { P.mouthIn.visible = true; P.mouthIn.scale.set(.016 + .006 * xk, .02 * xk + .006, .01); P.mouth.scale.y = Math.max(P.mouth.scale.y, 2.2 * xk); }
  } else if (P.mouth) { P.mouth.rotation.z = Math.PI; P.mouth.position.y = .0135; }
  // out of breath after a run: the mouth hangs open and pants until it settles
  const exert = P.puff || 0, wp = P.root.position, cold = THREE.MathUtils.smoothstep(80 - Math.hypot(wp.x - 100, wp.z + 150), 0, 30);
  if (exert > .25 && !extra.talk && !P.expr && P.mouthIn) { const pk = (exert - .25) / .75; P.mouthIn.visible = true; P.mouthIn.scale.set(.026, .012 + .016 * pk * (.6 + .4 * Math.sin(t * 10)), .01); }
  if (P.sweatU) { const want = _night < .5 ? Math.max(0, Math.min(1, (exert - .3) * 1.6)) * (1 - cold) : 0;
    P.sweatU.value += (want - P.sweatU.value) * Math.min(1, dt * (want > P.sweatU.value ? .25 : .04)); }
  if (P.blush) P.blush.forEach(b => { b.material.opacity = Math.min(.42, exert * .34 + cold * .12); b.visible = b.material.opacity > .01; });
  if (P.breathM) { const per = exert > .3 || (P.warmK || 0) > .3 ? 1.3 : 2.4, ph = ((t + (P.phase || 0)) % per) / per, on = cold > .05 && ph < .45;
    P.breathM.visible = on; if (on) { const k = ph / .45; P.breathM.position.set(0, .005 + k * .02, .2 + k * .2); P.breathM.scale.setScalar(.07 + k * .26); P.breathM.material.opacity = cold * .4 * Math.sin(Math.PI * k); } }
  // lips part with the mouth: the lower lip and chin drop, teeth and tongue show inside;
  // a wide smile shows the top teeth, and the corners lift for smiles and sag when sad
  if (P.lipLow) {
    const open = P.mouthIn.visible ? Math.max(0, (P.mouthIn.scale.y - .012) / .02) : 0;
    const grin = xe === 'happy' ? xk : 0;
    P.lipLow.position.y = .0035 - open * .012 - grin * .003; P.chin.position.y = -.035 - open * .007;
    const showT = open > .15 || grin > .5;
    P.teeth.visible = showT; P.teethLow.visible = open > .35; P.tongue.visible = open > .3;
    if (showT) { P.teeth.position.y = .016 - grin * .002; P.teethLow.position.y = .004 - open * .01; P.tongue.position.y = .003 - open * .008; }
    if (grin > .5 && !P.mouthIn.visible) { P.mouthIn.visible = true; P.mouthIn.scale.set(.032 * (1 + grin * .2), .009, .01); P.mouthIn.position.y = .009; } else P.mouthIn.position.y = .011;
    const cy = .013 + (grin * .009) - ((xe === 'sad' ? xk : 0) * .01) - (xe === 'fierce' ? xk * .004 : 0);
    P.corners.forEach((c, i) => { c.position.y = cy; c.position.x = (i ? 1 : -1) * (.036 * (1 + grin * .22)); });
  }
  // wading through tall grass: arms lift out to the sides so the hands ride above the blades, brushing over
  // the tops in time with the steps, the body leans in a touch and the knees lift higher with each stride
  const gw = extra.grass && extra.throw == null && !extra.wave && !extra.talk ? 1 : 0;
  P.grassK = (P.grassK || 0) + (gw - (P.grassK || 0)) * Math.min(1, dt * 4);
  if (P.grassK > .01) { const g = P.grassK, mix = (v, to, k) => v + (to - v) * k;
    P.arms.forEach((arm, i) => { if (i === 0 && P.cane) return; const s = i ? 1 : -1, el = arm.userData.elbow, br = Math.sin(w + i * Math.PI);
      arm.rotation.x = mix(arm.rotation.x, -.32 + br * .16 * a, g * .85); arm.rotation.z = mix(arm.rotation.z, s * (.5 + Math.sin(w * 2 + i) * .05 * a), g);
      el.rotation.x = mix(el.rotation.x, -.75 - Math.max(0, br) * .15 * a, g);
      const fs = el.userData.fingers; if (fs) fs.forEach((f, j) => { f.rotation.x = mix(f.rotation.x, .12, g); f.rotation.z = mix(f.rotation.z, (j - 1.5) * .1 * s, g); }); });
    P.legs.forEach((lg, i) => { const kn = lg.userData.knee; kn.rotation.x += g * a * .4 * Math.max(0, i ? Math.cos(w) : -Math.cos(w)); lg.rotation.x -= g * a * .12 * Math.max(0, i ? Math.cos(w) : -Math.cos(w)); });
    P.hips.rotation.x += .05 * g * a; }
  // a fist pump after a win or a catch: the arm comes up with the elbow bent and the fist tight, pulls down
  // sharply twice with a little knee dip and the chest lifted, then eases back to rest (the free hand at night)
  if (P.cheerT > 0) P.cheerT -= dt;
  const cw = P.cheerT > 0 && extra.throw == null && !extra.wave && !extra.talk ? 1 : 0;
  P.cheerK = (P.cheerK || 0) + (cw - (P.cheerK || 0)) * Math.min(1, dt * 7);
  if (P.cheerK > .01) { const g = P.cheerK, ci = P.lantern && P.lantern.visible ? 0 : 1; P.cheerArm = ci;
    const arm = P.arms[ci], el = arm.userData.elbow, sg = ci ? 1 : -1, ph = Math.max(0, 1.5 - (P.cheerT || 0)), pump = ph < 1 ? Math.max(0, Math.sin(ph * Math.PI * 2.2)) : 0;
    arm.rotation.x += (-1.05 + .5 * pump - arm.rotation.x) * g; arm.rotation.z += (sg * .22 - arm.rotation.z) * g; el.rotation.x += (-1.95 - .25 * pump - el.rotation.x) * g;
    P.legs.forEach(lg => { lg.userData.knee.rotation.x += .18 * pump * g; }); P.hips.position.y -= .03 * pump * g; P.hips.rotation.x -= .05 * g; P.head.rotation.x -= .06 * g; }
  // carrying the lantern: the arm hangs a little forward with the elbow bent, and the lantern stays upright and swings gently
  if (P.lantern && P.lantern.visible) { const R1 = P.arms[1], el = R1.userData.elbow, k = P.lanternK * (extra.talk ? .3 : 1);
    R1.rotation.x = R1.rotation.x * (1 - k * .7) - .18 * k * .7; R1.rotation.z = R1.rotation.z * (1 - k) + .08 * k; el.rotation.x = el.rotation.x * (1 - k) - .62 * k;
    P.lanternSw = (P.lanternSw || 0) + ((R1.rotation.x - (P.lanternPrev ?? R1.rotation.x)) * -3 - (P.lanternSw || 0) * 2.5) * Math.min(1, dt * 6); P.lanternPrev = R1.rotation.x;
    P.lantern.rotation.x = -(R1.rotation.x + el.rotation.x) + Math.max(-.35, Math.min(.35, P.lanternSw)) + Math.sin(t * 2.1) * .03; P.lantern.rotation.z = -R1.rotation.z; }
  if (P.mh) { const mo = P.mouthIn && P.mouthIn.visible ? Math.max(0, Math.min(1, (P.mouthIn.scale.y - .01) / .03)) : 0;
    mhSync(P, { open, eyeShut: (xe === 'happy' ? .35 * xk : xe === 'fierce' ? .25 * xk : 0) + .8 * (P.yawnK || 0) + .9 * (P.rubK || 0) + .15 * (P.squintK || 0), mouth: mo, smile: (xe === 'happy' ? xk : xe === 'chat' ? .25 * xk : 0), browsUp: (xe === 'surprised' ? xk : 0) + Math.max(0, browY) * xk * 20, browsIn: (xe === 'fierce' || xe === 'sad' ? xk * .8 : 0) + .5 * (P.squintK || 0), eyeX: ex2, eyeY: P.eyeY || 0 }); }
}

// ---------- Lumen Pod -----------------------------------------------------------
export function buildPod() {
  const g = new THREE.Group();
  const top = new THREE.Group(); g.add(top);
  const half = (col, up) => {
    const geo = new THREE.SphereGeometry(.16, 28, 14, 0, Math.PI * 2, up ? 0 : Math.PI / 2, Math.PI / 2);
    const m = new THREE.Mesh(geo, M(col, { rough: .3, metal: .1 })); m.scale.y = 1.25; m.castShadow = true; return m;
  };
  top.add(half('#2fb3a0', true));
  g.add(half('#f3ead6', false));
  const band = new THREE.Mesh(new THREE.TorusGeometry(.162, .022, 10, 36), M('#ffd25a', { emissive: '#ffb21a', ei: .9, rough: .3 }));
  band.rotation.x = Math.PI / 2; g.add(band);
  const gem = blob('#bfffee', .045, .045, .03, 0, 0, .165, g, { emissive: '#7fffe0', ei: 1.6 }); gem.material = gem.material.clone();
  const leaf = blob('#4fc45a', .035, .08, .02, .02, .24, 0, top); leaf.rotation.z = -.6;
  const stem = blob('#6a4a2a', .015, .04, .015, 0, .2, 0, top);
  g.userData = { top, gem, band };
  return g;
}

// Wildkin eye surroundings: a furred lower lid hugging the bottom of the eye, a wet pink waterline along its
// inner edge, a small pink fleshy bump in the inner corner by the nose, and eye whites that are no longer flat
// paper white: warm in the middle, shadowed and cooler toward the lids, pinker toward the inner corner with a
// few fine capillaries, and glossy. Added after the iris, pupil and catchlights so their child order stays.
let _ulG = null; const UL_OPEN = -.95, UL_SHUT = .38;
function eyeLids(e, sc, r, sp) {
  const inner = -(Math.sign(e.position.x) || 1);
  const lidC = new THREE.Color(sp.col.a).multiplyScalar(.78), arc = Math.PI * .78, a0 = Math.PI + Math.PI * .11;
  const lid = new THREE.Mesh(new THREE.TorusGeometry(r * .97, r * .075, 6, 20, arc), new THREE.MeshStandardMaterial({ color: lidC, roughness: .85 }));
  lid.rotation.z = a0; lid.position.set(0, -r * .03, r * .28); lid.scale.z = .55; lid.castShadow = false; e.add(lid);
  const wl = new THREE.Mesh(new THREE.TorusGeometry(r * .9, r * .03, 4, 20, arc * .92), new THREE.MeshStandardMaterial({ color: '#c98884', roughness: .07 }));
  wl.rotation.z = a0 + arc * .04; wl.position.set(0, -r * .02, r * .33); wl.scale.z = .6; wl.castShadow = false; e.add(wl);
  const car = blob('#d48f8b', r * .15, r * .12, r * .1, inner * r * .84, -r * .1, r * .3, e, { noShadow: true, tiny: true, rough: .22 }); car.userData.caruncle = true;
  // a real upper eyelid: a furred shell over the top of the eye that slides down over it to blink, instead of
  // the whole eye squashing flat; it sits in a pivot scaled to the eye so it stays fitted as it turns
  if (!_ulG) _ulG = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI * .5);
  const pg = new THREE.Group(); pg.scale.set(r * 1.05, r * 1.05, r * .95); e.add(pg);
  const ul = new THREE.Mesh(_ulG, new THREE.MeshStandardMaterial({ color: new THREE.Color(sp.col.a).multiplyScalar(.86), roughness: .85 })); ul.castShadow = false; ul.rotation.x = UL_OPEN; pg.add(ul);
  e.userData.ulid = ul; ul.userData.upperLid = true;
  const m = sc.material; if (m.userData.wkSclera) return; m.userData.wkSclera = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (shd, rr) => { if (prev) prev(shd, rr); shd.uniforms.uWkIn = { value: inner };
    shd.vertexShader = 'varying vec3 vWkS;\n' + shd.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWkS = position;');
    shd.fragmentShader = 'varying vec3 vWkS;\nuniform float uWkIn;\n' + shd.fragmentShader.replace('#include <lights_physical_fragment>', `
      { vec3 q = normalize(vWkS); float edge = 1.0 - smoothstep(0.15, 0.85, q.z), inK = smoothstep(0.2, 0.95, q.x * uWkIn);
        float ang = atan(q.y, q.x * uWkIn), vein = pow(max(0.0, sin(ang * 23.0 + 3.0 * sin(q.z * 9.0 + ang * 4.0))), 26.0);
        vein *= smoothstep(0.35, 0.9, abs(q.x)) * (1.0 - smoothstep(0.55, 0.8, q.z)) * (1.0 - 0.5 * step(0.0, q.y));
        diffuseColor.rgb *= mix(vec3(1.0, 0.975, 0.93), vec3(0.8, 0.82, 0.86), edge * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.74, 0.72), inK * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.26, 0.24), vein * 0.55);
        roughnessFactor = min(roughnessFactor, 0.12); }
      #include <lights_physical_fragment>`); };
  m.customProgramCacheKey = () => key + '_wksc1';
}
