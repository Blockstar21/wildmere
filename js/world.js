// Wildmere — the open world: terrain, water, tall grass, trees, towns, people.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fbm, rng } from './noise.js';
import { M, blob, buildPerson, buildPod } from './models.js';

// ---------- layout ---------------------------------------------------------------
export const TOWNS = {
  fernhollow: { name: 'Fernhollow', x: 0, z: 125, r: 34, h: 1.2 },
  cobblereach: { name: 'Cobblereach', x: 0, z: -128, r: 40, h: 3.0 },
};
export const LAKE = { x: 100, z: 60, r: 32 };
export const PATHS = [
  [[0, 150], [0, 110], [6, 80], [14, 55], [6, 30], [-8, 10], [-6, -15], [8, -40], [10, -60], [2, -85], [0, -110], [0, -150]],
  [[4, 116], [30, 112], [55, 95], [72, 82]],
  [[-8, 10], [-35, 5], [-65, 0], [-95, -5], [-112, -18]],
  [[6, -118], [35, -122], [65, -130], [90, -140], [108, -150]],
];
export const PATCHES = [
  [-12, 84, 8, 'trail1'], [20, 70, 8, 'trail1'], [-6, 56, 7, 'trail1'], [26, 40, 8, 'trail1'], [-16, 30, 7, 'trail1'], [12, 16, 6, 'trail1'],
  [-22, -4, 8, 'trail2'], [12, -12, 7, 'trail2'], [-14, -36, 8, 'trail2'], [24, -30, 7, 'trail2'], [-8, -58, 7, 'trail2'], [24, -64, 8, 'trail2'], [-14, -78, 6, 'trail2'],
  [64, 56, 9, 'glassmere'], [88, 98, 8, 'glassmere'], [140, 66, 8, 'glassmere'], [116, 28, 7, 'glassmere'], [78, 24, 7, 'glassmere'],
  [-58, 14, 7, 'duskwood'], [-80, -14, 9, 'duskwood'], [-100, 12, 8, 'duskwood'], [-124, -2, 8, 'duskwood'], [-100, -38, 8, 'duskwood'], [-84, 26, 7, 'duskwood'],
  [60, -144, 8, 'rimecrest'], [80, -122, 8, 'rimecrest'], [96, -162, 9, 'rimecrest'], [118, -132, 8, 'rimecrest'], [124, -166, 7, 'rimecrest'],
];
export const BOUNDS = { x0: -170, x1: 170, z0: -205, z1: 168 };

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az; const l = dx * dx + dz * dz;
  let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
  const x = ax + dx * t - px, z = az + dz * t - pz; return Math.sqrt(x * x + z * z);
}
export function pathDist(x, z) {
  let d = 1e9;
  for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) d = Math.min(d, segDist(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]));
  return d;
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function rawHeight(x, z) {
  let h = fbm(x / 90, z / 90) * 7 + fbm(x / 22 + 9, z / 22) * 1.4 + 2;
  // mountains around the edge
  const ex = Math.max(0, Math.abs(x) - 150), ezN = Math.max(0, -z - 185), ezS = Math.max(0, z - 150);
  const e = Math.max(ex, ezN, ezS);
  h += sstep(0, 40, e) * (34 + fbm(x / 30, z / 30) * 14);
  // Rimecrest slope
  const rd = Math.hypot(x - 100, z + 150);
  h += Math.exp(-(rd * rd) / (2 * 38 * 38)) * 16;
  // Duskwood hollow
  const dd = Math.hypot(x + 95, z);
  h -= Math.exp(-(dd * dd) / (2 * 40 * 40)) * 2;
  return h;
}
export function height(x, z) {
  let h = rawHeight(x, z);
  // lake basin
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (ld < LAKE.r + 14) { const k = sstep(LAKE.r + 14, LAKE.r - 4, ld); h = h * (1 - k) + (-3.2 + (ld / LAKE.r) * 2.4) * k; }
  // towns are flat
  for (const t of Object.values(TOWNS)) {
    const d = Math.hypot(x - t.x, z - t.z); const k = sstep(t.r + 14, t.r, d); h = h * (1 - k) + t.h * k;
  }
  // paths smooth out
  const pd = pathDist(x, z); const k = sstep(6, 1.5, pd) * .6;
  const sm = (rawHeight(x + 3, z) + rawHeight(x - 3, z) + rawHeight(x, z + 3) + rawHeight(x, z - 3)) / 4;
  h = h * (1 - k) + Math.min(h, sm) * k;
  return h;
}
export function patchAt(x, z) {
  for (const p of PATCHES) { const d = Math.hypot(x - p[0], z - p[1]); if (d < p[2] * (1 + Math.sin(Math.atan2(z - p[1], x - p[0]) * 3 + p[0]) * .12)) return p; }
  return null;
}

// ---------- materials with wind ------------------------------------------------
export const windU = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3() }, uRustle: { value: new THREE.Vector4(0, 0, 0, 0) }, uClear: { value: new THREE.Vector4(0, 0, 1, 0) } };
function windMaterial(base, strength = 1, push = true) {
  base.onBeforeCompile = (sh) => {
    // grass blades carry an upward normal on both faces, so a blade seen from behind is lit like the lawn, not black
    if (base.side === THREE.DoubleSide && base.userData.upNormal) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal *= faceDirection;');
    Object.assign(sh.uniforms, windU);
    sh.vertexShader = 'uniform float uTime; uniform vec3 uPlayer; uniform vec4 uRustle; uniform vec4 uClear; varying float vGust; varying float vH;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 wp = modelMatrix * mvPosition;
      float hh = clamp(position.y, 0.0, 2.0);
      float hk = hh * hh;
      vec2 off = vec2(sin(uTime * 1.6 + wp.x * .31 + wp.z * .23), cos(uTime * 1.3 + wp.z * .29)) * .09 * hk * ${strength.toFixed(2)};
      float gw = sin(dot(wp.xz, vec2(.055, .035)) - uTime * 1.15) * .5 + .5;
      float gust = smoothstep(.62, 1.0, gw) * (0.6 + 0.4 * sin(wp.x * .02 + uTime * .3));
      off += vec2(.82, .57) * gust * hk * .32 * ${strength.toFixed(2)};
      vGust = gust * min(hh, 1.2) * ${strength.toFixed(2)}; vH = hh;
      ${push ? `
      vec2 d = wp.xz - uPlayer.xz; float dist = length(d);
      float pk = smoothstep(1.5, 0.0, dist) * hh;
      off += (dist > .001 ? d / dist : vec2(0.)) * pk * .7;
      wp.y -= pk * .35;
      // during a battle the grass round the two Wildkin and the camera lies trampled flat so nobody is hidden
      vec2 dc = wp.xz - uClear.xy; float cl = uClear.w * smoothstep(uClear.z, uClear.z * .55, length(dc)) * hh;
      wp.y -= cl * .62; off += (length(dc) > .001 ? dc / length(dc) : vec2(0.)) * cl * .35;
      float rk = uRustle.w * smoothstep(2.6, 0.0, length(wp.xz - uRustle.xz)) * hh;
      off += vec2(sin(uTime * 38.0 + wp.x * 3.0), cos(uTime * 33.0 + wp.z * 3.0)) * .22 * rk;` : ''}
      wp.xz += off;
      mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = 'varying float vGust; varying float vH;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 0.6, vH);
      diffuseColor.rgb += vec3(.10, .09, .03) * vGust;`);
  };
  base.customProgramCacheKey = () => 'wind' + strength + push + (base.userData.upNormal ? 'u' : '');
  return base;
}

// ---------- geometry helpers ----------------------------------------------------
function colorGeo(geo, col) {
  const c = new THREE.Color(col); const n = geo.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function strip(geo) { const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); return g; }
function tuftGeo(blades, hMin, hMax, seed, cBase, cTip, wk = 1) {
  const R = rng(seed); const pos = [], col = [], nor = [];
  const b0 = new THREE.Color(cBase), b1 = new THREE.Color(cTip);
  for (let b = 0; b < blades; b++) {
    const a = R() * Math.PI * 2, rr = R() * .28, h = hMin + R() * (hMax - hMin), w = (.07 + R() * .04) * wk;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr, yaw = R() * Math.PI, lean = (R() - .5) * .5;
    const segs = 3; const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs; const ww = w * (1 - t * .92);
      const cx = bx + Math.cos(yaw + 1.57) * lean * t * t * h, cz = bz + Math.sin(yaw + 1.57) * lean * t * t * h;
      pts.push([cx - Math.cos(yaw) * ww, t * h, cz - Math.sin(yaw) * ww, t], [cx + Math.cos(yaw) * ww, t * h, cz + Math.sin(yaw) * ww, t]);
    }
    const push = (p, cc) => { pos.push(p[0], p[1], p[2]); const c = cc || b0.clone().lerp(b1, p[3]); col.push(c.r, c.g, c.b); nor.push(0, 1, 0); };
    for (let s = 0; s < segs; s++) { const A = pts[s * 2], Bp = pts[s * 2 + 1], C = pts[s * 2 + 2], D = pts[s * 2 + 3]; push(A); push(Bp); push(C); push(Bp); push(D); push(C); }
    if (hMax > .7 && R() < .45) {
      // seed head: a slim golden spindle at the blade tip
      const tip = pts[segs * 2], tx = (pts[segs * 2][0] + pts[segs * 2 + 1][0]) / 2, tz = (pts[segs * 2][2] + pts[segs * 2 + 1][2]) / 2, ty = tip[1];
      const sc = new THREE.Color(R() < .5 ? '#e8d48a' : '#cfe07a'), sw = .045, sl = .2;
      const q = [[tx, ty - .02, tz, 1], [tx + Math.cos(yaw) * sw, ty + sl * .5, tz + Math.sin(yaw) * sw, 1], [tx, ty + sl, tz, 1], [tx - Math.cos(yaw) * sw, ty + sl * .5, tz - Math.sin(yaw) * sw, 1]];
      push(q[0], sc); push(q[1], sc); push(q[2], sc); push(q[0], sc); push(q[2], sc); push(q[3], sc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function lumpy(geo, amt, seed, sx = 1, sy = 1, sz = 1) {
  const p = geo.attributes.position; const R = rng(seed); const off = R() * 100;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + fbm(x * 1.7 + off, z * 1.7 + y * 1.3, 3) * amt;
    p.setXYZ(i, x * n * sx, y * n * sy, z * n * sz);
  }
  if (geo.index) geo.computeVertexNormals(); else smoothNormals(geo); return geo;
}
// shared-corner normals for a mesh whose triangles don't share vertices: each corner takes the average of the faces
// meeting at that point, so a lumpy crown or bush shades as one soft surface instead of flat facets
function smoothNormals(geo) {
  const p = geo.attributes.position, n = p.count, acc = new Map(), nrm = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3();
  const key = (i) => Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4);
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); f.subVectors(c, b).cross(a.clone().sub(b));
    for (let k = 0; k < 3; k++) { const kk = key(i + k); let v = acc.get(kk); if (!v) acc.set(kk, v = [0, 0, 0]); v[0] += f.x; v[1] += f.y; v[2] += f.z; } }
  for (let i = 0; i < n; i++) { const v = acc.get(key(i)), l = Math.hypot(v[0], v[1], v[2]) || 1; nrm[i * 3] = v[0] / l; nrm[i * 3 + 1] = v[1] / l; nrm[i * 3 + 2] = v[2] / l; }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
}
const LEAF_PALETTES = {
  green: ['#3f8f3a', '#4a9e3f', '#58ad45', '#367f34', '#64b84c'],
  autumn: ['#d9642a', '#e8922f', '#c9452a', '#f0a83a', '#b8382a'],
  gold: ['#e8b83a', '#f2cf5a', '#d99a2a', '#f5dc7a', '#c98a24'],
};
function limb(a, b, r0, r1, col) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b); const d = Bv.clone().sub(A); const L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, 7); g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(A.x, A.y, A.z);
  return colorGeo(strip(g), col);
}

// foliage shading baked into vertex colours: darker underneath and deep inside, sunlit on top, leafy speckle
function shadeFoliage(geo, col, cx, cy, cz, r, seed, warm = true) {
  const p = geo.attributes.position, n = geo.attributes.normal; const base = new THREE.Color(col), sun = base.clone().lerp(new THREE.Color(warm ? '#e8f070' : '#ffe9b0'), .22), c = new THREE.Color();
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const up = THREE.MathUtils.clamp((y - cy) / r, -1, 1), ny = n ? n.getY(i) : 0;
    const sp = fbm(x * 3.1 + seed, z * 3.1 + y * 2.3, 2), sp2 = fbm(x * 9 + y * 7, z * 9 - seed, 1);
    const lit = .58 + .32 * (up * .5 + .5) + .1 * Math.max(0, ny);
    c.copy(base).lerp(sun, Math.max(0, up) * .8 * (sp * .5 + .6)).multiplyScalar(lit * (.9 + sp * .16 + sp2 * .1));
    a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
// bark: vertical grooves and streaks, darker and a little mossy toward the roots
function shadeBark(geo, col, seed) {
  const p = geo.attributes.position; const base = new THREE.Color(col), dark = base.clone().multiplyScalar(.55), moss = new THREE.Color('#4f7a32'), c = new THREE.Color();
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const ang = Math.atan2(z, x);
    const groove = Math.sin(ang * 7 + fbm(y * .9 + seed, ang, 2) * 2.5) * .5 + .5;
    c.copy(base).lerp(dark, groove * .45 + Math.max(0, .6 - y) * .3).multiplyScalar(.9 + fbm(x * 4 + seed, y * 6 + z * 4, 2) * .18);
    if (y < 1.1) c.lerp(moss, Math.max(0, Math.sin(ang + seed) * .5) * (1.1 - y) * .5);
    a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function treeGeo(seed, kind, pal = 'green') {
  const R = rng(seed); const parts = [];
  if (kind === 'pine') {
    const tr = new THREE.CylinderGeometry(.16, .3, 2.2, 10, 3); tr.translate(0, 1.1, 0); parts.push(shadeBark(strip(tr), '#5a3d28', seed));
    // five whorls of drooping boughs instead of four stacked cones: each skirt is cut into ragged branch tips that
    // sag at the ends and splay unevenly, the whorls overlap so no hard cone edge shows, and the top narrows to a spire
    const NT = 5, cols = ['#1d5536', '#246640', '#2b7447', '#317f4d', '#3a8e55'];
    for (let i = 0; i < NT; i++) {
      const f = i / (NT - 1), R0 = 2.0 - f * 1.4, H0 = 1.9 - f * .6, y0 = 2.0 + i * 1.02 + f * f * .3;
      const c = new THREE.ConeGeometry(R0, H0, 20, 3, true); c.deleteAttribute('normal'); c.deleteAttribute('uv'); const ci = mergeVertices(c), cp = ci.attributes.position;
      for (let k = 0; k < cp.count; k++) { const x = cp.getX(k), y = cp.getY(k), z = cp.getZ(k); const rad = Math.hypot(x, z); if (rad < 1e-4) continue;
        const t = THREE.MathUtils.clamp((H0 / 2 - y) / H0, 0, 1), ang = Math.atan2(z, x);
        // branch tips: a sharp scallop round the rim (narrow points with deep notches between), uneven per bough
        const tip = Math.pow(Math.abs(Math.sin(ang * 2.5 + i * 1.7)), .6), uneven = .85 + .3 * Math.sin(ang * 2 + seed + i * 2.3);
        const sc = 1 + (tip * .28 - .12) * t * t * uneven; cp.setXYZ(k, x * sc, y - (.38 + tip * .22) * t * t * (rad / R0), z * sc); }
      lumpy(ci, .09, seed + i); ci.computeVertexNormals(); ci.translate(0, y0, 0);
      const g2 = ci.toNonIndexed(); parts.push(shadeFoliage(g2, cols[i], 0, y0 - H0 * .15, 0, H0 * .7, seed + i, false));
      // the shaded underside of the whorl, so looking up from below shows dark needles, not sky
      const un = new THREE.CircleGeometry(R0 * .92, 10); un.rotateX(Math.PI / 2); un.translate(0, y0 - H0 / 2 + .02, 0); parts.push(shadeFoliage(strip(un), '#163f28', 0, y0, 0, H0, seed + i + 9, false));
    }
  } else {
    const tr = new THREE.CylinderGeometry(.18, .38, 2.8, 10, 3); const tp = tr.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + Math.sin(y * 1.2) * .12); }
    tr.translate(0, 1.4, 0); parts.push(shadeBark(strip(tr), '#6b4a32', seed));
    // root flares
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + R(); parts.push(limb([0, .5, 0], [Math.cos(a) * .55, -.05, Math.sin(a) * .55], .16, .05, '#5e4030')); }
    const n = 5 + Math.floor(R() * 3);
    const cols = LEAF_PALETTES[pal] || LEAF_PALETTES.green;
    for (let i = 0; i < n; i++) {
      const s = new THREE.IcosahedronGeometry(1, 2); const r = 1 + R() * .7;
      lumpy(s, .18, seed * 7 + i, r, r * .85, r);
      const a = i / n * Math.PI * 2; const rad = i === 0 ? 0 : .9 + R() * .5;
      const cx = Math.cos(a) * rad, cy = 3.3 + R() * 1.2 + (i === 0 ? .9 : 0), cz = Math.sin(a) * rad;
      s.translate(cx, cy, cz);
      const gs = strip(s); shadeFoliage(gs, cols[Math.floor(R() * cols.length)], cx * .6, cy - (i === 0 ? .4 : .15), cz * .6, r * 1.1, seed * 3 + i, pal === 'green'); if (i === 0 || rad < 1.1) { const ca = gs.attributes.color.array; for (let q = 0; q < ca.length; q++) ca[q] *= .93; } parts.push(gs);
      if (i > 0) parts.push(shadeBark(limb([0, 2.3 + R() * .4, 0], [cx * .8, cy - .5, cz * .8], .12, .05, '#6b4a32'), '#6b4a32', seed + i));
    }
  }
  return mergeGeometries(parts);
}
function rockGeo(seed) {
  // a weathered boulder: welded into one smooth surface (no flat facets), worn by a few broad bulges and a finer
  // grain, with one or two flatter fracture faces where a piece split off, and a flattened base that sits in the ground
  const g0 = new THREE.IcosahedronGeometry(1, 3); g0.deleteAttribute('normal'); g0.deleteAttribute('uv'); const gi = mergeVertices(g0); lumpy(gi, .3, seed, 1, .72, 1.1);
  { const pp = gi.attributes.position, v = new THREE.Vector3(), R = rng(seed + 5), cuts = [0, 1].map(() => new THREE.Vector3(R() - .5, R() * .6, R() - .5).normalize());
    for (let i = 0; i < pp.count; i++) { v.fromBufferAttribute(pp, i); const r = v.length(), d = v.clone().divideScalar(r);
      v.multiplyScalar(1 + fbm(d.x * 5 + seed, d.y * 5 + d.z * 4, 2) * .05);
      for (const c of cuts) { const k = v.dot(c) - .62; if (k > 0) v.addScaledVector(c, -k * .8); }
      if (v.y < -.35) v.y = -.35 + (v.y + .35) * .3; pp.setXYZ(i, v.x, v.y, v.z); } }
  gi.computeVertexNormals(); const g = gi.toNonIndexed();
  const n = g.attributes.normal, p = g.attributes.position, col = new Float32Array(p.count * 3);
  const stone = new THREE.Color('#8c8a84'), dark = new THREE.Color('#6a6862'), moss = new THREE.Color('#5f8f3a'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const up = n.getY(i), v = fbm(p.getX(i) * 2.3 + seed, p.getZ(i) * 2.3, 2);
    c.copy(stone).lerp(dark, Math.max(0, v + .2)).lerp(moss, THREE.MathUtils.smoothstep(up + v * .4, .45, .8) * .85);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
function bushGeo(seed) {
  const parts = []; const R = rng(seed);
  for (let i = 0; i < 4; i++) { const rr = .6 + R() * .3; const s = new THREE.IcosahedronGeometry(rr, 2); lumpy(s, .15, seed + i); const bx = (R() - .5) * 1, by = .4 + R() * .3, bz = (R() - .5) * 1; s.translate(bx, by, bz); parts.push(shadeFoliage(strip(s), i % 2 ? '#3f8f3a' : '#4fa244', bx, by - .1, bz, rr, seed + i)); }
  for (let i = 0; i < 5; i++) { const f = new THREE.IcosahedronGeometry(.09, 0); f.translate((R() - .5) * 1.3, .7 + R() * .4, (R() - .5) * 1.3); parts.push(colorGeo(strip(f), ['#ff9ad1', '#fff1a0', '#ffffff', '#ffb86b'][i % 4])); }
  return mergeGeometries(parts);
}

// chunked instancing so the camera can skip far chunks
// small ground clutter (grass, flowers, pebbles) that can be skipped far away, where it's smaller than a pixel
let SMALL = [], CHUNKS = [];
function instChunks(scene, geo, mat, items, opts = {}) {
  const CH = 60; const groups = new Map();
  const triN = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  for (const it of items) { const k = Math.floor(it.x / CH) + ',' + Math.floor(it.z / CH); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const arr of groups.values()) {
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((it, i) => { e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e); s.set(it.s, it.sy || it.s, it.s); p.set(it.x, it.y, it.z); m4.compose(p, q, s); im.setMatrixAt(i, m4); if (it.c && im.setColorAt) im.setColorAt(i, it.c); });
    im.castShadow = !!opts.cast; im.receiveShadow = !!opts.receive;
    im.computeBoundingSphere(); scene.add(im); meshes.push(im); if (triN <= 60) SMALL.push(im); else CHUNKS.push(im);
  }
  return meshes;
}

// ---------- canvas textures ------------------------------------------------------
function signTexture(lines) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#c99a62'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(90,55,25,${.05 + (i % 3) * .03})`; g.fillRect(0, i * 29, 512, 3); }
  g.fillStyle = '#3a2412'; g.textAlign = 'center'; g.font = 'bold 54px Nunito, sans-serif';
  g.fillText(lines[0], 256, 110); g.font = '600 30px Nunito, sans-serif'; if (lines[1]) g.fillText(lines[1], 256, 170);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}


