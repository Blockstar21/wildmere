// Wildmere — the open world: terrain, water, tall grass, trees, towns, people.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fbm, rng } from './noise.js';
import { M, blob, buildPerson, buildPod } from './models.js';

// ---------- layout ---------------------------------------------------------------
export const TOWNS = {
  fernhollow: { name: 'Fernhollow', x: 0, z: 125, r: 34, h: 1.2 },
  cobblereach: { name: 'Cobblereach', x: 0, z: -128, r: 40, h: 3.0 },
};
export const LAKE = { x: 100, z: 60, r: 32 };
const PATHS = [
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
const BOUNDS = { x0: -170, x1: 170, z0: -205, z1: 168 };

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
export const windU = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3() }, uRustle: { value: new THREE.Vector4(0, 0, 0, 0) } };
function windMaterial(base, strength = 1, push = true) {
  base.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, windU);
    sh.vertexShader = 'uniform float uTime; uniform vec3 uPlayer; uniform vec4 uRustle;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 wp = modelMatrix * mvPosition;
      float hh = clamp(position.y, 0.0, 2.0);
      float hk = hh * hh;
      vec2 off = vec2(sin(uTime * 1.6 + wp.x * .31 + wp.z * .23), cos(uTime * 1.3 + wp.z * .29)) * .09 * hk * ${strength.toFixed(2)};
      ${push ? `
      vec2 d = wp.xz - uPlayer.xz; float dist = length(d);
      float pk = smoothstep(1.5, 0.0, dist) * hh;
      off += (dist > .001 ? d / dist : vec2(0.)) * pk * .7;
      wp.y -= pk * .35;
      float rk = uRustle.w * smoothstep(2.6, 0.0, length(wp.xz - uRustle.xz)) * hh;
      off += vec2(sin(uTime * 38.0 + wp.x * 3.0), cos(uTime * 33.0 + wp.z * 3.0)) * .22 * rk;` : ''}
      wp.xz += off;
      mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return base;
}

// ---------- geometry helpers ----------------------------------------------------
function colorGeo(geo, col) {
  const c = new THREE.Color(col); const n = geo.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function strip(geo) { const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); return g; }
