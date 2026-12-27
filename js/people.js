// Realistic people: one continuous skinned body per person, built from the MakeHuman base mesh,
// shape targets and skeleton (all CC0 1.0, see people/LICENSE.txt). The bones are the same
// "parts" the pose code has always driven (hips, spine, neck, head, L/R arms, LL/RL legs),
// so every existing pose and gesture keeps working on the new bodies.
import * as THREE from 'three';

let DATA = null;
export const PEOPLE = { ready: false, failed: false };

export async function loadPeople(base = 'people/') {
  try {
    let meta, bin;
    if (typeof process !== 'undefined' && process.versions && process.versions.node && !globalThis.fetchPeople) {
      const fs = await import('fs');
      const dir = process.env.PEOPLE_DIR || '/home/user/wm/people/';
      meta = JSON.parse(fs.readFileSync(dir + 'body.json', 'utf8'));
      const b = fs.readFileSync(dir + 'body.bin'); bin = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      DATA = { meta, bin, dir, node: true };
    } else {
      // the mesh data comes as a binary file; where a host won't serve binary files to the page, the same bytes come as base64 in json
      const bin64 = () => fetch(base + 'body64.json').then(r => r.json()).then(j => { const s = atob(j.b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; });
      const [m, b] = await Promise.all([fetch(base + 'body.json').then(r => r.json()), fetch(base + 'body.bin').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(ab => ab.byteLength > 1000000 ? ab : bin64()).catch(bin64)]);
      meta = m; bin = b; DATA = { meta, bin, dir: base };
    }
    const A = {};
    const T = { uint16: Uint16Array, float32: Float32Array, uint8: Uint8Array, int16: Int16Array };
    for (const [k, [off, n, dt]] of Object.entries(meta.arrays)) A[k] = new T[dt](bin, off, n);
    DATA.A = A;
    const img = async (f) => {
      if (DATA.node) return globalThis.peopleLoadImage(DATA.dir + f);
      return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = DATA.dir + f; });
    };
    const eyes = DATA.node ? JSON.parse((await import('fs')).readFileSync(DATA.dir + 'eyes.json', 'utf8')) : await fetch(base + 'eyes.json').then(r => r.json());
    const [m1, m2, eye, lash] = await Promise.all([img('headmask.png'), img('headmask2.png'), img('eye.png'), img('lash.png')]);
    DATA.lashImg = lash;
    DATA.eyes = eyes;
    DATA.mask = pixels(m1, 512); DATA.mask2 = pixels(m2, 512); DATA.eyeImg = eye;
    PEOPLE.ready = true;
  } catch (e) {
    console.warn('people: could not load bodies, using the old figures', e);
    PEOPLE.failed = true;
  }
  return PEOPLE.ready;
}