// ---------- building surfaces: plaster, stone and shingles (drawn once, tinted per house)
let _bTex = null;
function buildingTex() {
  if (_bTex) return _bTex;
  const mk = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (g) draw(g, w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const r = rng(9137);
  const plaster = mk(256, 256, (g, w, h) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const v = 200 + Math.floor(r() * 55); g.fillStyle = `rgba(${v},${v},${v - 6},${.08 + r() * .12})`; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 10, 0, 7); g.fill(); }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(150,140,125,${.05 + r() * .06})`; g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 2, 0, 7); g.fill(); }
  });
  const stone = mk(256, 256, (g, w, h) => {
    g.fillStyle = '#7a756c'; g.fillRect(0, 0, w, h);
    let y = 0; while (y < h) { const rh = 28 + r() * 22; let x = -r() * 30; while (x < w) { const sw = 34 + r() * 40; const v = 150 + Math.floor(r() * 70);
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`; g.beginPath(); const x0 = x + 3, y0 = y + 3, x1 = x + sw - 3, y1 = Math.min(y + rh - 3, h); const rr = 9;
      g.moveTo(x0 + rr, y0); g.lineTo(x1 - rr, y0); g.quadraticCurveTo(x1, y0, x1, y0 + rr); g.lineTo(x1, y1 - rr); g.quadraticCurveTo(x1, y1, x1 - rr, y1); g.lineTo(x0 + rr, y1); g.quadraticCurveTo(x0, y1, x0, y1 - rr); g.lineTo(x0, y0 + rr); g.quadraticCurveTo(x0, y0, x0 + rr, y0); g.fill();
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x0 + 4, y0 + 2, sw - 14, 3); x += sw; } y += rh; }
  });
  const shingle = mk(256, 64, (g, w, h) => {
    g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, w, h);
    const n = 8, sw = w / n;
    for (let i = 0; i < n; i++) { const v = 175 + Math.floor(r() * 80); const x = i * sw;
      const gr = g.createLinearGradient ? g.createLinearGradient(0, 0, 0, h) : null;
      if (gr && gr.addColorStop) { gr.addColorStop(0, `rgb(${v * .62 | 0},${v * .62 | 0},${v * .62 | 0})`); gr.addColorStop(1, `rgb(${v},${v},${v})`); g.fillStyle = gr; } else g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath(); g.moveTo(x + 2, 0); g.lineTo(x + sw - 2, 0); g.lineTo(x + sw - 2, h - sw / 2); g.arc(x + sw / 2, h - sw / 2 - 2, sw / 2 - 2, 0, Math.PI, false); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 6, h * .35, 2, h * .4);
    }
  });
  return (_bTex = { plaster, stone, shingle });
}
// world-projected UVs so textures keep their size on any box
function boxUV(geo, scale) {
  const p = geo.attributes.position, n = geo.attributes.normal; const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v; if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / scale; uv[i * 2 + 1] = v / scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}
const _bMats = new Map();
function surfMat(kind, color, rough = .9, bump = .03) {
  const key = kind + color; if (_bMats.has(key)) return _bMats.get(key);
  const t = buildingTex()[kind]; const m = new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: bump, roughness: rough });
  _bMats.set(key, m); return m;
}
// a beam between two points, as a rounded capsule (for merging)
function beam(a, b, r) {
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(.01, L - r * 2), 3, 8);
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
  return g.toNonIndexed();
}

