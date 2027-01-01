// Realistic people for Wildmere: clothes, shoes and hair laid over the MakeHuman body (CC0, see people/LICENSE.txt),
// ported from Blake's Into the Smoke. The old figure's rig still runs every pose; each frame its joints are copied onto the bones.
import * as THREE from 'three';
import * as PPL from './people.js';
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mesh = (g, m, sh = true) => { const o = new THREE.Mesh(g, m); o.castShadow = sh; return o; };
const mat = (c, r = .6, mt = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt });
function tubeFill(info, key, member, A, B, binLen = 0.03, sectors = 16, hang = false, taper = 0.99, cap = 0.05) {
  info.fills = info.fills || {};
  if (info.fills[key]) return info.fills[key];
  const { pos } = info, n = pos.length / 3, out = new Float32Array(n);
  const ax = new THREE.Vector3().subVectors(B, A), len = ax.length(); ax.normalize();
  const ref = Math.abs(ax.y) > 0.8 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const e1 = new THREE.Vector3().crossVectors(ax, ref).normalize(), e2 = new THREE.Vector3().crossVectors(ax, e1);
  const nb = Math.ceil(len / binLen) + 2, R = new Float32Array(nb * sectors), vr = new Float32Array(n), vb = new Int16Array(n).fill(-1), vs = new Int16Array(n), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (!member(i)) continue;
    v.set(pos[i * 3] - A.x, pos[i * 3 + 1] - A.y, pos[i * 3 + 2] - A.z);
    const t = v.dot(ax), b = Math.min(nb - 1, Math.max(0, Math.floor(t / binLen) + 1));
    v.addScaledVector(ax, -t);
    const r = v.length(), sct = Math.floor(((Math.atan2(v.dot(e2), v.dot(e1)) / (Math.PI * 2)) + 1) % 1 * sectors) % sectors;
    vr[i] = r; vb[i] = b; vs[i] = sct; const k = b * sectors + sct; if (r > R[k]) R[k] = r;
  }
  // smooth round the tube and along it, then let it hang from above
  let W = new Float32Array(R.length);
  for (let b = 0; b < nb; b++) for (let k = 0; k < sectors; k++) { let m = 0; for (let dk = -2; dk <= 2; dk++) m = Math.max(m, R[b * sectors + ((k + dk + sectors) % sectors)] * (1 - Math.abs(dk) * 0.03)); W[b * sectors + k] = m; }
  if (hang) for (let b = 1; b < nb; b++) for (let k = 0; k < sectors; k++) W[b * sectors + k] = Math.max(W[b * sectors + k], W[(b - 1) * sectors + k] * taper);
  else for (let b = 0; b < nb; b++) for (let k = 0; k < sectors; k++) { const up = b > 0 ? W[(b - 1) * sectors + k] : 0, dn = b < nb - 1 ? W[(b + 1) * sectors + k] : 0; W[b * sectors + k] = Math.max(W[b * sectors + k], Math.min(up, dn) * 0.98); }
  for (let pass = 0; pass < 2; pass++) { const W2 = new Float32Array(W.length); for (let b = 0; b < nb; b++) for (let k = 0; k < sectors; k++) { let a = 0, c = 0; for (let db = -1; db <= 1; db++) for (let dk = -1; dk <= 1; dk++) { const bb = b + db; if (bb < 0 || bb >= nb) continue; const w = (db ? 0.5 : 1) * (dk ? 0.5 : 1); a += W[bb * sectors + ((k + dk + sectors) % sectors)] * w; c += w; } W2[b * sectors + k] = a / c; } W = W2; }
  // read it back smoothly between bins and sectors
  for (let i = 0; i < n; i++) if (vb[i] >= 0) {
    v.set(pos[i * 3] - A.x, pos[i * 3 + 1] - A.y, pos[i * 3 + 2] - A.z);
    const tt = v.dot(ax) / binLen + 1 - 0.5; v.addScaledVector(ax, -v.dot(ax));
    const sa = ((Math.atan2(v.dot(e2), v.dot(e1)) / (Math.PI * 2)) + 1) % 1 * sectors - 0.5;
    const b0 = Math.min(nb - 1, Math.max(0, Math.floor(tt))), b1 = Math.min(nb - 1, b0 + 1), fb = Math.min(1, Math.max(0, tt - b0));
    const k0 = ((Math.floor(sa) % sectors) + sectors) % sectors, k1 = (k0 + 1) % sectors, fk = sa - Math.floor(sa);
    const w = (W[b0 * sectors + k0] * (1 - fk) + W[b0 * sectors + k1] * fk) * (1 - fb) + (W[b1 * sectors + k0] * (1 - fk) + W[b1 * sectors + k1] * fk) * fb;
    out[i] = Math.min(cap, Math.max(0, w - vr[i]));
  }
  return (info.fills[key] = out);
}
// trousers hang straight from the widest part of the leg instead of hugging every curve
function legFill(info) {
  if (info.legFill) return info.legFill;
  const { dom, BI, J, pos } = info, n = dom.length, out = new Float32Array(n), r = new Float32Array(n), bin = new Int16Array(n), side = new Int8Array(n);
  const mx = [new Map(), new Map()];
  const legs = [[BI['LL.hp'], BI['LL.kn'], J('LL.hp'), J('LL.an')], [BI['RL.hp'], BI['RL.kn'], J('RL.hp'), J('RL.an')]];
  for (let i = 0; i < n; i++) {
    const d = dom[i]; let s2 = -1; if (d === legs[0][0] || d === legs[0][1]) s2 = 0; else if (d === legs[1][0] || d === legs[1][1]) s2 = 1; if (s2 < 0) continue;
    const [, , h, a] = legs[s2], y = pos[i * 3 + 1], t = Math.min(1, Math.max(0, (h.y - y) / (h.y - a.y)));
    const ax = h.x + (a.x - h.x) * t, az = h.z + (a.z - h.z) * t;
    r[i] = Math.hypot(pos[i * 3] - ax, pos[i * 3 + 2] - az); bin[i] = Math.floor(y / 0.03); side[i] = s2 + 1;
    const m = mx[s2]; m.set(bin[i], Math.max(m.get(bin[i]) || 0, r[i]));
  }
  for (let i = 0; i < n; i++) if (side[i]) { const m = mx[side[i] - 1]; const a = m.get(bin[i]) || 0, b2 = m.get(bin[i] + 1) || a; out[i] = Math.min(0.022, Math.max(0, Math.max(a, b2 * 0.95) * 0.9 - r[i])); }
  return (info.legFill = out);
}
// what a garment covers, in terms of the body's own bones and rest heights
// A shoe is not a sock: a rigid shoe on each ankle bone, shaped from that foot's own footprint
// (rounded toe box, flat sole), sized to swallow the foot shell so no toe ever shows.
function makeShoes(info, mat, opt = {}) {
  const { dom, BI, J, pos } = info, n = pos.length / 3, out = [];
  for (const [bn, sx] of [['LL.an', -1], ['RL.an', 1]]) {
    const bi = BI[bn], aj = J(bn), top = aj.y + 0.02, ids = [];
    for (let i = 0; i < n; i++) if (dom[i] === bi && pos[i * 3 + 1] < top) ids.push(i);
    if (ids.length < 20) continue;
    let z0 = 1e9, z1 = -1e9; for (const i of ids) { z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]); }
    const NB = 16, xa = new Float32Array(NB).fill(1e9), xb = new Float32Array(NB).fill(-1e9), yt = new Float32Array(NB).fill(0);
    for (const i of ids) { const k = Math.min(NB - 1, Math.floor((pos[i * 3 + 2] - z0) / (z1 - z0 + 1e-6) * NB)); xa[k] = Math.min(xa[k], pos[i * 3]); xb[k] = Math.max(xb[k], pos[i * 3]); yt[k] = Math.max(yt[k], pos[i * 3 + 1]); }
    for (let k = 1; k < NB; k++) if (xa[k] > 1e8) { xa[k] = xa[k - 1]; xb[k] = xb[k - 1]; yt[k] = yt[k - 1]; }
    for (let k = NB - 2; k >= 0; k--) if (xa[k] > 1e8) { xa[k] = xa[k + 1]; xb[k] = xb[k + 1]; yt[k] = yt[k + 1]; }
    for (let pass = 0; pass < 2; pass++) for (const arr of [xa, xb, yt]) { const c = Float32Array.from(arr); for (let k = 1; k < NB - 1; k++) arr[k] = (c[k - 1] + c[k] * 2 + c[k + 1]) / 4; }
    const mg = opt.margin ?? 0.017, ZA = z0 - 0.012, ZB = z1 + 0.02, NU = 26, NS = 22, P = [], UV = [], I = [], C = [];
    const prof = (u) => { const f = Math.min(NB - 1.001, Math.max(0, (u * (ZB - ZA) + ZA - z0) / (z1 - z0) * NB - 0.5)), k = Math.floor(f), t = f - k, L = (a) => a[k] + (a[Math.min(NB - 1, k + 1)] - a[k]) * t; return [L(xa), L(xb), L(yt)]; };
    for (let iu = 0; iu <= NU; iu++) {
      const u = iu / NU, z = ZA + u * (ZB - ZA); let [a, bb, ty] = prof(u);
      // rounded heel and toe: the section closes off at both ends
      const endS = u < 0.12 ? Math.sqrt(Math.max(0, 1 - Math.pow((0.12 - u) / 0.12, 2))) : u > 0.8 ? Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.8) / 0.2, 2))) : 1;
      const cx = (a + bb) / 2 + (u > 0.6 ? sx * -0.004 * (u - 0.6) : 0), hw = ((bb - a) / 2 + mg) * (0.25 + 0.75 * endS);
      const ht = Math.max(0.045, Math.min(top - 0.01, ty + mg)) * (u > 0.8 ? 0.55 + 0.45 * endS : 1), toeLift = u > 0.88 ? (u - 0.88) * 0.06 : 0;
      for (let is = 0; is <= NS; is++) {
        const ang = is / NS * Math.PI * 2, c = Math.cos(ang), sn = Math.sin(ang), e = sn < 0 ? 0.25 : 0.7;
        const x = cx + Math.sign(c) * Math.pow(Math.abs(c), e) * hw * (sn < 0 ? 1 : 0.96);
        const yc = ht * 0.42, yy = yc + toeLift * (sn < 0 ? 1 : 0.3) + Math.sign(sn) * Math.pow(Math.abs(sn), e) * (sn < 0 ? yc + 0.004 : ht - yc);
        P.push(x - aj.x, yy - aj.y, z - aj.z); UV.push(is / NS * 2, u * 3); if (yy < 0.016) C.push(0.26, 0.22, 0.19); else if (yy < 0.021) C.push(1.25, 1.22, 1.18); else C.push(1, 1, 1);
      }
    }
    for (let iu = 0; iu < NU; iu++) for (let is = 0; is < NS; is++) { const a = iu * (NS + 1) + is, b2 = a + NS + 1; I.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
    if (!mat.userData.vc) { mat = mat.clone(); mat.vertexColors = true; mat.userData.vc = true; } const shoe = new THREE.Mesh(g, mat); shoe.name = 'shoe'; shoe.castShadow = true; shoe.userData.bone = bn; out.push(shoe);
    // laces criss-crossing the instep, with eyelets, and a stitched line round the top of the sole
    if (!opt.noLaces) { const lc = new THREE.Color(mat.color).getHSL({}).l > 0.6 ? '#3a3a40' : '#f2efe8', lm = new THREE.MeshStandardMaterial({ color: lc, roughness: 0.8 }), pts = [];
      for (let k = 0; k < 4; k++) { const u = 0.44 + k * 0.075; let [a, bb, ty] = prof(u); const z = ZA + u * (ZB - ZA), cx = (a + bb) / 2, hw = ((bb - a) / 2 + mg) * 0.42, ht = Math.max(0.045, Math.min(top - 0.01, ty + mg)) + 0.002;
        pts.push([new THREE.Vector3(cx - hw, ht - 0.006, z), new THREE.Vector3(cx + hw, ht - 0.006, z + 0.03)], [new THREE.Vector3(cx + hw, ht - 0.006, z), new THREE.Vector3(cx - hw, ht - 0.006, z + 0.03)]); }
      for (const [p0, p1] of pts) { const mid = p0.clone().lerp(p1, 0.5); mid.y += 0.007; const l = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, mid, p1), 5, 0.0022, 4), lm); l.position.set(-aj.x, -aj.y, -aj.z); l.castShadow = false; shoe.add(l); } }
  }
  return out;
}
// Trousers are tubes, not leggings: past the crotch each leg of cloth stands off the leg on a straight,
// slowly tapering round section (never tighter than the shell, never crossing the midline).
function legTubes(geo, on, info, rTop, rBot, crotchY) {
  const p = geo.attributes.position.array, n = on.length, { dom, BI, J } = info;
  for (const [hpN, knN, anN, side] of [['LL.hp', 'LL.kn', 'LL.an', -1], ['RL.hp', 'RL.kn', 'RL.an', 1]]) {
    const A = J(hpN), Bv = J(anN), ax = new THREE.Vector3().subVectors(Bv, A), L = ax.length(); ax.normalize();
    const set = new Set([BI[hpN], BI[knN], BI[anN]]), v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < n; i++) { if (!on[i] || !set.has(dom[i])) continue;
      v.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (Math.sign(v.x) !== side && Math.abs(v.x) > 0.02) continue;
      const t = Math.min(1, Math.max(0, d.subVectors(v, A).dot(ax) / L)); c.copy(A).addScaledVector(ax, t * L); d.subVectors(v, c); const r = d.length(); if (r < 1e-5) continue;
      const w = smoothstep(crotchY + 0.02, crotchY - 0.09, v.y), R = rTop + (rBot - rTop) * t;
      let nr = Math.max(r, r + (R - r) * w); d.multiplyScalar(nr / r); const nx = c.x + d.x;
      if (Math.sign(nx) !== side || Math.abs(nx) < 0.004) d.x = side * 0.004 - c.x;
      p[i * 3] = c.x + d.x; p[i * 3 + 1] = c.y + d.y; p[i * 3 + 2] = c.z + d.z; }
  }
  geo.attributes.position.needsUpdate = true;
}
// Cloth uvs from cylinders round each limb and the trunk, in metres, so the weave runs straight and even
// instead of swirling with the body's own uv layout. Triangles across the seam get their own copies.
function clothUV(geo, on, tri, info, scale = 1 / 1.4) {
  const p = geo.attributes.position.array, n = p.length / 3, { dom, BI, J } = info, uv = new Float32Array(n * 2);
  const regions = [];
  const limb = (names, a, b, seamDir, rr) => regions.push({ set: new Set(names.map(x => BI[x]).filter(x => x !== undefined)), a: J(a), b: J(b), seam: seamDir, rr });
  const fingers = (s) => { const o = []; for (let i = 0; i <= 4; i++) for (let j = 1; j <= 3; j++) o.push(s + '.f' + i + j); return o; };
  limb(['LL.hp', 'LL.kn', 'LL.an'], 'LL.hp', 'LL.an', new THREE.Vector3(1, 0, 0), 0.08);
  limb(['RL.hp', 'RL.kn', 'RL.an'], 'RL.hp', 'RL.an', new THREE.Vector3(-1, 0, 0), 0.08);
  limb(['L.sh', 'L.el', 'L.wr', ...fingers('L')], 'L.sh', 'L.wr', new THREE.Vector3(1, 0, 0), 0.05);
  limb(['R.sh', 'R.el', 'R.wr', ...fingers('R')], 'R.sh', 'R.wr', new THREE.Vector3(-1, 0, 0), 0.05);
  const hip = J('hips'); regions.push({ set: null, a: new THREE.Vector3(hip.x, 2, hip.z), b: new THREE.Vector3(hip.x, 0, hip.z), seam: new THREE.Vector3(0, 0, -1), rr: 0.15 });
  const reg = new Int8Array(n), ang = new Float32Array(n), v = new THREE.Vector3(), d = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  regions.forEach(R => { R.ax = new THREE.Vector3().subVectors(R.b, R.a).normalize(); R.e1 = R.seam.clone().addScaledVector(R.ax, -R.seam.dot(R.ax)).normalize().negate(); R.e2 = new THREE.Vector3().crossVectors(R.ax, R.e1); });
  for (let i = 0; i < n; i++) { if (!on[i]) continue; let k = regions.findIndex(R => R.set && R.set.has(dom[i])); if (k < 0) k = regions.length - 1; reg[i] = k; const R = regions[k];
    v.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); d.subVectors(v, R.a); const h = d.dot(R.ax); d.addScaledVector(R.ax, -h);
    ang[i] = Math.atan2(d.dot(R.e2), d.dot(R.e1)); uv[i * 2] = ang[i] * R.rr * scale; uv[i * 2 + 1] = -h * scale + k * 0.37; }
  // split triangles that run across a seam (angle wrap) or between two regions' uv islands
  const extra = new Map(), add = [];
  const dup = (i, du) => { const key = i + ':' + du; if (extra.has(key)) return extra.get(key); const j = n + add.length; add.push([i, du]); extra.set(key, j); return j; };
  for (let t = 0; t < tri.length; t += 3) { const a = tri[t], b = tri[t + 1], c = tri[t + 2]; if (!(on[a] || on[b] || on[c])) continue;
    const ids = [a, b, c]; const k = reg[ids.find(x => on[x]) ?? a];
    for (let q = 0; q < 3; q++) if (!on[ids[q]] || reg[ids[q]] !== k) { /* a snapped edge corner or another region: give it this region's mapping */ }
    const angs = ids.map(x => ang[x]); if (Math.max(...angs) - Math.min(...angs) > Math.PI) for (let q = 0; q < 3; q++) if (angs[q] < 0) tri[t + q] = dup(ids[q], 2 * Math.PI * regions[k].rr * scale); }
  const m = n + add.length, grow = (attr) => { const src = attr.array, sz = attr.itemSize, dst = new src.constructor(m * sz); dst.set(src); add.forEach(([i], j) => { for (let q = 0; q < sz; q++) dst[(n + j) * sz + q] = src[i * sz + q]; }); return new THREE.BufferAttribute(dst, sz, attr.normalized); };
  for (const name of Object.keys(geo.attributes)) if (name !== 'uv') geo.setAttribute(name, grow(geo.attributes[name]));
  const uv2 = new Float32Array(m * 2); uv2.set(uv); add.forEach(([i, du], j) => { uv2[(n + j) * 2] = uv[i * 2] + du; uv2[(n + j) * 2 + 1] = uv[i * 2 + 1]; });
  geo.setAttribute('uv', new THREE.BufferAttribute(uv2, 2));
  const w = geo.userData.weld, w2 = new (w.constructor)(m); w2.set(w); add.forEach(([i], j) => { w2[n + j] = w[i]; }); geo.userData.weld = w2;
}
// how far forward the trunk's skin reaches at a height (within |x| < halfW), and how far out it reaches to one side
function frontZ(info, y, halfW) { const p = info.pos; let z = -9; for (let i = 0; i < p.length / 3; i++) { const yy = p[i * 3 + 1]; if (Math.abs(yy - y) < 0.02 && Math.abs(p[i * 3]) < halfW && info.armW[i] < 0.2) z = Math.max(z, p[i * 3 + 2]); } return z > -9 ? z : 0.1; }
function surfZ(info, x, y, side) { const p = info.pos; let z = side > 0 ? -9 : 9; for (let i = 0; i < p.length / 3; i++) { if (Math.abs(p[i * 3 + 1] - y) < 0.025 && Math.abs(p[i * 3] - x) < 0.025 && info.armW[i] < 0.2) z = side > 0 ? Math.max(z, p[i * 3 + 2]) : Math.min(z, p[i * 3 + 2]); } return Math.abs(z) > 5 ? side * 0.1 : z; }
function sideX(info, y, sgn) { const p = info.pos; let x = 0; for (let i = 0; i < p.length / 3; i++) { const yy = p[i * 3 + 1]; if (Math.abs(yy - y) < 0.025 && info.armW[i] < 0.1 && Math.abs(p[i * 3 + 2]) < 0.2) { const v = p[i * 3] * sgn; if (v > x) x = v; } } return x * sgn; }
function garmentSpecs(o, info, m, hsh) {
  const { dom, BI, J, pos } = info, b = (n) => BI[n];
  const Y = (i) => pos[i * 3 + 1];
  const isArmU = (d) => d === b('L.sh') || d === b('R.sh'), isArmF = (d) => d === b('L.el') || d === b('R.el');
  const isHand = (d) => d === b('L.wr') || d === b('R.wr') || (d >= b('L.f01') && d <= b('L.f43')) || (d >= b('R.f01') && d <= b('R.f43'));
  const isThigh = (d) => d === b('LL.hp') || d === b('RL.hp'), isShin = (d) => d === b('LL.kn') || d === b('RL.kn'), isFoot = (d) => d === b('LL.an') || d === b('RL.an');
  const waistY = J('spine').y + 0.02, hipY = J('hips').y, ankleY = J('LL.an').y, kneeY = J('LL.kn').y;
  const shY = J('L.sh').y, elY = J('L.el').y, wrY = J('L.wr').y, neckY = J('neck').y;
  const S = [];
  const kind = o.outfit;
  const shirt = (key, mat, opt = {}) => { const groups = ['body', 'head'];
    const sleeve = opt.sleeve ?? 'short', hem = opt.hem ?? hipY - 0.06, collar = opt.collar ?? neckY + 0.01, t = opt.thick ?? 0.005, loose = opt.loose ?? 0.006;
    const cutU = sleeve === 'short' ? (shY + elY) / 2 - 0.02 : sleeve === 'elbow' ? elY - 0.02 : -9;
    const cutF = sleeve === 'long' ? wrY + 0.01 : 9;
    const nz = J('neck').z, dip = opt.dip ?? 0.035;
    const neckline = (i) => { const z = pos[i * 3 + 2], x = pos[i * 3]; return collar - Y(i) - dip * smoothstep(nz, nz + 0.08, z) * (1 - smoothstep(0.03, 0.09, Math.abs(x))); };
    const opening = (i) => opt.open ? Math.abs(pos[i * 3]) - opt.open + (pos[i * 3 + 2] < J('spine').z ? 1 : 0) : 1;
    const selF = (i) => { const d = dom[i], y = Y(i); let f = -1; if (d === b('spine')) f = 1; else if (d === b('neck')) f = 1; else if (d === b('hips') || isThigh(d)) f = y - hem; else if (isArmU(d)) f = y - cutU; else if (isArmF(d)) f = y - cutF; if (f > 0 && y > shY - 0.08 && (d === b('spine') || d === b('neck') || isArmU(d))) f = Math.min(f, neckline(i)); if (f > 0 && opt.open && (d === b('spine') || d === b('hips') || d === b('neck'))) f = Math.min(f, opening(i)); return f; };
    S.push({ key, mat, groups, posPasses: opt.posPasses ?? 10, sink: 0.003, extra: (geo, on, tri) => clothUV(geo, on, tri, info), sel: () => selF,
      thick: () => { const tf = tubeFill(info, 'torso' + (opt.hang ? 'H' : ''), (i) => (dom[i] === b('spine') || dom[i] === b('hips') || dom[i] === b('neck') || isArmU(dom[i])) && info.armW[i] < 0.75, J('neck'), new THREE.Vector3(J('hips').x, J('hips').y - 0.35, J('hips').z), 0.025, 20, !!opt.hang, 0.995, opt.cap ?? (opt.hang ? 0.035 : 0.025));
        const afL = tubeFill(info, 'armL' + (opt.hang ? 'H' : ''), (i) => (dom[i] === b('L.sh') || dom[i] === b('L.el')) && info.armW[i] > 0.5, J('L.sh'), J('L.wr'), 0.03, 14, !!opt.hang, 0.985, opt.hang ? 0.05 : 0.02);
        const afR = tubeFill(info, 'armR' + (opt.hang ? 'H' : ''), (i) => (dom[i] === b('R.sh') || dom[i] === b('R.el')) && info.armW[i] > 0.5, J('R.sh'), J('R.wr'), 0.03, 14, !!opt.hang, 0.985, opt.hang ? 0.05 : 0.02);
        const dr = opt.drape ?? 0.6;
        return (i) => { const d = dom[i], y = Y(i); const torso = d === b('spine') || d === b('hips') || d === b('neck'); const top = smoothstep(shY + 0.03, shY - 0.1, y) * (opt.tuck ? smoothstep(waistY - 0.04, waistY + 0.08, y) : 1), aw = Math.min(1, info.armW[i]); return t + (loose * 0.6 + tf[i] * dr * top) * (1 - aw) + (afL[i] + afR[i]) * dr * 0.8 * smoothstep(shY, shY - 0.08, y) * aw; }; } });
    // hems, cuffs, a collar band and (on open fronts) a facing: a narrow strip of the edge standing a little proud of the cloth
    if (opt.trim) { const main = S[S.length - 1], W = opt.trimW ?? 0.024;
      S.push({ key: key + 'Trim', mat: opt.trim, hides: false, shadow: false, groups, sel: () => (i) => { if (selF(i) <= 0) return -1; const d = dom[i], y = Y(i); let f = -1; const strip = (h) => { if (h > -0.002 && h < W) f = Math.max(f, Math.min(h + 0.002, W - h)); };
          if (d === b('hips') || isThigh(d) || d === b('spine')) strip(y - hem);
          if (isArmU(d) && cutU > -1) strip(y - cutU); if (isArmF(d) && cutF < 5) strip(y - cutF);
          if ((d === b('spine') || d === b('neck') || isArmU(d)) && y > shY - 0.2) strip(neckline(i) * 0.8);
          if (opt.open && (d === b('spine') || d === b('hips') || d === b('neck'))) strip(opening(i) * 0.9);
          return f; }, thick: () => { const mt = main.thick(); return (i) => mt(i) + 0.0045; } }); }
  };
  const pants = (key, mat, opt = {}) => {
    const top = opt.top ?? waistY, bottom = opt.bottom ?? ankleY + 0.035, t = opt.thick ?? 0.006;
    const fl1 = tubeFill(info, 'legL' + (opt.hang ? 'H' : ''), (i) => dom[i] === b('LL.hp') || dom[i] === b('LL.kn'), J('LL.hp'), J('LL.an'), 0.03, 14, !!opt.hang, 0.99, opt.hang ? 0.045 : 0.025), fl2 = tubeFill(info, 'legR' + (opt.hang ? 'H' : ''), (i) => dom[i] === b('RL.hp') || dom[i] === b('RL.kn'), J('RL.hp'), J('RL.an'), 0.03, 14, !!opt.hang, 0.99, opt.hang ? 0.045 : 0.025), fill = { length: 0 };
    const tube = opt.tube; S.push({ key, mat, extra: (geo, on, tri) => { if (tube) legTubes(geo, on, info, tube[0], tube[1], hipY - 0.07); clothUV(geo, on, tri, info); }, sel: () => (i) => { const d = dom[i], y = Y(i); if (d === b('hips')) return top - y; if (d === b('spine')) return top - 0.005 - y; if (isThigh(d)) return 1; if (isShin(d) || isFoot(d)) return y - bottom; return -1; },
      thick: () => (i) => t + (opt.flare ? smoothstep(kneeY, ankleY, Y(i)) * opt.flare : 0) + (opt.baggy ? opt.baggy * smoothstep(top, kneeY, Y(i)) * 0.6 : 0) + (opt.tube ? 0 : (fl1[i] + fl2[i]) * (opt.drape ?? 0.6)) });
  };
  const shoes = (key, mat, opt = {}) => {
    const top = opt.top ?? ankleY + 0.045, t = opt.thick ?? 0.007; S.shoeMat = mat; S.shoeMargin = t + 0.01 + (opt.top > kneeY - 0.2 ? 0.004 : 0);
    S.push({ key, mat, sel: () => (i) => { const d = dom[i], y = Y(i); return (isFoot(d) || isShin(d)) ? top - y : -1; }, thick: () => (i) => t + (Y(i) < 0.03 ? 0.006 : 0) + (isFoot(dom[i]) ? 0.004 : 0) });
  };
  const gloves = (key, mat, opt = {}) => { const top = opt.top ?? wrY + 0.05; S.push({ key, mat, sel: () => (i) => { const d = dom[i]; return isHand(d) ? 1 : isArmF(d) ? top - Y(i) : -1; }, thick: () => () => opt.thick ?? 0.003 }); };
  const band = (key, mat, base, y0, y1, extra = 0.003) => { S.push({ key, mat, hides: false, shadow: false, sel: () => (i) => { const y = Y(i); return base(dom[i], y) ? Math.min(y - y0, y1 - y) : -1; }, thick: () => () => extra }); };
  if (kind === 'instructor') {
    shirt('shirt', m.shirt, o.police ? { sleeve: 'short', hem: hipY - 0.03, loose: 0.002, tuck: true, thick: 0.004 } : { sleeve: 'short', hem: hipY - 0.01, loose: 0.006, hang: true, drape: 0.7 });
    pants('pants', m.pants, { baggy: 0.004, tube: [0.088, 0.064], thick: o.police ? 0.012 : undefined });
    shoes('boots', m.shoes, { top: ankleY + 0.09, thick: 0.009 });
  } else if (kind === 'recruit') {
    shirt('shirt', m.shirt, { sleeve: 'short', hem: hipY - 0.03, loose: 0.002, tuck: true, thick: 0.004 });
    pants('pants', m.pants, { thick: 0.012, bottom: ankleY + 0.04, tube: [0.092, 0.072] });
    shoes('boots', m.shoes, { top: ankleY + 0.07, thick: 0.009 });
  } else if (kind === 'turnout') {
    shirt('coat', m.shirt, { sleeve: 'long', hem: hipY - 0.1, collar: neckY + 0.07, dip: 0.015, thick: 0.02, loose: 0.01, hang: true, drape: 0.9, cap: 0.06 });
    pants('pants', m.pants, { top: waistY + 0.05, thick: 0.018, bottom: ankleY + 0.045, tube: [0.11, 0.1] });
    shoes('boots', m.shoes, { top: ankleY + 0.075, thick: 0.009 });
    if (!o.noGloves) gloves('gloves', m.gloves, { top: wrY + 0.06, thick: 0.006 });
    // reflective trim: round the coat hem, chest and sleeves, and round the trouser cuffs
    const coatArea = (d, y) => d === b('spine') || d === b('hips') || isArmF(d) || isArmU(d);
    const torsoA = (d) => d === b('spine') || d === b('hips');
    const hemY = hipY - 0.072, chestY = shY - 0.135, armY = wrY + 0.075, legY = kneeY - 0.215;
    S.push({ key: 'trim', mat: m.reflect, hides: false, shadow: false, sel: () => (i) => { const d = dom[i], y = Y(i); let f = -1;
      if (torsoA(d)) f = 0.022 - Math.abs(y - chestY); else if (isArmF(d)) f = 0.022 - Math.abs(y - armY);
      return f > 0 ? f : -1; }, thick: () => { const coat = S.find(q => q.key === 'coat').thick(), pn = S.find(q => q.key === 'pants').thick(); return (i) => (isShin(dom[i]) ? pn(i) : coat(i)) + 0.004; } });
    void coatArea;
  } else if (kind === 'pajamas') {
    const kid = o.height < 1.4;
    shirt('shirt', m.shirt, { sleeve: o.shortSleeves ? 'short' : 'long', hem: hipY - 0.05, loose: 0.006, hang: true, drape: 0.8 });
    pants('pants', m.pants, { bottom: ankleY + 0.05, tube: kid ? [0.07, 0.06] : [0.088, 0.076] });
    if (o.robe) S.push({ key: 'robe', mat: m.robe, sel: () => (i) => { const d = dom[i], y = Y(i); return (d === b('spine') || d === b('hips') || isArmU(d) || isArmF(d) && y > wrY + 0.06 || isThigh(d) || (isShin(d) && y > kneeY - 0.15)) && !(d === b('neck')); }, thick: () => (i) => 0.014 + 0.02 * smoothstep(hipY, kneeY, Y(i)) });
    void kid;
  } else {
    // casual: a top, trousers or jeans, and shoes
    const sleeve = o.longSleeves || (!o.day && hsh > 0.55) ? 'long' : 'short';
    shirt('shirt', m.shirt, { sleeve: o.jacket || o.coat ? 'short' : sleeve, hem: o.tuck ? waistY - 0.045 : hipY - 0.035, thick: 0.007, loose: o.loose ?? 0.014, hang: true, drape: 0.85, trim: o.coat || o.jacket ? null : m.trim });
    // a zip jacket worn open over the shirt: long sleeves, a hem at the hips and a facing down each front edge
    if (o.jacket) { shirt('coat', m.jacket, { sleeve: 'long', hem: hipY - 0.02, collar: neckY + 0.025, dip: 0.02, thick: 0.012, loose: 0.026, hang: true, drape: 0.95, cap: 0.07, posPasses: 16, open: 0.06, trim: m.jacketTrim });
      const cs = S.find(q => q.key === 'coat'), ss = S.find(q => q.key === 'shirt'), ct = cs.thick; cs.thick = () => { const a = ct(), b2 = ss.thick(); return (i) => Math.max(a(i), b2(i) + 0.012); }; }
    // a long coat over the top: long sleeves, a V at the neck where the shirt shows, and a hem past the hips (the skirts are hung below)
    if (o.coat) { shirt('coat', m.coat, { sleeve: 'long', hem: hipY - 0.03, collar: neckY + 0.035, dip: 0.15, thick: 0.014, loose: 0.03, hang: true, drape: 0.95, cap: 0.08, posPasses: 16, trim: m.coatTrim, trimW: 0.03 });
      // the coat always stands clear of the shirt under it, so the shirt never shows through at the chest
      const cs = S.find(q => q.key === 'coat'), ss = S.find(q => q.key === 'shirt'), ct = cs.thick; cs.thick = () => { const a = ct(), b2 = ss.thick(); return (i) => Math.max(a(i), b2(i) + 0.012); }; }
    if (!o.skirt) pants('pants', m.pants, { top: o.tuck ? waistY + 0.02 : undefined, tube: o.height < 1.4 ? [0.066, 0.05] : o.female ? [0.08, 0.056] : [0.086, 0.062] });
    // a leather belt at the waist (its buckle is added on the body), a wristband or watch strap on the left wrist
    if (o.belt) S.push({ key: 'belt', mat: m.belt, hides: false, shadow: false, sel: () => (i) => { const d = dom[i], y = Y(i); if (!(d === b('hips') || d === b('spine'))) return -1; return Math.min(y - (waistY - 0.042), waistY - 0.004 - y); }, thick: () => { const pn = S.find(q => q.key === 'pants'); const pt = pn ? pn.thick() : () => 0.008; return (i) => pt(i) + 0.008; } });
    if (o.watch) S.push({ key: 'watch', mat: m.watch, hides: false, shadow: false, sel: () => (i) => { if (dom[i] !== b('L.el')) return -1; const y = Y(i); return Math.min(y - (wrY + 0.018), wrY + 0.04 - y); }, thick: () => () => 0.007 });
    // a button placket down the shirt front
    if (o.placket) S.push({ key: 'placket', mat: m.trim, hides: false, shadow: false, sel: () => (i) => { const d = dom[i], y = Y(i); if (!(d === b('spine') || d === b('hips')) || pos[i * 3 + 2] < J('spine').z) return -1; return Math.min(0.013 - Math.abs(pos[i * 3]), y - (o.tuck ? waistY - 0.045 : hipY - 0.035), shY - 0.13 - y); }, thick: () => { const st = S.find(q => q.key === 'shirt').thick(); return (i) => st(i) + 0.003; } });
    // a knitted shawl round the shoulders, its ends hanging down the front
    if (o.shawl) { const zc = J('spine').z;
      // open down the front in a V, two ends hanging to the waist, a point down the back, draped over the tops of the arms
      const openAt = (y) => 0.03 + Math.max(0, neckY - 0.03 - y) * 0.1;
      S.push({ key: 'shawl', mat: m.shawl, hides: false, posPasses: 14, extra: (geo, on, tri) => clothUV(geo, on, tri, info), sel: () => (i) => { const d = dom[i], y = Y(i), x = Math.abs(pos[i * 3]), front = pos[i * 3 + 2] > zc;
        if (!(d === b('spine') || d === b('neck') || isArmU(d))) return -1;
        if (isArmU(d)) return Math.min(y - (shY - 0.13), 0.03);
        if (d === b('neck')) return -1;
        if (x > 0.15 && y < shY - 0.1) return -1; // under the arms the shawl stays on the back and chest, so no slivers poke out at the armpits
        if (front) return Math.min(y - (shY - 0.4 + Math.max(0, x - 0.09) * 1.1), neckY - 0.012 - y, x - openAt(y));
        return Math.min(y - (shY - 0.34 + x * 0.9), neckY - 0.012 - y); },
        thick: () => { const st = S.find(q => q.key === 'shirt').thick(), tf = tubeFill(info, 'torsoHs', (i) => (dom[i] === b('spine') || dom[i] === b('hips') || dom[i] === b('neck') || isArmU(dom[i])) && info.armW[i] < 0.75, J('neck'), new THREE.Vector3(J('hips').x, J('hips').y - 0.35, J('hips').z), 0.025, 20, true, 0.999, 0.09);
          // over the chest the knit lies like a sheet hung from the collarbones: fill in front of the body up to a smooth envelope
          const BX = 0.025, BY = 0.02, nx = 16, ny = 40, y0 = shY - 0.5, E = new Float32Array(nx * ny).fill(-9), fr = new Float32Array(pos.length / 3);
          const isF = (i) => dom[i] === b('spine') && pos[i * 3 + 2] > zc, bx = (i) => Math.min(nx - 1, Math.floor(Math.abs(pos[i * 3]) / BX)), by = (i) => Math.max(0, Math.min(ny - 1, Math.floor((Y(i) - y0) / BY)));
          for (let i = 0; i < fr.length; i++) if (isF(i)) { const k = bx(i) * ny + by(i); E[k] = Math.max(E[k], pos[i * 3 + 2]); }
          const E2 = new Float32Array(nx * ny).fill(-9);
          for (let a = 0; a < nx; a++) for (let c = 0; c < ny; c++) { let m = -9; for (let d = -4; d <= 2; d++) { const cc = c + d; if (cc < 0 || cc >= ny) continue; for (let da = -1; da <= 1; da++) { const aa = a + da; if (aa < 0 || aa >= nx) continue; const v = E[aa * ny + cc]; if (v > -9) m = Math.max(m, v - Math.abs(da) * 0.006 - Math.max(0, -d) * 0.004); } } E2[a * ny + c] = m; }
          for (let i = 0; i < fr.length; i++) if (isF(i)) { const fx = Math.abs(pos[i * 3]) / BX - 0.5, fy = (Y(i) - y0) / BY - 0.5, a0 = Math.max(0, Math.min(nx - 1, Math.floor(fx))), c0 = Math.max(0, Math.min(ny - 1, Math.floor(fy))), a1 = Math.min(nx - 1, a0 + 1), c1 = Math.min(ny - 1, c0 + 1), tx = Math.max(0, Math.min(1, fx - a0)), ty = Math.max(0, Math.min(1, fy - c0));
            const g = (aa, cc) => { const v = E2[aa * ny + cc]; return v > -9 ? v : pos[i * 3 + 2]; }; const e = (g(a0, c0) * (1 - tx) + g(a1, c0) * tx) * (1 - ty) + (g(a0, c1) * (1 - tx) + g(a1, c1) * tx) * ty; fr[i] = Math.min(0.06, Math.max(0, e - pos[i * 3 + 2])); }
          return (i) => Math.max(st(i) * 1.5 + 0.016, dom[i] === b('spine') ? 0.012 + Math.max(tf[i], fr[i]) + 0.006 : 0); /* the relaxing pass may pull it in to 70%, so it starts far enough out to stay clear of the shirt */ } });
    }
    shoes('shoes', m.shoes, { top: ankleY + (o.boots ? 0.09 : 0.04), thick: 0.008 });
    if (o.gloves) gloves('gloves', m.gloves, { top: wrY + 0.06, thick: 0.004 });
    if (o.bracers) band('bracers', m.bracers, (d) => isArmF(d), wrY + 0.03, wrY + 0.14, 0.012);
    // an apron bib over the chest (the skirt part hangs from the waist with the skirt)
    if (o.apron) { const nr = info.nrm; S.push({ key: 'apron', mat: m.apron, hides: false, posPasses: 8, sel: () => (i) => { const d = dom[i], y = Y(i); if (!(d === b('spine') || d === b('hips'))) return -1; const nz = nr[i * 3 + 2], x = Math.abs(pos[i * 3]); return Math.min(y - (waistY - 0.03), shY - 0.09 - y, 0.12 - x, (pos[i * 3 + 2] - J('spine').z - 0.03) * 0.5, (nz + 0.2) * 0.2); }, thick: () => { const st = S.find(q => q.key === 'shirt').thick(); return (i) => st(i) + 0.01; } }); }
  }
  if (o.police) { band('belt', m.belt, (d) => d === b('hips') || d === b('spine'), waistY - 0.045, waistY - 0.0, 0.022); }
  // the crossbody strap is a smooth ribbon built in makePersonMH; here we only mark where the bag hangs
  if (kind === 'casual' && o.height >= 1.4 && (o.bag || o.diaperBag)) { const Bh = J('RL.hp'); S.bagAt = { x: Bh.x + 0.08, y: Bh.y + 0.02 }; }
  if (o.vest || (o.police && o.hiVis)) S.push({ key: 'vest', mat: m.vest, hides: false, posPasses: 12, extra: (geo, on, tri) => clothUV(geo, on, tri, info), sel: () => (i) => { const d = dom[i], y = Y(i); if (o.vest && pos[i * 3 + 2] > J('spine').z && Math.abs(pos[i * 3]) < 0.035 + Math.max(0, y - (shY - 0.3)) * 0.35) return -1; return (d === b('spine') || (d === b('hips') && y > (o.police ? waistY - 0.01 : hipY - 0.02))) && y < shY + 0.02; }, thick: () => { const sh = S.find(q => q.key === 'shirt'); const st = sh ? sh.thick() : () => 0.01; return (i) => st(i) + 0.012; } });
  return S;
}