function tuftGeo(blades, hMin, hMax, seed, cBase, cTip) {
  const R = rng(seed); const pos = [], col = [], nor = [];
  const b0 = new THREE.Color(cBase), b1 = new THREE.Color(cTip);
  for (let b = 0; b < blades; b++) {
    const a = R() * Math.PI * 2, rr = R() * .28, h = hMin + R() * (hMax - hMin), w = .07 + R() * .04;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr, yaw = R() * Math.PI, lean = (R() - .5) * .5;
    const segs = 3; const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs; const ww = w * (1 - t * .92);
      const cx = bx + Math.cos(yaw + 1.57) * lean * t * t * h, cz = bz + Math.sin(yaw + 1.57) * lean * t * t * h;
      pts.push([cx - Math.cos(yaw) * ww, t * h, cz - Math.sin(yaw) * ww, t], [cx + Math.cos(yaw) * ww, t * h, cz + Math.sin(yaw) * ww, t]);
    }
    const push = (p) => { pos.push(p[0], p[1], p[2]); const c = b0.clone().lerp(b1, p[3]); col.push(c.r, c.g, c.b); nor.push(0, 1, 0); };
    for (let s = 0; s < segs; s++) { const A = pts[s * 2], Bp = pts[s * 2 + 1], C = pts[s * 2 + 2], D = pts[s * 2 + 3]; push(A); push(Bp); push(C); push(Bp); push(D); push(C); }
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
  geo.computeVertexNormals(); return geo;
}
function treeGeo(seed, kind) {
  const R = rng(seed); const parts = [];
  if (kind === 'pine') {
    const tr = new THREE.CylinderGeometry(.16, .3, 2.2, 10); tr.translate(0, 1.1, 0); parts.push(colorGeo(strip(tr), '#5a3d28'));
    for (let i = 0; i < 4; i++) {
      const c = new THREE.ConeGeometry(1.9 - i * .38, 2.2 - i * .2, 14, 3); lumpy(c, .12, seed + i);
      c.translate(0, 2.2 + i * 1.25, 0); parts.push(colorGeo(strip(c), ['#1f5a3a', '#266a42', '#2d7a4a', '#358a52'][i]));
    }
  } else {
    const tr = new THREE.CylinderGeometry(.18, .34, 2.8, 10, 3); const tp = tr.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + Math.sin(y * 1.2) * .12); }
    tr.translate(0, 1.4, 0); parts.push(colorGeo(strip(tr), '#6b4a32'));
    const n = 5 + Math.floor(R() * 3);
    const cols = ['#3f8f3a', '#4a9e3f', '#58ad45', '#367f34', '#64b84c'];
    for (let i = 0; i < n; i++) {
      const s = new THREE.IcosahedronGeometry(1, 2); const r = 1 + R() * .7;
      lumpy(s, .18, seed * 7 + i, r, r * .85, r);
      const a = i / n * Math.PI * 2; const rad = i === 0 ? 0 : .9 + R() * .5;
      s.translate(Math.cos(a) * rad, 3.3 + R() * 1.2 + (i === 0 ? .9 : 0), Math.sin(a) * rad);
      parts.push(colorGeo(strip(s), cols[Math.floor(R() * cols.length)]));
    }
  }
  return mergeGeometries(parts);
}
function rockGeo(seed) { const g = new THREE.IcosahedronGeometry(1, 3); lumpy(g, .35, seed, 1, .7, 1.1); return colorGeo(strip(g), '#8c8a84'); }
function bushGeo(seed) {
  const parts = []; const R = rng(seed);
  for (let i = 0; i < 4; i++) { const s = new THREE.IcosahedronGeometry(.6 + R() * .3, 1); lumpy(s, .15, seed + i); s.translate((R() - .5) * 1, .4 + R() * .3, (R() - .5) * 1); parts.push(colorGeo(strip(s), i % 2 ? '#3f8f3a' : '#4fa244')); }
  for (let i = 0; i < 5; i++) { const f = new THREE.IcosahedronGeometry(.09, 0); f.translate((R() - .5) * 1.3, .7 + R() * .4, (R() - .5) * 1.3); parts.push(colorGeo(strip(f), ['#ff9ad1', '#fff1a0', '#ffffff', '#ffb86b'][i % 4])); }
  return mergeGeometries(parts);
}