// ---------- buildings -------------------------------------------------------------
// fold a finished, never-moving building into one mesh per material: a cottage was about 120 separate draws (walls,
// beams, shutters, flower heads, hoops...) and becomes a dozen, which matters most on the original Quest, where every
// draw is made once per eye. The look is unchanged: same shapes, same materials, same shadows.
function bakeStatic(g) {
  g.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map(), drop = [];
  g.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.morphTargetInfluences || !o.visible) return;
    const geo = o.geometry; if (!geo.attributes.normal) return;
    if (Object.keys(geo.attributes).some(k => !['position', 'normal', 'uv', 'color'].includes(k))) return;
    const mt = o.material, plain = mt.isMeshStandardMaterial && !mt.isMeshPhysicalMaterial && !mt.map && !mt.bumpMap && !mt.aoMap && !mt.emissiveMap && !mt.alphaMap && !mt.normalMap && !mt.roughnessMap && !mt.transparent && !mt.vertexColors && mt.onBeforeCompile === THREE.Material.prototype.onBeforeCompile && !geo.attributes.color;
    const gg = (geo.index ? geo.toNonIndexed() : geo.clone()); gg.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    let key, mat = mt;
    if (plain) { // plain-coloured parts that differ only in colour share one material, with the colour carried per vertex
      gg.deleteAttribute('uv'); const c = mt.color, n = gg.attributes.position.count, ca = new Float32Array(n * 3); for (let i = 0; i < n; i++) { ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; } gg.setAttribute('color', new THREE.BufferAttribute(ca, 3));
      key = 'plain|' + mt.roughness.toFixed(2) + '|' + mt.metalness.toFixed(2) + '|' + mt.emissive.getHexString() + '|' + mt.emissiveIntensity + '|' + mt.side + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + o.layers.mask;
      if (!groups.has(key)) mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: mt.roughness, metalness: mt.metalness, emissive: mt.emissive, emissiveIntensity: mt.emissiveIntensity, side: mt.side });
    } else key = mt.uuid + '|' + Object.keys(gg.attributes).sort().join(',') + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + o.layers.mask + '|' + o.renderOrder;
    if (!groups.has(key)) groups.set(key, { mat, cast: o.castShadow, rec: o.receiveShadow, list: [] });
    groups.get(key).list.push(gg); drop.push(o); });
  for (const o of drop) o.parent.remove(o);
  for (const { mat, cast, rec, list } of groups.values()) { const m = mergeGeometries(list, false); if (!m) continue; const mesh = new THREE.Mesh(m, mat); mesh.castShadow = cast; mesh.receiveShadow = rec; g.add(mesh); }
}
function house(scene, cx, cz, w, d, wall, roof, faceNorth, colliders, opts = {}) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz) - .05, cz); if (!faceNorth) g.rotation.y = Math.PI; scene.add(g);
  const H = opts.h || 3.4;
  const base = new THREE.Mesh(new RoundedBoxGeometry(w + .4, .6, d + .4, 3, .15), M('#9a9288', { rough: .9 })); base.position.y = .3; base.receiveShadow = true; base.castShadow = true; g.add(base);
  const wallGeo = boxUV(new RoundedBoxGeometry(w, H, d, 4, .22), 2.2); const walls = new THREE.Mesh(wallGeo, surfMat('plaster', wall, .92, .025)); walls.position.y = .5 + H / 2; walls.castShadow = walls.receiveShadow = true; g.add(walls);
  // fieldstone skirt along the bottom of the walls
  const skirt = new THREE.Mesh(boxUV(new RoundedBoxGeometry(w + .14, .85, d + .14, 3, .1), 1.6), surfMat('stone', '#c8c0b2', .95, .06)); skirt.position.y = .5 + .42; skirt.castShadow = skirt.receiveShadow = true; g.add(skirt);
  // half-timber frame: eave beam, sill beam, and posts with braces on the side walls
  const tb = [], wt = .5 + H - .18, ws = .5 + .95, V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const sz of [-1, 1]) { const z = sz * (d / 2 + .06); tb.push(beam(V(-w / 2, wt, z), V(w / 2, wt, z), .1)); if (sz > 0) tb.push(beam(V(-w / 2, ws, z), V(w / 2, ws, z), .08)); else tb.push(beam(V(-w / 2, ws, z), V(-.9, ws, z), .08), beam(V(.9, ws, z), V(w / 2, ws, z), .08)); }
  for (const sx of [-1, 1]) { const x = sx * (w / 2 + .06);
    tb.push(beam(V(x, wt, -d / 2), V(x, wt, d / 2), .1), beam(V(x, ws, -d / 2), V(x, ws, d / 2), .08));
    for (const f of [-1 / 6, 1 / 6]) tb.push(beam(V(x, ws, f * d), V(x, wt, f * d), .08));
    tb.push(beam(V(x, ws, -d / 2 + .2), V(x, wt, -d / 6), .07), beam(V(x, ws, d / 2 - .2), V(x, wt, d / 6), .07));
  }
  // timber corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const b = new THREE.Mesh(new RoundedBoxGeometry(.32, H + .1, .32, 2, .08), M('#6b4a32')); b.position.set(sx * w / 2, .5 + H / 2, sz * d / 2); b.castShadow = true; g.add(b); }
  // roof
  const shape = new THREE.Shape(); const ow = w / 2 + .7, rh = opts.rh || 2.3;
  // roof shell (hollow so the plaster gables show), with a fascia board along the edges
  const th = .22, k = th / Math.cos(Math.atan2(rh, ow));
  shape.moveTo(-ow, 0); shape.lineTo(0, rh); shape.lineTo(ow, 0); shape.lineTo(ow - k * 1.6, 0); shape.lineTo(0, rh - k); shape.lineTo(-ow + k * 1.6, 0); shape.lineTo(-ow, 0);
  const rg = new THREE.ExtrudeGeometry(shape, { depth: d + 1.2, bevelEnabled: true, bevelThickness: .08, bevelSize: .06, bevelSegments: 2, curveSegments: 4 });
  rg.translate(0, 0, -(d + 1.2) / 2);
  const roofM = new THREE.Mesh(rg, M(new THREE.Color(roof).multiplyScalar(.55).getStyle(), { rough: .8 })); roofM.position.y = .5 + H - .05; roofM.castShadow = true; g.add(roofM);
  // plaster gables with a king post and two struts
  const gh = rh * (w / 2) / ow, gs = new THREE.Shape(); gs.moveTo(-w / 2, 0); gs.lineTo(0, gh); gs.lineTo(w / 2, 0); gs.lineTo(-w / 2, 0);
  const gg = new THREE.ExtrudeGeometry(gs, { depth: d - .1, bevelEnabled: false }); gg.translate(0, 0, -(d - .1) / 2);
  const gable = new THREE.Mesh(boxUV(gg, 2.2), surfMat('plaster', wall, .92, .025)); gable.position.y = .5 + H - .06; gable.castShadow = true; g.add(gable);
  for (const sz of [-1, 1]) { const z = sz * (d / 2 + .02), y0 = .5 + H - .06;
    tb.push(beam(V(0, y0, z), V(0, y0 + gh - .2, z), .08), beam(V(-w / 2 + .5, y0 + .05, z), V(-.05, y0 + gh * .62, z), .07), beam(V(w / 2 - .5, y0 + .05, z), V(.05, y0 + gh * .62, z), .07)); }
  const timber = new THREE.Mesh(mergeGeometries(tb.map(t => { t.deleteAttribute('uv'); return t; })), M('#5e4130', { rough: .85 })); timber.castShadow = true; g.add(timber);
  // shingle courses, each laid a little proud of the one below so the edges catch the light
  const ang = Math.atan2(rh, ow), L = Math.hypot(ow, rh) + .25, N = Math.max(6, Math.round(L / .55)), cw = L / N * 1.45, len = d + 1.4;
  const sh = [];
  for (const s2 of [-1, 1]) for (let i = 0; i < N; i++) {
    const sg = new RoundedBoxGeometry(len, .07, cw, 2, .03);
    const p = sg.attributes.position, uv = sg.attributes.uv;
    for (let j = 0; j < p.count; j++) uv.setXY(j, (p.getX(j) + len / 2) / 2.2, s2 > 0 ? .5 - p.getZ(j) / cw : p.getZ(j) / cw + .5);
    sg.rotateY(Math.PI / 2); sg.rotateZ(-s2 * ang);
    const t = (i + .5) / N, nx = -s2 * Math.sin(ang), ny = Math.cos(ang), off = .17 + i * .012;
    sg.translate(s2 * (ow + .12) * (1 - t) + nx * off, (rh + .1) * t - .1 + ny * off, 0);
    sh.push(sg);
  }
  const shingles = new THREE.Mesh(mergeGeometries(sh), surfMat('shingle', roof, .78, .05)); shingles.position.y = .5 + H - .05; shingles.castShadow = true; shingles.receiveShadow = true; g.add(shingles);
  const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(.16, d + .9, 4, 10), M(new THREE.Color(roof).multiplyScalar(.7).getStyle())); ridge.rotation.x = Math.PI / 2; ridge.position.y = .5 + H + rh + .2; ridge.castShadow = true; g.add(ridge);
  // chimney
  const chy = .5 + H + rh * .7, chx = w * .25;
  const ch = new THREE.Mesh(boxUV(new RoundedBoxGeometry(.85, 2, .85, 2, .08), 1.2), surfMat('stone', '#d2b8a8', .95, .06)); ch.position.set(chx, chy, -d * .2); ch.castShadow = true; g.add(ch);
  const crown = new THREE.Mesh(new RoundedBoxGeometry(1.05, .18, 1.05, 2, .06), M('#8a8278', { rough: .9 })); crown.position.set(chx, chy + 1.05, -d * .2); crown.castShadow = true; g.add(crown);
  for (const ox of [-.18, .18]) { const pot = new THREE.Mesh(new THREE.CylinderGeometry(.13, .16, .38, 14, 1, true), M('#b86a4a', { rough: .8, side: THREE.DoubleSide })); pot.position.set(chx + ox, chy + 1.33, -d * .2); pot.castShadow = true; g.add(pot);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(.13, .03, 6, 16), M('#a85a3a')); lip.rotation.x = Math.PI / 2; lip.position.set(chx + ox, chy + 1.52, -d * .2); g.add(lip); }
  // door (front = -z when facing north)
  const ds = new THREE.Shape(); ds.moveTo(-.65, 0); ds.lineTo(-.65, 1.6); ds.absarc(0, 1.6, .65, Math.PI, 0, true); ds.lineTo(.65, 0); ds.lineTo(-.65, 0);
  const door = new THREE.Mesh(new THREE.ExtrudeGeometry(ds, { depth: .12, bevelEnabled: true, bevelThickness: .04, bevelSize: .04, bevelSegments: 2 }), M(opts.door || '#7a4a2a'));
  door.position.set(0, .55, -d / 2 - .1); door.rotation.y = Math.PI; g.add(door);
  blob('#ffd25a', .06, .06, .06, .4, 1.6, -d / 2 - .2, g, { metal: .6, rough: .3 });
  // windows
  const winM = M('#ffe7a8', { emissive: '#ffcf6a', ei: .35, rough: .2 });
  const winPos = [[-w / 2 + 1.1, -d / 2 - .02], [w / 2 - 1.1, -d / 2 - .02], [-w / 2 + 1.1, d / 2 + .02], [w / 2 - 1.1, d / 2 + .02]];
  for (const [wx, wz] of winPos) {
    const wg = new THREE.Group(); wg.position.set(wx, .5 + H * .6, wz); if (wz > 0) wg.rotation.y = Math.PI; g.add(wg);
    const pane = new THREE.Mesh(new RoundedBoxGeometry(1.1, 1.1, .1, 2, .04), winM); wg.add(pane);
    const fr = new THREE.Mesh(new THREE.TorusGeometry(.6, .07, 8, 4), M('#f4efe4')); fr.rotation.z = Math.PI / 4; fr.scale.set(1.1, 1.1, 1); fr.position.z = -.05; wg.add(fr);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.06, 1.1, .06), M('#f4efe4')); bar.position.z = -.06; wg.add(bar);
    const bar2 = bar.clone(); bar2.rotation.z = Math.PI / 2; wg.add(bar2);
    const box = new THREE.Mesh(new RoundedBoxGeometry(1.3, .3, .35, 2, .08), M('#7a4a2a')); box.position.set(0, -.72, -.18); wg.add(box);
    for (let i = 0; i < 4; i++) blob(['#ff6a8a', '#ffd25a', '#ffffff', '#c86aff'][i], .12, .12, .12, -.45 + i * .3, -.52, -.2, wg, { lo: true });
  }
  // shutters on the front windows
  const shutterCol = opts.shutter || new THREE.Color(roof).multiplyScalar(.85).getStyle();
  for (const wx of [-w / 2 + 1.1, w / 2 - 1.1]) for (const sx of [-1, 1]) {
    const sh = new THREE.Mesh(new RoundedBoxGeometry(.42, 1.2, .08, 2, .03), M(shutterCol)); sh.position.set(wx + sx * .8, .5 + H * .6, -d / 2 - .08); sh.castShadow = true; g.add(sh);
    for (let k = 0; k < 3; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(.34, .04, .03), M(new THREE.Color(shutterCol).multiplyScalar(.8).getStyle())); sl.position.set(wx + sx * .8, .5 + H * .6 - .35 + k * .35, -d / 2 - .13); g.add(sl); }
  }
  // stone foundation
  const fr2 = rng(Math.round(cx * 7 + cz * 13));
  for (let i = 0; i < Math.round((w + d) * 2.2); i++) {
    const t = i / Math.round((w + d) * 2.2); const per = t * 2 * (w + d); let x, z;
    if (per < w) { x = -w / 2 + per; z = -d / 2 - .22; } else if (per < w + d) { x = w / 2 + .22; z = -d / 2 + (per - w); } else if (per < 2 * w + d) { x = w / 2 - (per - w - d); z = d / 2 + .22; } else { x = -w / 2 - .22; z = d / 2 - (per - 2 * w - d); }
    if (Math.abs(x) < 1 && z < 0) continue;
    blob(['#9a9288', '#8a8278', '#a8a094'][i % 3], .26 + fr2() * .1, .18, .2, x, .4 + fr2() * .06, z, g, { rough: .95, lo: true });
  }
  // porch: step, little roof on posts, lantern
  const step = new THREE.Mesh(new RoundedBoxGeometry(2, .22, .9, 2, .06), M('#9a9288', { rough: .9 })); step.position.set(0, .12, -d / 2 - .6); step.receiveShadow = true; g.add(step);
  const canopy = new THREE.Mesh(new RoundedBoxGeometry(2.4, .14, 1.3, 2, .05), M(roof)); canopy.position.set(0, 3.05, -d / 2 - .55); canopy.rotation.x = -.18; canopy.castShadow = true; g.add(canopy);
  for (const sx of [-1, 1]) { const po = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, 2.5, 10), M('#f4efe4')); po.position.set(sx * 1.05, 1.75, -d / 2 - 1.05); po.castShadow = true; g.add(po); }
  blob('#fff1c0', .1, .14, .1, .95, 2.3, -d / 2 - .12, g, { emissive: '#ffd27a', ei: 1.3 });
  const lc = new THREE.Mesh(new THREE.ConeGeometry(.14, .12, 10), M('#3a3a40', { metal: .6 })); lc.position.set(.95, 2.47, -d / 2 - .12); g.add(lc);
  // flower bed and a barrel
  const bed = new THREE.Mesh(new RoundedBoxGeometry(1.6, .3, .7, 2, .1), M('#5a3f2a', { rough: 1 })); bed.position.set(-w / 2 + 1.1, .55, -d / 2 - .9); g.add(bed);
  for (let i = 0; i < 6; i++) { blob('#3f8f3a', .12, .14, .12, -w / 2 + .6 + i * .2, .78, -d / 2 - .9 + (i % 2 - .5) * .2, g, { lo: true }); blob(['#ff6a8a', '#ffd25a', '#ffffff', '#c86aff', '#ff9a5a', '#7ad0ff'][i], .07, .07, .07, -w / 2 + .6 + i * .2, .93, -d / 2 - .9 + (i % 2 - .5) * .2, g, { lo: true }); }
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.34, .34, .8, 18), M('#8a5a3a')); barrel.position.set(w / 2 + .1, .45, -d / 2 - .7); barrel.castShadow = true; g.add(barrel);
  for (const yy of [.2, .65]) { const hoop = new THREE.Mesh(new THREE.TorusGeometry(.35, .025, 6, 24), M('#4a4a50', { metal: .5 })); hoop.rotation.x = Math.PI / 2; hoop.position.set(w / 2 + .1, yy, -d / 2 - .7); g.add(hoop); }
  colliders.push({ rect: true, x: cx, z: cz, hw: w / 2 + .6, hd: d / 2 + .6 });
  const doorZ = faceNorth ? cz - d / 2 - .8 : cz + d / 2 + .8;
  bakeStatic(g);
  return { g, door: { x: cx, z: doorZ } };
}