function headProfile(B) {
  if (B.shape.headProf) return B.shape.headProf;
  const { meta } = PPL.peopleData(), A = PPL.peopleData().A, g = meta.groups.head, P = B.shape.pos;
  const hj = B.shape.joints[B.sk.BI.head], top = B.shape.marks.headTop.y, cz = hj.z + 0.01;
  const NY = 24, NA = 24, y0 = hj.y - 0.08, y1 = top + 0.005, R = new Float32Array(NY * NA);
  for (let i = g[0]; i < g[0] + g[1]; i++) {
    const v = A.index[i], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2] - cz;
    const yb = Math.floor((y - y0) / (y1 - y0) * NY); if (yb < 0 || yb >= NY) continue;
    const ab = Math.floor(((Math.atan2(x, z) / (Math.PI * 2)) + 1) % 1 * NA) % NA;
    R[yb * NA + ab] = Math.max(R[yb * NA + ab], Math.hypot(x, z));
  }
  for (let k = NY * NA - 1; k >= 0; k--) if (!R[k]) R[k] = R[Math.min(NY * NA - 1, k + NA)] || 0.06;
  const r = (y, a) => {
    const fy = Math.min(NY - 1.001, Math.max(0, (y - y0) / (y1 - y0) * NY - 0.5)), fa = (((a / (Math.PI * 2)) + 1) % 1) * NA - 0.5;
    const yb = Math.floor(fy), ty = fy - yb, ab = Math.floor(fa), ta = fa - ab, A0 = (ab + NA) % NA, A1 = (ab + 1) % NA;
    const g2 = (yy, aa) => R[Math.min(NY - 1, yy) * NA + aa];
    return (g2(yb, A0) * (1 - ta) + g2(yb, A1) * ta) * (1 - ty) + (g2(yb + 1, A0) * (1 - ta) + g2(yb + 1, A1) * ta) * ty;
  };
  return (B.shape.headProf = { r, cz, top, hj, y0 });
}
// longer hair that the scalp shell can't make: a bun, a ponytail, or hair hanging loose to the shoulders
// ---------------------------------------------------------------- hair pieces
// Hair is its own mesh on the head bone, not a coat of paint on the scalp: a dense shell laid over a
// spherical map of the skull, with a real hairline (forehead, temples, sideburns, behind the ears and the
// nape), thickness for volume, and strand cards that break up the edge and stand off the crown.
const HAIR_STYLE = {
  buzz:    { th: 0.003,  edge: 0.002, cards: 0,   tuft: 0,   front: 0.046, nape: 0.16 },
  short:   { th: 0.015,  edge: 0.006, cards: 90,  tuft: 40,  front: 0.042, nape: 0.165 },
  medium:  { th: 0.022,  edge: 0.008, cards: 110, tuft: 70,  front: 0.039, nape: 0.172 },
  curly:   { th: 0.034,  edge: 0.012, cards: 90,  tuft: 120, front: 0.037,  nape: 0.17, curly: true },
  balding: { th: 0.01,   edge: 0.005, cards: 60,  tuft: 0,   front: 0.2,   nape: 0.165, bald: true },
  loose:   { th: 0.014,  edge: 0.008, cards: 120, tuft: 30,  front: 0.04, nape: 0.19, long: true },
  tail:    { th: 0.012,  edge: 0.008, cards: 100, tuft: 0,   front: 0.04, nape: 0.17, sleek: true },
  bun:     { th: 0.012,  edge: 0.008, cards: 100, tuft: 0,   front: 0.04, nape: 0.17, sleek: true },
  braids:  { th: 0.012,  edge: 0.008, cards: 60,  tuft: 0,   front: 0.04, nape: 0.17, sleek: true },
  spiky:   { th: 0.026,  edge: 0.01,  cards: 70,  tuft: 230, front: 0.036, nape: 0.165, spiky: true },
};
const strandTexCache = new Map();
// strand textures as raw pixel data (no canvas, so semi-clear pixels keep their colour)
function hairDataTex(hex, curly, cards) {
  const key = hex + (curly ? 'c' : '') + (cards ? 'k' : 's'); if (strandTexCache.has(key)) return strandTexCache.get(key);
  const S = 256, d = new Uint8Array(S * S * 4), hc = new THREE.Color(hex).convertLinearToSRGB(); let sd = 7 + hex.length; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  if (!cards) { for (let i = 0; i < S * S; i++) { d[i * 4] = hc.r * 255 * 0.55; d[i * 4 + 1] = hc.g * 255 * 0.55; d[i * 4 + 2] = hc.b * 255 * 0.55; d[i * 4 + 3] = 155; } }
  const N = cards ? 110 : 900;
  for (let k = 0; k < N; k++) {
    const x0 = rr() * S, y0 = cards ? 0 : rr() * S, len = cards ? S * (0.55 + rr() * 0.45) : S * (0.25 + rr() * 0.5), clump = 0.5 + 0.5 * Math.sin(x0 * 0.09 + 1.3) * Math.sin(x0 * 0.031), sh = (0.62 + rr() * 0.6) * (0.85 + clump * 0.35), w = cards ? 0.7 + rr() * 1.0 : 0.45 + rr() * 0.6, ph = rr() * 6;
    for (let s2 = 0; s2 < len; s2++) { const t = s2 / len, yy = Math.floor(y0 + s2) % S, xc = x0 + (curly ? Math.sin(s2 * 0.18 + ph) * 3.5 : Math.sin(s2 * 0.03 + ph) * 2), ww = w * (cards ? 1 - t * 0.75 : 1);
      for (let xx = Math.floor(xc - ww - 1); xx <= Math.ceil(xc + ww + 1); xx++) { const cov = Math.max(0, 1 - Math.abs(xx - xc) / (ww + 0.5)); if (cov <= 0) continue; const ix = (((xx % S) + S) % S + yy * S) * 4;
        const al = cards ? cov * (1 - t * 0.55) * 255 : 255, tip = cards ? 1 + t * 0.25 : 1;
        if (cards) { if (al > d[ix + 3]) { d[ix] = Math.min(255, hc.r * 255 * sh * tip); d[ix + 1] = Math.min(255, hc.g * 255 * sh * tip); d[ix + 2] = Math.min(255, hc.b * 255 * sh * tip); d[ix + 3] = al; } }
        else { const m = cov * 0.85; d[ix + 3] = Math.max(d[ix + 3], 155 + 100 * cov); d[ix] = d[ix] * (1 - m) + Math.min(255, hc.r * 255 * sh) * m; d[ix + 1] = d[ix + 1] * (1 - m) + Math.min(255, hc.g * 255 * sh) * m; d[ix + 2] = d[ix + 2] * (1 - m) + Math.min(255, hc.b * 255 * sh) * m; } } } }
  if (curly && !cards) for (let k = 0; k < 700; k++) {   // tight curls: small shaded rings packed over the strands
    const cx = rr() * S, cy = rr() * S, rad = 4 + rr() * 5, sh = 0.55 + rr() * 0.8;
    for (let yy = Math.floor(cy - rad - 2); yy <= cy + rad + 2; yy++) for (let xx = Math.floor(cx - rad - 2); xx <= cx + rad + 2; xx++) {
      const dd = Math.hypot(xx - cx, yy - cy), ring = Math.max(0, 1 - Math.abs(dd - rad) / 1.1); if (ring <= 0) continue;
      const lit = sh * (0.65 + 0.7 * Math.max(0, -(yy - cy) / rad)), ix = ((((xx % S) + S) % S) + (((yy % S) + S) % S) * S) * 4, m = ring * 0.95; d[ix + 3] = Math.max(d[ix + 3], 155 + 100 * ring);
      d[ix] = d[ix] * (1 - m) + Math.min(255, hc.r * 255 * lit) * m; d[ix + 1] = d[ix + 1] * (1 - m) + Math.min(255, hc.g * 255 * lit) * m; d[ix + 2] = d[ix + 2] * (1 - m) + Math.min(255, hc.b * 255 * lit) * m; } }
  if (cards) for (let i = 0; i < S * S; i++) if (!d[i * 4 + 3]) { d[i * 4] = hc.r * 200; d[i * 4 + 1] = hc.g * 200; d[i * 4 + 2] = hc.b * 200; }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = cards ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  strandTexCache.set(key, t); return t;
}
function strandTexture(hex, curly) { return hairDataTex(hex, curly, true); }
function hairNoise(x, y, sd) {
  const h = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7 + sd * 74.7) * 43758.5453; return v - Math.floor(v); };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return (h(i, j) * (1 - ux) + h(i + 1, j) * ux) * (1 - uy) + (h(i, j + 1) * (1 - ux) + h(i + 1, j + 1) * ux) * uy;
}
function makeHairPiece(o, B, info, style, hex, opt = {}) {
  const S = HAIR_STYLE[style] || HAIR_STYLE.short, P = B.shape.pos, dom = info.dom, hb = B.sk.BI.head;
  const hj = B.shape.joints[hb], top = B.shape.marks.headTop.y, eyeY = B.shape.marks.eyeL ? B.shape.marks.eyeL.y : top - 0.11;
  const C = new THREE.Vector3(hj.x, (top + eyeY) / 2, hj.z + 0.012);
  // spherical map of the skull: radius of the outermost skin in each (azimuth, elevation) bin
  const NA = 64, NE = 40, e0 = -1.2, e1 = Math.PI / 2, R = new Float32Array(NA * NE);
  const bin = (x, y, z) => { const dx = x - C.x, dy = y - C.y, dz = z - C.z, r = Math.hypot(dx, dy, dz), az = Math.atan2(dx, dz), el = Math.asin(Math.max(-1, Math.min(1, dy / (r || 1)))); return [Math.floor(((az / (Math.PI * 2)) + 1.5) % 1 * NA) % NA, Math.floor((el - e0) / (e1 - e0) * NE), r]; };
  for (let i = 0; i < P.length / 3; i++) { if (dom[i] !== hb) continue; const [a, e, r] = bin(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); if (e < 0 || e >= NE) continue; R[e * NA + a] = Math.max(R[e * NA + a], r); }
  // fill gaps and smooth (the scalp has few vertices)
  for (let pass = 0; pass < 6; pass++) { const R2 = new Float32Array(R); for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) { let s2 = 0, c2 = 0; for (let de = -1; de <= 1; de++) for (let da = -1; da <= 1; da++) { const ee = Math.min(NE - 1, Math.max(0, e + de)), aa = (a + da + NA) % NA, v = R[ee * NA + aa]; if (v) { s2 += v; c2++; } } if (c2) R2[e * NA + a] = R[e * NA + a] ? R[e * NA + a] * 0.5 + s2 / c2 * 0.5 : s2 / c2; } R.set(R2); }
  // no stray spikes: keep every bin near the median of its ring
  for (let e = 0; e < NE; e++) { const row = Array.from(R.subarray(e * NA, e * NA + NA)).filter(v => v > 0).sort((a, b) => a - b), med = row[row.length >> 1] || 0.08; for (let a = 0; a < NA; a++) R[e * NA + a] = Math.min(R[e * NA + a] || med, med * (e > NE * 0.8 ? 1.06 : 1.3)); }
  const rad = (az, el) => { const fa = (((az / (Math.PI * 2)) + 1.5) % 1) * NA - 0.5, fe = Math.min(NE - 1.001, Math.max(0, (el - e0) / (e1 - e0) * NE - 0.5)); const a0 = Math.floor(fa), ta = fa - a0, e0i = Math.floor(fe), te = fe - e0i, A0 = (a0 + NA) % NA, A1 = (a0 + 1) % NA, E1 = Math.min(NE - 1, e0i + 1);
    return (R[e0i * NA + A0] * (1 - ta) + R[e0i * NA + A1] * ta) * (1 - te) + (R[E1 * NA + A0] * (1 - ta) + R[E1 * NA + A1] * ta) * te || 0.09; };
  const dirOf = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  // hairline as a height on the head for each azimuth (0 = straight ahead), in metres below the top of the head
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lineDrop = (az) => { const A = Math.abs(az);
    const front = S.front + (o.female ? -0.004 : 0.006 * Math.min(1, (o.age || 0) / 3)), temple = front + 0.014 + (o.female ? 0 : 0.008 * Math.min(1, (o.age || 0) / 3));
    if (A < 0.55) return front + (temple - front) * sm(0.2, 0.55, A);
    if (A < 1.25) return temple + (0.125 - temple) * sm(0.55, 1.25, A);   // down to the sideburn
    if (A < 1.95) return 0.105;                                              // over the ear
    return 0.125 + (S.nape - 0.125) * sm(1.95, 2.7, A); };
  const capY = opt.underHelmet ? top - (opt.rim || 0.085) : 9;
  const hairAt = (az, el) => { const d = dirOf(az, el), r = rad(az, el), y = C.y + d.y * r, A = Math.abs(az);
    let m = (top - y) < lineDrop(az) ? 1 : 0;
    // soft edge band 1.2 cm wide
    const edgeDist = lineDrop(az) - (top - y);
    if (S.bald) { const up = (top - y) - (0.056 - 0.012 * sm(1.8, 2.8, A)), side = (A - 1.4) * 0.05; const e2 = Math.min(edgeDist, up, side); return { m: e2 > 0 ? 1 : 0, r, y, edgeDist: e2 }; }
    if (y > capY) return { m: 0, r, y, edgeDist: -1 };
    return { m, r, y, edgeDist }; };
  // shell grid
  const pos = [], uv = [], col = [], idx = [], NAs = 72, NEs = 36, grid = [];
  for (let j = 0; j <= NEs; j++) { const el = e0 + 0.1 + (e1 - (e0 + 0.1)) * (j / NEs); grid.push([]);
    for (let i = 0; i <= NAs; i++) { const az = -Math.PI + (i / NAs) * Math.PI * 2, h = hairAt(az, Math.min(el, 1.565));
      if (h.edgeDist < -0.012) { grid[j].push(-1); continue; }
      const back = sm(1.7, 2.6, Math.abs(az)), wide = S.bald ? 0.018 : 0, fade = sm(-0.012 - back * 0.01, 0.004 + back * 0.012 + wide, h.edgeDist), prof = S.long ? 0.6 + 0.4 * sm(0.0, 0.9, el) : 0.3 + 0.7 * sm(0.15, 1.0, el), th = (S.edge + (S.th - S.edge) * sm(0.0, 0.035, h.edgeDist)) * prof * (opt.underHelmet ? 0.4 : 1);
      const lump = hairNoise(az * (S.curly ? 7 : 3.2) + 11, el * (S.curly ? 7 : 3.2), o.seed || 1) * 2 - 1, fine = hairNoise(az * 16, el * 16, (o.seed || 1) + 5) * 2 - 1;
      const d = dirOf(az, Math.min(el, 1.565)), r = h.r + 0.0015 + th * Math.max(0.15, fade) * (1 + lump * (S.curly ? 0.45 : 0.32) + fine * (S.curly ? 0.25 : 0.1));
      const p0 = C.clone().addScaledVector(d, r);
      // gravity: thicker hair settles slightly down the sides and back
      if (!S.sleek) p0.y -= th * 0.25 * (1 - d.y);
      grid[j].push(pos.length / 3); pos.push(p0.x - hj.x, p0.y - hj.y, p0.z - hj.z);
      // strands run away from the crown: u around the head, v down from the top
      uv.push(i / NAs * (S.curly ? 2.5 : 4), (1 - (el - e0) / (e1 - e0)) * (S.curly ? 1.1 : 1.6));
      const sh = 1.05 + 0.2 * d.y; col.push(sh, sh, sh, Math.min(1, fade * 1.15)); } }
  for (let j = 0; j < NEs; j++) for (let i = 0; i < NAs; i++) { const a = grid[j][i], b = grid[j][i + 1], c2 = grid[j + 1][i], d2 = grid[j + 1][i + 1]; if (a < 0 || b < 0 || c2 < 0 || d2 < 0) continue; idx.push(a, b, c2, b, d2, c2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
  const tex = hairDataTex(hex, !!S.curly, false);
  const shellM = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: S.curly ? 3 : 1.8, roughness: 0.62, metalness: 0, vertexColors: true, alphaTest: 0.5 });
  shellM.color.setScalar(1.35); // the strand texture is dark at its roots; lift it so brown reads as brown, not black
  const root = new THREE.Group(); root.name = 'hairPiece';
  const shell = new THREE.Mesh(g, shellM); shell.castShadow = true; shell.name = 'hair-shell'; root.add(shell);
  // strand cards: short ribbons that start inside the hair and lie out over the hairline, plus tufts that stand off the crown
  const nCards = Math.round(S.cards * (opt.underHelmet ? 0.6 : 1) * (opt.lite ? 0.5 : 1)), nTuft = opt.underHelmet ? 0 : Math.round(S.tuft * (opt.lite ? 0.5 : 1));
  if (nCards + nTuft > 0) {
    const cp = [], cu = [], cc = [], ci = []; let rnd = (Math.abs(Math.sin((o.seed || hex.length) * 9.7)) * 1e4) % 1; const R1 = () => (rnd = (rnd * 9301 + 0.4927) % 1);
    const addCard = (az, el, len, wid, lift, down, out = 0) => {
      const d = dirOf(az, el), r = rad(az, el) + 0.0015 + lift, base = C.clone().addScaledVector(d, r);
      // run downhill over the surface: away from the crown
      const up = new THREE.Vector3(0, 1, 0), tang = up.clone().addScaledVector(d, -d.y).normalize().negate(); if (tang.lengthSq() < 0.1) tang.set(0, 0, 1);
      tang.lerp(new THREE.Vector3(0, -1, 0), down).normalize(); if (out) tang.addScaledVector(d, out).normalize();
      const side = new THREE.Vector3().crossVectors(d, tang).normalize(), n0 = cp.length / 3, SEG = 3;
      for (let k = 0; k <= SEG; k++) { const t = k / SEG, w = wid * (1 - t * 0.6), pt = base.clone().addScaledVector(tang, len * t); { const dd = pt.clone().sub(C).normalize(), az2 = Math.atan2(dd.x, dd.z), el2 = Math.asin(Math.max(-1, Math.min(1, dd.y))); pt.copy(C).addScaledVector(dd, Math.max(pt.distanceTo(C) - t * len * (out ? 0.02 : 0.12), rad(az2, el2) + 0.002)); }
        for (const sg of [-1, 1]) { const q = pt.clone().addScaledVector(side, sg * w / 2); cp.push(q.x - hj.x, q.y - hj.y, q.z - hj.z); cu.push(sg < 0 ? R1() * 0.5 : 0.5 + R1() * 0.5, t); cc.push(1, 1, 1, 1); }
        if (k) { const a = n0 + (k - 1) * 2; ci.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } } };
    for (let k = 0; k < nCards; k++) { const az = -Math.PI + R1() * Math.PI * 2; if (S.bald && Math.abs(az) < 1.6) continue; if (Math.abs(az) < 0.7 && !S.long) continue;
      // find the hairline elevation at this azimuth and start the card just above it
      let el = 1.2; for (; el > e0; el -= 0.02) { const h = hairAt(az, el); if (h.edgeDist < 0.006) break; }
      if (el <= e0 + 0.05) continue; const hh = hairAt(az, el + 0.06); if (hh.m === 0 && hh.edgeDist < 0) continue;
      const long = S.long && Math.abs(az) > 1.2 ? 0.1 + R1() * 0.08 : 0;
      addCard(az + (R1() - 0.5) * 0.05, el + 0.07 + R1() * 0.05, 0.014 + R1() * 0.014 + long, 0.01 + R1() * 0.008, S.th * (0.3 + 0.5 * Math.max(0, Math.sin(el))), long ? 0.8 : 0.15); }
    for (let k = 0; k < nTuft; k++) { const az = -Math.PI + R1() * Math.PI * 2, el = 0.25 + R1() * 0.95, h = hairAt(az, el); if (h.edgeDist < 0.02) continue;
      addCard(az, el, (S.spiky ? 0.035 + R1() * 0.03 : 0.02 + R1() * 0.025), 0.014 + R1() * 0.01, S.th * (0.3 + 0.7 * Math.max(0, Math.sin(el))) * (0.85 + R1() * 0.3), S.spiky ? -0.2 : 0.05, S.spiky ? 0.85 + R1() * 0.5 : S.curly ? 0.5 + R1() * 0.4 : 0.15 + R1() * 0.2); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(cu, 2)); cg.setIndex(ci); cg.computeVertexNormals();
    const cardM = new THREE.MeshStandardMaterial({ map: strandTexture(hex, !!S.curly), roughness: 0.72, alphaTest: 0.3, side: THREE.DoubleSide });
    cardM.color.setScalar(1.3);
    const cards = new THREE.Mesh(cg, cardM); cards.name = 'hair-cards'; cards.castShadow = false; root.add(cards);
  }
  return root;
}
function hairExtras(o, style, B, hex, parts) {
  if (!['bun', 'tail', 'loose', 'braids'].includes(style)) return null;
  const hp = headProfile(B), hj = hp.hj, head = parts.head;
  const hm = new THREE.MeshStandardMaterial({ map: hairDataTex(hex, style === 'curly', false), bumpMap: hairDataTex(hex, style === 'curly', false), bumpScale: 1.6, roughness: 0.64, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
  const g = new THREE.Group(); head.add(g);
  const toLocal = (x, y, z) => new THREE.Vector3(x - hj.x, y - hj.y, z - hj.z);
  const backZ = hp.cz - hp.r(hp.top - 0.05, Math.PI);
  if (style === 'bun') {
    const geo = new THREE.SphereGeometry(0.045, 20, 14); geo.scale(1, 0.85, 0.8);
    const c = new Float32Array(geo.attributes.position.count * 4).fill(1); geo.setAttribute('color', new THREE.BufferAttribute(c, 4));
    const bun = new THREE.Mesh(geo, hm); bun.position.copy(toLocal(0, hp.top - 0.045, backZ - 0.025)); bun.castShadow = true; g.add(bun);
  }
  if (style === 'tail' || style === 'braids') {
    const piv = new THREE.Group(); piv.position.copy(toLocal(0, hp.top - 0.06, backZ + 0.005)); g.add(piv);
    const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.05, -0.035), new THREE.Vector3(0, -0.13, -0.05), new THREE.Vector3(0, -0.22, -0.045), new THREE.Vector3(0, -0.3, -0.03)];
    const curve = new THREE.CatmullRomCurve3(pts), geo = new THREE.TubeGeometry(curve, 24, 1, 12, false);
    const P = geo.attributes.position, n = P.count, c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const t = Math.floor(i / 13) / 24, p0 = curve.getPoint(t), rr = 0.022 * (1 - t * 0.55) * (t < 0.08 ? 0.7 + t * 3.5 : 1); P.setXYZ(i, p0.x + (P.getX(i) - p0.x) * rr, p0.y + (P.getY(i) - p0.y) * rr, p0.z + (P.getZ(i) - p0.z) * rr); c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1; c[i * 4 + 3] = 1 - smoothstep(0.85, 1, t); }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 4)); geo.computeVertexNormals();
    const tail = new THREE.Mesh(geo, hm); tail.castShadow = true; piv.add(tail);
    const tie = mesh(new THREE.TorusGeometry(0.017, 0.005, 6, 14), mat('#2a2a30', 0.6)); tie.position.set(0, -0.04, -0.03); tie.rotation.x = 1.0; piv.add(tie);
    parts.hairTail = piv;
  }
  if (style === 'loose') {
    // a curtain round the back and sides of the head, falling past the jaw to the shoulders
    const NA = 28, NY = 22, a0 = -2.2, a1 = 2.2, yTop = hp.top - 0.035, yBot = hj.y - 0.17;
    const pos = [], uv = [], col2 = [], idx = [];
    for (let j = 0; j <= NY; j++) {
      const t = j / NY, y = yTop + (yBot - yTop) * t;
      for (let i = 0; i <= NA; i++) {
        const a = Math.PI + (a0 + (a1 - a0) * i / NA) * (1 - 0.25 * (1 - t) ** 3), side = Math.abs(Math.sin(a));
        const yy = Math.max(y, hj.y - 0.05);
        let r = hp.r(Math.min(hp.top - 0.002, yy), a) + 0.014 + 0.006 * t + 0.01 * smoothstep(0.5, 1, t) * side;
        const x = Math.sin(a) * r, z = hp.cz + Math.cos(a) * r - 0.01 * t;
        pos.push(...toLocal(x, y, z).toArray()); uv.push(i / NA * 2, 1 - t);
        const edge = Math.min(i, NA - i) / 3;
        col2.push(1, 1, 1, Math.min(1, edge) * (1 - smoothstep(0.75, 1, t)) * smoothstep(0, 0.12, t + 0.02));
      }
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col2, 4)); geo.setIndex(idx); geo.computeVertexNormals();
    const curtain = new THREE.Mesh(geo, hm); curtain.castShadow = true; g.add(curtain);
    parts.hairFall = curtain;
  }
  return g;
}
function handPose(wr, c, th = 0.3) {
  if (wr && wr.userData.mhFingers) {
    wr.userData.mhFingers.forEach((g, i) => { const a = c[i] ?? 0; g.segs[0].quaternion.setFromAxisAngle(g.axis, a * 1.25); g.segs[1].quaternion.setFromAxisAngle(g.axis, a * 1.45); g.segs[2].quaternion.setFromAxisAngle(g.axis, a * 0.9); });
    const T = wr.userData.mhThumb; T.segs[0].quaternion.setFromAxisAngle(T.axis, 0.15 + th * 0.5); T.segs[1].quaternion.setFromAxisAngle(T.axis, th * 0.6); T.segs[2].quaternion.setFromAxisAngle(T.axis, th * 0.5);
    return;
  }
  const f = wr && wr.userData.fingers; if (!f) return;
  f.forEach((g, i) => { g.base.rotation.x = -c[i] * 1.4; g.mid.rotation.x = -c[i] * 1.5; });
  wr.userData.thumb.rotation.x = 0.4 + th * 0.6;
}