const shapeCache = new Map();
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// Blend the base body with shape deltas, straighten the arms to hang at the sides, stand it on the
// ground and scale it to the wanted height. Cached per body type so people share geometry.
export function bodyShape(k) {
  const key = JSON.stringify(k);
  if (shapeCache.has(key)) return shapeCache.get(key);
  const { meta, A } = DATA, n = meta.count, ds = meta.deltaScale;
  const pos = new Float32Array(A.pos);
  const J = meta.joints.neutral.map(v3);
  const MK = {}; for (const [m, p] of Object.entries(meta.marks.neutral)) MK[m] = v3(p);
  for (const [name, w] of Object.entries(k.d || {})) {
    if (!w) continue;
    const d = A['d_' + name]; if (!d) continue;
    const s = w * ds;
    for (let i = 0; i < n * 3; i++) pos[i] += d[i] * s;
    meta.joints[name].forEach((p, i) => J[i].addScaledVector(v3(p), w));
    for (const [m, p] of Object.entries(meta.marks[name])) MK[m].addScaledVector(v3(p), w);
  }
  const B = meta.bones, BI = {}; B.forEach((b, i) => { BI[b.name] = i; });
  const skI = A.skinIndex, skW = A.skinWeight;
  // pose the rest shape: arms hanging at the sides with a soft elbow, legs straight under the hips
  const T = B.map(() => new THREE.Matrix4());
  const rotAbout = (p, q) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const desc = (root) => { const out = [root]; for (let i = 0; i < B.length; i++) if (B[i].parent && out.includes(BI[B[i].parent])) out.push(i); return out; };
  for (const s of ['L', 'R']) {
    const sh = BI[s + '.sh'], el = BI[s + '.el'], wr = BI[s + '.wr'], sg = s === 'L' ? -1 : 1;
    // straighten the forearm onto the upper arm's line, keeping a small natural bend forward
    const ua = J[el].clone().sub(J[sh]).normalize(), fa = J[wr].clone().sub(J[el]).normalize();
    const want = ua.clone().applyAxisAngle(new THREE.Vector3(sg, 0, 0).cross(ua).normalize().lengthSq() > 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(1, 0, 0), 0);
    const bend = new THREE.Quaternion().setFromUnitVectors(fa, ua);
    const qBend = bend.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0));
    const Tf = rotAbout(J[el], qBend);
    for (const i of desc(el)) T[i].premultiply(Tf);
    // then swing the whole arm down to hang beside the body, a little out from the hips
    const wrist2 = J[wr].clone().applyMatrix4(Tf);
    const dir = wrist2.clone().sub(J[sh]).normalize();
    const down = new THREE.Vector3(sg * Math.sin(0.1), -Math.cos(0.1), 0.03).normalize();
    const Ta = rotAbout(J[sh], new THREE.Quaternion().setFromUnitVectors(dir, down));
    for (const i of desc(sh)) T[i].premultiply(Ta);
    void want;
  }
  for (const s of ['LL', 'RL']) {
    const hp = BI[s + '.hp'], an = BI[s + '.an'], sg = s === 'LL' ? -1 : 1;
    const dir = J[an].clone().sub(J[hp]).normalize();
    const down = new THREE.Vector3(sg * 0.035, -1, dir.z).normalize();
    const Tl = rotAbout(J[hp], new THREE.Quaternion().setFromUnitVectors(dir, down));
    for (const i of desc(hp)) T[i].premultiply(Tl);
  }
  // linear blend skinning of the rest pose change
  const out = new Float32Array(n * 3), tv = new THREE.Vector3(), acc = new THREE.Vector3();
  const moved = T.map(m => !m.equals(new THREE.Matrix4()));
  for (let i = 0; i < n; i++) {
    let any = false;
    for (let k2 = 0; k2 < 4; k2++) if (skW[i * 4 + k2] && moved[skI[i * 4 + k2]]) { any = true; break; }
    if (!any) { out[i * 3] = pos[i * 3]; out[i * 3 + 1] = pos[i * 3 + 1]; out[i * 3 + 2] = pos[i * 3 + 2]; continue; }
    acc.set(0, 0, 0);
    for (let k2 = 0; k2 < 4; k2++) {
      const w = skW[i * 4 + k2] / 255; if (!w) continue;
      tv.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(T[skI[i * 4 + k2]]);
      acc.addScaledVector(tv, w);
    }
    out[i * 3] = acc.x; out[i * 3 + 1] = acc.y; out[i * 3 + 2] = acc.z;
  }
  const RJ = J.map((p, i) => p.clone().applyMatrix4(T[i]));
  // stand on the ground and scale to height
  let minY = Infinity, maxY = -Infinity;
  const g0 = meta.groups.body, gh = meta.groups.head;
  for (const gg of [g0, gh]) for (let i = gg[0]; i < gg[0] + gg[1]; i++) { const y = out[A.index[i] * 3 + 1]; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const sc = k.height ? k.height / (maxY - minY) : 1;
  for (let i = 0; i < n; i++) { out[i * 3] *= sc; out[i * 3 + 1] = (out[i * 3 + 1] - minY) * sc; out[i * 3 + 2] *= sc; }
  RJ.forEach(p => { p.x *= sc; p.y = (p.y - minY) * sc; p.z *= sc; });
  for (const m of Object.values(MK)) { m.x *= sc; m.y = (m.y - minY) * sc; m.z *= sc; }
  // marks on the head follow the head bone's rest move (none), eyes stay put
  // welded normals across uv seams
  const orig = A.orig, idx = A.index, nrm = new Float32Array(n * 3);
  const accN = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const on = new Float32Array(65536 * 3);
  for (const gg of [g0, gh]) for (let i = gg[0]; i < gg[0] + gg[1]; i += 3) {
    const i0 = idx[i], i1 = idx[i + 1], i2 = idx[i + 2];
    a.fromArray(out, i0 * 3); b.fromArray(out, i1 * 3); c.fromArray(out, i2 * 3);
    e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2);
    for (const v of [i0, i1, i2]) { const o = orig[v] * 3; on[o] += e1.x; on[o + 1] += e1.y; on[o + 2] += e1.z; }
  }
  for (let i = 0; i < n; i++) { const o = orig[i] * 3; tv.set(on[o], on[o + 1], on[o + 2]).normalize(); nrm[i * 3] = tv.x; nrm[i * 3 + 1] = tv.y; nrm[i * 3 + 2] = tv.z; }
  void accN;
  const shape = { pos: out, nrm, joints: RJ, marks: MK, height: (maxY - minY) * sc, scale: sc };
  shapeCache.set(key, shape);
  return shape;
}

// one person's skeleton: Bones named like the old parts, at this body's joints
export function makeSkeleton(shape) {
  const B = DATA.meta.bones, bones = [], BI = {};
  B.forEach((b, i) => {
    const bone = new THREE.Bone(); bone.name = b.name; BI[b.name] = i;
    const p = shape.joints[i], pp = b.parent ? shape.joints[BI[b.parent]] : new THREE.Vector3();
    bone.position.copy(p).sub(pp);
    if (b.parent) bones[BI[b.parent]].add(bone);
    bones.push(bone);
  });
  bones[0].updateMatrixWorld(true);
  return { bones, BI, skeleton: new THREE.Skeleton(bones) };
}

const geoCache = new Map();
// geometry for one body shape and a set of index ranges (whole body minus what clothes cover)
export function bodyGeometry(shape, shapeKey, indexFilter = null, filterKey = '') {
  const key = shapeKey + '|' + filterKey;
  if (geoCache.has(key)) return geoCache.get(key);
  const { meta, A } = DATA;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(shape.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(shape.nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(A.skinIndex), 4));
  const sw = normWeights(A.skinWeight);
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const g0 = meta.groups.body;
  let idx = Array.from(A.index.subarray(g0[0], g0[0] + g0[1]));
  if (indexFilter) idx = idx.filter((_, i) => true) && indexFilter(idx);
  g.setIndex(idx);
  g.computeBoundingSphere();
  geoCache.set(key, g);
  return g;
}

export function peopleData() { return DATA; }