function lab(scene, cx, cz, colliders) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz), cz); scene.add(g);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.8, .6, 48), M('#b8b2a8', { rough: .9 })); base.position.y = .3; base.receiveShadow = true; g.add(base);
  const wall = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(6.4, 6.6, 3.6, 64), 2.2), surfMat('plaster', '#f6f3ec', .85, .025)); wall.position.y = 2.4; wall.castShadow = wall.receiveShadow = true; g.add(wall);
  const lskirt = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(6.72, 6.82, .95, 64), 1.6), surfMat('stone', '#c8c0b2', .95, .06)); lskirt.position.y = 1.05; lskirt.castShadow = lskirt.receiveShadow = true; g.add(lskirt);
  // rounded pilasters and glowing porthole windows around the wall (west side left open for the door)
  const pil = [], frames = [], glass = [];
  for (let i = 0; i < 16; i++) { const a = (i + .5) / 16 * Math.PI * 2; if (Math.abs(Math.cos(a) + 1) < .12) continue;
    const pc = new THREE.CapsuleGeometry(.2, 2.6, 4, 10); pc.translate(Math.cos(a) * 6.62, 2.45, Math.sin(a) * 6.62); pil.push(pc.toNonIndexed());
    const pcap = new THREE.SphereGeometry(.3, 12, 8); pcap.scale(1, .5, 1); pcap.translate(Math.cos(a) * 6.62, 3.95, Math.sin(a) * 6.62); pil.push(pcap.toNonIndexed()); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; if (Math.abs(Math.cos(a) + 1) < .3) continue;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2);
    const fr = new THREE.TorusGeometry(.5, .1, 8, 28); fr.applyQuaternion(q); fr.translate(Math.cos(a) * 6.62, 2.6, Math.sin(a) * 6.62); frames.push(fr.toNonIndexed());
    for (const k of [0, 1]) { const bar = new THREE.CapsuleGeometry(.035, .9, 2, 6); if (k) bar.rotateZ(Math.PI / 2); bar.applyQuaternion(q); bar.translate(Math.cos(a) * 6.66, 2.6, Math.sin(a) * 6.66); frames.push(bar.toNonIndexed()); }
    const gl = new THREE.CircleGeometry(.5, 24); gl.applyQuaternion(q); gl.translate(Math.cos(a) * 6.6, 2.6, Math.sin(a) * 6.6); glass.push(gl.toNonIndexed()); }
  const pilM = new THREE.Mesh(mergeGeometries(pil.map(x => { x.deleteAttribute('uv'); return x; })), M('#e6dfd0', { rough: .7 })); pilM.castShadow = true; g.add(pilM);
  g.add(new THREE.Mesh(mergeGeometries(frames.map(x => { x.deleteAttribute('uv'); return x; })), M('#2f8f6b', { rough: .5, metal: .2 })));
  g.add(new THREE.Mesh(mergeGeometries(glass.map(x => { x.deleteAttribute('uv'); return x; })), M('#bfeaff', { emissive: '#ffd98a', ei: .45, rough: .1, metal: .1 })));
  const band = new THREE.Mesh(new THREE.TorusGeometry(6.55, .18, 10, 64), M('#2f8f6b')); band.rotation.x = Math.PI / 2; band.position.y = 3.6; g.add(band);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6.2, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), M('#a8e8f0', { opacity: .55, rough: .05, metal: .2 })); dome.position.y = 4.2; g.add(dome);
  for (let i = 0; i < 8; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(6.22, .06, 6, 64, Math.PI), M('#e8e4da', { metal: .4 })); r.rotation.y = i / 8 * Math.PI; r.position.y = 4.2; g.add(r); }
  // a little indoor tree under the glass dome
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.22, .4, 3, 12), M('#6b4a32', { rough: .9 })); trunk.position.y = 5.5; g.add(trunk);
  for (const [bx, by, bz, r2, c] of [[0, 7.4, 0, 1.6, '#4fae4f'], [1.2, 6.9, .5, 1.1, '#5fbf55'], [-1.1, 7, -.4, 1.15, '#3f9a46'], [.3, 6.8, -1.2, 1, '#62b85a'], [-.4, 6.7, 1.2, 1, '#48a84a'], [0, 8.4, .2, 1, '#6cc860']]) { const f = blob(c, r2, r2 * .85, r2, bx, by, bz, g); f.castShadow = false; }
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; blob(['#ff8aa8', '#ffd25a', '#ffffff'][i % 3], .14, .14, .14, Math.cos(a) * 1.5, 7.2 + (i % 2) * .5, Math.sin(a) * 1.5, g, { lo: true }); }
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, 3, 8), M('#cfcfcf', { metal: .7, rough: .3 })); ant.position.set(2.5, 9.5, 0); g.add(ant);
  blob('#ff5a5a', .18, .18, .18, 2.5, 11, 0, g, { emissive: '#ff3a3a', ei: 1.5 });
  // door on west side
  const dg = new THREE.Group(); dg.position.set(-6.45, .6, 0); dg.rotation.y = -Math.PI / 2; g.add(dg);
  const ds = new THREE.Shape(); ds.moveTo(-.8, 0); ds.lineTo(-.8, 1.8); ds.absarc(0, 1.8, .8, Math.PI, 0, true); ds.lineTo(.8, 0);
  dg.add(new THREE.Mesh(new THREE.ExtrudeGeometry(ds, { depth: .15, bevelEnabled: false }), M('#5aa8c8', { rough: .3 })));
  // arched stone door frame, glass panes and steps
  const af = new THREE.Shape(); af.moveTo(-1.15, 0); af.lineTo(-1.15, 1.8); af.absarc(0, 1.8, 1.15, Math.PI, 0, true); af.lineTo(1.15, 0); af.lineTo(.8, 0); af.lineTo(.8, 1.8); af.absarc(0, 1.8, .8, 0, Math.PI, false); af.lineTo(-.8, 0); af.lineTo(-1.15, 0);
  const afm = new THREE.Mesh(new THREE.ExtrudeGeometry(af, { depth: .3, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelSegments: 2, curveSegments: 16 }), M('#d8d0c0', { rough: .9 })); afm.position.z = -.08; afm.castShadow = true; dg.add(afm);
  const dw = new THREE.Mesh(new THREE.CircleGeometry(.55, 24), M('#d8f4ff', { emissive: '#ffd98a', ei: .35, rough: .1 })); dw.position.set(0, 1.9, .17); dg.add(dw);
  const dbar = new THREE.Mesh(new THREE.CapsuleGeometry(.03, 1, 2, 6), M('#2f8f6b')); dbar.position.set(0, 1.9, .19); dg.add(dbar);
  blob('#ffd25a', .07, .07, .07, .55, 1.1, .2, dg, { metal: .6, rough: .3 });
  for (let i = 0; i < 2; i++) { const st = new THREE.Mesh(new RoundedBoxGeometry(2.6 - i * .4, .2, .8, 2, .07), M('#b0a89a', { rough: .9 })); st.position.set(0, -.5 + i * .2 + .1, 1.45 - i * .4); st.receiveShadow = true; dg.add(st); }
  for (const sx of [-1.6, 1.6]) { const pot = new THREE.Mesh(new THREE.CylinderGeometry(.32, .24, .55, 18), M('#b86a4a', { rough: .8 })); pot.position.set(sx, .28, .6); pot.castShadow = true; dg.add(pot); blob('#3f8f3a', .42, .5, .42, sx, .78, .6, dg); blob('#ff8aa8', .1, .1, .1, sx + .2, 1.03, .8, dg, { lo: true }); }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .8), new THREE.MeshStandardMaterial({ map: signTexture(['ROOK FIELD LAB']), roughness: .8 }));
  sign.position.set(-6.75, 3.1, 0); sign.rotation.y = -Math.PI / 2; g.add(sign);
  colliders.push({ x: cx, z: cz, r: 7.2 });
  bakeStatic(g);
}

function spring(scene, x, z, quiet) {
  const g = new THREE.Group(); g.position.set(x, height(x, z), z); scene.add(g);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.9, .45, 14, 40), M('#a8a29a', { rough: .9 })); rim.rotation.x = Math.PI / 2; rim.position.y = .35; rim.castShadow = rim.receiveShadow = true; g.add(rim);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const st = blob('#968f86', .5, .4, .4, Math.cos(a) * 2, .45, Math.sin(a) * 2, g, { rough: .95 }); st.rotation.y = -a; }
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.75, 40), new THREE.MeshStandardMaterial({ color: quiet ? '#6c7a80' : '#5fe0d0', emissive: quiet ? '#000' : '#2ad0c0', emissiveIntensity: quiet ? 0 : .7, roughness: .1, transparent: true, opacity: .9 }));
  water.rotation.x = -Math.PI / 2; water.position.y = .55; g.add(water);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.2, .16, 10, 32, Math.PI), M('#c9b48d', { rough: .6 })); arch.position.set(0, .4, -1.6); g.add(arch);
  const gem = blob(quiet ? '#556' : '#bfffee', .22, .3, .22, 0, 2.7, -1.6, g, { emissive: quiet ? '#000' : '#5fffe0', ei: quiet ? 0 : 1.5 });
  const bubbles = [];
  for (let i = 0; i < 8; i++) bubbles.push(blob('#dffff9', .06, .06, .06, 0, .6, 0, g, { opacity: .7, emissive: '#bffff5', ei: .6, noShadow: true }));
  return { g, water, gem, bubbles, x, z, quiet, light: null };
}


// Warden Maren's dock on Glassmere: rounded planks, posts down into the water, rope rails, lanterns
function dock(scene, x0, z0, ang, len, colliders) {
  const g = new THREE.Group(); g.position.set(x0, Math.max(height(x0, z0), -.2) + .35, z0); g.rotation.y = ang; scene.add(g);
  const r = rng(808), planks = [[], []];
  for (let i = 0; i * .42 < len; i++) { const pl = new RoundedBoxGeometry(2.3 + (r() - .5) * .1, .1, .38, 2, .04); pl.translate((r() - .5) * .06, (r() - .5) * .02, i * .42); planks[i % 2].push(pl); }
  planks.forEach((arr, k) => { const m = new THREE.Mesh(mergeGeometries(arr), M(k ? '#9a7048' : '#8a6240', { rough: .85 })); m.castShadow = m.receiveShadow = true; g.add(m); });
  const posts = [], ropes = [];
  for (let i = 0; i * 2 <= len; i++) for (const sx of [-1.05, 1.05]) { const pg = new THREE.CylinderGeometry(.11, .13, 2.4, 12); pg.translate(sx, -.6, i * 2); posts.push(pg.toNonIndexed());
    const cap2 = new THREE.SphereGeometry(.13, 12, 8); cap2.scale(1, .5, 1); cap2.translate(sx, .6, i * 2); posts.push(cap2.toNonIndexed()); }
  const pm = new THREE.Mesh(mergeGeometries(posts.map(q => { q.deleteAttribute('uv'); return q; })), M('#5e4130', { rough: .9 })); pm.castShadow = true; g.add(pm);
  for (const sx of [-1.05, 1.05]) { const pts = []; for (let i = 0; i <= Math.floor(len / 2) * 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(sx, .52 - Math.sin((t % 1) * Math.PI) * .14, t * 2)); }
    const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, .025, 6), M('#d8c08a', { rough: 1 })); g.add(rope); }
  for (const sx of [-1.05, 1.05]) { const lz = Math.floor(len / 2) * 2; const pole = new THREE.Mesh(new THREE.CylinderGeometry(.05, .06, 1.3, 10), M('#3a3a40', { metal: .5 })); pole.position.set(sx, 1.2, lz); g.add(pole);
    blob('#fff1c0', .12, .16, .12, sx, 1.95, lz, g, { emissive: '#ffd27a', ei: 1.3 }); const lc = new THREE.Mesh(new THREE.ConeGeometry(.17, .14, 12), M('#3a3a40', { metal: .6 })); lc.position.set(sx, 2.15, lz); g.add(lc); }
  // a rippled blue banner for the Ripple Crest
  const fl = new THREE.PlaneGeometry(.9, 1.3, 8, 8); const fp = fl.attributes.position; for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fp.getX(i) * 4) * .06);
  fl.computeVertexNormals(); const flag = new THREE.Mesh(fl, M('#3a8ad0', { side: THREE.DoubleSide, rough: .7 })); flag.position.set(-1.05, 1.1, 1.2); flag.rotation.y = Math.PI / 2; g.add(flag);
  for (let k = 0; k < 3; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(.12 + k * .1, .02, 6, 24), M('#e8f4ff', { emissive: '#bfe4ff', ei: .4 })); ring.position.set(-1.04, 1.15, 1.2); ring.rotation.y = Math.PI / 2; g.add(ring); }
  return g;
}
function stoneCircle(scene, cx, cz, colliders) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz), cz); scene.add(g);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.6, .5, 56), M('#b8ab94', { rough: .9 })); plat.position.y = .2; plat.receiveShadow = true; g.add(plat);
  const ringMat = new THREE.MeshStandardMaterial({ color: '#d9c9a8', emissive: '#ffcf6a', emissiveIntensity: .3 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, .12, 8, 64), ringMat); ring.rotation.x = Math.PI / 2; ring.position.y = .47; g.add(ring);
  const runeMat = new THREE.MeshStandardMaterial({ color: '#fff0c0', emissive: '#ffb84a', emissiveIntensity: 1.2 });
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < .3) continue; const r = new THREE.Mesh(new THREE.TorusGeometry(.22, .04, 6, 3 + (i % 4)), runeMat); r.position.set(Math.cos(a) * 11.35, 2.4, Math.sin(a) * 11.35); r.lookAt(0, 2.4, 0); g.add(r); }
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < .3) continue; // south entrance gap
    const sg = new THREE.CapsuleGeometry(.8, 3 + (i % 3) * .7, 6, 12); lumpy(sg, .12, i * 13, 1, 1, .7);
    const st = new THREE.Mesh(sg, M('#8c877e', { rough: .95 })); st.position.set(Math.cos(a) * 12.2, 2.2, Math.sin(a) * 12.2); st.rotation.y = -a; st.rotation.z = (i % 2 - .5) * .1; st.castShadow = st.receiveShadow = true; g.add(st);
    colliders.push({ x: cx + Math.cos(a) * 12.2, z: cz + Math.sin(a) * 12.2, r: 1.2 });
    blob('#6fae4c', .5, .18, .5, Math.cos(a) * 12.2, 4.3 + (i % 3) * .7, Math.sin(a) * 12.2, g, { rough: 1 });
  }
  const crest = blob('#ffd25a', .5, .5, .18, 0, 3.6, -9, g, { emissive: '#ffb21a', ei: .8, metal: .4, rough: .3 });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.35, .45, 3, 16), M('#9a958c')); pillar.position.set(0, 1.6, -9); pillar.castShadow = true; g.add(pillar);
  colliders.push({ x: cx, z: cz - 9, r: .7 });
  return { g, crest, ringMat, runeMat };
}

