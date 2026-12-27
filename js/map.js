// Wildmere — the world map: a full map screen with zoom, panning and a waypoint pin,
// a small corner minimap that turns with the camera, and the pin standing in the world.
import * as THREE from 'three';
import { TOWNS, LAKE, PATHS, PATCHES, BOUNDS, height } from './world.js';

const $ = (id) => document.getElementById(id);
const LABELS = [
  { t: 'Fernhollow', x: 0, z: 125, big: true }, { t: 'Cobblereach', x: 0, z: -128, big: true },
  { t: 'Glassmere', x: 100, z: 60, water: true }, { t: 'Duskwood', x: -95, z: -2 }, { t: 'Rimecrest Slope', x: 100, z: -150 },
  { t: 'Mossy Trail', x: 22, z: 62, small: true }, { t: 'Mossy Trail', x: 24, z: -36, small: true },
  { t: 'Lakeside Path', x: 44, z: 92, small: true }, { t: 'Duskwood Path', x: -52, z: 12, small: true }, { t: 'Frost Path', x: 60, z: -118, small: true },
];
const PATCH_COL = { trail1: '#3d8a35', trail2: '#3a8238', glassmere: '#2f7f52', duskwood: '#2c5a3a', rimecrest: '#8fb3a8' };
const W0 = BOUNDS.x1 - BOUNDS.x0, H0 = BOUNDS.z1 - BOUNDS.z0;
const sst = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

const CSS = `
#wmMap{position:fixed;inset:0;z-index:26;display:none;background:#0d241d;touch-action:none}
#wmMap canvas{position:absolute;inset:0;width:100%;height:100%}
#wmMapBar{position:absolute;left:50%;bottom:calc(12px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:8px;z-index:2}
#wmMapBar button{border:0;border-radius:14px;padding:10px 14px;min-width:48px;background:rgba(16,55,44,.88);color:#fff;font:700 16px Fredoka,sans-serif;box-shadow:0 3px 0 rgba(0,0,0,.3)}
#wmMapBar button.pin{background:#d99a2b}
#wmMapTip{position:absolute;left:50%;top:calc(12px + env(safe-area-inset-top));transform:translateX(-50%);background:rgba(16,55,44,.85);color:#fff;font:600 14px Nunito,sans-serif;padding:7px 14px;border-radius:12px;z-index:2;white-space:nowrap;pointer-events:none}
#wmMini{position:fixed;top:calc(70px + env(safe-area-inset-top));right:calc(10px + env(safe-area-inset-right));width:116px;height:132px;z-index:5;display:none;border:0;padding:0;background:none}
#wmMini canvas{position:static;inset:auto;width:116px;height:116px;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,.4)}
@media (max-width:520px){#wmMini{width:92px;height:106px;top:calc(64px + env(safe-area-inset-top))} #wmMini canvas{width:92px;height:92px}}
#wmMini span{display:block;text-align:center;font:700 12px Fredoka,sans-serif;color:#fff;text-shadow:0 1px 3px #000;margin-top:1px}
body.playing #wmMini{display:block} body.uiopen #wmMini, body.battle #wmMini, body.mapopen #wmMini{display:none}
`;