// chunked instancing so the camera can skip far chunks
function instChunks(scene, geo, mat, items, opts = {}) {
  const CH = 60; const groups = new Map();
  for (const it of items) { const k = Math.floor(it.x / CH) + ',' + Math.floor(it.z / CH); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const arr of groups.values()) {
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((it, i) => { e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e); s.set(it.s, it.sy || it.s, it.s); p.set(it.x, it.y, it.z); m4.compose(p, q, s); im.setMatrixAt(i, m4); if (it.c && im.setColorAt) im.setColorAt(i, it.c); });
    im.castShadow = !!opts.cast; im.receiveShadow = !!opts.receive;
    im.computeBoundingSphere(); scene.add(im); meshes.push(im);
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

// ---------- buildings -------------------------------------------------------------
function house(scene, cx, cz, w, d, wall, roof, faceNorth, colliders, opts = {}) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz) - .05, cz); if (!faceNorth) g.rotation.y = Math.PI; scene.add(g);
  const H = opts.h || 3.4;
  const base = new THREE.Mesh(new RoundedBoxGeometry(w + .4, .6, d + .4, 3, .15), M('#9a9288', { rough: .9 })); base.position.y = .3; base.receiveShadow = true; base.castShadow = true; g.add(base);
  const walls = new THREE.Mesh(new RoundedBoxGeometry(w, H, d, 4, .22), M(wall, { rough: .85 })); walls.position.y = .5 + H / 2; walls.castShadow = walls.receiveShadow = true; g.add(walls);
  // timber corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const b = new THREE.Mesh(new RoundedBoxGeometry(.32, H + .1, .32, 2, .08), M('#6b4a32')); b.position.set(sx * w / 2, .5 + H / 2, sz * d / 2); b.castShadow = true; g.add(b); }
  // roof
  const shape = new THREE.Shape(); const ow = w / 2 + .7, rh = opts.rh || 2.3;
  shape.moveTo(-ow, 0); shape.lineTo(0, rh); shape.lineTo(ow, 0); shape.lineTo(-ow, 0);
  const rg = new THREE.ExtrudeGeometry(shape, { depth: d + 1.2, bevelEnabled: true, bevelThickness: .12, bevelSize: .12, bevelSegments: 3, curveSegments: 4 });
  rg.translate(0, 0, -(d + 1.2) / 2);
  const roofM = new THREE.Mesh(rg, M(roof, { rough: .7 })); roofM.position.y = .5 + H - .05; roofM.castShadow = true; g.add(roofM);
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) {
      const rr = new THREE.Mesh(new THREE.CapsuleGeometry(.06, d + .9, 4, 8), M(new THREE.Color(roof).multiplyScalar(.8).getStyle()));
      rr.rotation.x = Math.PI / 2; const t = (i + .5) / 5; rr.position.set(s * ow * (1 - t), .5 + H + rh * t + .08, 0); g.add(rr);
    }
  }
  const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(.16, d + .9, 4, 10), M(new THREE.Color(roof).multiplyScalar(.7).getStyle())); ridge.rotation.x = Math.PI / 2; ridge.position.y = .5 + H + rh + .05; g.add(ridge);
  // chimney
  const ch = new THREE.Mesh(new RoundedBoxGeometry(.8, 1.8, .8, 2, .12), M('#a0706a', { rough: .9 })); ch.position.set(w * .25, .5 + H + rh * .7, -d * .2); ch.castShadow = true; g.add(ch);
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
  colliders.push({ rect: true, x: cx, z: cz, hw: w / 2 + .6, hd: d / 2 + .6 });
  const doorZ = faceNorth ? cz - d / 2 - .8 : cz + d / 2 + .8;
  return { g, door: { x: cx, z: doorZ } };
}

function lab(scene, cx, cz, colliders) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz), cz); scene.add(g);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.8, .6, 48), M('#b8b2a8', { rough: .9 })); base.position.y = .3; base.receiveShadow = true; g.add(base);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.6, 3.6, 48), M('#f2efe8', { rough: .7 })); wall.position.y = 2.4; wall.castShadow = wall.receiveShadow = true; g.add(wall);
  const band = new THREE.Mesh(new THREE.TorusGeometry(6.55, .18, 10, 64), M('#2f8f6b')); band.rotation.x = Math.PI / 2; band.position.y = 3.6; g.add(band);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6.2, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), M('#a8e8f0', { opacity: .55, rough: .05, metal: .2 })); dome.position.y = 4.2; g.add(dome);
  for (let i = 0; i < 8; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(6.22, .06, 6, 64, Math.PI), M('#e8e4da', { metal: .4 })); r.rotation.y = i / 8 * Math.PI; r.position.y = 4.2; g.add(r); }
  const plant = blob('#4fae4f', 2, 1.6, 2, 0, 5.2, 0, g); plant.castShadow = false;
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, 3, 8), M('#cfcfcf', { metal: .7, rough: .3 })); ant.position.set(2.5, 9.5, 0); g.add(ant);
  blob('#ff5a5a', .18, .18, .18, 2.5, 11, 0, g, { emissive: '#ff3a3a', ei: 1.5 });
  // door on west side
  const dg = new THREE.Group(); dg.position.set(-6.45, .6, 0); dg.rotation.y = -Math.PI / 2; g.add(dg);
  const ds = new THREE.Shape(); ds.moveTo(-.8, 0); ds.lineTo(-.8, 1.8); ds.absarc(0, 1.8, .8, Math.PI, 0, true); ds.lineTo(.8, 0);
  dg.add(new THREE.Mesh(new THREE.ExtrudeGeometry(ds, { depth: .15, bevelEnabled: false }), M('#5aa8c8', { rough: .3 })));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .8), new THREE.MeshStandardMaterial({ map: signTexture(['ROOK FIELD LAB']), roughness: .8 }));
  sign.position.set(-6.75, 3.1, 0); sign.rotation.y = -Math.PI / 2; g.add(sign);
  colliders.push({ x: cx, z: cz, r: 7.2 });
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