export const SKIN_LIGHT = { amb: { value: 1.8 }, fill: { value: 0.45 }, rim: { value: 0.0 }, fillCol: { value: new THREE.Color(1, 0.97, 0.93) } };
export function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function pixels(im, size) {
  const c = canvas(size, size), x = c.getContext('2d'); x.drawImage(im, 0, 0, size, size);
  return x.getImageData(0, 0, size, size).data;
}
// small value noise for skin and hair detail
function hash(i) { i = (i ^ 61) ^ (i >>> 16); i = i + (i << 3); i = i ^ (i >>> 4); i = Math.imul(i, 0x27d4eb2d); i = i ^ (i >>> 15); return (i >>> 0) / 4294967296; }
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (a, b) => hash((a * 73856093) ^ (b * 19349663) ^ seed);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}
const col = (hex) => { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; };
const mix = (a, b, t) => a + (b - a) * t;
const desat = (c) => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return c.map(v => Math.min(255, (v + (l - v) * 0.14) * 1.02)); };
const texCache = new Map();

// The head's painted skin: skin tone, warm flush, lips, brows, beard/stubble and a hairline shadow.
export function headTexture(o) {
  const key = 'h|' + [o.skin, o.hair, o.brow, o.beard, o.lip, o.scalp, o.female ? 1 : 0, o.age | 0].join('|');
  if (texCache.has(key)) return texCache.get(key);
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data;
  const M1 = DATA.mask, M2 = DATA.mask2;
  const sk = desat(col(o.skin)), hr = col(o.brow || o.hair), lum = (sk[0] * 0.3 + sk[1] * 0.59 + sk[2] * 0.11) / 255;
  const lip = o.lip ? col(o.lip) : [sk[0] * (0.8 + lum * 0.06), sk[1] * (0.6 + lum * 0.06), sk[2] * (0.62 + lum * 0.05)];
  const beard = o.beard || 'none';
  const bA = beard === 'full' ? 0.92 : beard === 'stubble' ? 0.5 : beard === 'goatee' ? 0.85 : beard === 'shadow' ? 0.22 : 0;
  const mA = beard === 'full' || beard === 'mustache' || beard === 'goatee' ? 0.95 : beard === 'stubble' ? 0.5 : beard === 'shadow' ? 0.22 : 0;
  const seed = Math.floor(hash(key.length * 7919 + sk[0]) * 1e6);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = (j * S + i) * 4;
    const lr = M1[k] / 255, br = M1[k + 1] / 255, bd = M1[k + 2] / 255, mo = M2[k] / 255, fl = M2[k + 1] / 255, sc = M2[k + 2] / 255;
    const n1 = vnoise(i * 0.35, j * 0.35, seed), n2 = vnoise(i * 0.06, j * 0.06, seed + 1);
    let r = sk[0], g = sk[1], b = sk[2];
    const var1 = 1 + (n2 - 0.5) * 0.08 + (n1 - 0.5) * 0.03;
    r *= var1; g *= var1; b *= var1;
    // warm flush in the cheeks, nose, ears and round the eyes
    const f = fl * (0.18 + (1 - lum) * 0.04);
    r = mix(r, r * 1.04, f); g = mix(g, g * 0.82, f); b = mix(b, b * 0.8, f);
    // lips, a touch darker at the edges
    const lt = Math.min(1, lr * 1.15) * 0.9;
    r = mix(r, lip[0], lt); g = mix(g, lip[1], lt); b = mix(b, lip[2], lt);
    // brows: fine strokes angled out from the nose
    if (br > 0.01) { const st = vnoise(i * 1.6 + j * 0.5, j * 0.25, seed + 3); const bb = Math.max(0, br - 0.3) / 0.7, a = Math.min(1, bb * (0.4 + st * 0.6)) * (o.female ? 0.5 : 0.62); r = mix(r, hr[0] * 0.85, a); g = mix(g, hr[1] * 0.85, a); b = mix(b, hr[2] * 0.85, a); }
    // beard and moustache: speckled short hair for stubble, denser strokes for a full beard
    const ba = Math.max(bd * bA, mo * mA);
    if (ba > 0.01) { const sp = beard === 'stubble' || beard === 'shadow' ? 0.55 + vnoise(i * 1.7, j * 1.7, seed + 6) * 0.6 : 0.55 + vnoise(i * 0.9, j * 1.8, seed + 5) * 0.6; const a = Math.min(1, ba * sp); r = mix(r, hr[0] * 0.9, a); g = mix(g, hr[1] * 0.9, a); b = mix(b, hr[2] * 0.9, a); }
    // scalp: short hair painted on for cropped and shaved heads, a hair-coloured shadow under longer styles
    if (sc > 0.01 && o.scalp) { const sp = 0.7 + vnoise(i * 1.3, j * 0.4, seed + 9) * 0.5; const a = Math.min(1, sc * o.scalp * sp); r = mix(r, hr[0], a); g = mix(g, hr[1], a); b = mix(b, hr[2], a); }
    d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  texCache.set(key, t); return t;
}
// the rest of the skin: an even tone with soft mottling (the body keeps MakeHuman's own uv layout)
export function bodyTexture(o) {
  const key = 'b|' + o.skin;
  if (texCache.has(key)) return texCache.get(key);
  const S = 256, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data, sk = desat(col(o.skin));
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (j * S + i) * 4, v = 1 + (vnoise(i * 0.08, j * 0.08, 9) - 0.5) * 0.07 + (vnoise(i * 0.5, j * 0.5, 4) - 0.5) * 0.03; d[k] = sk[0] * v; d[k + 1] = sk[1] * v; d[k + 2] = sk[2] * v; d[k + 3] = 255; }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t); return t;
}
// fine pores and creases, tiled
let poreTex = null;
export function poreNormal() {
  if (poreTex) return poreTex;
  const S = 256, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data, h = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) h[j * S + i] = vnoise(i * 0.7, j * 0.7, 11) * 0.6 + vnoise(i * 2.1, j * 2.1, 12) * 0.4 - (hash(j * S + i + 77) > 0.985 ? 0.6 : 0);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const hx = h[j * S + ((i + 1) % S)] - h[j * S + ((i + S - 1) % S)], hy = h[((j + 1) % S) * S + i] - h[((j + S - 1) % S) * S + i];
    const k = (j * S + i) * 4; d[k] = 128 - hx * 90; d[k + 1] = 128 - hy * 90; d[k + 2] = 255; d[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  poreTex = new THREE.CanvasTexture(c); poreTex.wrapS = poreTex.wrapT = THREE.RepeatWrapping; poreTex.repeat.set(10, 10);
  return poreTex;
}
// eye colour: the CC0 brown eye texture with the iris shifted to the wanted colour
export function eyeTexture(hex) {
  const key = 'e|' + (hex || 'brown');
  if (texCache.has(key)) return texCache.get(key);
  const S = 256, c = canvas(S, S), x = c.getContext('2d'); x.drawImage(DATA.eyeImg, 0, 0, S, S);
  if (hex) {
    const im = x.getImageData(0, 0, S, S), d = im.data, tc = col(hex);
    for (let k = 0; k < d.length; k += 4) {
      const r = d[k], g = d[k + 1], b = d[k + 2];
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      if (sat > 0.18 && r > b) { const l = Math.min(1.6, (r + g + b) / 765 * 2.6); d[k] = Math.min(255, tc[0] * l); d[k + 1] = Math.min(255, tc[1] * l); d[k + 2] = Math.min(255, tc[2] * l); }
    }
    x.putImageData(im, 0, 0);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t); return t;
}