function stall(scene, x, z, colliders) {
  const g = new THREE.Group(); g.position.set(x, height(x, z), z); g.rotation.y = Math.PI; scene.add(g);
  const counter = new THREE.Mesh(new RoundedBoxGeometry(3.5, 1.05, 1.1, 3, .12), M('#6e4a30', { rough: .9 })); counter.position.y = .53; counter.castShadow = true; g.add(counter);
  const ctop = new THREE.Mesh(new RoundedBoxGeometry(3.9, .14, 1.35, 3, .06), M('#b88a5a', { rough: .75 })); ctop.position.y = 1.1; ctop.castShadow = true; ctop.receiveShadow = true; g.add(ctop);
  // planked front and back: rounded slats in slightly different woods
  const slats = [[], []], sr = rng(4411);
  for (const sz of [-1, 1]) for (let i = 0; i < 9; i++) { const sl = new RoundedBoxGeometry(.37, .98, .07, 2, .03); sl.translate(-1.68 + i * .42, .52, sz * .58); slats[(i + (sz > 0 ? 1 : 0)) % 2].push(sl); }
  for (const [k, col] of [[0, '#94643e'], [1, '#a5744a']]) { const sm = new THREE.Mesh(mergeGeometries(slats[k]), M(col, { rough: .85 })); sm.castShadow = true; g.add(sm); }
  for (const yy of [.25, .85]) for (const sz of [-1, 1]) { const rail = new THREE.Mesh(new THREE.CapsuleGeometry(.045, 3.4, 3, 8), M('#5e4130')); rail.rotation.z = Math.PI / 2; rail.position.set(0, yy, sz * .63); g.add(rail); }
  for (const sx of [-1.7, 1.7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 3, 10), M('#6b4a32')); p.position.set(sx, 1.5, .5); g.add(p); }
  const aw = new THREE.PlaneGeometry(4.2, 1.8, 20, 6); const ap = aw.attributes.position; const cols = [];
  for (let i = 0; i < ap.count; i++) { const u = ap.getX(i); ap.setZ(i, Math.sin((ap.getY(i) + .9) * 1.6) * .3); const stripe = Math.floor((u + 2.1) / .42) % 2; const c = new THREE.Color(stripe ? '#ffffff' : '#d9653a'); cols.push(c.r, c.g, c.b); }
  aw.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); aw.computeVertexNormals();
  const awn = new THREE.Mesh(aw, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 })); awn.rotation.x = -1.1; awn.position.set(0, 2.8, .1); awn.castShadow = true; g.add(awn);
  // scalloped valance along the low edge of the awning
  awn.updateMatrix(); const e0 = new THREE.Vector3(0, -.9, 0).applyMatrix4(awn.matrix), e1 = new THREE.Vector3(0, .9, Math.sin(2.88) * .3).applyMatrix4(awn.matrix); const lowE = e0.y < e1.y ? e0 : e1;
  for (let i = 0; i < 10; i++) { const sc = new THREE.Mesh(new THREE.CircleGeometry(.21, 14, Math.PI, Math.PI), M(i % 2 ? '#ffffff' : '#d9653a', { side: THREE.DoubleSide, rough: .8 })); sc.position.set(-1.89 + i * .42, lowE.y + .01, lowE.z); g.add(sc); }
  const hook = new THREE.Mesh(new THREE.TorusGeometry(.12, .02, 6, 14, Math.PI), M('#3a3a40', { metal: .6 })); hook.position.set(1.7, 2.45, .5); g.add(hook);
  blob('#fff1c0', .12, .16, .12, 1.7, 2.15, .5, g, { emissive: '#ffd27a', ei: 1.3 });
  const lcap = new THREE.Mesh(new THREE.ConeGeometry(.17, .14, 12), M('#3a3a40', { metal: .6 })); lcap.position.set(1.7, 2.37, .5); g.add(lcap);
  for (let i = 0; i < 3; i++) { const p = buildPod(); p.position.set(-1 + i, 1.28, 0); g.add(p); }
  // woven baskets of fruit and a little barrel beside the counter
  const fruitCols = [['#e0453a', '#ff6a4a'], ['#ffb43a', '#ffd25a'], ['#8a5ad0', '#6a3ab0']];
  for (let b = 0; b < 3; b++) { const bx = 2.45 + (b % 2) * .55, bz = -.7 + b * .55, bs = .95 - b * .1;
    const bk = new THREE.Mesh(new THREE.CylinderGeometry(.36 * bs, .28 * bs, .45 * bs, 20, 1, true), M('#c89a5a', { rough: 1, side: THREE.DoubleSide })); bk.position.set(bx, .23 * bs, bz); bk.castShadow = true; g.add(bk);
    for (let k = 0; k < 4; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry((.28 + k * .027) * bs, .025 * bs, 5, 22), M(k % 2 ? '#a87a42' : '#d8aa6a', { rough: 1 })); ring.rotation.x = Math.PI / 2; ring.position.set(bx, (.04 + k * .13) * bs, bz); g.add(ring); }
    for (let f = 0; f < 6; f++) { const a = f / 6 * Math.PI * 2; blob(fruitCols[b][f % 2], .11, .11, .11, bx + Math.cos(a) * .16 * bs, .45 * bs + (f % 3) * .03, bz + Math.sin(a) * .16 * bs, g, { lo: true }); }
    blob(fruitCols[b][0], .12, .12, .12, bx, .55 * bs, bz, g, { lo: true }); }
  const sbar = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .7, 18), M('#8a5a3a')); sbar.position.set(-2.5, .35, -.4); sbar.castShadow = true; g.add(sbar);
  for (const yy of [.15, .55]) { const hoop = new THREE.Mesh(new THREE.TorusGeometry(.31, .022, 6, 22), M('#4a4a50', { metal: .5 })); hoop.rotation.x = Math.PI / 2; hoop.position.set(-2.5, yy, -.4); g.add(hoop); }
  colliders.push({ rect: true, x, z, hw: 2.2, hd: 1 });
  bakeStatic(g);
}

function fenceLine(pts, items, posts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const len = Math.hypot(bx - ax, bz - az); const n = Math.ceil(len / 2.4);
    for (let k = 0; k <= n; k++) { const t = k / n; const x = ax + (bx - ax) * t, z = az + (bz - az) * t; const hsh = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; const r1 = hsh - Math.floor(hsh), r2 = (r1 * 7.31) % 1; posts.push({ x, z, y: height(x, z) - .05, s: .92 + r1 * .16, sy: .94 + r2 * .14, ry: r1 * 6.28, rx: (r1 - .5) * .07, rz: (r2 - .5) * .07 }); }
    for (let k = 0; k < n; k++) {
      const t = (k + .5) / n; const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      items.push({ x, z, y: height(x, z) + .55, s: 1, sy: 1, ry: Math.atan2(bx - ax, bz - az), len: len / n });
    }
  }
}