function stoneCircle(scene, cx, cz, colliders) {
  const g = new THREE.Group(); g.position.set(cx, height(cx, cz), cz); scene.add(g);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.6, .5, 56), M('#b8ab94', { rough: .9 })); plat.position.y = .2; plat.receiveShadow = true; g.add(plat);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, .12, 8, 64), M('#d9c9a8', { emissive: '#ffcf6a', ei: .3 })); ring.rotation.x = Math.PI / 2; ring.position.y = .47; g.add(ring);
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
  return { g, crest };
}

function stall(scene, x, z, colliders) {
  const g = new THREE.Group(); g.position.set(x, height(x, z), z); g.rotation.y = Math.PI; scene.add(g);
  const counter = new THREE.Mesh(new RoundedBoxGeometry(3.6, 1.1, 1.2, 3, .12), M('#8a5a3a')); counter.position.y = .55; counter.castShadow = true; g.add(counter);
  for (const sx of [-1.7, 1.7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 3, 10), M('#6b4a32')); p.position.set(sx, 1.5, .5); g.add(p); }
  const aw = new THREE.PlaneGeometry(4.2, 1.8, 20, 6); const ap = aw.attributes.position; const cols = [];
  for (let i = 0; i < ap.count; i++) { const u = ap.getX(i); ap.setZ(i, Math.sin((ap.getY(i) + .9) * 1.6) * .3); const stripe = Math.floor((u + 2.1) / .42) % 2; const c = new THREE.Color(stripe ? '#ffffff' : '#d9653a'); cols.push(c.r, c.g, c.b); }
  aw.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); aw.computeVertexNormals();
  const awn = new THREE.Mesh(aw, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 })); awn.rotation.x = -1.1; awn.position.set(0, 2.8, .1); awn.castShadow = true; g.add(awn);
  for (let i = 0; i < 3; i++) { const p = buildPod(); p.position.set(-1 + i, 1.28, 0); g.add(p); }
  for (let i = 0; i < 3; i++) { const cr = new THREE.Mesh(new RoundedBoxGeometry(.8, .8, .8, 2, .1), M('#b08050')); cr.position.set(2.5 + (i % 2) * .4, .4 + Math.floor(i / 2) * .8, -.6 + i * .3); cr.castShadow = true; g.add(cr); }
  colliders.push({ rect: true, x, z, hw: 2.2, hd: 1 });
}

function fenceLine(pts, items, posts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const len = Math.hypot(bx - ax, bz - az); const n = Math.ceil(len / 2.4);
    for (let k = 0; k <= n; k++) { const t = k / n; const x = ax + (bx - ax) * t, z = az + (bz - az) * t; posts.push({ x, z, y: height(x, z), s: 1, ry: 0 }); }
    for (let k = 0; k < n; k++) {
      const t = (k + .5) / n; const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      items.push({ x, z, y: height(x, z) + .55, s: 1, sy: 1, ry: Math.atan2(bx - ax, bz - az), len: len / n });
    }
  }
}