function groupCentre(shape, gname) {
  const { meta, A } = DATA, g = meta.groups[gname], c = new THREE.Vector3(); let n = 0;
  const seen = new Set();
  for (let i = g[0]; i < g[0] + g[1]; i++) { const v = A.index[i]; if (seen.has(v)) continue; seen.add(v); c.x += shape.pos[v * 3]; c.y += shape.pos[v * 3 + 1]; c.z += shape.pos[v * 3 + 2]; n++; }
  return c.multiplyScalar(1 / n);
}
const eyeGeo = {};
function eyeGeometry(side) {
  if (eyeGeo[side]) return eyeGeo[side];
  const e = DATA.eyes[side], g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(e.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(e.uv, 2)); g.setIndex(e.idx); g.computeVertexNormals();
  return (eyeGeo[side] = g);
}

// Build a person on the new body. k = shape key ({d: {male: 1, ...}, height}), look = colours and face.
export function buildBody(k, look) {
  const shape = bodyShape(k), shapeKey = JSON.stringify(k);
  const sk = makeSkeleton(shape);
  const { meta, A } = DATA;
  const gH = meta.groups.head, gB = meta.groups.body;
  const keep = look.keepFace || null;
  const hideFace = look.hide || null; // function(triIndexStart, verts) -> true to drop a body triangle (covered by clothes)
  const ix = [];
  const pushRange = (g, filter) => { for (let i = g[0]; i < g[0] + g[1]; i += 3) { const a = A.index[i], b = A.index[i + 1], c = A.index[i + 2]; if (filter && filter(a, b, c)) continue; ix.push(a, b, c); } };
  pushRange(gH, null); const nHead = ix.length;
  pushRange(gB, hideFace); const nBody = ix.length - nHead;
  const lashStart = ix.length;
  for (const gl of ['helper-l-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-1', 'helper-r-eyelashes-2']) pushRange(meta.groups[gl], null);
  const nLash = ix.length - lashStart;
  const cacheKey = shapeKey + '|' + (look.hideKey || '');
  let geo = geoCache.get(cacheKey);
  if (!geo) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(shape.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(shape.nrm, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(A.skinIndex), 4));
    const sw = normWeights(A.skinWeight);
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setIndex(ix);
    geo.addGroup(0, nHead, 0); geo.addGroup(nHead, nBody, 1); geo.addGroup(lashStart, nLash, 2);
    // blink and talk as morph targets
    geo.morphAttributes.position = meta.morphs.map(m => { const src = A['m_' + m], f = new Float32Array(src.length); for (let i = 0; i < src.length; i++) f[i] = src[i] * meta.deltaScale * shape.scale; return new THREE.BufferAttribute(f, 3); });
    geo.morphTargetsRelative = true;
    geo.userData.weld = A.orig;
    geo.computeBoundingSphere(); geo.boundingSphere.radius = 1.4;
    geoCache.set(cacheKey, geo);
  }
  const skinM = (map, rough, face) => { const m = new THREE.MeshPhysicalMaterial({ map, roughness: rough, normalMap: poreNormal(), normalScale: new THREE.Vector2(0.22, 0.22), sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd0c0') });
    // skin scatters light, so the side away from the sun still picks up the sky: lift only the soft (indirect) light on skin,
    // by an amount the game sets per scene (more in daylight shade, almost none at night or in smoke), plus a little wrap of the key light
    // plus a soft fill from the viewer's side (the way a face is lit by light bouncing off the street and walls toward you), stronger for darker
    // skin so features read, and at night a faint edge of moonlight so a dark face is never a flat black shape
    const face2 = face ? 1 : 0.7, pre = (sh) => { sh.uniforms.skinAmb = SKIN_LIGHT.amb; sh.uniforms.skinFill = SKIN_LIGHT.fill; sh.uniforms.skinRim = SKIN_LIGHT.rim; sh.uniforms.skinFillCol = SKIN_LIGHT.fillCol; sh.uniforms.skinFace = { value: face2 };
      sh.fragmentShader = 'uniform float skinAmb; uniform float skinFace; uniform float skinFill; uniform float skinRim; uniform vec3 skinFillCol;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  { float skL = clamp(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * 2.5, 0.0, 1.0), skD = 1.0 - skL, skC = 0.6 + 4.5 * skD * skD;
    float skV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    // how much light already reaches this spot (sun, bounce and sky, as a share of the skin's own colour). The lift only tops up what is
    // missing below a target, so sunlit skin keeps exactly its own colour and shading, and it is always the skin's own colour that is lifted
    float skLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.3, 0.59, 0.11)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), 0.002);
    float skTarget = min(skinFill * skC, 0.6);
    // soft light in shade comes mostly from the sky above and a little from in front: brow, cheekbones and nose catch it, under the chin and nose stay darker
    float skSky = 0.45 + 0.35 * clamp(normal.y * 0.5 + 0.5, 0.0, 1.0) + 0.2 * skV;
    float skShade = clamp(1.0 - skLit / max(skTarget, 0.001), 0.0, 1.0);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * skinFillCol * skinFace * max(skTarget - skLit, 0.0) * skSky;
    reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 + 1.5 * skD) * vec3(0.72, 0.8, 1.0) * skinRim * skinFace * ((1.0 - skV)*(1.0 - skV)) * skShade; }`); };
    m.userData.prePatch = pre; m.userData.preKey = 'skin' + (face ? 'f' : 'b');
    m.onBeforeCompile = pre; m.customProgramCacheKey = () => m.userData.preKey; return m; };
  const mats = [skinM(headTexture(look), 0.52, true), skinM(bodyTexture(look), 0.58, false), lashMaterial(look)];
  const mesh = new THREE.SkinnedMesh(geo, mats);
  mesh.name = 'body';
  mesh.morphTargetInfluences = meta.morphs.map(() => 0);
  mesh.morphTargetDictionary = Object.fromEntries(meta.morphs.map((m, i) => [m, i]));
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  const root = new THREE.Group();
  root.add(sk.bones[0]); root.add(mesh);
  mesh.bind(sk.skeleton);
  // eyes on the head bone, aimed by the pose code
  const head = sk.bones[sk.BI.head], hj = shape.joints[sk.BI.head];
  const eyeM = new THREE.MeshPhysicalMaterial({ map: eyeTexture(look.eyes), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, alphaTest: 0.5 });
  const globes = [];
  for (const side of ['L', 'R']) {
    const c = groupCentre(shape, side === 'L' ? 'helper-r-eye' : 'helper-l-eye');
    const e = new THREE.Mesh(eyeGeometry(side), eyeM); e.scale.setScalar(shape.scale * (k.eyeScale || 1));
    const off = new THREE.Vector3(...DATA.eyes[side].centre).sub(new THREE.Vector3(...DATA.eyes[side].helperCentre)).multiplyScalar(shape.scale);
    const piv = new THREE.Group(); piv.position.copy(c).add(off).sub(hj); piv.add(e); head.add(piv); globes.push(piv);
  }
  return { root, mesh, shape, sk, globes, mats };
}

let lashTex = null;
function lashMaterial(look) {
  if (!lashTex) { const c = canvas(128, 32); c.getContext('2d').drawImage(DATA.lashImg, 0, 0); lashTex = new THREE.CanvasTexture(c); }
  // unlit: the lash strips have no normals of their own (they sit outside the body's welded surface)
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(look.brow || look.hair || '#222').multiplyScalar(0.45), alphaMap: lashTex, alphaTest: 0.5, side: THREE.DoubleSide });
}

// ---------------------------------------------------------------- clothes and hair as shells
// Per-vertex facts used to decide what a garment covers: the bone that moves it most and its rest height.
export function vertexInfo(shape) {
  if (shape.info) return shape.info;
  const { meta, A } = DATA, n = meta.count, dom = new Uint8Array(n);
  for (let i = 0; i < n; i++) { let bw = -1, bi = 0; for (let k = 0; k < 4; k++) { const w = A.skinWeight[i * 4 + k]; if (w > bw) { bw = w; bi = A.skinIndex[i * 4 + k]; } } dom[i] = bi; }
  const BI = {}; meta.bones.forEach((b, i) => { BI[b.name] = i; });
  const J = (nm) => shape.joints[BI[nm]];
  const armW = new Float32Array(n), armB = new Set(['L.sh', 'R.sh', 'L.el', 'R.el'].map(x => BI[x]));
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) if (armB.has(A.skinIndex[i * 4 + k])) armW[i] += A.skinWeight[i * 4 + k] / 255;
  shape.info = { dom, BI, J, scalp: A.scalp, pos: shape.pos, nrm: shape.nrm, armW };
  return shape.info;
}
// A copy of part of the body pushed out along the normals. sel(i) picks vertices, thick(i) sets the gap.
export function shellGeometry(shape, shapeKey, key, sel, thick, groups = ['body'], extra = null, smoothPasses = 4, opt = {}) {
  const ck = shapeKey + '|shell|' + key;
  if (geoCache.has(ck)) return geoCache.get(ck);
  const { meta, A } = DATA, n = meta.count, [P, N] = clothBase(shape, shapeKey);
  const pos = new Float32Array(n * 3), on = new Uint8Array(n), f = new Float32Array(n), th = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = sel(i); f[i] = typeof r === 'number' ? r : (r ? 1 : -1); on[i] = f[i] > 0 ? 1 : 0; }
  for (let i = 0; i < n; i++) th[i] = on[i] ? thick(i) : 0;
  // smooth the gap over the surface so neighbouring cloth never steps apart into spikes
  const nb = new Map();
  { const orig = A.orig; const link = (a, b) => { const oa = orig[a], ob = orig[b]; if (oa === ob) return; let s2 = nb.get(oa); if (!s2) nb.set(oa, s2 = new Set()); s2.add(ob); };
    for (const gname of groups) { const g = meta.groups[gname]; for (let i = g[0]; i < g[0] + g[1]; i += 3) { const a = A.index[i], b = A.index[i + 1], c = A.index[i + 2]; if (!(on[a] || on[b] || on[c])) continue; link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a); } }
    const T = new Float32Array(65536), has = new Uint8Array(65536);
    for (let i = 0; i < n; i++) if (on[i]) { T[orig[i]] = Math.max(T[orig[i]], th[i]); has[orig[i]] = 1; }
    for (let pass = 0; pass < (smoothPasses ?? 4); pass++) { const T2 = new Float32Array(T); for (const [o, set] of nb) { if (!has[o]) continue; let a = 0, c = 0; for (const q of set) if (has[q]) { a += T[q]; c++; } if (c) T2[o] = T[o] * 0.45 + (a / c) * 0.55; } T.set(T2); }
    for (let i = 0; i < n; i++) if (on[i]) th[i] = T[orig[i]]; }
  for (let i = 0; i < n; i++) {
    const t = th[i];
    pos[i * 3] = P[i * 3] + N[i * 3] * t; pos[i * 3 + 1] = P[i * 3 + 1] + N[i * 3 + 1] * t; pos[i * 3 + 2] = P[i * 3 + 2] + N[i * 3 + 2] * t;
  }
  // cloth bridges over the body's small detail (pecs, ribs, toes) instead of shrink-wrapping it:
  // relax the surface a few times, never letting it sink under the skin
  if (opt.posPasses) { const orig = A.orig, X = new Float64Array(65536 * 3), B = new Float64Array(65536 * 3), Nn = new Float64Array(65536 * 3), Tm = new Float32Array(65536), has = new Uint8Array(65536), inner = new Uint8Array(65536).fill(1);
    for (let i = 0; i < n; i++) { const o = orig[i]; if (!on[i]) continue; has[o] = 1; Tm[o] = th[i]; for (let q = 0; q < 3; q++) { X[o * 3 + q] = pos[i * 3 + q]; B[o * 3 + q] = P[i * 3 + q]; Nn[o * 3 + q] = N[i * 3 + q]; } }
    for (const [o, set] of nb) if (has[o]) for (const q of set) if (!has[q]) inner[o] = 0;
    for (let pass = 0; pass < opt.posPasses; pass++) { const X2 = new Float64Array(X);
      for (const [o, set] of nb) { if (!has[o] || !inner[o]) continue; let x = 0, y = 0, z = 0, c = 0; for (const q of set) if (has[q]) { x += X[q * 3]; y += X[q * 3 + 1]; z += X[q * 3 + 2]; c++; } if (!c) continue;
        const k = opt.posK ?? 0.5; let nx = X[o * 3] + (x / c - X[o * 3]) * k, ny = X[o * 3 + 1] + (y / c - X[o * 3 + 1]) * k, nz = X[o * 3 + 2] + (z / c - X[o * 3 + 2]) * k;
        const d = (nx - B[o * 3]) * Nn[o * 3] + (ny - B[o * 3 + 1]) * Nn[o * 3 + 1] + (nz - B[o * 3 + 2]) * Nn[o * 3 + 2], mn = Tm[o] * 0.7 - (opt.sink || 0);
        if (d < mn) { nx += Nn[o * 3] * (mn - d); ny += Nn[o * 3 + 1] * (mn - d); nz += Nn[o * 3 + 2] * (mn - d); }
        X2[o * 3] = nx; X2[o * 3 + 1] = ny; X2[o * 3 + 2] = nz; }
      X.set(X2); }
    if (opt.sole) for (let o = 0; o < 65536; o++) if (has[o] && X[o * 3 + 1] < opt.sole) { X[o * 3 + 1] = Math.min(X[o * 3 + 1], -0.002) * 0.2 - 0.004; }
    for (let i = 0; i < n; i++) if (on[i]) { const o = orig[i]; pos[i * 3] = X[o * 3]; pos[i * 3 + 1] = X[o * 3 + 1]; pos[i * 3 + 2] = X[o * 3 + 2]; } }
  // triangles that touch the garment; outside corners slide onto the cut so hems and collars run clean
  const tri = [], snap = new Float32Array(n * 4);
  for (const gname of groups) { const g = meta.groups[gname]; for (let i = g[0]; i < g[0] + g[1]; i += 3) {
    const a = A.index[i], b = A.index[i + 1], c = A.index[i + 2], k = on[a] + on[b] + on[c];
    if (!k) continue; tri.push(a, b, c);
    if (k === 3) continue;
    for (const [u, w] of [[a, b], [b, a], [a, c], [c, a], [b, c], [c, b]]) {
      if (!on[u] || on[w]) continue;
      const t = f[u] / (f[u] - f[w]);
      for (let q = 0; q < 3; q++) snap[w * 4 + q] += P[u * 3 + q] + (P[w * 3 + q] - P[u * 3 + q]) * t + N[u * 3 + q] * th[u];
      snap[w * 4 + 3] += 1;
    }
  } }
  for (let i = 0; i < n; i++) if (snap[i * 4 + 3]) { const c = snap[i * 4 + 3]; pos[i * 3] = snap[i * 4] / c; pos[i * 3 + 1] = snap[i * 4 + 1] / c; pos[i * 3 + 2] = snap[i * 4 + 2] / c; on[i] = on[i] || 2; }
  // weld seam duplicates so the shell has no cracks where the uv layout is cut
  const orig = A.orig, acc = new Map();
  for (let i = 0; i < n; i++) if (on[i]) { const o = orig[i]; const a = acc.get(o); if (a) { a.push(i); } else acc.set(o, [i]); }
  for (const list of acc.values()) if (list.length > 1) { let x = 0, y = 0, z = 0; for (const i of list) { x += pos[i * 3]; y += pos[i * 3 + 1]; z += pos[i * 3 + 2]; } x /= list.length; y /= list.length; z /= list.length; for (const i of list) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; } }
  const ix = tri;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2));
  geo.setAttribute('skinIndex', bodySkinIndex());
  geo.setAttribute('skinWeight', bodySkinWeight());
  geo.userData.weld = A.orig;
  if (extra) extra(geo, on, ix);
  geo.setIndex(ix);
  if (extra || opt.posPasses) weldNormals(geo);
  const cov = new Uint8Array(n); for (let i = 0; i < n; i++) cov[i] = on[i] === 1 ? 1 : 0;
  compactGeometry(geo);
  geo.computeBoundingSphere(); geo.boundingSphere.radius = 1.4;
  geo.userData.covered = cov;
  geoCache.set(ck, geo);
  return geo;
}
// The surface cloth is laid over: the body with its small detail (nipples, navel, ribs) smoothed away,
// so a shirt hangs over a chest the way fabric does. Taubin smoothing keeps the size; only the trunk is touched.
const baseCache = new Map();
function clothBase(shape, key) {
  if (baseCache.has(key)) return baseCache.get(key);
  const { meta, A } = DATA, n = meta.count, orig = A.orig, P = new Float32Array(shape.pos), N = new Float32Array(shape.nrm);
  const B = meta.bones, trunk = new Set(['spine', 'hips'].map(nm => B.findIndex(b => b.name === nm)));
  const dom = new Int32Array(n); for (let i = 0; i < n; i++) { let bw = -1, bi = 0; for (let k = 0; k < 4; k++) { const w = A.skinWeight[i * 4 + k]; if (w > bw) { bw = w; bi = A.skinIndex[i * 4 + k]; } } dom[i] = bi; }
  const nb = new Map(), g = meta.groups.body, link = (a, b) => { const oa = orig[a], ob = orig[b]; if (oa === ob) return; let st = nb.get(oa); if (!st) nb.set(oa, st = new Set()); st.add(ob); };
  for (let i = g[0]; i < g[0] + g[1]; i += 3) { const a = A.index[i], b = A.index[i + 1], c = A.index[i + 2]; link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a); }
  const X = new Float64Array(65536 * 3), M = new Uint8Array(65536), NN = new Float64Array(65536 * 3);
  for (let i = 0; i < n; i++) { const o = orig[i]; for (let q = 0; q < 3; q++) { X[o * 3 + q] = P[i * 3 + q]; NN[o * 3 + q] = N[i * 3 + q]; } if (trunk.has(dom[i])) M[o] = 1; }
  const step = (F, lam) => { const F2 = new Float64Array(F); for (const [o, st] of nb) { if (!M[o]) continue; let x = 0, y = 0, z = 0, c = 0; for (const q of st) { x += F[q * 3]; y += F[q * 3 + 1]; z += F[q * 3 + 2]; c++; } F2[o * 3] += (x / c - F[o * 3]) * lam; F2[o * 3 + 1] += (y / c - F[o * 3 + 1]) * lam; F2[o * 3 + 2] += (z / c - F[o * 3 + 2]) * lam; } F.set(F2); };
  for (let pass = 0; pass < 10; pass++) { step(X, 0.5); step(X, -0.53); step(NN, 0.5); }
  for (let i = 0; i < n; i++) { const o = orig[i]; if (!M[o]) continue; const l = Math.hypot(NN[o * 3], NN[o * 3 + 1], NN[o * 3 + 2]) || 1; for (let q = 0; q < 3; q++) { P[i * 3 + q] = X[o * 3 + q]; N[i * 3 + q] = NN[o * 3 + q] / l; } }
  const r = [P, N]; baseCache.set(key, r); return r;
}
// keep only the vertices a garment actually uses: a shirt needs a few thousand of the body's 18,000,
// and every person on scene carries several garments, so this saves a lot of phone memory
function compactGeometry(geo) {
  const idx = geo.index.array, m = geo.attributes.position.count, map = new Int32Array(m).fill(-1); let k = 0;
  for (let i = 0; i < idx.length; i++) if (map[idx[i]] < 0) map[idx[i]] = k++;
  const ni = new (k > 65535 ? Uint32Array : Uint16Array)(idx.length); for (let i = 0; i < idx.length; i++) ni[i] = map[idx[i]];
  for (const name of Object.keys(geo.attributes)) { const a = geo.attributes[name], sz = a.itemSize, src = a.array, dst = new src.constructor(k * sz);
    for (let i = 0; i < m; i++) if (map[i] >= 0) for (let q = 0; q < sz; q++) dst[map[i] * sz + q] = src[i * sz + q];
    geo.setAttribute(name, new THREE.BufferAttribute(dst, sz, a.normalized)); }
  const w = geo.userData.weld; if (w) { const w2 = new (w.constructor)(k); for (let i = 0; i < m; i++) if (map[i] >= 0) w2[map[i]] = w[i]; geo.userData.weld = w2; }
  geo.setIndex(new THREE.BufferAttribute(ni, 1));
}
// normals from the cloth's own surface (the body's would show toes and ribs through it), welded over uv seams
export function weldNormals(geo) {
  geo.computeVertexNormals(); const orig = geo.userData.weld, nn = geo.attributes.normal.array, n = nn.length / 3, acc = new Float32Array(65536 * 3);
  for (let i = 0; i < n; i++) { const o = orig[i] * 3; acc[o] += nn[i * 3]; acc[o + 1] += nn[i * 3 + 1]; acc[o + 2] += nn[i * 3 + 2]; }
  for (let i = 0; i < n; i++) { const o = orig[i] * 3, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1; nn[i * 3] = acc[o] / l; nn[i * 3 + 1] = acc[o + 1] / l; nn[i * 3 + 2] = acc[o + 2] / l; }
}
let _ski = null, _skw = null;
function bodySkinIndex() { return _ski || (_ski = new THREE.Uint16BufferAttribute(Uint16Array.from(DATA.A.skinIndex), 4)); }
// Uint8 weights /255 never sum to exactly 1; any shortfall moves the vertex by that fraction of the
// person's world position, which tears people apart away from the map's origin. Normalise exactly.
function normWeights(u8) { const f = new Float32Array(u8.length); for (let i = 0; i < u8.length; i += 4) { const t = u8[i] + u8[i + 1] + u8[i + 2] + u8[i + 3]; if (!t) { f[i] = 1; continue; } let a = 0; for (let k = 1; k < 4; k++) { f[i + k] = u8[i + k] / t; a += f[i + k]; } f[i] = 1 - a; } return f; }
function bodySkinWeight() { if (_skw) return _skw; const f = normWeights(DATA.A.skinWeight); return (_skw = new THREE.BufferAttribute(f, 4)); }

// strands for hair: fine wavy lines running down the head, tiled round it
const hairTexCache = new Map();
export function hairTexture(hex, curly = false) {
  const key = hex + (curly ? 'c' : '');
  if (hairTexCache.has(key)) return hairTexCache.get(key);
  const S = 256, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data, hc = col(hex);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const w = curly ? Math.sin(j * 0.35 + i * 0.2) * 3 : Math.sin(j * 0.05) * 2;
    const u = i + w, st = vnoise(u * 0.9, j * 0.03, 21) * 0.6 + vnoise(u * 2.6, j * 0.08, 22) * 0.4;
    const l = 0.55 + st * 0.75 + (curly ? (vnoise(i * 0.3, j * 0.3, 23) - 0.5) * 0.3 : 0);
    const k = (j * S + i) * 4; d[k] = Math.min(255, hc[0] * l); d[k + 1] = Math.min(255, hc[1] * l); d[k + 2] = Math.min(255, hc[2] * l); d[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 2);
  hairTexCache.set(key, t); return t;
}

// Dress a body: specs = [{key, sel(info) -> (i)=>bool, thick(info) -> (i)=>m, mat, groups?, hides?, extra?, order?}]
export function dressBody(k, look, specs) {
  const shape = bodyShape(k), shapeKey = JSON.stringify(k), info = vertexInfo(shape);
  const n = DATA.meta.count, covered = new Uint8Array(n);
  const built = specs.map(s => {
    const geo = shellGeometry(shape, shapeKey, s.key, s.sel(info), s.thick(info), s.groups || ['body'], s.extra || null, 4, { posPasses: s.posPasses || 0, posK: s.posK, sole: s.sole, sink: s.sink });
    if (s.hides !== false) { const on = geo.userData.covered; for (let i = 0; i < n; i++) if (on[i]) covered[i] = 1; }
    return { s, geo };
  });
  const hideKey = specs.filter(s => s.hides !== false).map(s => s.key).join(',');
  const B = buildBody(k, Object.assign({}, look, { hide: hideKey ? (a, b, c) => covered[a] && covered[b] && covered[c] : null, hideKey }));
  for (const { s, geo } of built) {
    const m = new THREE.SkinnedMesh(geo, s.mat); m.name = s.key;
    m.castShadow = s.shadow !== false; m.receiveShadow = true; m.frustumCulled = false;
    if (s.order) m.renderOrder = s.order;
    B.root.add(m); m.bind(B.sk.skeleton);
  }
  B.info = info;
  return B;
}