const SPH_CLOUD = new THREE.SphereGeometry(1, 20, 12);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// ---------- main build ----------------------------------------------------------------
export function buildWorld(scene, quality = 1) {
  SMALL = []; CHUNKS = [];
  const W = { colliders: [], npcs: [], signs: [], springs: [], interact: [], update: null };
  const colliders = W.colliders;

  // sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#2f7fd8') }, mid: { value: new THREE.Color('#a8d8ff') }, bot: { value: new THREE.Color('#ffe2b8') }, sun: { value: new THREE.Vector3(.5, .6, .3).normalize() } },
    vertexShader: 'varying vec3 vd; void main(){ vd = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top, mid, bot, sun; varying vec3 vd;
      void main(){ float h = vd.y; vec3 c = h > 0.1 ? mix(mid, top, smoothstep(.1,.7,h)) : mix(bot, mid, smoothstep(-.1,.1,h));
      float s = max(dot(vd, sun), 0.); c += vec3(1.,.9,.7) * (pow(s, 900.) * 3. + pow(s, 12.) * .25);
      gl_FragColor = vec4(c, 1.); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat); sky.renderOrder = -3; scene.add(sky); W.sky = sky;
  scene.fog = new THREE.Fog('#cfe6f5', 80, 300);

  // distant mountain rings that always sit on the horizon
  W.horizon = new THREE.Group(); scene.add(W.horizon);
  const ring = (radius, hBase, hVar, cLow, cHigh, seed, snowAt) => {
    const segs = 220, pos = [], col = [], idx = [];
    const lo = new THREE.Color(cLow), hi = new THREE.Color(cHigh), snow = new THREE.Color('#f4f7fb');
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2;
      const h = hBase + Math.max(0, fbm(Math.cos(a) * 3 + seed, Math.sin(a) * 3 + seed, 5) * hVar + hVar * .35);
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      for (const [y, t] of [[-30, 0], [h * .55, .5], [h * .85, .8], [h, 1]]) {
        pos.push(x, y, z); const c = lo.clone().lerp(hi, t); if (h > snowAt && t > .7) c.lerp(snow, (t - .7) / .3 * .85); col.push(c.r, c.g, c.b);
      }
      if (i < segs) { const b = i * 4; for (let k = 0; k < 3; k++) idx.push(b + k, b + 4 + k, b + k + 1, b + k + 1, b + 4 + k, b + 5 + k); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: false }));
    m.renderOrder = -2; W.horizon.add(m);
  };
  ring(380, 30, 70, '#9fb6c8', '#c9d6e2', 3, 70);
  ring(330, 18, 46, '#6f8f8a', '#9eb3ae', 11, 52);
  // sun glow
  const sg = document.createElement('canvas'); sg.width = sg.height = 256; const sgc = sg.getContext('2d');
  if (sgc && sgc.createRadialGradient) { const gr = sgc.createRadialGradient(128, 128, 2, 128, 128, 128); gr.addColorStop(0, 'rgba(255,250,230,1)'); gr.addColorStop(.12, 'rgba(255,236,180,.9)'); gr.addColorStop(.35, 'rgba(255,210,140,.25)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); sgc.fillStyle = gr; sgc.fillRect(0, 0, 256, 256); }
  W.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(sg), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
  W.sunSprite.scale.setScalar(120); W.sunSprite.renderOrder = -1; scene.add(W.sunSprite);

  // clouds
  W.clouds = [];
  const cr = rng(77);
  const cloudTop = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: .5, fog: false });
  const cloudBot = new THREE.MeshLambertMaterial({ color: '#dfe6f0', emissive: '#c8d2e0', emissiveIntensity: .45, fog: false });
  W.cloudMats = [cloudTop, cloudBot];
  for (let i = 0; i < 16; i++) {
    const c = new THREE.Group(); const n = 5 + Math.floor(cr() * 4);
    for (let k = 0; k < n; k++) {
      const sx = 6 + cr() * 7, sy = 3.5 + cr() * 3, x = (k - n / 2) * 6 + cr() * 3, y = cr() * 2.5, z = (cr() - .5) * 8;
      const a = new THREE.Mesh(SPH_CLOUD, cloudTop); a.scale.set(sx, sy, sx * .8); a.position.set(x, y + 1.5, z); c.add(a);
      const b = new THREE.Mesh(SPH_CLOUD, cloudBot); b.scale.set(sx * 1.05, sy * .45, sx * .85); b.position.set(x, y - .4, z); c.add(b);
    }
    c.position.set((cr() - .5) * 600, 85 + cr() * 35, (cr() - .5) * 600); scene.add(c); bakeStatic(c); W.clouds.push(c);
  }

  // terrain
  const SX = BOUNDS.x1 - BOUNDS.x0 + 120, SZ = BOUNDS.z1 - BOUNDS.z0 + 120;
  const seg = quality > 0 ? 1.8 : 2.6;
  const tg = new THREE.PlaneGeometry(SX, SZ, Math.round(SX / seg), Math.round(SZ / seg)); tg.rotateX(-Math.PI / 2);
  tg.translate((BOUNDS.x0 + BOUNDS.x1) / 2, 0, (BOUNDS.z0 + BOUNDS.z1) / 2);
  const tp = tg.attributes.position; const tcol = new Float32Array(tp.count * 3); const tpath = new Float32Array(tp.count), twet = new Float32Array(tp.count);
  const C = { g1: new THREE.Color('#5fae46'), g2: new THREE.Color('#7cc456'), g3: new THREE.Color('#4a9a3e'), dirt: new THREE.Color('#c9a874'), dirt2: new THREE.Color('#b08e5e'), sand: new THREE.Color('#e6d4a0'), rock: new THREE.Color('#8f8a80'), snow: new THREE.Color('#f4f8fc'), dark: new THREE.Color('#3f7f45'), town: new THREE.Color('#a9c97a'), mud: new THREE.Color('#6b8a5a') };
  const tmp = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i); const h = height(x, z); tp.setY(i, h);
    const n = fbm(x / 9, z / 9, 3), n2 = fbm(x / 40 + 3, z / 40, 2);
    tmp.copy(C.g1).lerp(C.g2, Math.max(0, n * 1.4 + .3)).lerp(C.g3, Math.max(0, n2));
    const dd = Math.hypot(x + 95, z); if (dd < 55) tmp.lerp(C.dark, sstep(55, 30, dd) * .7);
    const pd = pathDist(x, z); const pk = sstep(3.2 + n * 1.2, 1.6, pd); // the dirt itself is drawn in the shader, with a ragged grassy edge
    for (const t of Object.values(TOWNS)) { const d = Math.hypot(x - t.x, z - t.z); if (d < t.r) tmp.lerp(C.town, sstep(t.r, t.r - 8, d) * .25); }
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z); if (ld < LAKE.r + 6) tmp.lerp(C.sand, sstep(LAKE.r + 6, LAKE.r + 1, ld)); if (ld < LAKE.r - 2) tmp.lerp(C.mud, .6);
    let cover = 0;
    if (h > 12) { tmp.lerp(C.rock, sstep(12, 22, h) * .8); cover = sstep(12, 22, h) * .8; }
    const rd = Math.hypot(x - 100, z + 150); if (h > 10 && rd < 70) { const k2 = sstep(10, 15, h + n * 2); tmp.lerp(C.snow, k2); cover = Math.max(cover, k2); }
    if (h > 30) { const k3 = sstep(30, 38, h + n * 3); tmp.lerp(C.snow, k3); cover = Math.max(cover, k3); }
    tpath[i] = pk * (1 - cover); twet[i] = ld < LAKE.r + 3 ? sstep(LAKE.r + 2.6, LAKE.r - .5, ld) : 0;
    tcol[i * 3] = tmp.r; tcol[i * 3 + 1] = tmp.g; tcol[i * 3 + 2] = tmp.b;
  }
  // ambient occlusion baked into the ground: hollows, ditches and the foot of slopes get a little darker
  { const GW = tg.parameters.widthSegments + 1, GH = tg.parameters.heightSegments + 1, K = 2;
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) { const i = gy * GW + gx; let sum = 0, cnt = 0;
      for (let oy = -K; oy <= K; oy += K) for (let ox = -K; ox <= K; ox += K) { if (!ox && !oy) continue; const xx = gx + ox, yy = gy + oy; if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue; sum += tp.getY(yy * GW + xx); cnt++; }
      const cav = cnt ? sum / cnt - tp.getY(i) : 0; const ao = 1 - Math.max(0, Math.min(.32, cav * .22));
      tcol[i * 3] *= ao; tcol[i * 3 + 1] *= ao; tcol[i * 3 + 2] *= ao; } }
  tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3)); tg.computeVertexNormals();
  tg.setAttribute('aPath', new THREE.BufferAttribute(tpath, 1)); tg.setAttribute('aWet', new THREE.BufferAttribute(twet, 1));
  const lin = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  const terrMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 });
  terrMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windU.uTime; sh.uniforms.uSun = skyMat.uniforms.sun;
    sh.vertexShader = 'attribute float aPath; attribute float aWet; varying float vPath; varying float vWet; varying vec3 vTw; varying vec3 vTn;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vTw = (modelMatrix * vec4(transformed, 1.0)).xyz; vTn = normal; vPath = aPath; vWet = aWet;');
    sh.fragmentShader = (terrMat.userData.antiTile ? '#define TERR_ANTITILE\n' : '') + `uniform float uTime; uniform vec3 uSun; varying vec3 vTw; varying vec3 vTn; varying float vPath; varying float vWet;
      // water caustics: two drifting layers of cell edges, where light focused by the ripples lands on the lakebed
      vec2 ch2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      float caus(vec2 p, float t) { vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); vec2 h = ch2(i + o); vec2 r = o + 0.5 + 0.42 * sin(t + 6.2831 * h) - f; float d = dot(r, r);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        return 1.0 - smoothstep(0.0, 0.16, sqrt(d2) - sqrt(d1)); }
      float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float tn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }
      ` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float n1 = tn(vTw.xz * 1.7), n2 = tn(vTw.xz * 6.0), n3 = tn(vTw.xz * .35);
      diffuseColor.rgb *= 0.86 + n1 * .16 + n2 * .08 + (n3 - .5) * .1;
      float slope = 1.0 - clamp(vTn.y, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.47, .42, .36) * (0.9 + n2 * .2), smoothstep(.35, .6, slope));
      // meadow: faint blade streaks and tiny clover flowers
      float gk = (1.0 - vPath) * (1.0 - vWet) * (1.0 - smoothstep(.25, .4, slope));
      diffuseColor.rgb *= 1.0 + (tn(vec2(vTw.x * 22.0, vTw.z * 3.0)) - .5) * .09 * gk;
      float fl = smoothstep(.955, .985, tn(vTw.xz * 13.0 + 7.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.95, .9, .72), fl * gk * .55);
      // paths: a ragged edge where grass grows into the dirt, packed darker border, worn middle, grit and pebbles
      float rag = tn(vTw.xz * 2.6) * .6 + tn(vTw.xz * 9.0) * .4;
      float dm = smoothstep(.36, .62, vPath + (rag - .5) * .55);
      vec3 dirt = mix(${lin(C.dirt)}, ${lin(C.dirt2)}, clamp(tn(vTw.xz * .45) * 1.3 - .2, 0.0, 1.0));
      dirt *= .84 + tn(vTw.xz * 16.0) * .26;
      dirt *= 1.0 + smoothstep(.8, 1.0, vPath) * (tn(vTw.xz * .9) - .35) * .16;
      float pebN = tn(vTw.xz * 10.0 + 3.0); float peb = smoothstep(.8, .88, pebN);
      dirt = mix(dirt, vec3(.55, .51, .45) * (.8 + tn(vTw.xz * 40.0) * .4), peb * .85);
      dirt *= 1.0 - max(0.0, smoothstep(.74, .8, pebN) - peb) * .25;
      float border = dm * (1.0 - smoothstep(.55, .95, vPath + (rag - .5) * .3));
      dirt *= 1.0 - border * .16;
      diffuseColor.rgb = mix(diffuseColor.rgb, dirt, dm);
      diffuseColor.rgb *= 1.0 - (smoothstep(.2, .45, vPath + (rag - .5) * .55) - dm) * .12;
      // wet sand and mud right at the lake's edge
      diffuseColor.rgb *= 1.0 - vWet * (.32 + tn(vTw.xz * 5.0) * .1);
      { float dW = ${(-.35).toFixed(2)} - vTw.y;
        if (dW > 0.0) { float sunUp = smoothstep(-.02, .25, uSun.y);
          float c = caus(vTw.xz * 1.15 + vec2(uTime * .05, uTime * .03), uTime * .9);
          #ifdef TERR_ANTITILE
          c = min(c, caus(vTw.xz * .8 - vec2(uTime * .04, -uTime * .06) + 13.0, uTime * .7) + .35) * 1.1;
          #endif
          float k = smoothstep(0.0, .25, dW) * exp(-dW * .32) * sunUp;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.78, .92, .95), smoothstep(0.0, 2.5, dW) * .5);
          diffuseColor.rgb *= 1.0 + c * 1.1 * k; } }`)
        .replace('#include <normal_fragment_maps>', `#ifdef USE_NORMALMAP_TANGENTSPACE
      { vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
        // a second, rotated and larger sample blended in by noise, so the ground grain never shows a repeat (on
        // phones too: one more look-up is cheap, and the repeat showed plainly on open snow slopes)
        vec3 mapN2 = texture2D(normalMap, mat2(.8, -.6, .6, .8) * vNormalMapUv * .41 + vec2(.37, .11)).xyz * 2.0 - 1.0;
        mapN = normalize(mix(mapN, mapN2, smoothstep(.3, .7, tn(vTw.xz * .08))));
        // the map is laid flat from above, so on a steep slope it smears downhill: ease it off as the ground tilts
        float steepN = smoothstep(.12, .45, 1.0 - normalize(vTn).y);
        mapN.xy *= normalScale * mix(.55, 1.6, vPath) * (1.0 - vWet * .5) * (1.0 - steepN * .6);
        normal = normalize(tbn * mapN); }
      #endif`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .38, vWet);`);
  };
  terrMat.customProgramCacheKey = () => 'terrain4' + (terrMat.userData.antiTile ? 'a' : '');
  const terrain = new THREE.Mesh(tg, terrMat); terrain.receiveShadow = true; scene.add(terrain); W.terrain = terrain;

  // lake water
  const waterU = { uTime: windU.uTime };
  W.waterRip = [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, -99));
  const wm = new THREE.MeshStandardMaterial({ color: '#3fa6d8', roughness: .06, metalness: .1, transparent: true, opacity: .9 });
  const LX = LAKE.x.toFixed(1), LZ = LAKE.z.toFixed(1), LR = LAKE.r.toFixed(1);
  wm.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterU.uTime; sh.uniforms.uRip = { value: W.waterRip };
    sh.uniforms.uSkyTop = skyMat.uniforms.top; sh.uniforms.uSkyMid = skyMat.uniforms.mid; sh.uniforms.uSun = skyMat.uniforms.sun;
    const mir = wm.userData.mirror; if (mir) Object.assign(sh.uniforms, mir);
    sh.vertexShader = (mir ? 'uniform mat4 uTexMat;\nvarying vec4 vRefl;\n' : '') + 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed,1.)).xyz;' + (mir ? '\n vRefl = uTexMat * vec4(transformed, 1.0);' : ''));
    sh.fragmentShader = (mir ? '#define LAKE_MIRROR\nuniform sampler2D tRefl;\nuniform float uReflOn;\nvarying vec4 vRefl;\n' : '') + `uniform float uTime; uniform vec3 uRip[4]; uniform vec3 uSkyTop; uniform vec3 uSkyMid; uniform vec3 uSun; varying vec3 vWp;
      float wh2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh2(i), wh2(i + vec2(1, 0)), f.x), mix(wh2(i + vec2(0, 1)), wh2(i + vec2(1, 1)), f.x), f.y); }
      float wsurf(vec2 q) { return wn(q * .55 + vec2(uTime * .13, uTime * .07)) + .5 * wn(q * 1.4 - vec2(uTime * .2, -uTime * .12)) + .25 * wn(q * 3.3 + vec2(-uTime * .34, uTime * .25)); }
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      float dl0 = length(vWp.xz - vec2(${LX}, ${LZ}));
      diffuseColor.rgb = mix(vec3(.05, .26, .48), vec3(.25, .72, .78), smoothstep(${LR} - 14.0, ${LR} + 1.0, dl0));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 q = vWp.xz; float wq0 = wsurf(q);
      vec2 grad = vec2(wsurf(q + vec2(.3, 0.)) - wq0, wsurf(q + vec2(0., .3)) - wq0) / .3;
      // rings from fish jumping
      for (int i = 0; i < 4; i++) { vec2 d = q - uRip[i].xy; float r = length(d); float age = uTime - uRip[i].z;
        if (age > 0.0 && age < 4.5) { float fr = age * 1.7; float k = sin((r - fr) * 8.0) * exp(-abs(r - fr) * 1.5) * exp(-age * .8) * (1.0 - exp(-r * 3.0)); grad += d / max(r, .001) * k * 1.4; } }
      vec3 nW = normalize(vec3(-grad.x * .32, 1.0, -grad.y * .32));
      normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      float dl = length(vWp.xz - vec2(${LX}, ${LZ})); float ang = atan(vWp.z - ${LZ}, vWp.x - ${LX});
      // shallow water near the shore shows a sandy green and is clearer
      float shallow = smoothstep(${LR} - 6.0, ${LR} + 1.5, dl);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.5, .74, .64), shallow * .35);
      // sky reflection that follows the time of day, and a sharp sun glint
      vec3 Vv = normalize(vViewPosition); vec3 Rv = reflect(-Vv, normal); vec3 Rw = normalize((vec4(Rv, 0.0) * viewMatrix).xyz);
      float fres = pow(1.0 - clamp(dot(normal, Vv), 0.0, 1.0), 3.0) * .85 + .05;
      vec3 skyC = mix(uSkyMid, uSkyTop, smoothstep(0.0, .7, Rw.y));
      #ifdef LAKE_MIRROR
      // a real mirror image of the shore, trees, houses and Wildkin, broken up by the ripples
      { vec2 ruv = vRefl.xy / vRefl.w + nW.xz * .045; vec3 rc = texture2D(tRefl, clamp(ruv, .002, .998)).rgb;
        #ifdef TONE_MAPPING
        rc = toneMapping(rc);
        #endif
        rc = linearToOutputTexel(vec4(rc, 1.0)).rgb; skyC = mix(skyC, rc, uReflOn); }
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, skyC, fres * .8);
      float sunUp = smoothstep(-.05, .15, uSun.y);
      gl_FragColor.rgb += vec3(1.0, .93, .8) * (pow(max(dot(Rw, normalize(uSun)), 0.0), 420.0) * 3.2 + pow(max(dot(Rw, normalize(uSun)), 0.0), 40.0) * .18) * sunUp;
      // lapping foam line along the shore, broken up and moving
      float lap = sin(uTime * 1.3 + ang * 9.0) * .45 + sin(uTime * .7 - ang * 23.0) * .25 + (wn(vWp.xz * 1.8 + uTime * .3) - .5) * .9;
      float foam = smoothstep(${LR} - .6, ${LR} + 1.6, dl + lap) * (.65 + wn(vWp.xz * 6.0 - uTime * .5) * .5);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.93, .98, 1.0), clamp(foam, 0.0, 1.0) * .7);
      gl_FragColor.a = mix(gl_FragColor.a * mix(1.0, .72, shallow), 1.0, fres * .35 + foam * .3);`);
  };
  wm.customProgramCacheKey = () => 'lake3' + (wm.userData.mirror ? 'm' : '');
  const water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r + 6, 80), wm); water.rotation.x = -Math.PI / 2; water.position.set(LAKE.x, -.35, LAKE.z); water.receiveShadow = true; scene.add(water); W.water = water;
  // lily pads
  const lr = rng(5);
  for (let i = 0; i < 26; i++) {
    const a = lr() * Math.PI * 2, r = 8 + lr() * (LAKE.r - 10); const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(.55 + lr() * .4, 20, .3, Math.PI * 1.85), M('#4fa04a', { side: THREE.DoubleSide })); pad.rotation.x = -Math.PI / 2; pad.rotation.z = lr() * 6; pad.position.set(x, -.3, z); scene.add(pad);
    if (lr() < .35) blob(lr() < .5 ? '#ffc0e0' : '#ffffff', .18, .14, .18, x + .1, -.15, z, scene, { emissive: '#ffd0f0', ei: .1 });
  }

  // reeds and cattails along the shore
  {
    const reedG = tuftGeo(7, 1.2, 2.0, 41, '#2f5a2a', '#8fb35a');
    const catG = new THREE.CapsuleGeometry(.07, .32, 4, 10); catG.translate(0, 1.9, 0);
    const stemG = new THREE.CylinderGeometry(.015, .02, 1.9, 5); stemG.translate(0, .95, 0);
    const catMerged = mergeGeometries([colorGeo(strip(catG), '#6b3f22'), colorGeo(strip(stemG), '#4a6a32')]);
    const rr = rng(8), reedItems = [], catItems = [];
    for (let i = 0; i < 260; i++) {
      const a = rr() * Math.PI * 2, r = LAKE.r - 1.5 + rr() * 4.5; const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
      if (Math.sin(a * 5 + 1) < -.3) continue;
      reedItems.push({ x, z, y: Math.max(height(x, z), -.4) - .05, s: .7 + rr() * .5, ry: rr() * 6 });
      if (rr() < .4) catItems.push({ x: x + .2, z: z + .1, y: Math.max(height(x, z), -.4) - .05, s: .8 + rr() * .4, ry: rr() * 6, rx: (rr() - .5) * .2 });
    }
    const reedMat = windMaterial((() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 }); m.userData.upNormal = true; return m; })(), .7, false);
    instChunks(scene, reedG, reedMat, reedItems, { receive: true });
    instChunks(scene, catMerged, reedMat, catItems, { cast: true });
  }

  // tall grass
  const grassMat = windMaterial((() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 }); m.userData.upNormal = true; return m; })(), 1, true);
  const tuftA = tuftGeo(6, .9, 1.35, 3, '#2f7a2c', '#a6e06a'), tuftB = tuftGeo(5, .8, 1.2, 9, '#2a6a30', '#c2e872');
  const items = [], patchFlowers = []; const gr = rng(11); const dens = quality > 0 ? 2.4 : 1.3;
  for (const p of PATCHES) {
    const n = Math.round(Math.PI * p[2] * p[2] * dens);
    for (let i = 0; i < n; i++) {
      const a = gr() * Math.PI * 2, r = Math.sqrt(gr()) * p[2] * 1.1; const x = p[0] + Math.cos(a) * r, z = p[1] + Math.sin(a) * r;
      if (patchAt(x, z) !== p) continue;
      const tint = new THREE.Color().setHSL(.27 + (gr() - .5) * .06, .55, .5 + (gr() - .5) * .15);
      const edge = Math.min(1, (1 - Math.hypot(x - p[0], z - p[1]) / (p[2] * 1.1)) * 3.5 + .35);
      items.push({ x, z, y: height(x, z) - .05, s: (.9 + gr() * .45) * edge, ry: gr() * 6.28, c: tint });
      if (gr() < .05) patchFlowers.push({ x: x + .2, z: z - .2, y: height(x, z) + .7 * edge + gr() * .2, s: 1.1 + gr() * .5, ry: gr() * 6, c: new THREE.Color(['#ff7aa8', '#ffe066', '#ffffff', '#b58aff'][Math.floor(gr() * 4)]) });
    }
  }
  const half = Math.floor(items.length / 2);
  instChunks(scene, tuftA, grassMat, items.slice(0, half), { receive: true });
  instChunks(scene, tuftB, grassMat, items.slice(half), { receive: true });
  W.grassCount = items.length;

  // short meadow tufts + flowers scattered everywhere (cheap)
  // a loose clump of thin, curving blades (more of them, narrower, lighter at the base) rather than a few dark wedges
  const meadow = tuftGeo(6, .22, .46, 21, '#4f9a40', '#a8dc66', .55);
  const mItems = [], fItems = []; const mr = rng(31);
  const mN = quality > 0 ? 9000 : 4000;
  for (let i = 0; i < mN; i++) {
    const x = BOUNDS.x0 + mr() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + mr() * (BOUNDS.z1 - BOUNDS.z0);
    const h = height(x, z); if (h > 12 || pathDist(x, z) < 2.5 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2) continue;
    mItems.push({ x, z, y: h - .02, s: .8 + mr() * .8, ry: mr() * 6.28 });
    if (mr() < .22) fItems.push({ x: x + .3, z: z + .2, y: h + .25 + mr() * .1, s: .8 + mr() * .5, ry: mr() * 6, c: new THREE.Color(['#ff8ab8', '#ffe066', '#ffffff', '#b58aff', '#ff9a5a'][Math.floor(mr() * 5)]) });
  }
  // grass that leans over both edges of every trail outside the towns
  { const er = rng(77), step = quality > 0 ? .55 : .85;
    for (const path of PATHS) for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1]; const len = Math.hypot(bx - ax, bz - az); const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 0; d < len; d += step) { const t = d / len, x0 = ax + (bx - ax) * t, z0 = az + (bz - az) * t;
        let inTown = false; for (const tw of Object.values(TOWNS)) if (Math.hypot(x0 - tw.x, z0 - tw.z) < tw.r - 2) inTown = true; if (inTown) continue;
        for (const side of [-1, 1]) { const off = side * (2.1 + er() * .9), x = x0 + nx * off + (er() - .5) * .3, z = z0 + nz * off + (er() - .5) * .3; const h = height(x, z);
          if (h > 12 || patchAt(x, z) || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 1) continue;
          mItems.push({ x, z, y: h - .03, s: .7 + er() * .7, ry: er() * 6.28, rz: side * (.15 + er() * .2) });
          if (er() < .08) fItems.push({ x: x + nx * side * .2, z: z + nz * side * .2, y: h + .2 + er() * .08, s: .7 + er() * .4, ry: er() * 6, c: new THREE.Color(['#ffe066', '#ffffff', '#b58aff'][Math.floor(er() * 3)]) }); } } } }
  { const mm = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .9 }); mm.userData.upNormal = true; instChunks(scene, meadow, windMaterial(mm, .6, false), mItems, { receive: true }); }
  const flowerG = mergeGeometries([colorGeo(strip(lumpy(new THREE.IcosahedronGeometry(.11, 0), .1, 3, 1, .5, 1)), '#ffffff'), colorGeo(strip(new THREE.IcosahedronGeometry(.045, 0).translate(0, .05, 0)), '#ffd84a')]);
  instChunks(scene, flowerG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), fItems.concat(patchFlowers), {});

  // trees, bushes, rocks
  const treeItems = [[], [], [], [], [], []], pineItems = [], bushItems = [], rockItems = [];
  const tr = rng(99);
  const blocked = (x, z, pad) => {
    if (pathDist(x, z) < 5 + pad) return true;
    for (const t of Object.values(TOWNS)) if (Math.hypot(x - t.x, z - t.z) < t.r + 4) return true;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 5) return true;
    for (const p of PATCHES) if (Math.hypot(x - p[0], z - p[1]) < p[2] + 2 + pad) return true;
    return false;
  };
  const N = quality > 0 ? 2600 : 1600;
  for (let i = 0; i < N; i++) {
    const x = BOUNDS.x0 - 40 + tr() * (BOUNDS.x1 - BOUNDS.x0 + 80), z = BOUNDS.z0 - 40 + tr() * (BOUNDS.z1 - BOUNDS.z0 + 80);
    const h = height(x, z); if (blocked(x, z, 0)) continue;
    const dusk = Math.hypot(x + 95, z) < 60; const edge = x < BOUNDS.x0 + 14 || x > BOUNDS.x1 - 14 || z < BOUNDS.z0 + 14 || z > BOUNDS.z1 - 14;
    const dens = dusk ? .85 : edge ? .7 : (h > 10 ? .35 : .16);
    if (tr() > dens) continue;
    const s = .8 + tr() * .6;
    if (h > 9 || (dusk && tr() < .5) || edge && tr() < .5) pineItems.push({ x, z, y: h - .1, s: s * 1.1, ry: tr() * 6 });
    else {
      const nearLake = Math.hypot(x - LAKE.x, z - LAKE.z) < 85, roll = tr();
      const k = (nearLake ? roll < .55 : roll < .22) ? 3 + Math.floor(tr() * 3) : Math.floor(tr() * 3);
      treeItems[k].push({ x, z, y: h - .1, s, ry: tr() * 6 });
    }
    if (x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1) colliders.push({ x, z, r: .55 * s + .2 });
  }
  for (let i = 0; i < 700; i++) {
    const x = BOUNDS.x0 + tr() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + tr() * (BOUNDS.z1 - BOUNDS.z0);
    if (blocked(x, z, -1)) continue; const h = height(x, z);
    if (tr() < .6) { bushItems.push({ x, z, y: h - .1, s: .8 + tr() * .6, ry: tr() * 6 }); }
    else { const s = .5 + tr() * (h > 10 ? 2 : 1); rockItems.push({ x, z, y: h - .2 * s, s, ry: tr() * 6, rx: tr() * .3 }); if (s > .9) colliders.push({ x, z, r: s * .9 }); }
  }
  const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }), woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  // rocks: the generated rock normal / occlusion / roughness maps, laid on in world space from three sides
  vcMat.onBeforeCompile = (sh) => { const u = vcMat.userData; if (!u.rockN || !u.triplanar) return;
    sh.uniforms.tRockN = { value: u.rockN }; sh.uniforms.tRockO = { value: u.rockO };
    sh.vertexShader = 'varying vec3 vRw;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 rwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        rwp = instanceMatrix * rwp;
        #endif
        vRw = (modelMatrix * rwp).xyz; }`);
    sh.fragmentShader = 'uniform sampler2D tRockN;\nuniform sampler2D tRockO;\nvarying vec3 vRw;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 nWr = inverseTransformDirection(normal, viewMatrix); vec3 bw = pow(abs(nWr), vec3(4.0)); bw /= bw.x + bw.y + bw.z;
        vec2 ux = vRw.zy * .7, uy = vRw.xz * .7, uz = vRw.xy * .7;
        vec2 nx = texture2D(tRockN, ux).xy * 2.0 - 1.0, ny = texture2D(tRockN, uy).xy * 2.0 - 1.0, nz = texture2D(tRockN, uz).xy * 2.0 - 1.0;
        vec3 nW2 = normalize(nWr + (vec3(0.0, nx.y, nx.x) * bw.x + vec3(ny.x, 0.0, ny.y) * bw.y + vec3(nz.x, nz.y, 0.0) * bw.z) * .9);
        normal = normalize((viewMatrix * vec4(nW2, 0.0)).xyz);
        vec2 o = texture2D(tRockO, ux).rg * bw.x + texture2D(tRockO, uy).rg * bw.y + texture2D(tRockO, uz).rg * bw.z;
        diffuseColor.rgb *= mix(1.0, o.x, .55); roughnessFactor = clamp(roughnessFactor * o.y / .82, .3, 1.0); }`); };
  vcMat.customProgramCacheKey = () => 'rock1' + (vcMat.userData.triplanar ? 't' : '');
  W.rockMat = vcMat;
  const leafMat = windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), .25, false);
  // leaves glow a warm yellow-green when the sun shines through them from behind (light passing through)
  { const prevL = leafMat.onBeforeCompile, keyL = leafMat.customProgramCacheKey();
    leafMat.onBeforeCompile = (sh, r) => { prevL(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `
      #if NUM_DIR_LIGHTS > 0
      { float tr = pow(clamp(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0, 1.0), 4.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(.85, 1.0, .45) * tr * .28 * directionalLights[0].color; }
      #endif
      #include <lights_fragment_begin>`); };
    leafMat.customProgramCacheKey = () => keyL + '_leafsss'; }
  treeItems.forEach((arr, k) => instChunks(scene, treeGeo(100 + k * 17, 'oak', k < 3 ? 'green' : k < 5 ? 'autumn' : 'gold'), leafMat, arr, { cast: true, receive: true }));
  W.treeSpots = treeItems.flat().map(t => [t.x, t.z, t.s]);
  instChunks(scene, treeGeo(55, 'pine'), leafMat, pineItems, { cast: true, receive: true });
  instChunks(scene, bushGeo(7), leafMat, bushItems, { cast: true, receive: true });
  instChunks(scene, rockGeo(4), vcMat, rockItems, { cast: true, receive: true });

  // stepping stones and pebbles along the paths, cobbles in town squares, mushrooms in Duskwood
  {
    const sr = rng(123), stones = [], pebbles = [], mush = [];
    const stoneG = (() => { const g = strip(lumpy(new THREE.IcosahedronGeometry(1, 2), .18, 5, 1, .22, 1)); g.computeVertexNormals(); return colorGeo(g, '#a59e92'); })();
    const pebG = (() => { const g = strip(lumpy(new THREE.IcosahedronGeometry(1, 1), .3, 9, 1, .6, 1)); g.computeVertexNormals(); return colorGeo(g, '#8f887c'); })();
    for (const path of PATHS) for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1]; const len = Math.hypot(bx - ax, bz - az); const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 0; d < len; d += 1.1) {
        const t = d / len; const x0 = ax + (bx - ax) * t, z0 = az + (bz - az) * t;
        let inTown = false; for (const tw of Object.values(TOWNS)) if (Math.hypot(x0 - tw.x, z0 - tw.z) < tw.r - 2) inTown = true;
        if (inTown) { for (let k = -2; k <= 2; k++) { const x = x0 + nx * k * .62 + (sr() - .5) * .2, z = z0 + nz * k * .62 + (sr() - .5) * .2; stones.push({ x, z, y: height(x, z) + .02, s: .28 + sr() * .08, ry: sr() * 6, c: new THREE.Color().setHSL(.08, .08 + sr() * .08, .55 + sr() * .12) }); } }
        else if (sr() < .5) { const side = sr() < .5 ? -1 : 1; const off = side * (1.8 + sr() * 1.4); const x = x0 + nx * off, z = z0 + nz * off; pebbles.push({ x, z, y: height(x, z), s: .08 + sr() * .14, ry: sr() * 6, c: new THREE.Color().setHSL(.08, .05, .45 + sr() * .2) }); }
        if (!inTown && sr() < .12) { const x = x0 + (sr() - .5) * 1.2, z = z0 + (sr() - .5) * 1.2; stones.push({ x, z, y: height(x, z) + .01, s: .35 + sr() * .2, ry: sr() * 6, c: new THREE.Color('#b0a898') }); }
      }
    }
    for (let i = 0; i < 260; i++) {
      const a = sr() * 6.28, r = sr() * 55; const x = -95 + Math.cos(a) * r, z = Math.sin(a) * r;
      if (pathDist(x, z) < 3 || patchAt(x, z)) continue;
      mush.push({ x, z, y: height(x, z), s: .6 + sr() * .8, ry: sr() * 6, c: new THREE.Color(['#e07a3a', '#c9a06a', '#d94a3a', '#f0d6a8'][Math.floor(sr() * 4)]) });
    }
    // smooth pebbles and a few half-sunk boulders along the lake shore
    for (let i = 0; i < (quality > 0 ? 420 : 220); i++) { const a = sr() * 6.283, r = LAKE.r - .8 + sr() * 3.2, x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
      if (pathDist(x, z) < 2) continue; const big = sr() < .1;
      pebbles.push({ x, z, y: height(x, z) - (big ? .12 : .02), s: big ? .35 + sr() * .3 : .07 + sr() * .13, sy: big ? .25 + sr() * .15 : undefined, ry: sr() * 6, c: new THREE.Color().setHSL(.09, .06 + sr() * .05, .42 + sr() * .25) }); }
    const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
    instChunks(scene, stoneG, stoneMat, stones, { receive: true });
    instChunks(scene, pebG, stoneMat, pebbles, { receive: true, cast: true });
    const capG = new THREE.SphereGeometry(.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); capG.scale(1, .7, 1); capG.translate(0, .2, 0);
    const stemG2 = new THREE.CylinderGeometry(.045, .06, .22, 8); stemG2.translate(0, .1, 0);
    const mushG = mergeGeometries([strip(capG), colorGeo(strip(stemG2), '#f4ecd8')].map((g, i) => i === 0 ? colorGeo(g, '#ffffff') : g));
    instChunks(scene, mushG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }), mush, { cast: true });
  }

  // fences around Fernhollow (gaps for north road and east road)
  const rails = [], posts = [];
  fenceLine([[-6, 92], [-30, 94], [-38, 120], [-30, 150], [-6, 160]], rails, posts);
  fenceLine([[6, 160], [30, 152], [38, 128]], rails, posts);
  fenceLine([[38, 106], [30, 94], [6, 92]], rails, posts);
  // split-rail fence: weathered posts with rounded tops, sagging hand-cut rails, grass at the post feet
  const postG = new THREE.CylinderGeometry(.09, .12, 1.3, 10, 5); { const pp = postG.attributes.position; for (let i = 0; i < pp.count; i++) { const y = pp.getY(i), a = Math.atan2(pp.getZ(i), pp.getX(i)); const k = 1 + Math.sin(a * 5 + y * 3) * .06 + Math.sin(y * 9) * .02; pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k); } }
  postG.translate(0, .62, 0); postG.computeVertexNormals();
  const postTop = new THREE.SphereGeometry(.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); postTop.scale(1, .55, 1); postTop.translate(0, 1.27, 0);
  instChunks(scene, mergeGeometries([shadeBark(strip(postG), '#8a6a4a', 5), colorGeo(strip(postTop), '#7a5a3e')]), woodMat, posts, { cast: true });
  const fr = rng(512), railParts = [], railBase = new THREE.Color('#a8825a'), railDark = new THREE.Color('#6e5238'), rc = new THREE.Color();
  for (const r of rails) {
    for (const yy of [0, .4]) {
      const L = r.len + .3, pts = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push(V3((fr() - .5) * .025, yy - Math.sin(t * Math.PI) * (.04 + fr() * .03) + (fr() - .5) * .015, (t - .5) * L)); }
      const tg2 = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, .05 + fr() * .015, 7);
      const tp2 = tg2.attributes.position, tn2 = tg2.attributes.normal, col = new Float32Array(tp2.count * 3), sd = fr() * 50;
      for (let i = 0; i < tp2.count; i++) { const v = fbm(tp2.getZ(i) * 2.2 + sd, tp2.getY(i) * 9 + tp2.getX(i) * 9, 2); rc.copy(railBase).lerp(railDark, Math.max(0, -tn2.getY(i)) * .5 + Math.max(0, v) * .5).multiplyScalar(.88 + fbm(tp2.getZ(i) * 14, sd, 1) * .2); col[i * 3] = rc.r; col[i * 3 + 1] = rc.g; col[i * 3 + 2] = rc.b; }
      tg2.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg2.rotateY(r.ry); tg2.translate(r.x, r.y, r.z); tg2.deleteAttribute('uv'); railParts.push(tg2.index ? tg2.toNonIndexed() : tg2);
    }
    colliders.push({ x: r.x, z: r.z, r: 1.3 });
  }
  if (railParts.length) { const rm = new THREE.Mesh(mergeGeometries(railParts), woodMat); rm.castShadow = true; rm.receiveShadow = true; scene.add(rm); }
  const fTufts = posts.map(p => ({ x: p.x + (fr() - .5) * .3, z: p.z + (fr() - .5) * .3, y: p.y, s: .9 + fr() * .7, ry: fr() * 6.28 }));
  instChunks(scene, meadow, windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .9 }), .6, false), fTufts, { receive: true });

  // lamps
  const lampAt = (x, z) => {
    const g = new THREE.Group(); g.position.set(x, height(x, z), z); scene.add(g);
    const iron = M('#2e2f36', { metal: .6, rough: .4 });
    const pg = new THREE.CylinderGeometry(.065, .1, 3.1, 16, 8); { const pp = pg.attributes.position; for (let i = 0; i < pp.count; i++) { const a = Math.atan2(pp.getZ(i), pp.getX(i)); const k = 1 + Math.cos(a * 8) * .08; pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k); } pg.computeVertexNormals(); }
    const p = new THREE.Mesh(pg, iron); p.position.y = 1.85; p.castShadow = true; g.add(p);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(.2, .26, .32, 18), iron); plinth.position.y = .16; plinth.castShadow = true; g.add(plinth);
    const plinth2 = new THREE.Mesh(new THREE.TorusGeometry(.16, .05, 8, 20), iron); plinth2.rotation.x = Math.PI / 2; plinth2.position.y = .36; g.add(plinth2);
    for (const yy of [1.1, 3.25]) { const c2 = new THREE.Mesh(new THREE.TorusGeometry(.09, .03, 8, 18), iron); c2.rotation.x = Math.PI / 2; c2.position.y = yy; g.add(c2); }
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(.24, .14, .1, 16), iron); tray.position.y = 3.35; g.add(tray);
    blob('#fff1c0', .19, .27, .19, 0, 3.66, 0, g, { emissive: '#ffd27a', ei: 1.3 });
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; const bar = new THREE.Mesh(new THREE.CapsuleGeometry(.018, .52, 2, 6), iron); bar.position.set(Math.cos(a) * .22, 3.66, Math.sin(a) * .22); bar.rotation.z = Math.cos(a) * -.12; bar.rotation.x = Math.sin(a) * .12; g.add(bar); }
    const capM = new THREE.Mesh(new THREE.ConeGeometry(.33, .28, 16), iron); capM.position.y = 4.04; capM.castShadow = true; g.add(capM);
    const capRing = new THREE.Mesh(new THREE.TorusGeometry(.3, .025, 6, 20), iron); capRing.rotation.x = Math.PI / 2; capRing.position.y = 3.92; g.add(capRing);
    const fin = new THREE.Mesh(new THREE.SphereGeometry(.06, 10, 8), iron); fin.position.y = 4.24; g.add(fin);
    colliders.push({ x, z, r: .35 });
  };
  [[-6, 104], [6, 104], [-6, 132], [6, 132], [-6, -106], [6, -106], [-6, -138], [6, -138]].forEach(p => lampAt(p[0], p[1]));
  // bunting flags strung between lamps
  const flagMat = windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 }), .3, false);
  const flagCols = ['#e0453a', '#ffd25a', '#2fb3a0', '#5aa8ff', '#ff8ab8', '#f4efe4'];
  const bunting = (a, b) => {
    const A = V3(a[0], height(a[0], a[1]) + 3.4, a[1]), Bp = V3(b[0], height(b[0], b[1]) + 3.4, b[1]);
    const n = Math.round(A.distanceTo(Bp) / .7); const pos = [], col = [];
    const line = []; for (let i = 0; i <= 24; i++) { const t = i / 24; const p = A.clone().lerp(Bp, t); p.y -= Math.sin(t * Math.PI) * 1.1; line.push(p); }
    const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 40, .015, 5), M('#e8e0d0')); scene.add(rope);
    for (let i = 1; i < n; i++) {
      const t = i / n; const p = A.clone().lerp(Bp, t); p.y -= Math.sin(t * Math.PI) * 1.1; const dir = Bp.clone().sub(A).normalize().multiplyScalar(.22);
      const c = new THREE.Color(flagCols[i % flagCols.length]);
      for (const v of [p.clone().sub(dir), p.clone().add(dir), p.clone().add(V3(0, -.42, 0))]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, flagMat));
  };
  bunting([-6, 104], [6, 132]); bunting([6, 104], [-6, 132]); bunting([-6, -106], [6, -138]); bunting([6, -106], [-6, -138]);

  // ---- Fernhollow
  const home = house(scene, -16, 144, 8, 7, '#f6efe0', '#c2504a', true, colliders);
  house(scene, 18, 146, 7, 6.5, '#efe3cf', '#4a7ac2', true, colliders);
  house(scene, -24, 116, 6.5, 6, '#f3e9d9', '#5a9a5a', false, colliders, { h: 3 });
  lab(scene, 18, 116, colliders);
  W.home = home.door;
  W.springs.push(spring(scene, -8, 122, false));
  // starter table
  const tbl = new THREE.Group(); tbl.position.set(7.5, height(7.5, 112), 112); scene.add(tbl);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, .14, 32), M('#c9955a')); top.position.y = 1; top.castShadow = true; tbl.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(.12, .25, 1, 12), M('#8a5a3a')); leg.position.y = .5; tbl.add(leg);
  W.starterPods = [];
  for (let i = 0; i < 3; i++) { const p = buildPod(); p.position.set(-.7 + i * .7, 1.27, 0); tbl.add(p); W.starterPods.push(p); }
  W.starterTable = { x: 7.5, z: 112, g: tbl };
  colliders.push({ x: 7.5, z: 112, r: 1.4 });

  // ---- Cobblereach
  house(scene, -22, -126, 7.5, 6.5, '#e8dcc4', '#8a6a4a', false, colliders);
  house(scene, 22, -130, 7, 7, '#ede4d4', '#b8584a', false, colliders);
  house(scene, -20, -100, 6.5, 6, '#f2e8d8', '#4a7a8a', true, colliders, { h: 3 });
  house(scene, 22, -100, 6.5, 6, '#e6dccb', '#7a5a9a', true, colliders, { h: 3 });
  W.springs.push(spring(scene, -9, -114, false));
  stall(scene, 12, -114, colliders);
  W.trader = { x: 12, z: -116.5 };
  W.circle = stoneCircle(scene, 0, -160, colliders);
  W.dock = dock(scene, 81.9, 86.4, Math.atan2(LAKE.x - 81.9, LAKE.z - 86.4), 9, colliders);

  // Duskwood quiet spring (fixed by beating the Hush agent)
  W.springs.push(spring(scene, -116, -24, true));
  for (const sp of W.springs) colliders.push({ x: sp.x, z: sp.z, r: 2.3 });

  // signs
  const signAt = (x, z, ry, title, sub, text) => {
    const g = new THREE.Group(); g.position.set(x, height(x, z), z); g.rotation.y = ry; scene.add(g);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.1, .12, 1.6, 10), M('#6b4a32')); post.position.y = .8; g.add(post);
    const board = new THREE.Mesh(new RoundedBoxGeometry(2, 1, .12, 2, .05), [M('#8a6040'), M('#8a6040'), M('#8a6040'), M('#8a6040'), new THREE.MeshStandardMaterial({ map: signTexture([title, sub]) }), M('#8a6040')]);
    board.position.y = 1.7; board.castShadow = true; g.add(board);
    colliders.push({ x, z, r: .5 });
    W.signs.push({ x, z, text });
  };
  signAt(-3, 100, Math.PI, 'Fernhollow', 'Where journeys take root', ['Fernhollow: where every journey takes root.', 'North: Mossy Trail to Cobblereach. East: Glassmere.']);
  signAt(-4, -92, Math.PI, 'Cobblereach', 'Town of the Stone Circle', ['Cobblereach: town of the Stone Circle.', 'Warden Bram guards the Cobble Crest at the north end.']);
  signAt(-14, 8, Math.PI, 'Duskwood', 'West: deep woods', ['West: Duskwood. Mind the shadows.', 'North: Cobblereach.']);
  signAt(36, 106, -Math.PI / 2, 'Glassmere', 'East: the lake', ['East: Glassmere shore. Wildkin love the water here.']);
  signAt(20, -120, -Math.PI / 2, 'Rimecrest', 'East: snowy slope', ['East: Rimecrest Slope. Strong Wildkin live in the snow.']);

  W.small = SMALL; W.chunks = CHUNKS; W.height = height; W.patchAt = patchAt; W.bounds = BOUNDS; W.grassMat = grassMat; W.lake = LAKE;
  return W;
}