// ---------- main build ----------------------------------------------------------------
export function buildWorld(scene, quality = 1) {
  const W = { colliders: [], npcs: [], signs: [], springs: [], interact: [], update: null };
  const colliders = W.colliders;

  // sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#3f8fe0') }, mid: { value: new THREE.Color('#9fd4ff') }, bot: { value: new THREE.Color('#ffe8c8') }, sun: { value: new THREE.Vector3(.5, .6, .3).normalize() } },
    vertexShader: 'varying vec3 vd; void main(){ vd = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top, mid, bot, sun; varying vec3 vd;
      void main(){ float h = vd.y; vec3 c = h > 0.1 ? mix(mid, top, smoothstep(.1,.7,h)) : mix(bot, mid, smoothstep(-.1,.1,h));
      float s = max(dot(vd, sun), 0.); c += vec3(1.,.9,.7) * (pow(s, 900.) * 3. + pow(s, 12.) * .25);
      gl_FragColor = vec4(c, 1.); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat); scene.add(sky); W.sky = sky;
  scene.fog = new THREE.Fog('#cfe6f5', 80, 300);

  // clouds
  W.clouds = [];
  const cr = rng(77);
  for (let i = 0; i < 14; i++) {
    const c = new THREE.Group();
    for (let k = 0; k < 6; k++) blob('#ffffff', 6 + cr() * 6, 3 + cr() * 2, 5 + cr() * 4, (k - 2.5) * 6, cr() * 2, (cr() - .5) * 6, c, { emissive: '#ffffff', ei: .55, noShadow: true, lo: true });
    c.position.set((cr() - .5) * 600, 90 + cr() * 30, (cr() - .5) * 600); scene.add(c); W.clouds.push(c);
  }

  // terrain
  const SX = BOUNDS.x1 - BOUNDS.x0 + 120, SZ = BOUNDS.z1 - BOUNDS.z0 + 120;
  const seg = quality > 0 ? 1.8 : 2.6;
  const tg = new THREE.PlaneGeometry(SX, SZ, Math.round(SX / seg), Math.round(SZ / seg)); tg.rotateX(-Math.PI / 2);
  tg.translate((BOUNDS.x0 + BOUNDS.x1) / 2, 0, (BOUNDS.z0 + BOUNDS.z1) / 2);
  const tp = tg.attributes.position; const tcol = new Float32Array(tp.count * 3);
  const C = { g1: new THREE.Color('#5fae46'), g2: new THREE.Color('#7cc456'), g3: new THREE.Color('#4a9a3e'), dirt: new THREE.Color('#c9a874'), dirt2: new THREE.Color('#b08e5e'), sand: new THREE.Color('#e6d4a0'), rock: new THREE.Color('#8f8a80'), snow: new THREE.Color('#f4f8fc'), dark: new THREE.Color('#3f7f45'), town: new THREE.Color('#a9c97a'), mud: new THREE.Color('#6b8a5a') };
  const tmp = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i); const h = height(x, z); tp.setY(i, h);
    const n = fbm(x / 9, z / 9, 3), n2 = fbm(x / 40 + 3, z / 40, 2);
    tmp.copy(C.g1).lerp(C.g2, Math.max(0, n * 1.4 + .3)).lerp(C.g3, Math.max(0, n2));
    const dd = Math.hypot(x + 95, z); if (dd < 55) tmp.lerp(C.dark, sstep(55, 30, dd) * .7);
    const pd = pathDist(x, z); const pk = sstep(3.2 + n * 1.2, 1.6, pd); tmp.lerp(C.dirt, pk).lerp(C.dirt2, pk * Math.max(0, n2) * .6);
    for (const t of Object.values(TOWNS)) { const d = Math.hypot(x - t.x, z - t.z); if (d < t.r) tmp.lerp(C.town, sstep(t.r, t.r - 8, d) * .25); }
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z); if (ld < LAKE.r + 6) tmp.lerp(C.sand, sstep(LAKE.r + 6, LAKE.r + 1, ld)); if (ld < LAKE.r - 2) tmp.lerp(C.mud, .6);
    if (h > 12) tmp.lerp(C.rock, sstep(12, 22, h) * .8);
    const rd = Math.hypot(x - 100, z + 150); if (h > 10 && rd < 70) tmp.lerp(C.snow, sstep(10, 15, h + n * 2));
    if (h > 30) tmp.lerp(C.snow, sstep(30, 38, h + n * 3));
    tcol[i * 3] = tmp.r; tcol[i * 3 + 1] = tmp.g; tcol[i * 3 + 2] = tmp.b;
  }
  tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3)); tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 })); terrain.receiveShadow = true; scene.add(terrain); W.terrain = terrain;

  // lake water
  const waterU = { uTime: windU.uTime };
  const wm = new THREE.MeshStandardMaterial({ color: '#3fa6d8', roughness: .08, metalness: .1, transparent: true, opacity: .82 });
  wm.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterU.uTime;
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed,1.)).xyz;');
    sh.fragmentShader = 'uniform float uTime; varying vec3 vWp;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 q = vWp.xz;
      float w1 = sin(q.x * .8 + uTime * 1.3) * cos(q.y * .7 - uTime * 1.1);
      float w2 = sin(q.x * 2.1 - q.y * 1.7 + uTime * 2.4);
      normal = normalize(normal + vec3(w1 * .08 + w2 * .04, 0., w2 * .06));`).replace('#include <dithering_fragment>', `#include <dithering_fragment>
      float dl = length(vWp.xz - vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)}));
      float foam = smoothstep(${(LAKE.r - 1).toFixed(1)}, ${(LAKE.r + 2).toFixed(1)}, dl + sin(uTime*1.5 + atan(vWp.z-${LAKE.z.toFixed(1)}, vWp.x-${LAKE.x.toFixed(1)})*9.)*.6);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.92,.98,1.), foam*.6);`);
  };
  const water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r + 6, 80), wm); water.rotation.x = -Math.PI / 2; water.position.set(LAKE.x, -.35, LAKE.z); water.receiveShadow = true; scene.add(water); W.water = water;
  // lily pads
  const lr = rng(5);
  for (let i = 0; i < 26; i++) {
    const a = lr() * Math.PI * 2, r = 8 + lr() * (LAKE.r - 10); const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(.55 + lr() * .4, 20, .3, Math.PI * 1.85), M('#4fa04a', { side: THREE.DoubleSide })); pad.rotation.x = -Math.PI / 2; pad.rotation.z = lr() * 6; pad.position.set(x, -.3, z); scene.add(pad);
    if (lr() < .35) blob(lr() < .5 ? '#ffc0e0' : '#ffffff', .18, .14, .18, x + .1, -.15, z, scene, { emissive: '#ffd0f0', ei: .1 });
  }

  // tall grass
  const grassMat = windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 }), 1, true);
  const tuftA = tuftGeo(6, .9, 1.35, 3, '#2f7a2c', '#a6e06a'), tuftB = tuftGeo(5, .8, 1.2, 9, '#2a6a30', '#c2e872');
  const items = []; const gr = rng(11); const dens = quality > 0 ? 2.4 : 1.3;
  for (const p of PATCHES) {
    const n = Math.round(Math.PI * p[2] * p[2] * dens);
    for (let i = 0; i < n; i++) {
      const a = gr() * Math.PI * 2, r = Math.sqrt(gr()) * p[2] * 1.1; const x = p[0] + Math.cos(a) * r, z = p[1] + Math.sin(a) * r;
      if (patchAt(x, z) !== p) continue;
      const tint = new THREE.Color().setHSL(.27 + (gr() - .5) * .05, .55, .5 + (gr() - .5) * .15);
      items.push({ x, z, y: height(x, z) - .05, s: .9 + gr() * .45, ry: gr() * 6.28, c: tint });
    }
  }
  const half = Math.floor(items.length / 2);
  instChunks(scene, tuftA, grassMat, items.slice(0, half), { receive: true });
  instChunks(scene, tuftB, grassMat, items.slice(half), { receive: true });
  W.grassCount = items.length;

  // short meadow tufts + flowers scattered everywhere (cheap)
  const meadow = tuftGeo(4, .25, .45, 21, '#3f8f3a', '#9ad35e');
  const mItems = [], fItems = []; const mr = rng(31);
  const mN = quality > 0 ? 9000 : 4000;
  for (let i = 0; i < mN; i++) {
    const x = BOUNDS.x0 + mr() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + mr() * (BOUNDS.z1 - BOUNDS.z0);
    const h = height(x, z); if (h > 12 || pathDist(x, z) < 2.5 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2) continue;
    mItems.push({ x, z, y: h - .02, s: .8 + mr() * .8, ry: mr() * 6.28 });
    if (mr() < .22) fItems.push({ x: x + .3, z: z + .2, y: h + .25 + mr() * .1, s: .8 + mr() * .5, ry: mr() * 6, c: new THREE.Color(['#ff8ab8', '#ffe066', '#ffffff', '#b58aff', '#ff9a5a'][Math.floor(mr() * 5)]) });
  }
  instChunks(scene, meadow, windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .9 }), .6, false), mItems, { receive: true });
  const flowerG = mergeGeometries([colorGeo(strip(lumpy(new THREE.IcosahedronGeometry(.11, 0), .1, 3, 1, .5, 1)), '#ffffff'), colorGeo(strip(new THREE.IcosahedronGeometry(.045, 0).translate(0, .05, 0)), '#ffd84a')]);
  instChunks(scene, flowerG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), fItems, {});

  // trees, bushes, rocks
  const treeItems = [[], [], []], pineItems = [], bushItems = [], rockItems = [];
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
    else treeItems[Math.floor(tr() * 3)].push({ x, z, y: h - .1, s, ry: tr() * 6 });
    if (x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1) colliders.push({ x, z, r: .55 * s + .2 });
  }
  for (let i = 0; i < 700; i++) {
    const x = BOUNDS.x0 + tr() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + tr() * (BOUNDS.z1 - BOUNDS.z0);
    if (blocked(x, z, -1)) continue; const h = height(x, z);
    if (tr() < .6) { bushItems.push({ x, z, y: h - .1, s: .8 + tr() * .6, ry: tr() * 6 }); }
    else { const s = .5 + tr() * (h > 10 ? 2 : 1); rockItems.push({ x, z, y: h - .2 * s, s, ry: tr() * 6, rx: tr() * .3 }); if (s > .9) colliders.push({ x, z, r: s * .9 }); }
  }
  const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  const leafMat = windMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), .25, false);
  treeItems.forEach((arr, k) => instChunks(scene, treeGeo(100 + k * 17, 'oak'), leafMat, arr, { cast: true, receive: true }));
  instChunks(scene, treeGeo(55, 'pine'), leafMat, pineItems, { cast: true, receive: true });
  instChunks(scene, bushGeo(7), leafMat, bushItems, { cast: true, receive: true });
  instChunks(scene, rockGeo(4), vcMat, rockItems, { cast: true, receive: true });

  // fences around Fernhollow (gaps for north road and east road)
  const rails = [], posts = [];
  fenceLine([[-6, 92], [-30, 94], [-38, 120], [-30, 150], [-6, 160]], rails, posts);
  fenceLine([[6, 160], [30, 152], [38, 128]], rails, posts);
  fenceLine([[38, 106], [30, 94], [6, 92]], rails, posts);
  const postG = new THREE.CylinderGeometry(.09, .11, 1.3, 10); postG.translate(0, .62, 0);
  instChunks(scene, colorGeo(strip(postG), '#8a6040'), vcMat, posts, { cast: true });
  const railM = new THREE.MeshStandardMaterial({ color: '#a07450', roughness: .8 });
  for (const r of rails) {
    for (const yy of [0, .4]) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(.05, r.len, 3, 6), railM); m.rotation.set(Math.PI / 2, 0, 0); const holder = new THREE.Group(); holder.position.set(r.x, r.y + yy, r.z); holder.rotation.y = r.ry; holder.add(m); scene.add(holder); }
    colliders.push({ x: r.x, z: r.z, r: 1.3 });
  }

  // lamps
  const lampAt = (x, z) => {
    const g = new THREE.Group(); g.position.set(x, height(x, z), z); scene.add(g);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.08, .12, 3.4, 10), M('#3a3a40', { metal: .6, rough: .4 })); p.position.y = 1.7; g.add(p);
    blob('#fff1c0', .24, .3, .24, 0, 3.6, 0, g, { emissive: '#ffd27a', ei: 1.3 });
    const capM = new THREE.Mesh(new THREE.ConeGeometry(.32, .3, 16), M('#3a3a40', { metal: .6 })); capM.position.y = 3.98; g.add(capM);
    colliders.push({ x, z, r: .35 });
  };
  [[-6, 104], [6, 104], [-6, 132], [6, 132], [-6, -106], [6, -106], [-6, -138], [6, -138]].forEach(p => lampAt(p[0], p[1]));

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
  signAt(36, 106, -Math.PI / 2, 'Glassmere', 'East: the lake', ['East: Glassmere shore. Creatures love the water here.']);
  signAt(20, -120, -Math.PI / 2, 'Rimecrest', 'East: snowy slope', ['East: Rimecrest Slope. Strong creatures live in the snow.']);

  W.height = height; W.patchAt = patchAt; W.bounds = BOUNDS; W.grassMat = grassMat; W.lake = LAKE;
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