// ---------------------------------------------------------------- Wildmere wrapper
export const MH = PPL.PEOPLE;
export const SKIN_LIGHT = PPL.SKIN_LIGHT;
export function loadMH(base) { return PPL.loadPeople(base); }
// which looks use the new body, and how each is shaped (the rest keep the old figure until they are checked)
const ADULT_M = 1.86, ADULT_F = 1.73;
// Each look: body shape, hairstyle and what they wear. alt is how a second person with the same look differs
// (two campers or two picnickers in the world should not be twins).
export const MH_LOOKS = {
  player: { d: { male: 1, teen_m: 0.25 }, height: ADULT_M, hair: 'loose', tuck: true, belt: true, watch: true, placket: true, straps: true },
  hazel:  { d: { female: 1, old_f: 0.45, thin: 0.3 }, height: 1.75, hair: 'tail', coat: true, innerShirt: 'shirt2', age: 3, lab: true },
  rival:  { d: { male: 1, teen_m: 0.4 }, height: 1.84, hair: 'spiky', jacket: true, straps: true },
  camper: { d: { male: 1, teen_m: 0.5 }, height: 1.8, hair: 'curly', straps: true, belt: true, alt: { hair: 'medium', hairCol: '#5a3418', d: { male: 1, teen_m: 0.3, heavy: 0.3 } } },
  picnic: { d: { female: 1 }, height: 1.71, hair: 'bun', skirt: true, alt: { hair: 'tail', hairCol: '#2a1a14', d: { female: 1, thin: 0.35 }, height: 1.66 } },
  hiker:  { d: { male: 1, heavy: 0.2 }, height: 1.88, hair: 'short', boots: true, age: 1, straps: true, belt: true },
  grunt:  { d: { male: 1, muscle: 0.2 }, height: 1.85, hair: 'buzz', long: true, gloves: true, boots: true, belt: true },
  warden: { d: { male: 1, old_m: 0.55 }, height: ADULT_M, hair: 'balding', coat: true, bracers: true, boots: true, age: 3 },
  mom:    { d: { female: 1 }, height: ADULT_F, hair: 'loose', skirt: true, apron: true, age: 1 },
  trader: { d: { male: 1, heavy: 0.35 }, height: 1.83, hair: 'curly', age: 1, scarf: '#e8a040', purse: true, belt: true },
  kid:    { d: { male: 1, child: 1 }, height: 1.36 / 0.78, specH: 1.3, hair: 'medium', alt: { hair: 'tail', d: { female: 1, child: 1 }, hairCol: '#7a4a24' } },
  maren:  { d: { female: 1 }, height: 1.76, hair: 'braids', coat: true, bracers: true, boots: true, age: 1 },
  elder:  { d: { female: 1, old_f: 0.85, heavy: 0.35 }, height: 1.64, hair: 'bun', shawl: '#e8e0d0', long: true, age: 3, alt: { hair: 'short', d: { male: 1, old_m: 0.85 }, height: 1.74, beard: 'none' } },
};
const _seen = {};
let _hash = 0;
// L: the look (colours), id: its name, cloth(hex, kind): the game's own fabric material
export function buildMH(L, id, cloth) {
  let cfg = MH_LOOKS[id]; if (!cfg || !MH.ready) return null;
  const nth = _seen[id] = (_seen[id] || 0) + 1;
  if (nth > 1 && cfg.alt) { cfg = Object.assign({}, cfg, cfg.alt); if (cfg.alt.hairCol) L = Object.assign({}, L, { hair: cfg.alt.hairCol }); }
  // each person gets a slightly different face and build from the same base (deterministic per look)
  const hs = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) / 9973, d = Object.assign({}, cfg.d);
  if (!d.child) { const r = [(hs * 7.3) % 1, (hs * 13.1) % 1, (hs * 3.7) % 1], t = r[0] + r[1] + r[2] || 1; d.raceA = Math.round((r[0] / t - 1 / 3) * 20) / 20; d.raceB = Math.round((r[1] / t - 1 / 3) * 20) / 20; d.raceC = Math.round((r[2] / t - 1 / 3) * 20) / 20; }
  const k = { d, height: cfg.height, eyeScale: 1.1 };
  const female = !!cfg.d.female && !cfg.d.male;
  const coatC = L.coat === true ? '#f4f3ee' : L.coat;
  const o = { outfit: 'casual', day: true, female, height: cfg.specH || cfg.height, age: cfg.age || 0, longSleeves: !!cfg.long, seed: (++_hash) * 37 + id.length * 101,
    coat: !!cfg.coat, skirt: !!cfg.skirt, apron: !!cfg.apron, gloves: !!cfg.gloves, bracers: !!cfg.bracers, boots: !!cfg.boots, vest: !!L.vest, loose: cfg.loose,
    jacket: !!cfg.jacket, tuck: !!cfg.tuck, belt: !!cfg.belt, watch: !!cfg.watch, placket: !!cfg.placket, shawl: !!cfg.shawl };
  const look = { skin: L.skin, hair: L.hair, brow: L.hair, beard: L.beard ? 'full' : (cfg.beard || (o.age >= 1 && !female ? 'shadow' : 'none')), eyes: L.eyes, female, age: o.age, scalp: cfg.hair === 'buzz' ? 0.85 : 0.5 };
  const dk = (h, f = 0.8) => '#' + new THREE.Color(h).multiplyScalar(f).getHexString();
  const shirtC = cfg.innerShirt ? L[cfg.innerShirt] : (o.jacket ? (L.shirt2 || L.shirt) : L.shirt);
  const mats = { shirt: cloth(shirtC, 'shirt'), pants: cloth(L.pants, 'pants'), shoes: cloth(L.shoes, 'shoes'), trim: cloth(dk(shirtC, 0.78), 'shirt') };
  if (o.jacket) { mats.jacket = cloth(L.jacket, 'coat'); mats.jacketTrim = cloth(dk(L.jacket, 0.78), 'coat'); }
  if (o.coat) mats.coatTrim = cloth(dk(coatC, 0.9), 'coat');
  if (o.belt) mats.belt = cloth('#3a2a20', 'shoes');
  if (o.watch) mats.watch = cloth('#3a2a20', 'shoes');
  if (o.shawl) { mats.shawl = cloth(cfg.shawl, 'coat'); mats.shawlEdge = cloth(dk(cfg.shawl, 0.86), 'shirt'); }
  if (o.coat) mats.coat = cloth(coatC, 'coat');
  if (o.vest) mats.vest = cloth(L.vest, 'shirt');
  if (o.apron) mats.apron = cloth(L.shirt2 || '#ffffff', 'shirt');
  if (o.gloves) mats.gloves = cloth(L.gloves || '#1c1b26', 'shoes');
  if (o.bracers) mats.bracers = cloth('#5a3a24', 'shoes');
  const shape = PPL.bodyShape(k), info = PPL.vertexInfo(shape);
  const specs = garmentSpecs(o, info, mats, 0.2);
  const B = PPL.dressBody(k, look, specs);
  const bone = (n) => B.sk.bones[B.sk.BI[n]];
  if (specs.shoeMat) for (const sh of makeShoes(info, specs.shoeMat, { margin: specs.shoeMargin })) bone(sh.userData.bone).add(sh);
  const parts = { root: B.root, hips: bone('hips'), spine: bone('spine'), neck: bone('neck'), head: bone('head'),
    L: { sh: bone('L.sh'), el: bone('L.el'), wr: bone('L.wr') }, R: { sh: bone('R.sh'), el: bone('R.el'), wr: bone('R.wr') },
    LL: { hp: bone('LL.hp'), kn: bone('LL.kn'), an: bone('LL.an') }, RL: { hp: bone('RL.hp'), kn: bone('RL.kn'), an: bone('RL.an') } };
  // fingers curl toward the palm about their own axes
  for (const [side, S] of [['L', parts.L], ['R', parts.R]]) {
    const wj = B.shape.joints[B.sk.BI[side + '.wr']], j = (n) => B.shape.joints[B.sk.BI[n]];
    let pn = new THREE.Vector3().subVectors(j(side + '.f11'), wj).cross(new THREE.Vector3().subVectors(j(side + '.f41'), wj)).normalize();
    if (pn.x * (side === 'L' ? 1 : -1) < 0) pn.negate();
    const fingers = [];
    for (let fi = 1; fi <= 4; fi++) { const segs = [1, 2, 3].map(sg => bone(`${side}.f${fi}${sg}`)); const dir = new THREE.Vector3().subVectors(j(`${side}.f${fi}2`), j(`${side}.f${fi}1`)).normalize(); fingers.push({ segs, axis: new THREE.Vector3().crossVectors(dir, pn).normalize() }); }
    const td = new THREE.Vector3().subVectors(j(`${side}.f02`), j(`${side}.f01`)).normalize();
    S.wr.userData.mhFingers = fingers;
    S.wr.userData.mhThumb = { segs: [1, 2, 3].map(sg => bone(`${side}.f0${sg}`)), axis: new THREE.Vector3().crossVectors(td, pn).normalize() };
  }
  // hair: its own piece on the head bone; under a cap only the sides and the nape show
  const capOn = !!L.hat || !!L.hood;
  const hp = makeHairPiece(Object.assign({ seed: o.seed, age: o.age }, o), B, info, cfg.hair, L.hair, { underHelmet: capOn, rim: L.hood ? 0.11 : 0.062 });
  parts.head.add(hp); if (!L.hood) hairExtras(o, cfg.hair, B, L.hair, parts);
  if (L.hat) parts.head.add(makeCap(B, L));
  if (o.coat) makeCoatTail(B, info, mats.coat);
  if (o.skirt) makeSkirt(B, info, cloth(L.pants, 'pants'), o.apron ? cloth(L.shirt2 || '#ffffff', 'shirt') : null);
  const before = new Set(); B.root.traverse(q => before.add(q));
  addDetails(B, info, parts, L, cfg, o, mats, cloth);
  // the small add-ons (buttons, buckles, pens, straps, collar band): a light headset can leave these off people
  // standing farther away
  B.root.traverse(q => { if (!before.has(q) && q.isMesh && !q.isSkinnedMesh) q.userData.mhDetail = true; });
  // arm proportions for reaching: the old figure's hands are mapped onto this body (see mhSync)
  const Jv = (n) => B.shape.joints[B.sk.BI[n]], hj = Jv('hips'), arm = {};
  for (const sd of ['L', 'R']) { const S = Jv(sd + '.sh').clone().sub(hj), E = Jv(sd + '.el').clone().sub(hj), W = Jv(sd + '.wr').clone().sub(hj);
    arm[sd] = { S, u0: E.clone().sub(S), f0: W.clone().sub(E), a: E.distanceTo(S), b: W.distanceTo(E) }; }
  const headC = Jv('head').y + 0.06 - hj.y, chestZ = Math.max(0.08, frontZ(info, Jv('L.sh').y - 0.12, 0.05) - hj.z);
  arm.sx = Math.abs(arm.R.S.x) / 0.29; arm.sUp = Math.max(0.2, (headC - arm.R.S.y) / 0.32); arm.k = (arm.R.a + arm.R.b) / 0.49; arm.sz = chestZ / 0.17;
  // landmark heights on the old figure (its hips' frame) and the same landmarks on this body: waist, chest, shoulder,
  // collar, mouth, eyes, crown. A hand at the old figure's mouth goes to this mouth, one at its chest to this chest.
  const gy = B.globes && B.globes.length ? (B.globes[0].getWorldPosition(new THREE.Vector3()).y - hj.y) : headC + 0.03, top = B.shape.marks.headTop.y - hj.y, shy = arm.R.S.y;
  arm.oldY = [-0.3, 0.1, 0.45, 0.6, 0.72, 0.83, 0.95, 1.12]; arm.newY = [-0.3 * arm.k, 0.03, shy - 0.17, shy, shy + (gy - 0.115 - shy) * 0.55, gy - 0.115, gy - 0.02, top];
  // a garment fitted wholly under another one can come out with no usable normals, and one zero-length normal is
  // enough to light a pixel with NaN, which the bloom then smears into a black box: rebuild any such normals
  B.root.traverse(q => { const g = q.geometry, n = g && g.attributes.normal; if (!n) return; let bad = false;
    for (let i = 0; i < n.count && !bad; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i), l = x * x + y * y + z * z; if (!(l > 1e-8)) bad = true; }
    if (!bad) return; g.computeVertexNormals(); const m = g.attributes.normal;
    for (let i = 0; i < m.count; i++) { const x = m.getX(i), y = m.getY(i), z = m.getZ(i); if (!(x * x + y * y + z * z > 1e-8)) m.setXYZ(i, 0, 1, 0); } m.needsUpdate = true; });
  return { B, parts, info, arm, hipsRest: parts.hips.position.clone(), headTop: B.shape.marks.headTop.y, height: cfg.height };
}
// Hanging cloth below the waist (skirts, the skirts of a coat, an apron): a ring of cloth that falls from the widest
// part of the body straight down and flares a little, skinned to the hips and both thighs so the front and back
// follow each leg part of the way as it swings (the legs no longer push through it), the sides staying with the hips.
function bodyRings(info, B, y0, y1, n, NA) {
  const J = (k) => B.shape.joints[B.sk.BI[k]], hj = J('hips'), P = info.pos, dom = info.dom, BI = info.BI;
  const ok = new Set(['hips', 'spine', 'LL.hp', 'RL.hp', 'LL.kn', 'RL.kn'].map(k => BI[k]));
  const R = []; for (let j = 0; j <= n; j++) R.push(new Float32Array(NA));
  for (let i = 0; i < P.length / 3; i++) { if (!ok.has(dom[i]) || info.armW[i] > 0.3) continue; const y = P[i * 3 + 1]; if (y > y0 + 0.03 || y < y1 - 0.03) continue;
    const t = (y0 - y) / (y0 - y1), j = Math.round(Math.max(0, Math.min(1, t)) * n), x = P[i * 3] - hj.x, z = P[i * 3 + 2] - hj.z, a = Math.atan2(x, z), k = Math.floor(((a / (Math.PI * 2)) + 1) % 1 * NA) % NA, r = Math.hypot(x, z);
    for (const jj of [j - 1, j, j + 1]) if (jj >= 0 && jj <= n && R[jj][k] < r) R[jj][k] = r; }
  for (const row of R) { for (let k = 0; k < NA; k++) if (!row[k]) row[k] = row[(k + NA - 1) % NA] || 0.12; for (let pass = 0; pass < 3; pass++) { const c = Float32Array.from(row); for (let k = 0; k < NA; k++) row[k] = Math.max(c[k], (c[(k + 1) % NA] + c[(k + NA - 1) % NA]) / 2 * 0.98); } }
  return R;
}
function hangingCloth(B, info, m, opt) {
  const J = (k) => B.shape.joints[B.sk.BI[k]], hj = J('hips'), BI = info.BI;
  const top = opt.top, bot = opt.bot, NA = 48, n = 10, R = bodyRings(info, B, top, bot, n, NA);
  const a0 = opt.a0 ?? -Math.PI, a1 = opt.a1 ?? Math.PI, closed = a1 - a0 >= Math.PI * 2 - 1e-3, NS = closed ? NA : Math.max(6, Math.round(NA * (a1 - a0) / (Math.PI * 2)));
  const pos = [], uv = [], si = [], sw = [], idx = []; const prev = new Float32Array(NS + 1);
  for (let j = 0; j <= n; j++) { const t = j / n, y = top - (top - bot) * t;
    for (let q = 0; q <= NS; q++) { const a = a0 + (a1 - a0) * q / NS, k = Math.floor(((a / (Math.PI * 2)) + 1) % 1 * NA) % NA;
      let r = R[j][k] + (opt.gap ?? 0.012) + (opt.flare ?? 0.05) * t * t; if (j) r = Math.max(r, prev[q] + 0.002); prev[q] = r;
      // soft folds that deepen toward the hem
      const fold = 1 + Math.sin(a * (opt.folds ?? 9) + 0.6) * 0.035 * t * t;
      pos.push(hj.x + Math.sin(a) * r * fold, y, hj.z + Math.cos(a) * r * fold); uv.push(q / NS * 3, t * 1.5);
      const leg = smoothstep(0.05, 0.9, t) * (opt.legK ?? 0.6), sd = Math.max(-1, Math.min(1, Math.sin(a) * 1.6)), front = Math.abs(Math.cos(a));
      const wL = leg * (0.5 - 0.5 * sd) * (0.35 + 0.65 * front), wR = leg * (0.5 + 0.5 * sd) * (0.35 + 0.65 * front);
      si.push(BI.hips, BI['LL.hp'], BI['RL.hp'], 0); sw.push(1 - wL - wR, wL, wR, 0); } }
  const W = NS + 1; for (let j = 0; j < n; j++) for (let q = 0; q < NS; q++) { const a = j * W + q, b = a + W; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere(); g.boundingSphere.radius = 1.4;
  const mm = m.clone(); mm.side = THREE.DoubleSide; if (m.onBeforeCompile) { mm.onBeforeCompile = m.onBeforeCompile; mm.customProgramCacheKey = m.customProgramCacheKey; }
  const sk = new THREE.SkinnedMesh(g, mm); sk.name = opt.name || 'hang'; sk.castShadow = true; sk.receiveShadow = true; sk.frustumCulled = false;
  B.root.add(sk); sk.bind(B.sk.skeleton); return sk;
}
function makeSkirt(B, info, m, apronM) {
  const J = (n) => B.shape.joints[B.sk.BI[n]], top = J('spine').y + 0.01, bot = J('LL.kn').y - 0.04;
  hangingCloth(B, info, m, { top, bot, name: 'skirt', gap: 0.01, flare: 0.07 });
  if (apronM) hangingCloth(B, info, apronM, { top: top - 0.01, bot: bot + 0.07, a0: -0.95, a1: 0.95, gap: 0.024, flare: 0.075, name: 'apronSkirt', folds: 5 });
}
function makeCoatTail(B, info, m) {
  const J = (n) => B.shape.joints[B.sk.BI[n]], hj = J('hips');
  // closed all round: it carries straight on from the coat's body, past the hips to just above the knee
  hangingCloth(B, info, m, { top: hj.y + 0.06, bot: J('LL.kn').y + 0.06, name: 'coatTail', gap: 0.026, flare: 0.05, folds: 7, legK: 0.7 });
}
// a flat strap laid along a line of points on the body surface, with a little thickness
function ribbon(pts, w, th, m) {
  const curve = new THREE.CatmullRomCurve3(pts), N = 24, pos = [], idx = [];
  for (let k = 0; k <= N; k++) { const t = k / N, p = curve.getPoint(t), tan = curve.getTangent(t), side = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 0, 1)).normalize();
    for (const sg of [-1, 1]) { pos.push(p.x + side.x * sg * w / 2, p.y + side.y * sg * w / 2, p.z); pos.push(p.x + side.x * sg * w / 2, p.y + side.y * sg * w / 2, p.z + th); } }
  for (let k = 0; k < N; k++) { const a = k * 4, b = a + 4; idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3, a, a + 1, b, b, a + 1, b + 1, a + 2, b + 2, a + 3, a + 3, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mm = m.clone(); mm.side = THREE.DoubleSide; if (m.onBeforeCompile) { mm.onBeforeCompile = m.onBeforeCompile; mm.customProgramCacheKey = m.customProgramCacheKey; }
  const r = new THREE.Mesh(g, mm); r.castShadow = false; return r;
}
// small things that make each person who they are, laid on the outside of whatever they are wearing:
// buttons, a buckle, pack straps over the shoulders, a breast pocket with pens and a badge, zips, a scarf, a coin purse
function addDetails(B, info, parts, L, cfg, o, mats, cloth) {
  B.root.updateMatrixWorld(true);
  const J = (n) => B.shape.joints[B.sk.BI[n]], tg = []; B.root.traverse(q => { if (q.isSkinnedMesh) tg.push(q); });
  const rc = new THREE.Raycaster(), hz = J('spine').z;
  // the outermost surface straight in front of (side 1) or behind (side -1) a point
  const surf = (x, y, side = 1) => { rc.set(new THREE.Vector3(x, y, hz + side * 0.6), new THREE.Vector3(0, 0, -side)); const h = rc.intersectObjects(tg, false)[0]; return h ? h : null; };
  const on = (bone, x, y, side, lift, obj) => { const h = surf(x, y, side); if (!h) return null; const bj = J(bone.name); obj.position.set(h.point.x - bj.x, h.point.y - bj.y, h.point.z - bj.z + side * lift);
    const n = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 0, side); if (n.z * side < 0) n.negate(); obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize()); bone.add(obj); return obj; };
  const metal = new THREE.MeshStandardMaterial({ color: '#c9a84a', metalness: 0.8, roughness: 0.3 }), steel = new THREE.MeshStandardMaterial({ color: '#c9ccd4', metalness: 0.75, roughness: 0.3 });
  const shY = J('L.sh').y, waistY = J('spine').y + 0.02;
  if (o.placket) { const bm = new THREE.MeshStandardMaterial({ color: '#f2eee4', roughness: 0.35 }); for (let k = 0; k < 4; k++) { const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 12), bm); btn.rotation.x = Math.PI / 2; const g = new THREE.Group(); g.add(btn); on(parts.spine, 0, shY - 0.15 - k * 0.075, 1, 0.002, g); } }
  // a knitted rib round the neckline: a smooth band that follows the neck, so the shirt's edge reads as a clean collar
  if (!o.coat && !o.jacket && !o.shawl && !cfg.scarf && mats.trim) { const nj = J('neck'), N = 20, rMax = new Array(N).fill(0), P = info.pos, yAt = (a) => nj.y + 0.012 - 0.03 * Math.max(0, Math.cos(a)) ** 1.5;
    // read the neck's outline straight from the body's points (fast, and no ray tests against the skinned meshes)
    for (let i = 0; i < P.length / 3; i++) { const x = P[i * 3] - nj.x, y = P[i * 3 + 1], z = P[i * 3 + 2] - nj.z, r = Math.hypot(x, z); if (r > 0.16) continue;
      const a = Math.atan2(x, z), k = ((Math.round(a / (Math.PI * 2) * N) % N) + N) % N; if (Math.abs(y - yAt(k / N * Math.PI * 2)) < 0.012 && r > rMax[k]) rMax[k] = r; }
    const pts = []; for (let k = 0; k < N; k++) { if (!rMax[k]) continue; const a = k / N * Math.PI * 2, r = rMax[k] + 0.011; pts.push(new THREE.Vector3(nj.x + Math.sin(a) * r, yAt(a), nj.z + Math.cos(a) * r).sub(J('spine'))); }
    if (pts.length > 14) { const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 56, 0.0065, 6, true), mats.trim); rib.castShadow = false; parts.spine.add(rib); } }
  if (o.belt) { const bk = new THREE.Group(), w = 0.026, h = 0.024; for (const [x, y, sx, sy] of [[0, h / 2, w, 0.004], [0, -h / 2, w, 0.004], [-w / 2, 0, 0.004, h], [w / 2, 0, 0.004, h]]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.004), metal); bar.position.set(x, y, 0); bk.add(bar); } on(parts.hips, 0, waistY - 0.023, 1, 0.003, bk); }
  if (cfg.straps && L.bag) { const sm = cloth(L.bag, 'shoes'); for (const sx of [-1, 1]) { const pts = []; for (let k = 0; k <= 16; k++) { const t = k / 16, y = shY + 0.06 - t * 0.36, edge = sideX(info, y, sx) * sx - 0.03, x = sx * Math.min(edge, 0.08 + 0.03 * t + 0.11 * THREE.MathUtils.smoothstep(t, 0.55, 1)), h = surf(x, y, 1); if (h) pts.push(h.point.clone().add(new THREE.Vector3(0, 0, 0.005))); }

      if (pts.length > 4) { const sj = J('spine'); parts.spine.add(ribbon(pts.map(p => p.sub(sj)), 0.032, 0.004, sm));
        const bkl = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.005), metal); on(parts.spine, sx * 0.105, shY - 0.17, 1, 0.008, bkl); } } }
  if (cfg.lab) { const pm = cloth('#ecebe4', 'coat'); const pk = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.07, 0.006), pm); const pg = on(parts.spine, 0.1, shY - 0.16, 1, 0.003, new THREE.Group()); if (pg) { pg.add(pk);
      [['#2a5ab0', -0.018], ['#c23a3a', 0.012]].forEach(([c, x]) => { const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.075, 8), new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 })); pen.position.set(x, 0.026, -0.002); pg.add(pen); const clip = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.024, 0.002), steel); clip.position.set(x, 0.038, 0.004); pg.add(clip); }); }
    const bd = new THREE.Group(), card = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.068, 0.002), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })); bd.add(card);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.014, 0.0025), new THREE.MeshStandardMaterial({ color: '#6aa3c8', roughness: 0.5 })); strip.position.y = 0.022; bd.add(strip);
    const ph = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.0026), new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.6 })); ph.position.set(-0.01, -0.006, 0); bd.add(ph); on(parts.spine, -0.1, shY - 0.15, 1, 0.003, bd);
    for (let k = 0; k < 3; k++) { const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.003, 12), new THREE.MeshStandardMaterial({ color: '#dcdad2', roughness: 0.3 })); btn.rotation.x = Math.PI / 2; const g = new THREE.Group(); g.add(btn); on(parts.hips, 0.012, waistY + 0.03 - k * 0.09, 1, 0.003, g); } }
  if (o.jacket) for (const sx of [-1, 1]) { const pts = []; for (let k = 0; k <= 12; k++) { const y = J('hips').y - 0.01 + (shY - 0.08 - J('hips').y) * k / 12, h = surf(sx * 0.066, y, 1); if (h) pts.push(h.point.clone().add(new THREE.Vector3(0, 0, 0.003))); }
    if (pts.length > 4) { const sj = J('spine'); const z = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.sub(sj))), 24, 0.0035, 4), steel); z.castShadow = false; parts.spine.add(z); } }
  if (cfg.scarf) { const nj = J('neck'), sm = cloth(cfg.scarf, 'coat'), ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.028, 10, 26), sm); ring.rotation.x = Math.PI / 2 + 0.25; ring.scale.set(1.05, 1, 0.9); ring.position.set(0, -0.035, 0.012); parts.neck.add(ring);
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.13, 4, 10), sm); tail.scale.z = 0.4; const tgp = on(parts.spine, 0.045, shY - 0.1, 1, 0.012, new THREE.Group()); if (tgp) tgp.add(tail); tail.rotation.z = -0.18; void nj; }
  if (cfg.purse) { const pu = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), cloth('#7a4a2a', 'shoes')); pu.scale.set(1, 1.2, 0.6); const hj = J('hips'), sx = sideX(info, hj.y - 0.02, 1) + 0.035; pu.position.set(sx - hj.x, -0.04, 0.03); parts.hips.add(pu);
    const ds = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 4, 12), metal); ds.rotation.x = Math.PI / 2; ds.position.set(sx - hj.x, 0.012, 0.03); parts.hips.add(ds); }
  if (o.vest) { const tm = new THREE.MeshStandardMaterial({ color: '#d9b25a', metalness: 0.5, roughness: 0.35 }); for (const sx of [-1, 1]) { const pts = []; for (let k = 0; k <= 12; k++) { const y = J('hips').y + (shY - J('hips').y) * k / 12, x = sx * (0.04 + Math.max(0, y - (shY - 0.3)) * 0.35), h = surf(x, y, 1); if (h) pts.push(h.point.clone().add(new THREE.Vector3(0, 0, 0.004))); }
      if (pts.length > 4) { const sj = J('spine'); parts.spine.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.sub(sj))), 24, 0.005, 4), tm)); } } }
}
// a soft brimmed cap sat on the crown, sized to this head
function makeCap(B, L) {
  const top = B.shape.marks.headTop, hj = B.shape.joints[B.sk.BI.head];
  const cm = new THREE.MeshStandardMaterial({ color: L.hat, roughness: 0.85 }), cap = new THREE.Group(); cap.name = 'cap';
  const pts = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * 0.104 + 0.001, Math.sin(a) * 0.096)); }
  // a two-tone cap: the two front panels in the cap colour, the side and back panels in the band colour, so it reads
  // as a cap from every side instead of a bare dome
  const cg = new THREE.LatheGeometry(pts, 36), cpp = cg.attributes.position, ccol = [], cF = new THREE.Color(L.hat), cB = new THREE.Color(L.hatBand || L.hat);
  for (let i = 0; i < cpp.count; i++) { const a = Math.abs(Math.atan2(cpp.getX(i), cpp.getZ(i))), k = THREE.MathUtils.smoothstep(a, 1.0, 1.1), c = cF.clone().lerp(cB, k); ccol.push(c.r, c.g, c.b); }
  cg.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3)); cm.vertexColors = true; cm.color.set('#ffffff');
  const crown = mesh(cg, cm); crown.scale.z = 1.1; cap.add(crown);
  // six seams running up to a button
  const seamM = new THREE.MeshStandardMaterial({ color: new THREE.Color(L.hat).multiplyScalar(0.8), roughness: 0.9 });
  for (let s = 0; s < 6; s++) { const a = s / 6 * Math.PI * 2, c = []; for (let i = 0; i <= 8; i++) { const t = i / 8 * Math.PI / 2; c.push(new THREE.Vector3(Math.sin(a) * Math.cos(t) * 0.1055, Math.sin(t) * 0.0975, Math.cos(a) * Math.cos(t) * 0.1055 * 1.1)); }
    cap.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), 8, 0.0012, 3), seamM, false)); }
  const btn = mesh(new THREE.SphereGeometry(0.008, 10, 6), new THREE.MeshStandardMaterial({ color: L.hatBand || L.hat, roughness: 0.8 }), false); btn.position.y = 0.097; btn.scale.y = 0.5; cap.add(btn);
  const band = mesh(new THREE.CylinderGeometry(0.1065, 0.106, 0.018, 28, 1, true), new THREE.MeshStandardMaterial({ color: L.hatBand || L.hat, roughness: 0.7, side: THREE.DoubleSide })); band.scale.z = 1.1; band.position.y = 0.009; cap.add(band);
  // a curved brim, thicker at the front edge
  const bg = new THREE.CylinderGeometry(0.1, 0.1, 0.006, 24, 1, false, -Math.PI * 0.42, Math.PI * 0.84), bp = bg.attributes.position;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i), r = Math.hypot(x, z); bp.setY(i, bp.getY(i) - Math.pow(Math.abs(x) / 0.1, 2) * 0.014); bp.setZ(i, z * 0.95 + (r > 0.05 ? 0.05 : 0)); }
  bg.computeVertexNormals();
  const brim = mesh(bg, new THREE.MeshStandardMaterial({ color: L.hatBand || L.hat, roughness: 0.75 })); brim.position.set(0, 0.004, 0.045); brim.rotation.x = 0.12; cap.add(brim);
  cap.position.set(0, top.y - hj.y - 0.098, top.z - hj.z - 0.004); cap.rotation.x = -0.14; cap.scale.set(1.04, 1.12, 1.06);
  return cap;
}
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
// copy the old rig's pose onto the bones and the face state onto the morphs
export function mhSync(P, f) {
  const H = P.mh, p = H.parts;
  p.hips.position.copy(H.hipsRest).add(_v.copy(P.hips.position).sub(P.mhOld.hips).multiplyScalar(H.k));
  p.hips.quaternion.copy(P.hips.quaternion);
  // the head turns partly from the neck so the throat follows
  p.neck.quaternion.copy(_qi.identity()).slerp(P.head.quaternion, 0.4);
  p.head.quaternion.copy(_qi.identity()).slerp(P.head.quaternion, 0.4).invert().multiply(P.head.quaternion);
  const sides = [['L', 0], ['R', 1]];
  for (const [s, i] of sides) {
    const A = P.arms[i], E = A.userData.elbow, S = p[s];
    reachArm(H.arm, H.arm[s], A, E, S);
    const fs = E.userData.fingers;
    if (fs) { const c = fs.map((g, j) => Math.max(0, Math.min(1.3, 0.22 + j * 0.04 + (g.rotation.x - 0.4) * 0.85))); handPose(S.wr, i ? c : c.slice().reverse(), 0.25 + (c[1] + c[2]) * 0.2); }
    const G = P.legs[i], LL = p[s + 'L'];
    LL.hp.quaternion.copy(G.quaternion); LL.kn.quaternion.copy(G.userData.knee.quaternion);
    if (G.userData.ankle) LL.an.quaternion.copy(G.userData.ankle.quaternion);
  }
  const m = H.B.mesh, D = m.morphTargetDictionary, I = m.morphTargetInfluences;
  const set = (n, v) => { if (D[n] != null) I[D[n]] = Math.max(0, Math.min(1, v)); };
  const shut = Math.max(1 - f.open / 1, f.eyeShut || 0);
  set('blinkL', shut); set('blinkR', shut);
  set('mouth', f.mouth); set('smile', f.smile); set('browsUp', f.browsUp); set('browsIn', f.browsIn);
  for (const g of H.B.globes) { g.rotation.y = f.eyeX * 0.9; g.rotation.x = -f.eyeY * 0.9; }
  // the body's other meshes share the same skeleton, so the clothes and hair follow with no extra work
}
const _v = new THREE.Vector3();
// The old figure's arms were shorter and its shoulders wider, so copying joint angles sent the hands to the wrong
// places (folded arms crossed through each other, hands missed the hips and face). Instead the old hand and elbow are
// found, mapped onto this body (across the body by shoulder width, up toward the face by head height, out in front by
// chest depth near the body and by arm length further out), and the arm reaches there with a two-bone solve.
const _w = new THREE.Vector3(), _e = new THREE.Vector3(), _t = new THREE.Vector3(), _pe = new THREE.Vector3(), _n = new THREE.Vector3(), _pl = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const WRIST_OLD = new THREE.Vector3(0, -0.22, 0.005);
const REST_OLD = new THREE.Vector3(0.29, 0.11, 0);
function mapOld(M, Ar, src, out) {
  // near rest (hanging, swinging while walking) the arm keeps its own length; in a gesture the hand goes to the same
  // landmark on this body
  const side = Math.sign(Ar.S.x) || 1, dd = Math.hypot(src.x - side * REST_OLD.x, src.y - REST_OLD.y, src.z - REST_OLD.z), w = smoothstep(0.1, 0.32, dd);
  const ax = Ar.S.x + (src.x - side * 0.29) * M.k, ay = Ar.S.y + (src.y - 0.6) * M.k, az = src.z * M.k;
  const O = M.oldY, N = M.newY; let fy; if (src.y <= O[0]) fy = N[0] + (src.y - O[0]) * M.k; else if (src.y >= O[O.length - 1]) fy = N[N.length - 1] + (src.y - O[O.length - 1]) * M.sUp;
  else { let i = 0; while (src.y > O[i + 1]) i++; fy = N[i] + (N[i + 1] - N[i]) * (src.y - O[i]) / (O[i + 1] - O[i]); }
  const fz = src.z * (M.sz + (Math.max(M.k, 1.05) - M.sz) * smoothstep(0.14, 0.3, Math.abs(src.z))), fx = src.x * M.sx;
  return out.set(ax + (fx - ax) * w, ay + (fy - ay) * w, az + (fz - az) * w);
}
function reachArm(M, Ar, A, E, S) {
  // old elbow and wrist in the old hips' frame
  _e.copy(E.position).applyQuaternion(A.quaternion).add(A.position);
  _w.copy(WRIST_OLD).applyQuaternion(E.quaternion).add(E.position).applyQuaternion(A.quaternion).add(A.position);
  mapOld(M, Ar, _w, _t); mapOld(M, Ar, _e, _pe);
  _n.copy(_t).sub(Ar.S); let d = _n.length(); const L = Ar.a + Ar.b; if (d < 1e-4) { _n.set(0, -1, 0); d = 1e-4; } _n.divideScalar(d);
  d = Math.min(d, L * 0.985); d = Math.max(d, Math.abs(Ar.a - Ar.b) + 0.02);
  const x1 = (Ar.a * Ar.a - Ar.b * Ar.b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, Ar.a * Ar.a - x1 * x1));
  _pl.copy(_pe).sub(Ar.S); _pl.addScaledVector(_n, -_pl.dot(_n)); if (_pl.lengthSq() < 1e-6) { _pl.set(0, -0.4, -1); _pl.addScaledVector(_n, -_pl.dot(_n)); } _pl.normalize();
  const elb = _e.copy(Ar.S).addScaledVector(_n, x1).addScaledVector(_pl, h), tgt = _t.copy(Ar.S).addScaledVector(_n, d);
  _u.copy(elb).sub(Ar.S).normalize(); _qa.setFromUnitVectors(_f.copy(Ar.u0).normalize(), _u);
  // keep the bend in the plane of the elbow: twist the upper arm so the rest forearm swings toward the target
  const fw = _f.copy(tgt).sub(elb).normalize(), f0r = _w.copy(Ar.f0).normalize().applyQuaternion(_qa);
  const pa = f0r.clone().addScaledVector(_u, -f0r.dot(_u)), pb = fw.clone().addScaledVector(_u, -fw.dot(_u));
  if (pa.lengthSq() > 1e-6 && pb.lengthSq() > 1e-6) { pa.normalize(); pb.normalize(); let ang = Math.acos(Math.max(-1, Math.min(1, pa.dot(pb)))); if (pa.cross(pb).dot(_u) < 0) ang = -ang; _qb.setFromAxisAngle(_u, ang); _qa.premultiply(_qb); }
  S.sh.quaternion.copy(_qa);
  // the forearm: from its rest direction (in the upper arm's frame) to the target
  const fl = fw.applyQuaternion(_qb.copy(_qa).invert()); S.el.quaternion.setFromUnitVectors(_pl.copy(Ar.f0).normalize(), fl);
}