// ---------- collision ----------------------------------------------------------------
export function resolveCollision(W, pos, r = .4) {
  for (const c of W.colliders) {
    if (c.rect) {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      if (Math.abs(dx) < c.hw + r && Math.abs(dz) < c.hd + r) {
        const px = c.hw + r - Math.abs(dx), pz = c.hd + r - Math.abs(dz);
        if (px < pz) pos.x += Math.sign(dx) * px; else pos.z += Math.sign(dz) * pz;
      }
    } else {
      const dx = pos.x - c.x, dz = pos.z - c.z; if (Math.abs(dx) > c.r + r || Math.abs(dz) > c.r + r) continue;
      const d = Math.hypot(dx, dz); const m = c.r + r;
      if (d < m && d > 1e-4) { pos.x = c.x + dx / d * m; pos.z = c.z + dz / d * m; }
    }
  }
  pos.x = Math.max(BOUNDS.x0, Math.min(BOUNDS.x1, pos.x)); pos.z = Math.max(BOUNDS.z0, Math.min(BOUNDS.z1, pos.z));
  if (Math.hypot(pos.x - LAKE.x, pos.z - LAKE.z) < LAKE.r - 1) {
    const a = Math.atan2(pos.z - LAKE.z, pos.x - LAKE.x); pos.x = LAKE.x + Math.cos(a) * (LAKE.r - 1); pos.z = LAKE.z + Math.sin(a) * (LAKE.r - 1);
  }
}

// ---------- people placement --------------------------------------------------------------
export function addPerson(scene, look, x, z, ry) {
  const P = buildPerson(look); P.root.position.set(x, height(x, z), z); P.root.rotation.y = ry; scene.add(P.root); return P;
}