export class WorldMap {
  constructor({ scene, springs = [], onToast }) {
    this.scene = scene; this.springs = springs.map(s => ({ x: s.x, z: s.z, quiet: s.quiet })); this.toast = onToast || (() => {});
    this.open = false; this.pin = null; this.view = { x: 0, z: -10, zoom: 1 }; this.cross = false; this._res = null;
    this.player = { x: 0, z: 0, h: 0, viewH: 0 };
    // terrain picture, built a few rows per frame so loading isn't held up
    this.base = document.createElement('canvas'); this.base.width = W0; this.base.height = H0; this.bctx = this.base.getContext('2d');
    this.hgt = new Float32Array(W0 * H0); this.row = 0; this.ready = false;
    // DOM
    if (!$('wmMapCss')) { const st = document.createElement('style'); st.id = 'wmMapCss'; st.textContent = CSS; (document.head || document.body).appendChild(st); }
    this.el = document.createElement('div'); this.el.id = 'wmMap';
    this.cv = document.createElement('canvas'); this.ctx = this.cv.getContext('2d');
    this.tip = document.createElement('div'); this.tip.id = 'wmMapTip';
    const bar = document.createElement('div'); bar.id = 'wmMapBar';
    const b = (txt, fn, cls) => { const e = document.createElement('button'); e.textContent = txt; if (cls) e.className = cls; e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); }); bar.appendChild(e); return e; };
    b('−', () => this.zoomBy(1 / 1.5)); b('+', () => this.zoomBy(1.5)); b('Me', () => this.centerMe());
    this.pinBtn = b('Pin here', () => this.togglePinAtCenter(), 'pin'); b('Close', () => this.close());
    this.el.appendChild(this.cv); this.el.appendChild(this.tip); this.el.appendChild(bar); document.body.appendChild(this.el);
    this.mini = document.createElement('button'); this.mini.id = 'wmMini';
    this.mcv = document.createElement('canvas'); this.mcv.width = 232; this.mcv.height = 232; this.mctx = this.mcv.getContext('2d');
    this.mlab = document.createElement('span'); this.mini.appendChild(this.mcv); this.mini.appendChild(this.mlab); document.body.appendChild(this.mini);
    this.mini.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.onMiniTap && this.onMiniTap(); });
    this.bindPointer();
    addEventListener('keydown', (e) => { if (!this.open) return; if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'PageUp') this.zoomBy(1.4); if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'PageDown') this.zoomBy(1 / 1.4); if (e.code === 'KeyC') this.centerMe(); });
    // VR panel
    this.vcv = document.createElement('canvas'); this.vcv.width = 1024; this.vcv.height = 1024; this.vctx = this.vcv.getContext('2d');
    this.vtex = new THREE.CanvasTexture(this.vcv); this.vtex.colorSpace = THREE.SRGBColorSpace;
    this.vpanel = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: this.vtex, transparent: true, depthTest: false }));
    this.vpanel.renderOrder = 1000; this.vpanel.visible = false; scene.add(this.vpanel);
    this.buildMarker();
    this.miniT = 0;
  }

  // ---------- terrain picture ----------
  bakeRows(n) {
    if (this.ready) return;
    for (let k = 0; k < n && this.row < H0; k++, this.row++) { const z = BOUNDS.z0 + this.row + .5; for (let i = 0; i < W0; i++) this.hgt[this.row * W0 + i] = height(BOUNDS.x0 + i + .5, z); }
    if (this.row < H0) return;
    const img = this.bctx.createImageData ? this.bctx.createImageData(W0, H0) : null; this.ready = true;
    if (!img || !img.data) return;
    const d = img.data, hg = this.hgt;
    const G1 = [102, 168, 74], G2 = [74, 140, 62], G3 = [138, 178, 92], DW = [46, 92, 60], ROCK = [136, 128, 116], SNOW = [236, 242, 246], SAND = [226, 206, 156];
    for (let r = 0; r < H0; r++) for (let i = 0; i < W0; i++) {
      const x = BOUNDS.x0 + i + .5, z = BOUNDS.z0 + r + .5, h = hg[r * W0 + i];
      const hx = hg[r * W0 + Math.min(W0 - 1, i + 1)] - hg[r * W0 + Math.max(0, i - 1)], hz = hg[Math.min(H0 - 1, r + 1) * W0 + i] - hg[Math.max(0, r - 1) * W0 + i];
      let c = mix(G2, G1, sst(0, 6, h)); c = mix(c, G3, sst(6, 11, h) * .6);
      c = mix(c, DW, sst(60, 30, Math.hypot(x + 95, z)) * .85);
      c = mix(c, SNOW, sst(58, 26, Math.hypot(x - 100, z + 150)) * .9);
      c = mix(c, ROCK, sst(13, 22, h)); c = mix(c, SNOW, sst(30, 40, h));
      const ld = Math.hypot(x - LAKE.x, z - LAKE.z); c = mix(c, SAND, sst(LAKE.r + 7, LAKE.r + 1, ld));
      // light from the north-west so hills read as hills
      const sh = Math.max(-.35, Math.min(.35, (-hx - hz) * .16));
      const o = (r * W0 + i) * 4; d[o] = Math.min(255, c[0] * (1 + sh)); d[o + 1] = Math.min(255, c[1] * (1 + sh)); d[o + 2] = Math.min(255, c[2] * (1 + sh)); d[o + 3] = 255;
    }
    this.bctx.putImageData(img, 0, 0);
  }

  // ---------- drawing ----------
  // draws the map into ctx, w x h pixels, centered on (cx, cz) at s pixels per meter, turned by rot (0 = north up)
  draw(g, w, h, cx, cz, s, rot = 0, opts = {}) {
    if (!g || !g.save) return;
    g.save(); g.fillStyle = '#16362b'; g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2); if (rot) g.rotate(rot); g.scale(s, s); g.translate(-cx, -cz);
    const zoomK = s; // pixels per meter
    if (this.ready) { g.imageSmoothingEnabled = true; g.drawImage(this.base, BOUNDS.x0, BOUNDS.z0, W0, H0); }
    // lake
    const lg = g.createRadialGradient(LAKE.x, LAKE.z, 2, LAKE.x, LAKE.z, LAKE.r); lg.addColorStop(0, '#2b7fb0'); lg.addColorStop(.8, '#3f9ccc'); lg.addColorStop(1, '#7cc8e0');
    g.fillStyle = lg; g.beginPath(); g.arc(LAKE.x, LAKE.z, LAKE.r, 0, Math.PI * 2); g.fill();
    // tall grass patches, drawn as soft tufted blots
    for (const [px, pz, pr, zone] of PATCHES) {
      g.fillStyle = PATCH_COL[zone] || '#3d8a35'; g.globalAlpha = .55; g.beginPath(); g.arc(px, pz, pr, 0, Math.PI * 2); g.fill();
      if (zoomK > 1.6) { g.globalAlpha = .5; g.strokeStyle = 'rgba(20,60,30,.8)'; g.lineWidth = .35; for (let k = 0; k < 9; k++) { const a = k * 2.4, rr = pr * .62 * ((k * 37 % 10) / 10); const tx = px + Math.cos(a) * rr, tz = pz + Math.sin(a) * rr; g.beginPath(); g.moveTo(tx - .7, tz + .5); g.lineTo(tx, tz - .8); g.lineTo(tx + .7, tz + .5); g.stroke(); } }
      g.globalAlpha = 1;
    }
    // towns
    for (const t of Object.values(TOWNS)) { const tg = g.createRadialGradient(t.x, t.z, 4, t.x, t.z, t.r); tg.addColorStop(0, 'rgba(232,214,176,.95)'); tg.addColorStop(1, 'rgba(232,214,176,0)'); g.fillStyle = tg; g.beginPath(); g.arc(t.x, t.z, t.r, 0, Math.PI * 2); g.fill(); }
    // trails
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const pass of [[5.4, 'rgba(110,80,40,.55)'], [3.6, '#d8bb84']]) { g.lineWidth = pass[0]; g.strokeStyle = pass[1]; for (const p of PATHS) { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.stroke(); } }
    // healing springs
    for (const sp of this.springs) {
      g.fillStyle = sp.quiet ? '#7a868c' : '#4fe0cf'; g.strokeStyle = '#fff'; g.lineWidth = 1.2 / zoomK * 2;
      const rr = Math.max(2.2, 7 / zoomK); g.beginPath(); g.arc(sp.x, sp.z, rr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = rr * .35; g.beginPath(); g.moveTo(sp.x - rr * .5, sp.z); g.lineTo(sp.x + rr * .5, sp.z); g.moveTo(sp.x, sp.z - rr * .5); g.lineTo(sp.x, sp.z + rr * .5); g.stroke();
    }
    // labels stay upright and the same size on screen
    const lab = (t, x, z, px, col = '#fff') => { g.save(); g.translate(x, z); g.scale(1 / zoomK, 1 / zoomK); if (rot) g.rotate(-rot); g.font = `700 ${px}px Fredoka, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = Math.max(2, px * .22); g.strokeStyle = 'rgba(10,30,22,.85)'; g.strokeText(t, 0, 0); g.fillStyle = col; g.fillText(t, 0, 0); g.restore(); };
    if (!opts.noLabels) for (const L of LABELS) { if (L.small && zoomK < 1.2 * (opts.k || 1)) continue; lab(L.t, L.x, L.z, (L.big ? 22 : L.small ? 13 : 17) * (opts.k || 1), L.water ? '#dff4ff' : '#fff'); }
    // waypoint pin
    if (this.pin) this.drawPin(g, this.pin.x, this.pin.z, (opts.k || 1) / zoomK, rot);
    // player arrow: points the way the player faces
    const P = this.player; g.save(); g.translate(P.x, P.z); g.scale((opts.k || 1) / zoomK, (opts.k || 1) / zoomK); g.rotate(Math.PI - P.h);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(0, 0, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff5a4a'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 9); g.quadraticCurveTo(0, 4, -9, 9); g.closePath(); g.fill(); g.stroke(); g.restore();
    g.restore();
  }
  drawPin(g, x, z, k, rot) {
    g.save(); g.translate(x, z); g.scale(k, k); if (rot) g.rotate(-rot);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(0, 1, 6, 2.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2b632'; g.strokeStyle = '#7a4a08'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-4, -8, -11, -12, -11, -20); g.arc(0, -20, 11, Math.PI, 0); g.bezierCurveTo(11, -12, 4, -8, 0, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(0, -20, 4.5, 0, Math.PI * 2); g.fill(); g.restore();
  }
  fitScale(w, h) { return Math.min(w / W0, h / H0) * .96; }
  renderFull() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    if (this.cv.width !== Math.round(w * dpr)) { this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr); }
    const g = this.ctx; if (!g || !g.setTransform) return; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = this.fitScale(w, h) * this.view.zoom; this._s = s;
    this.draw(g, w, h, this.view.x, this.view.z, s);
    if (this.cross) { g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2 - 14, h / 2); g.lineTo(w / 2 - 4, h / 2); g.moveTo(w / 2 + 4, h / 2); g.lineTo(w / 2 + 14, h / 2); g.moveTo(w / 2, h / 2 - 14); g.lineTo(w / 2, h / 2 - 4); g.moveTo(w / 2, h / 2 + 4); g.lineTo(w / 2, h / 2 + 14); g.stroke(); }
    this.compassRose(g, w - 40, 46, 22, 0);
  }
  renderVR() {
    const g = this.vctx; if (!g || !g.setTransform) return; const N = 1024;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, N, N);
    g.save(); g.beginPath(); g.roundRect ? g.roundRect(8, 8, N - 16, N - 16, 48) : g.rect(8, 8, N - 16, N - 16); g.clip();
    const s = this.fitScale(N, N) * this.view.zoom; this.draw(g, N, N, this.view.x, this.view.z, s, 0, { k: 1.6 });
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(N / 2 - 22, N / 2); g.lineTo(N / 2 + 22, N / 2); g.moveTo(N / 2, N / 2 - 22); g.lineTo(N / 2, N / 2 + 22); g.stroke();
    g.fillStyle = 'rgba(16,55,44,.85)'; g.fillRect(0, N - 70, N, 70); g.fillStyle = '#fff'; g.font = '600 28px Nunito, sans-serif'; g.textAlign = 'center';
    g.fillText('Left stick: move  ·  Right stick: zoom  ·  A: pin  ·  B: close', N / 2, N - 26); g.restore();
    this.compassRose(g, N - 70, 70, 40, 0); this.vtex.needsUpdate = true;
  }
  compassRose(g, x, y, r, rot) {
    g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = 'rgba(16,55,44,.8)'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff5a4a'; g.beginPath(); g.moveTo(0, -r * .8); g.lineTo(r * .25, 0); g.lineTo(-r * .25, 0); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, r * .8); g.lineTo(r * .25, 0); g.lineTo(-r * .25, 0); g.fill();
    g.font = `700 ${Math.round(r * .55)}px Fredoka, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.save(); g.translate(0, -r - r * .45); g.rotate(-rot); g.fillText('N', 0, 0); g.restore(); g.restore();
  }
  renderMini() {
    const g = this.mctx; if (!g || !g.setTransform) return; const N = 232, P = this.player;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, N, N); g.save(); g.beginPath(); g.arc(N / 2, N / 2, N / 2 - 4, 0, Math.PI * 2); g.clip();
    const rot = P.viewH - Math.PI, s = 2.6; // camera's view is always up
    this.draw(g, N, N, P.x, P.z, s, rot, { k: 1.4, noLabels: true });
    g.restore();
    g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(N / 2, N / 2, N / 2 - 4, 0, Math.PI * 2); g.stroke();
    // north marker rides the rim
    const na = -Math.PI / 2 + rot; g.fillStyle = '#ff5a4a'; g.beginPath(); g.arc(N / 2 + Math.cos(na) * (N / 2 - 16), N / 2 + Math.sin(na) * (N / 2 - 16), 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = '700 18px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', N / 2 + Math.cos(na) * (N / 2 - 16), N / 2 + Math.sin(na) * (N / 2 - 16) + 1);
    // a pin beyond the edge shows as an arrow on the rim
    if (this.pin) {
      const dx = this.pin.x - P.x, dz = this.pin.z - P.z, d = Math.hypot(dx, dz);
      const cs = Math.cos(rot), sn = Math.sin(rot), sx = (dx * cs - dz * sn) * s, sy = (dx * sn + dz * cs) * s;
      if (Math.hypot(sx, sy) > N / 2 - 18) { const a = Math.atan2(sy, sx), rr = N / 2 - 18; g.save(); g.translate(N / 2 + Math.cos(a) * rr, N / 2 + Math.sin(a) * rr); g.rotate(a + Math.PI / 2); g.fillStyle = '#f2b632'; g.strokeStyle = '#7a4a08'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -14); g.lineTo(11, 8); g.lineTo(-11, 8); g.closePath(); g.fill(); g.stroke(); g.restore(); }
      this.mlab.textContent = `Pin ${Math.round(d)} m`;
    } else this.mlab.textContent = '';
  }

  // ---------- pin in the world ----------
  buildMarker() {
    const grp = new THREE.Group(); grp.visible = false;
    const fade = document.createElement('canvas'); fade.width = 4; fade.height = 128; const fg = fade.getContext('2d');
    if (fg && fg.createLinearGradient) { const gr = fg.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.7, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); fg.fillStyle = gr; fg.fillRect(0, 0, 4, 128); }
    const ftex = new THREE.CanvasTexture(fade);
    const beamM = new THREE.MeshBasicMaterial({ color: '#ffd264', transparent: true, opacity: .55, alphaMap: ftex, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.35, .5, 46, 20, 1, true), beamM); beam.position.y = 23; grp.add(beam);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(.08, .14, 46, 12, 1, true), beamM.clone()); core.material.opacity = .9; core.position.y = 23; grp.add(core);
    // a teardrop pin that floats and turns above the spot
    const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; const y = t * 1.5; const r = t < .55 ? Math.sin(t / .55 * Math.PI / 2) * .42 * (t / .55) ** .5 : Math.sqrt(Math.max(0, 1 - ((t - .78) / .23) ** 2)) * .5; pts.push(new THREE.Vector2(Math.max(0, r), y)); }
    const pinM = new THREE.MeshStandardMaterial({ color: '#f2b632', emissive: '#c07a10', emissiveIntensity: .55, metalness: .35, roughness: .3 });
    const pin = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), pinM); pin.position.y = 1.6; grp.add(pin);
    const gem = new THREE.Mesh(new THREE.SphereGeometry(.2, 24, 16), new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe9a8', emissiveIntensity: .8, roughness: .2 })); gem.position.set(0, 2.78, 0); grp.add(gem);
    const ringM = new THREE.MeshBasicMaterial({ color: '#ffd264', transparent: true, opacity: .7, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.35, 48), ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = .08; grp.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.25, 48), ringM.clone()); ring2.rotation.x = -Math.PI / 2; ring2.position.y = .07; grp.add(ring2);
    this.scene.add(grp); this.marker = { grp, pin, gem, ring, ring2, beam, core };
  }
  setPin(x, z) {
    if (x === null) { this.pin = null; this.toast('Waypoint cleared'); }
    else { x = Math.max(BOUNDS.x0 + 2, Math.min(BOUNDS.x1 - 2, x)); z = Math.max(BOUNDS.z0 + 2, Math.min(BOUNDS.z1 - 2, z)); this.pin = { x, z }; this.toast('Waypoint set'); }
    this.onPin && this.onPin(this.pin); this.dirty = true;
  }
  togglePinAtCenter() {
    if (this.pin && Math.hypot(this.pin.x - this.view.x, this.pin.z - this.view.z) * (this._s || 1) < 26) this.setPin(null); else this.setPin(this.view.x, this.view.z);
  }

  // ---------- screen interaction ----------
  screenToWorld(px, py) { const s = this._s || 1; return { x: this.view.x + (px - innerWidth / 2) / s, z: this.view.z + (py - innerHeight / 2) / s }; }
  zoomBy(f, px, py) {
    const before = px !== undefined ? this.screenToWorld(px, py) : null;
    this.view.zoom = Math.max(1, Math.min(8, this.view.zoom * f)); this._s = this.fitScale(innerWidth, innerHeight) * this.view.zoom;
    if (before) { const after = this.screenToWorld(px, py); this.view.x += before.x - after.x; this.view.z += before.z - after.z; }
    this.clampView(); this.dirty = true;
  }
  clampView() { const v = this.view; v.x = Math.max(BOUNDS.x0, Math.min(BOUNDS.x1, v.x)); v.z = Math.max(BOUNDS.z0, Math.min(BOUNDS.z1, v.z)); if (v.zoom <= 1.001) { v.x = (BOUNDS.x0 + BOUNDS.x1) / 2; v.z = (BOUNDS.z0 + BOUNDS.z1) / 2; } }
  centerMe() { if (this.view.zoom < 2.5) this.view.zoom = 2.5; this.view.x = this.player.x; this.view.z = this.player.z; this.clampView(); this.dirty = true; }
  bindPointer() {
    const pts = new Map(); let pinch = null, tap = null;
    this.el.addEventListener('pointerdown', (e) => { if (e.target !== this.cv) return; e.preventDefault(); this.cross = false; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { this.cv.setPointerCapture && this.cv.setPointerCapture(e.pointerId); } catch (_) {} tap = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; pinch = null; });
    this.el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 9) tap = null;
      if (pts.size === 1) { const s = this._s || 1; this.view.x -= dx / s; this.view.z -= dy / s; if (this.view.zoom <= 1.001) this.view.zoom = 1.0011; this.clampView(); this.dirty = true; }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.zoomBy(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch = d; }
    });
    const up = (e) => { if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (tap && performance.now() - tap.t < 450) { const w = this.screenToWorld(tap.x, tap.y); if (this.pin && Math.hypot(this.pin.x - w.x, this.pin.z - w.z) * (this._s || 1) < 26) this.setPin(null); else this.setPin(w.x, w.z); } tap = null; };
    this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); tap = null; pinch = null; });
    this.el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
  }

  // ---------- open / close ----------
  show(vr, camera) {
    if (this.open) return this._promise;
    this.open = true; this.vr = !!vr; this.dirty = true;
    if (!this.ready) this.bakeRows(H0);
    if (this.view.zoom <= 1.001 || !this._opened) { this.view.zoom = 2.2; this.view.x = this.player.x; this.view.z = this.player.z; this.clampView(); }
    this._opened = true;
    if (this.vr) { this.placeVR(camera); this.vpanel.visible = true; }
    else { this.el.style.display = 'block'; document.body.classList.add('mapopen'); }
    this.tip.textContent = this.cross ? 'Move to look around · A or Enter drops a pin · +/− zoom' : 'Drag to move · pinch or scroll to zoom · tap to drop a pin';
    this._promise = new Promise(r => { this._resolve = r; });
    return this._promise;
  }
  close() {
    if (!this.open) return; this.open = false; this.el.style.display = 'none'; this.vpanel.visible = false; document.body.classList.remove('mapopen');
    const r = this._resolve; this._resolve = null; r && r();
  }
  placeVR(camera) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(); camera.getWorldPosition(p); camera.getWorldQuaternion(q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fwd.y = 0; fwd.normalize();
    this.vpanel.position.copy(p).addScaledVector(fwd, 1.3); this.vpanel.position.y = p.y - .1; this.vpanel.lookAt(p.x, this.vpanel.position.y, p.z);
  }
  // keys, controller and VR buttons while the map is open
  handle(ev) {
    if (!this.open) return false;
    if (ev === 'back' || ev === 'map' || ev === 'menu') { this.close(); return true; }
    if (ev === 'ok') { this.cross = true; this.togglePinAtCenter(); return true; }
    return true;
  }
  // called every frame: pans with the stick or keys, zooms with triggers or the right stick
  update(dt, input, session) {
    this.bakeRows(this.open ? 60 : 1);
    if (this.open) {
      const mx = input.move.x, my = input.move.y;
      if (Math.abs(mx) + Math.abs(my) > .05) { this.cross = true; const s = this._s || this.fitScale(innerWidth, innerHeight) * this.view.zoom; const sp = 420 * dt / s; if (this.view.zoom <= 1.001) this.view.zoom = 1.0011; this.view.x += mx * sp; this.view.z -= my * sp; this.clampView(); this.dirty = true; }
      let zIn = 0;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads || []) { if (!p || !p.connected || p.mapping === 'xr-standard') continue; const v = (i) => p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0; zIn += v(7) - v(6) + v(5) - v(4); if (Math.abs(p.axes[3] || 0) > .3) zIn -= p.axes[3]; if (zIn) this.cross = true; }
      if (session) for (const src of session.inputSources || []) if (src.handedness === 'right' && src.gamepad) { const ay = src.gamepad.axes[3] || 0; if (Math.abs(ay) > .3) zIn -= ay; }
      if (input.keys && (input.keys.has('Equal') || input.keys.has('NumpadAdd'))) zIn += 0; // stepped by keydown instead
      if (zIn) this.zoomBy(Math.exp(zIn * dt * 1.8));
      if (this.vr) this.renderVR(); else if (this.dirty || this.cross) this.renderFull();
      this.dirty = false;
    }
    this.miniT -= dt; if (this.miniT <= 0) { this.miniT = .1; this.renderMini(); }
    this.updateMarker(dt);
  }
  updateMarker(dt) {
    const m = this.marker; if (!m) return; m.grp.visible = !!this.pin;
    if (!this.pin) return;
    if (!m.grp.userData.at || m.grp.userData.at.x !== this.pin.x || m.grp.userData.at.z !== this.pin.z) { m.grp.position.set(this.pin.x, height(this.pin.x, this.pin.z), this.pin.z); m.grp.userData.at = { ...this.pin }; }
    const t = (this._t = (this._t || 0) + dt);
    m.pin.rotation.y = t * 1.6; m.pin.position.y = 1.6 + Math.sin(t * 2.2) * .18; m.gem.position.y = m.pin.position.y + 1.18;
    const k = (t * .7) % 1; m.ring2.scale.setScalar(1 + k * 2.2); m.ring2.material.opacity = .7 * (1 - k);
    m.ring.material.opacity = .55 + Math.sin(t * 3) * .15;
    const d = Math.hypot(this.player.x - this.pin.x, this.player.z - this.pin.z);
    // the beam thins out up close so it doesn't fill the view
    const near = Math.min(1, Math.max(0, (d - 4) / 30)); m.beam.material.opacity = .15 + .45 * near; m.core.material.opacity = .3 + .6 * near;
    if (d < 3.5 && !this.open) { this.pin = null; this.toast('You reached your waypoint'); this.onPin && this.onPin(null); }
  }
}
