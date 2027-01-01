// Wildmere — main game: setup, exploring, story, menus, VR.
import * as THREE from 'three';
import { SPECIES, MOVES, ITEMS, TRAINERS, STORY, STARTERS, ZONES, TYPE_COLORS } from './data.js';
import { buildWorld, resolveCollision, addPerson, TOWNS, PATCHES, windU, height, pathDist, LAKE } from './world.js';
import { buildCreature, animateCreature, buildPerson, animatePerson, buildPod, setFlash, M, setNight, setSun, HQ } from './models.js';
import { makeMon, stats, nameOf, healAll, movesFor, xpForLevel } from './mon.js';
import { Stage, runBattle } from './battle.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Saves } from './save.js';
import { WorldMap } from './map.js';
import { patchFog, setupFX } from './fx.js';
import { loadMH } from './mhperson.js';
patchFog();

export const UPDATE = 222;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- settings --------------------------------------------------------------------
const SETTINGS_KEY = 'wildmere-settings';
let settings = { layout: 'auto', quality: 'auto', music: .5, sound: .7, invert: false, vrq: 'auto' };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (e) { }
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { } };
const mobile = /Android|iPhone|iPad|Quest|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
const quality = settings.quality === 'auto' ? (mobile ? 0 : 1) : settings.quality === 'high' ? 1 : 0;
if (!['auto', 'light', 'full'].includes(settings.vrq)) settings.vrq = 'auto';
// the original Quest (Quest 1) has a much weaker chip and a 72 Hz screen. Its browser says "Quest" with no number
// (Quest 2 and 3 say so), and its graphics chip is an Adreno 540 (Quest 2 and 3 have 650 and 740).
const QUEST1 = (() => { const ua = navigator.userAgent || ''; if (!/Quest|OculusBrowser/i.test(ua) || /Quest ?(2|3|Pro)/i.test(ua)) return false;
  try { const gl = document.createElement('canvas').getContext('webgl'), d = gl && gl.getExtension('WEBGL_debug_renderer_info'), r = d ? String(gl.getParameter(d.UNMASKED_RENDERER_WEBGL)) : '';
    if (/Adreno[^0-9]*540/.test(r)) return true; if (/Adreno[^0-9]*(6|7)\d\d/.test(r)) return false; } catch (e) { }
  return true; })();

// ---------- renderer ------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, quality ? 1.75 : 1.35));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
$('app').prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, .1, 440);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const hemi = new THREE.HemisphereLight('#d6ecff', '#6a7a3a', 1.1); scene.add(hemi);
// a soft warm fill from just above the camera toward the ranger, only at dusk and after dark, the way a game camera
// carries a little light with it: faces and clothes keep their colour instead of sinking into black shadow
const camFill = new THREE.DirectionalLight('#ffe6cc', 0); scene.add(camFill); scene.add(camFill.target);
const sun = new THREE.DirectionalLight('#ffe9c8', 2.6); sun.castShadow = true;
sun.shadow.mapSize.set(quality ? 2048 : 1024, quality ? 2048 : 1024);
const SC = 38; Object.assign(sun.shadow.camera, { left: -SC, right: SC, top: SC, bottom: -SC, near: 1, far: 220 });
sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
scene.add(sun); scene.add(sun.target);
const SUN_DIR = V(.5, .6, .3).normalize();
const shX = V(), shY = V(), shZ = V(), shF = V();
const LIGHT_DIR = SUN_DIR.clone();

// ---------- systems ---------------------------------------------------------------------------
$('loadmsg').textContent = 'Growing the tall grass...';
const audio = new Audio(); audio.setVolume(settings.sound); audio.setMusic(settings.music);
const ui = new UI(audio); scene.add(ui.panel);
const input = new Input(); input.layout = settings.layout;
const saves = new Saves();
const world = buildWorld(scene, quality);
// lighting and surface effects (generated normal, roughness and occlusion maps; lake mirror and bloom on Sharper)
const fx = setupFX({ renderer, scene, camera, world, quality });

// ---------- headset graphics -------------------------------------------------------------------------------------
// three steps: 0 light (where the original Quest starts), 1 medium, 2 full. Light drops the sun's shadow pass (it
// draws the whole scene a second time), draws less far, thins far grass, leaves the finest Wildkin details and far
// people's small add-ons off, and renders a little under full size with the edges of the view shaded at lower
// detail. With the setting on Auto the step moves down when frames run late and back up when there is room.
const HQ_FAR = [150, 260, 440], HQ_SMALL = [60, 110, 170], HQ_SCALE = [.75, .9, 1], HQ_FOV = [1, .5, 0];
const hqStart = () => settings.vrq === 'light' ? 0 : settings.vrq === 'full' ? 2 : QUEST1 ? 0 : 1;
const hq = { tier: 2, t: 0, n: 0, good: 0, wait: 0 };
function applyHQ(t) {
  hq.tier = t; HQ.tier = t; sun.castShadow = t > 0; camera.far = HQ_FAR[t]; camera.updateProjectionMatrix();
  // the light step pulls the haze in so the shorter view ends in mist rather than a hard edge
  if (scene.fog) { scene.fog.near = t ? 80 : 45; scene.fog.far = t ? 300 : 140; }
  if (t && world.chunks) world.chunks.forEach(m => { m.visible = true; });
  // the sky, stars and sun sit inside the (shorter) view distance so the light step never shows a black sky
  hq.skyK = Math.min(1, HQ_FAR[t] * .9 / 400); world.sky.scale.setScalar(hq.skyK); starGroup.scale.setScalar(hq.skyK); world.sunSprite.scale.setScalar(120 * hq.skyK);
  world.clouds.forEach(c => { c.visible = t > 0; });
  if (renderer.xr.isPresenting) { try { renderer.xr.setFoveation(HQ_FOV[t]); } catch (e) { } }
}
function leaveHQ() { applyHQ(2); }
// on Auto, watch the frame time in the headset: the original Quest shows 72 frames a second (13.9 ms each)
function watchHQ(dt) {
  if (!renderer.xr.isPresenting || settings.vrq !== 'auto') return;
  if (hq.wait > 0) { hq.wait -= dt; return; }
  hq.t += dt; hq.n++; if (hq.t < 2) return;
  const avg = hq.t / hq.n, budget = 1 / 72; hq.t = 0; hq.n = 0;
  if (avg > budget * 1.12 && hq.tier > 0) { applyHQ(hq.tier - 1); hq.good = 0; hq.wait = 3; }
  else if (avg < budget * .82 && hq.tier < 2) { if (++hq.good >= 3) { applyHQ(hq.tier + 1); hq.good = 0; hq.wait = 3; } }
  else hq.good = 0;
}
addEventListener('resize', () => fx.resize(innerWidth, innerHeight));
// the world map: full map screen with zoom and a waypoint pin, a corner minimap, and the pin standing in the world
const wmap = new WorldMap({ scene, springs: world.springs, onToast: (t) => ui && ui.toast(t) });
wmap.onPin = (p) => { const s = G.state; if (s) s.waypoint = p ? { x: p.x, z: p.z } : null; };
wmap.onMiniTap = () => openMap();
async function openMap(fromMenu) {
  if (wmap.open || (mode !== 'world')) return; if (!fromMenu && (busy || ui.active())) return;
  const was = busy; busy = true; audio.blip && audio.blip();
  await wmap.show(renderer.xr.isPresenting, camera);
  busy = fromMenu ? was : false;
}
const G = { scene, camera, world, ui, audio, state: null, stage: null };
const stage = new Stage(G); G.stage = stage;

// ---------- player, follower, NPCs ---------------------------------------------------------------
// the realistic bodies load first (a few seconds at most); if they can't, everyone keeps the old figures
{ const lm = document.getElementById('loadmsg'); if (lm) lm.textContent = 'Getting everyone ready...'; }
await Promise.race([loadMH(new URL('../people/', import.meta.url).href), new Promise(r => setTimeout(r, 12000))]).catch(() => {});
const player = buildPerson('player'); scene.add(player.root);
const P = { pos: V(-16, 0, 137), vel: V(), heading: Math.PI, speed: 0 };
let follower = null; // {rig, sp, pos, heading}
let camYaw = 0, camPitch = .32, camDist = 7.5, lastLook = 0, camLookY = 0;
const camCur = { pos: V(0, 40, 200), look: V(0, 0, 120) };
const camWant = { pos: V(), look: V() };

const npcDefs = [
  { id: 'mom', look: 'mom', x: -12.5, z: 136.5, ry: Math.PI * .8, talk: (s) => s.flags.starter ? ['Your partner looks so happy! Do not forget to rest at the spring.', 'Come home safe, okay?'] : ['Dr. Hazel was looking for you!', 'Her field lab is the round building with the glass dome, east of the spring.'] },
  { id: 'hazel', look: 'hazel', x: 10.2, z: 115.6, ry: -Math.PI / 2, talk: null },
  { id: 'kid', look: 'kid', x: -2, z: 128, ry: 0, wander: 4, talk: () => ['I saw a wild Fluffin bounce right out of the tall grass!', 'You have to walk through the grass to find them.'] },
  { id: 'elder', look: 'elder', x: 10, z: 140, ry: Math.PI, talk: (s) => ['The springs of Wildmere have always kept rangers and Wildkin healthy.', 'Lately some have gone quiet. Strange times.', 'And keep an eye on the grass after dark. Some Wildkin, like the little Gloamkit, only come out at night.'] },
  { id: 'c_elder', look: 'elder', x: -16, z: -104, ry: 0, talk: (s) => s.flags.crest1 ? ['The Cobble Crest! Bram does not hand those out lightly.', 'Your next Warden is Maren, on the dock at Glassmere. Her Wildkin love the water, so Volt and Leaf moves help.'] : ['Warden Bram uses Stone Wildkin. Tide and Leaf moves crack stone easily.'] },
  { id: 'c_kid', look: 'kid', x: 6, z: -122, ry: 0, wander: 5, talk: () => ['Up the east road is Rimecrest. It snows up there all year!', 'The Wildkin there are really strong.'] },
  { id: 'trader', look: 'trader', x: 12, z: -112.6, ry: 0, talk: null, shop: true },
  { id: 'lake', look: 'picnic', x: 70, z: 80, ry: Math.PI / 2, talk: () => ['Glassmere is so calm. Puddlop croak along the shore at dusk.', 'I once saw a Driblet slide right past my blanket!', 'Warden Maren keeps the dock just up the shore. She only battles rangers who hold a Crest.'] },
  { id: 'lyle', look: 'camper', x: 4, z: 58, ry: Math.PI * .1, trainer: 'lyle' },
  { id: 'ivy', look: 'picnic', x: -2, z: 22, ry: Math.PI * .7, trainer: 'ivy' },
  { id: 'dorran', look: 'hiker', x: 16, z: -48, ry: Math.PI * 1.4, trainer: 'dorran' },
  { id: 'grunt1', look: 'grunt', x: -110, z: -16, ry: Math.PI * .35, trainer: 'grunt1' },
  { id: 'bram', look: 'warden', x: 0, z: -164, ry: 0, trainer: 'bram' },
  { id: 'pell', look: 'camper', x: 62, z: 96, ry: Math.PI * .75, trainer: 'pell' },
  { id: 'maren', look: 'maren', x: 79, z: 90.5, ry: -2.45, trainer: 'maren' },
  { id: 'tavi', look: 'rival', x: 2, z: -6, ry: 0, trainer: 'tavi', hiddenUntil: 'starter' },
];
const npcs = npcDefs.map(d => { const p = addPerson(scene, d.look, d.x, d.z, d.ry); return { ...d, rig: p, home: V(d.x, 0, d.z), pos: V(d.x, height(d.x, d.z), d.z), target: null, wait: Math.random() * 3 }; });
npcs.forEach(n => n.trainer && G.world.colliders.push({ x: n.x, z: n.z, r: .5, npc: n }));
// exclamation bubble
const bubbleTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 60, 50, 0, 7); g.fill(); g.fillStyle = '#e0453a'; g.font = 'bold 80px Nunito, sans-serif'; g.textAlign = 'center'; g.fillText('!', 64, 88); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTex, depthTest: false })); bubble.scale.setScalar(.8); bubble.visible = false; bubble.renderOrder = 998; scene.add(bubble);

// ambient creatures that just live in town
const ambient = [['fluffin', -4, 130, 5], ['chirplet', 14, 128, 4], ['pebbuck', 6, -126, 5], ['puddlop', 68, 74, 4], ['glimfly', -96, -6, 6], ['frostling', 100, -150, 6]].map(([sp, x, z, r]) => {
  const c = buildCreature(sp); c.root.scale.setScalar(.75); c.root.position.set(x, height(x, z), z); scene.add(c.root); c.canNap = true; c.napAfter = 7 + Math.random() * 4;
  return { c, home: V(x, 0, z), r, pos: V(x, 0, z), target: null, wait: Math.random() * 2, heading: 0 };
});

// falling leaves that drift down near trees around you
const leafSys = (() => {
  const N = 90; const g = new THREE.PlaneGeometry(.16, .1); g.translate(0, 0, 0);
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .8 });
  const im = new THREE.InstancedMesh(g, mat, N); im.frustumCulled = false; scene.add(im);
  const cols = ['#e8922f', '#d9642a', '#f2cf5a', '#c9452a', '#7fbf4a'].map(c => new THREE.Color(c));
  const L = []; for (let i = 0; i < N; i++) { L.push({ p: V(0, -99, 0), v: V(), r: Math.random() * 6, spin: 1 + Math.random() * 3, life: 0 }); im.setColorAt(i, cols[i % cols.length]); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = V(1, 1, 1);
  let near = [], scanT = 0;
  return (dt, center) => {
    scanT -= dt;
    if (scanT < 0) { scanT = 1; near = (world.treeSpots || []).filter(t => Math.abs(t[0] - center.x) < 30 && Math.abs(t[1] - center.z) < 30); }
    L.forEach((l, i) => {
      l.life -= dt;
      if (l.life <= 0 || l.p.y < height(l.p.x, l.p.z)) {
        if (near.length && Math.random() < .5) { const t = near[Math.floor(Math.random() * near.length)]; l.p.set(t[0] + (Math.random() - .5) * 3, height(t[0], t[1]) + 3 + Math.random() * 2 * t[2], t[1] + (Math.random() - .5) * 3); l.life = 6 + Math.random() * 6; }
        else { l.p.y = -99; l.life = Math.random() * 3; }
        l.v.set(.4 + Math.random() * .3, -.45 - Math.random() * .3, .25);
      }
      if (l.p.y > -50) { l.r += l.spin * dt; l.p.addScaledVector(l.v, dt); l.p.x += Math.sin(l.r * 1.3) * dt * .6; }
      e.set(l.r, l.r * .7, Math.sin(l.r) * .8); q.setFromEuler(e); m4.compose(l.p, q, one); im.setMatrixAt(i, m4);
    });
    im.instanceMatrix.needsUpdate = true;
  };
})();

// ---------- time of day: morning, golden afternoon, sunset, starry night ----------------------------
let NIGHT = 0;
const DAY = { t: .12, len: 1440 }; // one full day = 24 real minutes
const starGroup = (() => {
  const n = 1100, pos = new Float32Array(n * 3); const r = 370;
  for (let i = 0; i < n; i++) { const u = Math.random(), th = Math.random() * Math.PI * 2, y = .05 + u * .95, rr = Math.sqrt(1 - y * y); pos[i * 3] = Math.cos(th) * rr * r; pos[i * 3 + 1] = y * r; pos[i * 3 + 2] = Math.sin(th) * rr * r; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  pts.renderOrder = -2; scene.add(pts); return pts;
})();
{ const q = typeof location !== 'undefined' && location.search ? new URLSearchParams(location.search).get('hq') : null; if (q !== null && /^[012]$/.test(q)) applyHQ(+q); }
const fireflies = (() => {
  const N = 70; const im = new THREE.InstancedMesh(new THREE.SphereGeometry(.06, 8, 6), new THREE.MeshBasicMaterial({ color: '#e8ff8a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), N);
  im.frustumCulled = false; scene.add(im);
  const F = []; for (let i = 0; i < N; i++) F.push({ base: V(), ph: Math.random() * 6.28, sp: .5 + Math.random(), life: 0 });
  const m4 = new THREE.Matrix4(), p = V(), q = new THREE.Quaternion(), sc = V(1, 1, 1);
  const ff = (dt, center, night) => { ff.on = night > .3;
    im.material.opacity = night * .95; im.visible = night > .02;
    if (!im.visible) return;
    F.forEach((f, i) => {
      f.life -= dt;
      if (f.life <= 0) { const a = Math.random() * 6.28, r = 3 + Math.random() * 22; f.base.set(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r); f.base.y = height(f.base.x, f.base.z) + .4 + Math.random() * 1.6; f.life = 4 + Math.random() * 6; }
      f.ph += dt * f.sp;
      p.set(f.base.x + Math.sin(f.ph * 1.3) * .8, f.base.y + Math.sin(f.ph * 2.1) * .3, f.base.z + Math.cos(f.ph) * .8); (f.cur || (f.cur = V())).copy(p);
      const blink = .4 + .6 * Math.max(0, Math.sin(f.ph * 3 + i));
      sc.setScalar(blink); m4.compose(p, q, sc); im.setMatrixAt(i, m4);
    });
    im.instanceMatrix.needsUpdate = true;
  };
  ff.list = F; return ff;
})();
// daytime butterflies: soft rounded wings that flap, drift and settle near the player
const butterflies = (() => {
  const N = mobile ? 10 : 16;
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.bezierCurveTo(.08, .16, .34, .3, .42, .16);
  wingShape.bezierCurveTo(.48, .05, .3, -.02, .22, -.03);
  wingShape.bezierCurveTo(.34, -.1, .32, -.28, .18, -.28);
  wingShape.bezierCurveTo(.08, -.28, .02, -.12, 0, 0);
  const wg = new THREE.ShapeGeometry(wingShape, 10);
  wg.computeBoundingBox(); const bb = wg.boundingBox, uv = wg.attributes.uv, wp = wg.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (wp.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (wp.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
  const pals = [['#ff9a3c', '#ffd27a', '#5a2a10'], ['#6fb8ff', '#d8f0ff', '#1d3a6a'], ['#fff3a8', '#ffffff', '#b08a2a'], ['#d68cff', '#ffd6f4', '#4a2266'], ['#ff6f8a', '#ffe0e6', '#5a1828']];
  const mats = pals.map(([a, b, e]) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
    if (g && g.createRadialGradient) {
      const gr = g.createRadialGradient(4, 40, 2, 10, 36, 70); gr.addColorStop(0, b); gr.addColorStop(.55, a); gr.addColorStop(1, e);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(255,255,255,.85)'; [[44, 22, 4], [50, 34, 3], [36, 50, 3]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill(); });
    }
    return new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide, roughness: .6, emissive: a, emissiveIntensity: .12 });
  });
  const bodyG = new THREE.CapsuleGeometry(.025, .16, 4, 8); bodyG.rotateX(Math.PI / 2);
  const bodyM = new THREE.MeshStandardMaterial({ color: '#2b2230', roughness: .5 });
  const B = [];
  for (let i = 0; i < N; i++) {
    const g = new THREE.Group(); const m = mats[i % mats.length];
    g.add(new THREE.Mesh(bodyG, bodyM));
    const L = new THREE.Group(), R = new THREE.Group();
    const wl = new THREE.Mesh(wg, m); wl.rotation.x = -Math.PI / 2; wl.position.z = .02; L.add(wl);
    const wr = new THREE.Mesh(wg, m); wr.rotation.x = -Math.PI / 2; wr.scale.x = -1; wr.position.z = .02; R.add(wr);
    g.add(L, R); g.scale.setScalar(.32 + Math.random() * .16); g.visible = false; scene.add(g); // a real butterfly's size: about a hand across
    B.push({ g, L, R, pos: V(), tgt: V(), ph: Math.random() * 6.28, rest: 0, life: 0, sp: 1.2 + Math.random() * .8 });
  }
  const dir = V();
  const bf = (dt, center, night) => {
    const on = night < .5;
    B.forEach((b, i) => {
      if (!on) { b.g.visible = false; b.life = 0; return; }
      if (b.life <= 0 || b.pos.distanceToSquared(center) > 900) {
        const a = Math.random() * 6.28, r = 5 + Math.random() * 18;
        b.pos.set(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r);
        if (Math.hypot(b.pos.x - LAKE.x, b.pos.z - LAKE.z) < LAKE.r) b.pos.x += LAKE.r * 2;
        b.pos.y = height(b.pos.x, b.pos.z) + .6 + Math.random() * 1.2; b.tgt.copy(b.pos); b.life = 8 + Math.random() * 10; b.rest = 0;
      }
      b.life -= dt; b.g.visible = true;
      // scatter when the player walks close
      const near = Math.hypot(b.pos.x - center.x, b.pos.z - center.z) < 1.6;
      if (b.rest > 0 && !near) { b.rest -= dt; } else {
        if (near) b.rest = 0;
        if (b.pos.distanceTo(b.tgt) < .3) {
          b.tgt.set(b.pos.x + (Math.random() - .5) * 5, 0, b.pos.z + (Math.random() - .5) * 5);
          const gy = height(b.tgt.x, b.tgt.z);
          if (Math.random() < .3 && !near) { b.tgt.y = gy + .15; b.landing = true; } else { b.tgt.y = gy + .5 + Math.random() * 1.5; b.landing = false; }
        }
        dir.subVectors(b.tgt, b.pos); const d = dir.length();
        if (d < .3 && b.landing) { b.rest = 2 + Math.random() * 4; b.landing = false; }
        dir.normalize(); b.pos.addScaledVector(dir, Math.min(d, b.sp * (near ? 2.2 : 1) * dt));
        b.pos.y += Math.sin(b.ph * 1.7) * dt * .5;
        b.g.rotation.y = Math.atan2(dir.x, dir.z);
      }
      b.ph += dt * (b.rest > 0 ? 2 : 14 + i % 4);
      const flap = b.rest > 0 ? .9 + Math.sin(b.ph) * .25 : Math.sin(b.ph) * 1.05 + .25;
      b.L.rotation.z = flap; b.R.rotation.z = -flap;
      // keep clear of the camera: one drifting right in front of the lens would fill the screen, so it veers off and fades
      const cd = b.pos.distanceTo(camera.position); if (cd < 2.2) { dir.subVectors(b.pos, camera.position).normalize(); b.pos.addScaledVector(dir, (2.2 - cd) * Math.min(1, dt * 3)); b.tgt.addScaledVector(dir, .5); }
      b.g.visible = cd > 1.1;
      b.g.position.copy(b.pos);
    });
  };
  bf.list = B; return bf;
})();
const nightMats = { win: M('#ffe7a8', { emissive: '#ffcf6a', ei: .35, rough: .2 }), lamp: M('#fff1c0', { emissive: '#ffd27a', ei: 1.3 }) };
const C = (h) => new THREE.Color(h);
const SKY = {
  day: [C('#2f7fd8'), C('#a8d8ff'), C('#ffe2b8')], dusk: [C('#3a4a8f'), C('#f2a37a'), C('#ffb46a')], night: [C('#050a1e'), C('#101c44'), C('#24305c')],
};
const tc = [V(), V(), V()].map(() => new THREE.Color());
function applyTime(t) {
  // sun is up for 70% of the day, night is the last 30%
  const a = t < .7 ? (t / .7) * Math.PI : Math.PI + ((t - .7) / .3) * Math.PI;
  const sunDir = V(Math.cos(a) * .82, Math.sin(a), .38).normalize();
  const elev = sunDir.y;
  const day = THREE.MathUtils.smoothstep(elev, -.12, .28);
  const dusk = Math.exp(-Math.pow(elev / .2, 2));
  const night = 1 - THREE.MathUtils.smoothstep(elev, -.22, .02); NIGHT = night; setNight(night); setSun(sunDir);
  for (let i = 0; i < 3; i++) { tc[i].copy(SKY.night[i]).lerp(SKY.day[i], day).lerp(SKY.dusk[i], dusk * .85); }
  const u = world.sky.material.uniforms; u.top.value.copy(tc[0]); u.mid.value.copy(tc[1]); u.bot.value.copy(tc[2]); u.sun.value.copy(sunDir);
  scene.fog.color.copy(tc[1]).lerp(tc[2], .45);
  LIGHT_DIR.copy(elev > -.05 ? sunDir : sunDir.clone().negate());
  if (LIGHT_DIR.y < .15) LIGHT_DIR.y = .15; LIGHT_DIR.normalize();
  SUN_DIR.copy(sunDir);
  sun.color.copy(C('#ffe9c8')).lerp(C('#ff9a5a'), dusk * .8); if (elev < -.05) sun.color.set('#9fb8ff');
  sun.intensity = elev > -.05 ? 2.6 * Math.max(.18, day) : .55;
  hemi.color.copy(C('#20305a')).lerp(C('#d6ecff'), day); hemi.groundColor.copy(C('#1a2420')).lerp(C('#6a7a3a'), day);
  hemi.intensity = .55 + .55 * day;
  camFill.intensity = .55 * (1 - day) + .2 * dusk;
  starGroup.material.opacity = night * .95;
  world.horizon.children.forEach(m => m.material.color.copy(C('#2a3458')).lerp(C('#ffffff'), day).lerp(C('#e0a890'), dusk * .5));
  world.sunSprite.material.opacity = Math.max(0, Math.min(1, (elev + .08) * 5));
  world.sunSprite.material.color.copy(C('#ffffff')).lerp(C('#ffb070'), dusk);
  world.cloudMats[0].emissive.copy(C('#ffffff')).lerp(C('#ffc0a0'), dusk).multiplyScalar(.25 + .75 * day);
  world.cloudMats[1].emissive.copy(C('#c8d2e0')).lerp(C('#c07a8a'), dusk).multiplyScalar(.2 + .8 * day);
  nightMats.win.emissiveIntensity = .35 + night * 1.6; nightMats.lamp.emissiveIntensity = 1.3 + night * 2.2;
  renderer.toneMappingExposure = 1.05 + night * .25;
  return night;
}

// ---------- state -----------------------------------------------------------------------------------
function newState(name) {
  return {
    v: 1, name, slot: 1, pos: { x: -16, z: 137 }, heading: Math.PI, team: [], box: [], bag: { pod: 0, salve: 0, tonic: 0, glowpod: 0, sprig: 0 }, coins: 300,
    flags: {}, beaten: [], crests: [], dex: { seen: [], caught: [] }, playtime: 0, respawn: { x: -8, z: 125.5 }, update: UPDATE, waypoint: null,
  };
}
// older or damaged saves: fill anything missing with a starting value, never throw anything away
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
function fixMon(m) {
  if (!m || typeof m !== 'object' || !SPECIES[m.sp]) return;
  if (!fin(m.lvl) || m.lvl < 1) m.lvl = 1; m.lvl = Math.min(60, Math.round(m.lvl));
  if (!fin(m.xp)) m.xp = xpForLevel(m.lvl);
  if (!Array.isArray(m.moves)) m.moves = [];
  m.moves = m.moves.filter(id => MOVES[id]); if (!m.moves.length) m.moves = movesFor(m.sp, m.lvl);
  const mh = stats(m).maxhp; if (!fin(m.hp)) m.hp = mh; m.hp = Math.max(0, Math.min(mh, Math.round(m.hp)));
  if (!m.uid) m.uid = 'm' + Math.floor(Math.random() * 1e9);
}
function migrate(d) {
  if (!d || typeof d !== 'object') return null;
  const base = newState(typeof d.name === 'string' && d.name ? d.name : 'Ranger');
  for (const k of Object.keys(base)) if (d[k] === undefined || d[k] === null) d[k] = base[k];
  if (typeof d.name !== 'string') d.name = String(d.name);
  for (const k of ['team', 'box', 'beaten', 'crests']) if (!Array.isArray(d[k])) d[k] = [];
  if (typeof d.flags !== 'object' || Array.isArray(d.flags)) d.flags = {};
  d.bag = Object.assign({}, base.bag, typeof d.bag === 'object' ? d.bag : {});
  for (const k of Object.keys(d.bag)) if (!fin(d.bag[k]) || d.bag[k] < 0) d.bag[k] = 0;
  d.dex = Object.assign({ seen: [], caught: [] }, typeof d.dex === 'object' ? d.dex : {});
  if (!Array.isArray(d.dex.seen)) d.dex.seen = []; if (!Array.isArray(d.dex.caught)) d.dex.caught = [];
  if (!d.pos || !fin(d.pos.x) || !fin(d.pos.z)) d.pos = base.pos;
  if (!d.respawn || !fin(d.respawn.x) || !fin(d.respawn.z)) d.respawn = base.respawn;
  if (!fin(d.coins)) d.coins = base.coins; if (!fin(d.playtime)) d.playtime = 0; if (!fin(d.heading)) d.heading = Math.PI;
  if (d.waypoint && !(fin(d.waypoint.x) && fin(d.waypoint.z))) d.waypoint = null;
  d.team.forEach(fixMon); d.box.forEach(fixMon);
  // a creature this version doesn't know stays saved in the Box instead of the team
  for (let i = d.team.length - 1; i >= 0; i--) if (!d.team[i] || !SPECIES[d.team[i].sp]) d.box.push(d.team.splice(i, 1)[0]);
  return d;
}
const known = (list) => list.filter(m => m && SPECIES[m.sp]);
let mode = 'title'; let busy = false; let slotN = 1; let lastSave = 0;
const S = () => G.state;

function areaName(x, z) {
  for (const t of Object.values(TOWNS)) if (Math.hypot(x - t.x, z - t.z) < t.r + 6) return t.name;
  if (Math.hypot(x - 100, z - 60) < 60) return 'Glassmere';
  if (Math.hypot(x + 95, z) < 60) return 'Duskwood';
  if (Math.hypot(x - 100, z + 150) < 70) return 'Rimecrest Slope';
  return 'Mossy Trail';
}
function refreshHud() {
  const s = S(); if (!s) return;
  $('hudArea').textContent = areaName(P.pos.x, P.pos.z);
  $('hudCoins').textContent = s.coins;
  $('hudCrests').textContent = s.crests.length + '/8';
  $('hudTeam').innerHTML = s.team.map(m => { const f = m.hp / stats(m).maxhp; return `<i title="${esc(nameOf(m))}" style="--f:${f};--c:${TYPE_COLORS[SPECIES[m.sp].types[0]]}"></i>`; }).join('');
}

// ---------- follower ----------------------------------------------------------------------------------
function setFollower() {
  const s = S(); const lead = s && s.team.find(m => m.hp > 0);
  if (follower && (!lead || follower.sp !== lead.sp)) { scene.remove(follower.rig.root); follower = null; }
  if (lead && !follower) {
    const r = buildCreature(lead.sp); r.root.scale.setScalar(.78); scene.add(r.root);
    r.canNap = true; r.napAfter = 22 + Math.random() * 10;
    follower = { rig: r, sp: lead.sp, pos: P.pos.clone().add(V(Math.sin(P.heading) * -1.8, 0, Math.cos(P.heading) * -1.8)), heading: P.heading };
    r.root.position.copy(follower.pos);
  }
}

// ---------- saving ------------------------------------------------------------------------------------
async function doSave(quiet) {
  const s = S(); if (!s) return;
  s.pos = { x: P.pos.x, z: P.pos.z }; s.heading = P.heading; s.update = UPDATE;
  const where = await saves.save(slotN, s); lastSave = performance.now();
  if (!quiet) ui.toast(where === 'account' ? 'Saved to your account' : 'Saved on this device');
}
addEventListener('visibilitychange', () => { if (document.hidden && mode === 'world' && !busy) doSave(true); });

// ---------- title & slots -------------------------------------------------------------------------------
$('ver').textContent = 'Update ' + UPDATE;
function show(id, on) { $(id).classList.toggle('hide', !on); }
async function openSlots() {
  audio.init(); goFullscreen();
  show('title', false); show('slots', true);
  $('slotMode').textContent = saves.ready ? (saves.mode === 'account' ? 'Saving to your Claude account' : 'Saving on this device') : 'Connecting to your account...';
  const list = (await saves.list()).map(d => { try { return migrate(d); } catch (e) { return d; } });
  $('slotMode').textContent = saves.mode === 'account' ? 'Saving to your Claude account' : 'Saving on this device';
  const box = $('slotList'); box.innerHTML = '';
  list.forEach((d, i) => {
    const n = i + 1; const el = document.createElement('div'); el.className = 'slot';
    if (d) {
      const t = Math.floor((d.playtime || 0) / 60); const h = Math.floor(t / 60), mi = t % 60;
      el.innerHTML = `<div class="sn">Slot ${n}</div><div class="snm">${esc(d.name)}</div><div class="sinfo">${d.crests.length} Crest${d.crests.length === 1 ? '' : 's'} · ${d.dex.caught.length} caught · ${h}h ${mi}m</div><div class="steam">${known(d.team).map(m => `<span style="background:${TYPE_COLORS[SPECIES[m.sp].types[0]]}">${esc(nameOf(m))} ${m.lvl}</span>`).join('')}</div><div class="sbtns"><button class="go">Continue</button><button class="del">Delete</button></div>`;
      el.querySelector('.go').onclick = () => startGame(n, d);
      el.querySelector('.del').onclick = () => confirmBox(`Delete ${d.name}'s journey in slot ${n}? This can't be undone.`, async () => { await saves.remove(n); openSlots(); });
    } else {
      el.innerHTML = `<div class="sn">Slot ${n}</div><div class="snm empty">Empty</div><div class="sbtns"><button class="go">New journey</button></div>`;
      el.querySelector('.go').onclick = () => newGame(n);
    }
    box.appendChild(el);
  });
  slotFocus = 0; focusSlots();
}
let slotFocus = 0;
function focusSlots() { const bs = [...document.querySelectorAll('#slots button')]; bs.forEach((b, i) => b.classList.toggle('kf', i === slotFocus)); }
let confirmFocus = 0;
// the highlighted button in the delete box, for controllers and keyboards (drawn only once one is used)
function markConfirm() { const on = input.usingPad || !input.usingTouch; [['confirmNo', 0], ['confirmYes', 1]].forEach(([id, k]) => { $(id).style.outline = on && confirmFocus === k ? '4px solid #ffd25a' : ''; $(id).style.outlineOffset = '2px'; }); }
function confirmBox(text, yes) {
  $('confirmText').textContent = text; show('confirm', true);
  confirmFocus = 0; markConfirm();
  $('confirmYes').onclick = () => { show('confirm', false); yes(); };
  $('confirmNo').onclick = () => show('confirm', false);
}
function newGame(n) {
  $('nameInput').value = ''; show('slots', false); show('namebox', true); setTimeout(() => $('nameInput').focus(), 50);
  $('nameGo').onclick = () => { const v = $('nameInput').value.trim().slice(0, 12) || 'Ranger'; show('namebox', false); startGame(n, null, v); };
}
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('nameGo').click(); });
$('playBtn').onclick = () => openSlots();
$('slotBack').onclick = () => { show('slots', false); show('title', true); };
$('howBtn').onclick = () => show('help', true); $('helpClose').onclick = () => show('help', false);
$('setBtn').onclick = () => openSettingsHtml();
$('rotateOk').onclick = () => document.body.classList.add('rotdismiss');

function goFullscreen() {
  if (!mobile) return;
  const el = document.documentElement;
  try { const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : null; if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => { })).catch(() => { }); } catch (e) { }
}

async function startGame(n, data, name) {
  slotN = n; G.state = data ? migrate(data) : newState(name); G.state.slot = n;
  const s = S();
  restoreWorld(); wmap.pin = s.waypoint ? { x: s.waypoint.x, z: s.waypoint.z } : null;
  P.pos.set(s.pos.x, 0, s.pos.z); P.heading = s.heading || Math.PI; camYaw = P.heading + Math.PI;
  DAY.t = typeof s.time === 'number' ? s.time : .12;
  show('slots', false); show('hud', true); document.body.classList.add('playing');
  mode = 'world'; setFollower(); refreshHud(); updateNpcVisibility();
  camCur.pos.set(P.pos.x, 30, P.pos.z + 30);
  audio.music(musicFor());
  if (!data) await intro();
  else ui.toast(`Welcome back, ${s.name}!`);
}
// the world remembers what the player already did (springs the Hush had silenced, and so on)
function restoreWorld() {
  const s = S(); const sp = world.springs[2];
  if (s.flags.hush1 && sp && sp.quiet) { sp.water.material.color.set('#5fe0d0'); sp.water.material.emissive.set('#2ad0c0'); sp.water.material.emissiveIntensity = .7; sp.gem.material.emissive.set('#5fffe0'); sp.gem.material.emissiveIntensity = 1.5; sp.quiet = false; }
}
async function intro() {
  busy = true;
  await ui.say(STORY.intro);
  await ui.say(`${S().name}! Wake up! Dr. Hazel was looking for you this morning.`, { who: 'Mom' });
  busy = false; doSave(true);
}

// ---------- settings (HTML on title, menu in game) ------------------------------------------------------
function openSettingsHtml() {
  show('settings', true);
  const rows = [
    ['Controller buttons', 'layout', [['auto', 'Auto'], ['xbox', 'Xbox style (A bottom)'], ['nintendo', 'Nintendo style (A right)']]],
    ['Graphics', 'quality', [['auto', 'Auto'], ['low', 'Faster'], ['high', 'Sharper']]],
    ['Headset graphics', 'vrq', [['auto', 'Auto'], ['light', 'Light (original Quest)'], ['full', 'Full']]],
    ['Music', 'music', [[0, 'Off'], [.25, 'Low'], [.5, 'Medium'], [.8, 'High']]],
    ['Sound', 'sound', [[0, 'Off'], [.35, 'Low'], [.7, 'Medium'], [1, 'High']]],
    ['Camera up/down', 'invert', [[false, 'Normal'], [true, 'Inverted']]],
  ];
  $('setRows').innerHTML = rows.map(([label, key, opts]) => `<label>${label}<select data-k="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(settings[key]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('') + '<p class="small">Graphics changes apply the next time the game loads.</p>';
  $('setRows').querySelectorAll('select').forEach(sel => sel.onchange = () => {
    const k = sel.dataset.k; let v = sel.value; if (k === 'music' || k === 'sound') v = +v; if (k === 'invert') v = v === 'true';
    settings[k] = v; saveSettings(); applySettings();
  });
}
$('setClose').onclick = () => show('settings', false);
function applySettings() { input.layout = settings.layout; audio.setVolume(settings.sound); audio.setMusic(settings.music); }

// ---------- menus in game ------------------------------------------------------------------------------------
async function pauseMenu() {
  busy = true;
  for (; ;) {
    const s = S();
    const items = [{ label: 'Map', right: s.waypoint ? 'pin set' : '' }, { label: 'Team', right: s.team.length + '/6' }, { label: 'Field Journal', right: `${s.dex.caught.length} caught` }, { label: 'Bag' }, { label: 'Save' }, { label: 'Settings' }, { label: 'Controls' }];
    if (navigator.xr && !renderer.xr.isPresenting) items.push({ label: 'Enter VR' });
    if (renderer.xr.isPresenting) items.push({ label: 'Exit VR' });
    items.push({ label: 'Quit to title' });
    const i = await ui.choose(`${s.name} · ${s.coins} coins · ${s.crests.length} Crest${s.crests.length === 1 ? '' : 's'}`, items);
    const lab = items[i]?.label;
    if (i < 0) break;
    if (lab === 'Map') { await openMap(true); continue; }
    if (lab === 'Team') await teamMenu();
    else if (lab === 'Field Journal') await journal();
    else if (lab === 'Bag') await bagMenu();
    else if (lab === 'Save') { await doSave(false); }
    else if (lab === 'Settings') await settingsMenu();
    else if (lab === 'Controls') await ui.say(controlsText());
    else if (lab === 'Enter VR') { await enterVR(); break; }
    else if (lab === 'Exit VR') { renderer.xr.getSession()?.end(); break; }
    else if (lab === 'Quit to title') { await doSave(true); location.reload(); return; }
  }
  busy = false;
}
function controlsText() {
  return ['Move: left stick, WASD or arrow keys, or drag on the left side of the screen.',
    'Run: hold B on a controller, Shift on a keyboard, or the Run button. Camera: right stick, mouse drag or drag on the right side.',
    'Talk or confirm: A, Enter, Space or E. Back: B, Esc or X. Menu: Start, M or the menu button. Map: N, Select (View or minus) or tap the corner map; drag or use the stick to look around, pinch, scroll, +/- or triggers to zoom, tap or A to drop a waypoint pin.',
    'Quest VR: left stick moves, right stick turns, A or trigger confirms, B goes back, Y opens the menu, X opens the map.'];
}
async function teamMenu() {
  for (; ;) {
    const s = S();
    if (!s.team.length) { await ui.say('Your team is empty for now. Dr. Hazel in Fernhollow has a partner waiting for you.'); return; }
    const i = await ui.choose('Your team', s.team.map(m => ({ label: nameOf(m), sub: `Lv ${m.lvl} · ${m.hp}/${stats(m).maxhp} HP`, bar: m.hp / stats(m).maxhp, color: TYPE_COLORS[SPECIES[m.sp].types[0]] })));
    if (i < 0) return;
    const m = s.team[i]; const st = stats(m);
    const k = await ui.choose(`${nameOf(m)} · ${SPECIES[m.sp].types.join('/')} · Atk ${st.atk} Def ${st.def} Spd ${st.spd}`,
      [...m.moves.map(id => ({ label: MOVES[id].name, right: MOVES[id].pow ? `${MOVES[id].type} ${MOVES[id].pow}` : `${MOVES[id].type} status`, color: TYPE_COLORS[MOVES[id].type], disabled: false })), { label: 'Make leader' }, { label: 'About' }]);
    if (k === m.moves.length) { s.team.splice(i, 1); s.team.unshift(m); setFollower(); refreshHud(); ui.toast(`${nameOf(m)} now leads the team`); }
    if (k === m.moves.length + 1) await ui.say(SPECIES[m.sp].note);
  }
}
async function journal() {
  const s = S(); const all = Object.keys(SPECIES);
  await ui.choose(`Field Journal · seen ${s.dex.seen.length} · caught ${s.dex.caught.length}`, all.map((id, i) => {
    const seen = s.dex.seen.includes(id), caught = s.dex.caught.includes(id);
    return { label: `${String(i + 1).padStart(2, '0')} ${seen ? SPECIES[id].name : '?????'}`, right: caught ? 'Caught' : seen ? 'Seen' : '', color: seen ? TYPE_COLORS[SPECIES[id].types[0]] : null };
  }), { cols: 2 });
}
async function bagMenu() {
  for (; ;) {
    const s = S(); const ids = Object.keys(ITEMS);
    const i = await ui.choose('Bag', ids.map(id => ({ label: ITEMS[id].name, right: 'x' + (s.bag[id] || 0), sub: ITEMS[id].desc, disabled: !(s.bag[id] > 0) })));
    if (i < 0) return;
    const id = ids[i]; if (id === 'pod' || id === 'glowpod') { await ui.say(`Throw a ${ITEMS[id].name} during a battle with a wild Wildkin.`); continue; }
    const rev = id === 'sprig';
    const t = await ui.choose(`Use ${ITEMS[id].name} on?`, s.team.map(m => ({ label: nameOf(m), sub: m.hp <= 0 ? 'Fainted' : `${m.hp}/${stats(m).maxhp}`, bar: m.hp / stats(m).maxhp, disabled: rev ? m.hp > 0 : (m.hp <= 0 || m.hp >= stats(m).maxhp) })));
    if (t < 0) continue;
    const m = s.team[t]; s.bag[id]--;
    if (rev) m.hp = Math.max(1, Math.floor(stats(m).maxhp / 2)); else m.hp = Math.min(stats(m).maxhp, m.hp + (id === 'tonic' ? 60 : 25));
    audio.heal(); setFollower(); refreshHud();
    await ui.say(rev ? `${nameOf(m)} is back on its feet!` : `${nameOf(m)} feels better!`);
  }
}
async function settingsMenu() {
  for (; ;) {
    const lay = { auto: 'Auto', xbox: 'Xbox style', nintendo: 'Nintendo style' };
    const i = await ui.choose('Settings', [
      { label: 'Controller buttons', right: lay[settings.layout] },
      { label: 'Music', right: settings.music ? Math.round(settings.music * 100) + '%' : 'Off' },
      { label: 'Sound', right: settings.sound ? Math.round(settings.sound * 100) + '%' : 'Off' },
      { label: 'Camera up/down', right: settings.invert ? 'Inverted' : 'Normal' },
      { label: 'Graphics', right: { auto: 'Auto', low: 'Faster', high: 'Sharper' }[settings.quality] + ' (next load)' },
      { label: 'Headset graphics', right: { auto: 'Auto', light: 'Light', full: 'Full' }[settings.vrq] },
    ]);
    if (i < 0) return;
    if (i === 0) settings.layout = { auto: 'xbox', xbox: 'nintendo', nintendo: 'auto' }[settings.layout];
    if (i === 1) settings.music = [0, .25, .5, .8][([0, .25, .5, .8].indexOf(settings.music) + 1) % 4];
    if (i === 2) settings.sound = [0, .35, .7, 1][([0, .35, .7, 1].indexOf(settings.sound) + 1) % 4];
    if (i === 3) settings.invert = !settings.invert;
    if (i === 4) settings.quality = { auto: 'low', low: 'high', high: 'auto' }[settings.quality];
    if (i === 5) { settings.vrq = { auto: 'light', light: 'full', full: 'auto' }[settings.vrq]; if (renderer.xr.isPresenting) applyHQ(hqStart()); }
    saveSettings(); applySettings(); audio.confirm();
  }
}

// ---------- springs, shop, box ------------------------------------------------------------------------------------
async function useSpring(sp) {
  const s = S();
  if (sp.quiet && !s.flags.hush1) { await ui.say(['This spring has gone quiet. The water is still and gray.', 'Someone left boot prints all around it...']); return; }
  const i = await ui.choose('Rest Spring', [{ label: 'Rest and heal your team' }, { label: 'Open the Box', right: s.box.length + ' resting' }]);
  if (i === 0) {
    audio.music('rest'); healAll(s.team); s.respawn = { x: sp.x, z: sp.z + 3.2 };
    for (let k = 0; k < 4; k++) { stage.fx.burst(V(sp.x, height(sp.x, sp.z) + .8 + k * .4, sp.z), 'buff', 14, .6); await sleep(150); }
    setFollower(); refreshHud();
    await ui.say('Your team drank from the spring and feels fully rested!'); doSave(true);
  } else if (i === 1) await boxMenu();
}
async function boxMenu() {
  for (; ;) {
    const s = S();
    const i = await ui.choose('The Box', [{ label: 'Send a team member to rest', disabled: s.team.length <= 1 }, { label: 'Bring one to your team', disabled: !s.box.length || s.team.length >= 6 }]);
    if (i < 0) return;
    if (i === 0) { const k = await ui.choose('Send who?', s.team.map(m => ({ label: nameOf(m), sub: 'Lv ' + m.lvl }))); if (k >= 0 && s.team.length > 1) { s.box.push(s.team.splice(k, 1)[0]); setFollower(); refreshHud(); } }
    if (i === 1) { const k = await ui.choose('Bring who?', s.box.map(m => ({ label: nameOf(m), sub: 'Lv ' + m.lvl }))); if (k >= 0) { s.team.push(s.box.splice(k, 1)[0]); refreshHud(); } }
  }
}
async function shop() {
  await ui.say('Welcome, ranger! Fresh pods and remedies, all made in Cobblereach.', { who: 'Trader Pell' });
  for (; ;) {
    const s = S(); const ids = Object.keys(ITEMS).filter(id => !ITEMS[id].crest || s.crests.length >= ITEMS[id].crest);
    const i = await ui.choose(`Trader · you have ${s.coins} coins`, ids.map(id => ({ label: ITEMS[id].name, right: ITEMS[id].price + ' coins', sub: 'have ' + (s.bag[id] || 0) })));
    if (i < 0) break;
    const id = ids[i];
    const q = await ui.choose(`How many ${ITEMS[id].name}s?`, [1, 5, 10].map(n => ({ label: 'x' + n, right: n * ITEMS[id].price + ' coins', disabled: n * ITEMS[id].price > s.coins })));
    if (q < 0) continue; const n = [1, 5, 10][q];
    s.coins -= n * ITEMS[id].price; s.bag[id] = (s.bag[id] || 0) + n; audio.caught(); refreshHud();
    await ui.say(`You bought ${n} ${ITEMS[id].name}${n > 1 ? 's' : ''}.`, { who: 'Trader Pell' });
  }
  await ui.say('Safe travels!', { who: 'Trader Pell' }); doSave(true);
}

// ---------- story: starter ------------------------------------------------------------------------------------
async function talkHazel() {
  const s = S();
  if (!s.flags.starter) {
    await ui.say(STORY.hazelGreet, { who: 'Dr. Hazel' });
    let pick = -1;
    while (pick < 0) {
      const i = await ui.choose('Choose your first partner', STARTERS.map((id, k) => ({ label: SPECIES[id].name, sub: SPECIES[id].note, right: SPECIES[id].types[0], color: TYPE_COLORS[SPECIES[id].types[0]] })), { cancel: false });
      const id = STARTERS[i];
      world.starterPods.forEach((p, k) => p.userData.gem.material.emissiveIntensity = k === i ? 4 : 1.6);
      const c = await ui.choose(`${SPECIES[id].name}, the ${SPECIES[id].types[0]} type. Is this your partner?`, [{ label: 'Yes!' }, { label: 'Let me think' }], { cancel: false });
      if (c === 0) pick = i;
    }
    const sp = STARTERS[pick]; const mon = makeMon(sp, 5);
    s.team.push(mon); s.dex.seen.push(sp); s.dex.caught.push(sp); s.flags.starter = sp;
    const pod = world.starterPods[pick]; pod.visible = false;
    const at = V(world.starterTable.x - 1.6, 0, world.starterTable.z + 1.2); at.y = height(at.x, at.z);
    stage.fx.burst(at.clone().add(V(0, .6, 0)), 'buff', 30, 1); audio.pop(); audio.cry(sp);
    setFollower(); follower.pos.copy(at); follower.rig.root.position.copy(at);
    setFlash(follower.rig, 2.5, '#bffff0'); await sleep(350); setFlash(follower.rig, 0);
    audio.caught();
    await ui.say(`${s.name} and ${SPECIES[sp].name} became partners!`);
    s.bag.pod += 5; s.bag.salve += 3;
    await ui.say(STORY.hazelAfter, { who: 'Dr. Hazel' });
    await ui.say('You received 5 Lumen Pods and 3 Salves.');
    updateNpcVisibility(); refreshHud(); doSave(true);
  } else if (s.flags.crest1) await ui.say(STORY.afterCrest, { who: 'Dr. Hazel' });
  else await ui.say(['Head north on the Mossy Trail to Cobblereach.', 'And try catching a few new friends along the way! The Field Journal fills as you do.'], { who: 'Dr. Hazel' });
}
function updateNpcVisibility() {
  const s = S();
  for (const n of npcs) {
    let vis = true;
    if (n.hiddenUntil && !(s && s.flags[n.hiddenUntil])) vis = false;
    if (n.id === 'tavi' && s && s.beaten.includes('tavi')) vis = false;
    n.rig.root.visible = vis; n.hidden = !vis;
  }
}

// ---------- trainers ---------------------------------------------------------------------------------------------
function rivalTeam() {
  const s = S(); const counter = { emberkit: 'driblet', driblet: 'sproutle', sproutle: 'emberkit' }[s.flags.starter] || 'driblet';
  return [makeMon('chirplet', 5), makeMon(counter, 7)];
}
async function trainerBattle(n) {
  const s = S(); const T = TRAINERS[n.trainer];
  busy = true;
  if (!s.team.some(m => m.hp > 0)) { await ui.say(`${T.name} wants to battle, but your team needs rest first!`); busy = false; return; }
  // spot! bubble then walk over
  bubble.visible = true; bubble.position.copy(n.rig.root.position).add(V(0, 2.4, 0)); audio.encounter();
  n.rig.root.rotation.y = Math.atan2(P.pos.x - n.pos.x, P.pos.z - n.pos.z);
  n.rig.expr = (T.team === 'rival' || /^grunt/.test(n.trainer)) ? 'fierce' : 'surprised'; n.rig.exprT = 2.2;
  await sleep(700); bubble.visible = false;
  const dir = P.pos.clone().sub(n.pos).setY(0); const dist = dir.length(); dir.normalize();
  const stop = n.pos.clone().addScaledVector(dir, Math.max(0, dist - 7.6));
  await stage.tween(Math.max(.2, (dist - 7.6) / 4), k => { n.rig.root.position.lerpVectors(n.pos, stop, k); n.rig.root.position.y = height(n.rig.root.position.x, n.rig.root.position.z); animatePerson(n.rig, .016, .6); });
  n.pos.copy(n.rig.root.position);
  P.heading = Math.atan2(n.pos.x - P.pos.x, n.pos.z - P.pos.z); player.root.rotation.y = P.heading; P.lean = P.roll = 0; player.root.rotation.x = player.root.rotation.z = 0;
  const foes = T.team === 'rival' ? rivalTeam() : T.team.map(([sp, l]) => makeMon(sp, l));
  mode = 'battle'; hideFollower(true);
  const d = n.pos.clone().sub(P.pos).setY(0);
  const r = await runBattle(G, { trainer: T, foes, origin: P.pos.clone(), dir: d, foeDist: Math.min(5.5, d.length() - 2), trainerPos: n.pos.clone() });
  await afterBattle(r, n);
}
function hideFollower(h) { if (follower) follower.rig.root.visible = !h; }
async function afterBattle(r, n) {
  const s = S(); mode = 'world'; hideFollower(false);
  // faces after the battle: the winner smiles, the loser looks down
  if (r === 'win' || r === 'caught') { player.expr = 'happy'; player.exprT = 3; player.cheerT = 1.5; if (follower) { follower.watching = true; follower.watchT = 3.5; follower.happyT = 1.6; } if (n) { n.rig.expr = 'sad'; n.rig.exprT = 4; } }
  else if (r === 'lose' && n) { n.rig.expr = 'happy'; n.rig.exprT = 3; }
  if (r === 'lose') {
    healAll(s.team); s.coins = Math.floor(s.coins * .85);
    P.pos.set(s.respawn.x, 0, s.respawn.z); P.heading = Math.PI; camYaw = 0;
    if (follower) follower.pos.copy(P.pos);
  }
  if (r === 'win' && n) {
    if (!s.beaten.includes(n.trainer)) s.beaten.push(n.trainer);
    if (n.trainer === 'bram' && !s.crests.includes('cobble')) {
      s.crests.push('cobble'); s.flags.crest1 = true; audio.levelUp();
      await ui.say(['You received the Cobble Crest!', 'Its stone face glows warm in your hand.']);
      await ui.say(['With this Crest, Wildkin up to level 20 will listen to you anywhere.', 'Seven more Wardens wait across Wildmere. Go find them!'], { who: 'Warden Bram' });
      await ui.say(STORY.afterCrest, { who: 'Dr. Hazel (field radio)' });
    }
    if (n.trainer === 'maren' && !s.crests.includes('ripple')) {
      s.crests.push('ripple'); s.flags.crest2 = true; audio.levelUp();
      await ui.say(['You received the Ripple Crest!', 'It shimmers like sunlight on the lake.']);
      await ui.say(['With two Crests, Wildkin up to level 30 will listen to you anywhere.', 'Six more Wardens to go. Keep moving like water, ranger.'], { who: 'Warden Maren' });
      await ui.say(STORY.afterCrest2, { who: 'Dr. Hazel (field radio)' });
    }
    if (n.trainer === 'grunt1') {
      s.flags.hush1 = true; restoreWorld();
      await ui.say(['The Hush agent ran off into the trees, dropping an empty glass bottle.', 'The Duskwood spring begins to bubble again!']);
    }
    if (n.trainer === 'tavi') {
      await ui.say(['See you in Cobblereach. Next time I win!'], { who: 'Rival Tavi' });
      await stage.tween(1.2, k => { n.rig.root.position.z = n.pos.z - k * 14; animatePerson(n.rig, .016, 1); });
      updateNpcVisibility();
    }
  }
  setFollower(); refreshHud(); audio.music(musicFor()); doSave(true);
  busy = false;
}
function syncNpcTrainerFlags() { const s = S(); for (const n of npcs) if (n.trainer && n.id !== 'tavi') { /* keep */ } }

// ---------- wild encounters ----------------------------------------------------------------------------------------
let stepAcc = 0, gateMsgAt = -1e9, gateArmed = true; const gateSpot = V();
async function wildEncounter(patch) {
  const s = S(); const zone = ZONES[patch[3]]; busy = true;
  // some creatures only come out by day, others only after dark
  const night = DAY.t > .7; const rows = zone.table.filter(r => !r[4] || (r[4] === 'night') === night);
  const tot = rows.reduce((a, r) => a + r[3], 0); let roll = Math.random() * tot; let row = rows[0];
  for (const r of rows) { roll -= r[3]; if (roll <= 0) { row = r; break; } }
  const lvl = row[1] + Math.floor(Math.random() * (row[2] - row[1] + 1));
  const foe = makeMon(row[0], lvl);
  // rustle ahead, then pop out
  const ahead = P.pos.clone().add(V(Math.sin(P.heading) * 3.5, 0, Math.cos(P.heading) * 3.5));
  windU.uRustle.value.set(ahead.x, 0, ahead.z, 1); audio.rustle();
  await sleep(500); audio.encounter(); player.expr = 'surprised'; player.exprT = 1.4;
  $('flash').style.background = '#fff'; $('flash').classList.remove('go', 'hit'); void $('flash').offsetWidth; $('flash').classList.add('go');
  await sleep(350); windU.uRustle.value.w = 0;
  mode = 'battle'; hideFollower(true);
  const dir = V(Math.sin(P.heading), 0, Math.cos(P.heading));
  const r = await runBattle(G, { foes: [foe], origin: P.pos.clone(), dir, foeDist: 6.5 });
  await afterBattle(r, null);
}

// ---------- interaction ---------------------------------------------------------------------------------------------
function nearestInteract() {
  const f = V(Math.sin(P.heading), 0, Math.cos(P.heading)); let best = null, bd = 2.6;
  const consider = (x, z, r, fn) => {
    const d = Math.hypot(x - P.pos.x, z - P.pos.z) - r; if (d > bd) return;
    const dot = ((x - P.pos.x) * f.x + (z - P.pos.z) * f.z) / Math.max(.01, Math.hypot(x - P.pos.x, z - P.pos.z));
    if (dot < .2 && d > .4) return; bd = d; best = fn;
  };
  for (const n of npcs) if (!n.hidden) consider(n.pos.x, n.pos.z, .4, () => talkTo(n));
  for (const sg of world.signs) consider(sg.x, sg.z, .4, () => ui.say(sg.text));
  for (const sp of world.springs) consider(sp.x, sp.z, 2.2, () => useSpring(sp));
  consider(world.starterTable.x, world.starterTable.z, 1.3, () => S().flags.starter ? ui.say('An empty pod rests on the table, and two other partners wait for future rangers.') : ui.say('Three Lumen Pods rest on the table. Dr. Hazel is standing right beside it.'));
  return best;
}
async function talkTo(n) {
  const s = S(); busy = true; n.talking = true;
  n.rig.root.rotation.y = Math.atan2(P.pos.x - n.pos.x, P.pos.z - n.pos.z);
  // the ranger turns to face whoever they're talking to, so the partner settles behind them instead of in between
  P.heading = Math.atan2(n.pos.x - P.pos.x, n.pos.z - P.pos.z); player.root.rotation.y = P.heading;
  if (n.id === 'hazel') await talkHazel();
  else if (n.shop) await shop();
  else if (n.trainer) {
    if (s.beaten.includes(n.trainer)) {
      const after = { lyle: 'Your team keeps getting stronger!', ivy: 'Want half a sandwich? No? More for me.', dorran: 'Rimecrest is east of Cobblereach. Bring warm clothes!', grunt1: '...', bram: 'Keep that Cobble Crest polished, ranger.', pell: 'The big ones always get away. Except you.', maren: 'Let the Ripple Crest remind you to stay calm when a battle turns.' }[n.trainer] || 'Good battle!';
      await ui.say(after, { who: TRAINERS[n.trainer].name });
    } else if (!s.flags.starter) await ui.say('You should get a partner from Dr. Hazel before battling!', { who: TRAINERS[n.trainer].name });
    else if (TRAINERS[n.trainer].needCrest && s.crests.length < TRAINERS[n.trainer].needCrest) await ui.say(['A Warden only battles rangers who already hold a Crest.', 'Earn the Cobble Crest from Warden Bram in Cobblereach, then come back to the dock.'], { who: TRAINERS[n.trainer].name });
    else { busy = false; n.talking = false; await trainerBattle(n); return; }
  } else await ui.say(n.talk(s), { who: { mom: 'Mom', kid: 'Kid', elder: 'Old Ranger', c_elder: 'Old Ranger', c_kid: 'Kid', lake: 'Picnicker' }[n.id] || '' });
  busy = false; n.talking = false;
}

// ---------- VR ------------------------------------------------------------------------------------------------------------
async function enterVR() {
  if (!navigator.xr) { ui.toast('VR is not available in this browser'); return; }
  try {
    const sess = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    const t0 = hqStart(); try { renderer.xr.setFramebufferScaleFactor(HQ_SCALE[t0]); } catch (e) { }
    renderer.xr.setReferenceSpaceType('local-floor'); await renderer.xr.setSession(sess); applyHQ(t0); hq.wait = 4;
    ui.vr = true; ui.dirty = true; player.root.visible = false;
    if (mode === 'title') vrSlots();
    sess.addEventListener('end', () => { leaveHQ(); ui.vr = false; ui.panel.visible = false; player.root.visible = true; rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); });
  } catch (e) { ui.toast('Could not start VR here. Open the game in the Quest browser.'); }
}
let vrPicking = false;
async function vrSlots() {
  if (vrPicking || mode !== 'title') return; vrPicking = true;
  try {
    const list = (await saves.list()).map(d => { try { return migrate(d); } catch (e) { return d; } });
    const i = await ui.choose('Wildmere · choose a save slot', list.map((d, k) => d ? { label: `Slot ${k + 1}: ${d.name}`, right: `${d.crests.length} Crest${d.crests.length === 1 ? '' : 's'}` } : { label: `Slot ${k + 1}: New journey`, right: 'Empty' }));
    if (i >= 0 && mode === 'title') { show('title', false); show('slots', false); await startGame(i + 1, list[i], list[i] ? undefined : 'Ranger'); }
  } finally { vrPicking = false; }
}
$('vrBtn').onclick = () => { audio.init(); enterVR(); };
if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) $('vrBtn').classList.remove('hide'); }).catch(() => { });

// ---------- music by area -------------------------------------------------------------------------------------------------
function musicFor() { const a = areaName(P.pos.x, P.pos.z); return (a === 'Fernhollow' || a === 'Cobblereach') ? 'town' : 'route'; }

// ---------- little effects under your feet --------------------------------------------------------------
let footSide = 1;
// footprints: shoe prints pressed into snow on Rimecrest, wet sand at the lake shore and the dirt of the trails; they fade after a while
const prints = (() => {
  const up = V(0, 1, 0), nrm = V(), sc = V(), p0 = V(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), yq = new THREE.Quaternion();
  const C = { snow: new THREE.Color('#8fa6b8'), sand: new THREE.Color('#9c7f55'), dirt: new THREE.Color('#5e4630'), slime: new THREE.Color('#d6ecd8') };
  function surface(x, z) {
    if (Math.hypot(x - 100, z + 150) < 50) return 'snow';
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z); if (ld > LAKE.r - .5 && ld < LAKE.r + 6) return 'sand';
    if (pathDist(x, z) < 2.2) return 'dirt'; return null;
  }
  // one pool of prints built from soft ovals [rx, rz, x, z]
  function pool(ovals, N, opacity, glossy) {
    const pos = [], idx = []; let off = 0;
    for (const [rx, rz, cx, cz] of ovals) { const g = new THREE.CircleGeometry(1, 12); g.scale(rx, rz, 1); g.translate(cx, cz, 0); const pa = g.attributes.position.array; for (let i = 0; i < pa.length; i++) pos.push(pa[i]); const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + off); off += g.attributes.position.count; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.rotateX(-Math.PI / 2); geo.rotateY(Math.PI);
    const mo = { color: '#ffffff', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const mat = glossy ? new THREE.MeshStandardMaterial({ ...mo, roughness: .06, metalness: .25 }) : new THREE.MeshBasicMaterial(mo);
    const im = new THREE.InstancedMesh(geo, mat, N); im.frustumCulled = false; im.renderOrder = 1; scene.add(im);
    const L = []; for (let i = 0; i < N; i++) { L.push({ age: 99, x: 0, z: 0, y: -99, h: 0, side: 1, s: 1, nx: 0, ny: 1, nz: 0, life: 9 }); im.setMatrixAt(i, m4.makeScale(0, 0, 0)); im.setColorAt(i, new THREE.Color('#000')); }
    let next = 0;
    return {
      add(x, z, h, side, s = 1, force) { const kind = force || surface(x, z); if (!kind) return; const i = next, e = L[i]; next = (next + 1) % N;
        const y = height(x, z), dx = height(x + .3, z) - height(x - .3, z), dz = height(x, z + .3) - height(x, z - .3); nrm.set(-dx / .6, 1, -dz / .6).normalize();
        Object.assign(e, { age: 0, x, z, y: y + .025, h, side, s, nx: nrm.x, ny: nrm.y, nz: nrm.z, life: kind === 'slime' ? 18 : kind === 'snow' ? 22 : kind === 'sand' ? 14 : 9 }); im.setColorAt(i, C[kind]); im.instanceColor.needsUpdate = true; },
      active() { return L.filter(e => e.age < 90).length; },
      update(dt) { let dirty = false;
        for (let i = 0; i < N; i++) { const e = L[i]; if (e.age > 90) continue; e.age += dt; const k = e.age < e.life ? 1 : Math.max(0, 1 - (e.age - e.life) / 4); if (e.age > e.life + 4) e.age = 99;
          q.setFromUnitVectors(up, nrm.set(e.nx, e.ny, e.nz)); yq.setFromAxisAngle(up, e.h); q.multiply(yq); sc.set(e.side * k * e.s, 1, k * e.s); m4.compose(p0.set(e.x, e.y, e.z), q, sc); im.setMatrixAt(i, m4); dirty = true; }
        if (dirty) im.instanceMatrix.needsUpdate = true; },
    };
  }
  // the ranger's shoe: ball and heel
  const shoes = pool([[.05, .075, 0, .055], [.042, .05, 0, -.075]], 90, .42);
  // a Wildkin's paw: a broad heel pad and four toe beans
  const paws = pool([[.05, .04, 0, -.02], [.017, .022, -.045, .04], [.017, .024, -.016, .062], [.017, .024, .016, .062], [.017, .022, .045, .04]], 70, .4);
  // a snail's glistening slime trail: long overlapping glossy ovals laid down on any ground, drying away slowly
  const slime = pool([[.075, .11, 0, 0], [.05, .08, 0, .07]], 120, .32, true);
  return {
    add: (x, z, h, side) => shoes.add(x, z, h, side),
    addPaw: (x, z, h, side, s) => paws.add(x, z, h, side, s),
    addSlime: (x, z, h, s) => slime.add(x, z, h, 1, s, 'slime'),
    active: () => shoes.active() + paws.active(), pawCount: () => paws.active(), slimeCount: () => slime.active(),
    update(dt) { shoes.update(dt); paws.update(dt); slime.update(dt); },
  };
})();
// ---------- fish that leap out of Glassmere now and then ------------------------------------------------------
const fish = (() => {
  const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.SphereGeometry(.2, 18, 12), M('#9ec8d8', { metal: .4, rough: .25 })); body.scale.set(.55, .7, 1.6); g.add(body);
  const back = new THREE.Mesh(new THREE.SphereGeometry(.2, 14, 10), M('#3f7a9a', { metal: .3, rough: .3 })); back.scale.set(.45, .4, 1.4); back.position.y = .06; g.add(back);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(.13, .22, 12), M('#6fa8c0', { rough: .4 })); tail.scale.set(.25, 1, 1); tail.rotation.x = -Math.PI / 2; tail.position.z = -.38; g.add(tail);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.025, 8, 6), M('#101418')); e.position.set(s * .08, .04, .24); g.add(e); }
  g.visible = false; scene.add(g); return { g, t: 0, nextT: 4, slot: 0, from: V(), to: V() };
})();
function updateFish(dt) {
  const d = Math.hypot(P.pos.x - LAKE.x, P.pos.z - LAKE.z);
  if (fish.t > 0) {
    fish.t += dt; const k = Math.min(1, fish.t / .75);
    fish.g.position.lerpVectors(fish.from, fish.to, k); fish.g.position.y = -.35 + Math.sin(k * Math.PI) * 1.1;
    fish.g.rotation.x = -Math.cos(k * Math.PI) * 1.1; fish.g.children[2].rotation.y = Math.sin(fish.t * 30) * .4;
    if (k >= 1) { fish.t = 0; fish.g.visible = false; splash(fish.to); }
    return;
  }
  fish.nextT -= dt; if (fish.nextT > 0 || d > 75 || mode !== 'world') return;
  fish.nextT = 3 + Math.random() * 5;
  const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * (LAKE.r - 9), dir = Math.random() * Math.PI * 2;
  fish.from.set(LAKE.x + Math.cos(a) * r, -.35, LAKE.z + Math.sin(a) * r); fish.to.copy(fish.from).add(V(Math.sin(dir) * 1.8, 0, Math.cos(dir) * 1.8));
  fish.g.rotation.set(0, dir, 0); fish.g.visible = true; fish.t = .001; splash(fish.from);
}
// a skipping stone: flies out low and flat, skips across the water with shrinking hops and little splashes, then sinks
const skipStone = (() => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(.045, 12, 8), new THREE.MeshStandardMaterial({ color: '#8d8a82', roughness: .7 })); m.scale.set(1, .38, .8); m.visible = false; m.castShadow = true; scene.add(m);
  const s = { m, v: V(), on: false, hops: 0 };
  s.launch = (pos, hd) => { m.position.set(pos.x + Math.sin(hd) * .4 + Math.cos(hd) * .25, pos.y + .95, pos.z + Math.cos(hd) * .4 - Math.sin(hd) * .25); s.v.set(Math.sin(hd) * 10, 1.2, Math.cos(hd) * 10); s.on = true; s.hops = 0; m.visible = true; };
  s.update = (dt) => { if (!s.on) return; s.v.y -= 9.8 * dt; m.position.addScaledVector(s.v, dt); m.rotation.y += dt * 30;
    const overLake = Math.hypot(m.position.x - LAKE.x, m.position.z - LAKE.z) < LAKE.r - .5;
    if (overLake && m.position.y < -.28 && s.v.y < 0) { const sp = Math.hypot(s.v.x, s.v.z);
      if (s.hops < 6 && sp > 2.5) { s.hops++; s.v.y = 2.4 * (1 - s.hops / 7); s.v.x *= .78; s.v.z *= .78; m.position.y = -.28; skipSplash(m.position, .5); }
      else { s.on = false; m.visible = false; skipSplash(m.position, 1); } }
    else if (!overLake && m.position.y < height(m.position.x, m.position.z) + .02) { s.on = false; m.visible = false; } };
  return s;
})();
function skipSplash(p, big) {
  if (world.waterRip) { const rp = world.waterRip[fish.slot = (fish.slot + 1) % 4]; rp.set(p.x, p.z, windU.uTime.value); }
  for (let i = 0; i < 4 + big * 5; i++) { const a = Math.random() * 6.28, sp = .3 + Math.random() * .8; stage.fx.spawn({ pos: V(p.x, -.3, p.z), vel: V(Math.cos(a) * sp, 1 + Math.random() * 1.4 * (.5 + big), Math.sin(a) * sp), life: .5, size: .035, color: '#d8f4ff', grav: -9 }); }
}
function splash(p) {
  if (world.waterRip) { const rp = world.waterRip[fish.slot = (fish.slot + 1) % 4]; rp.set(p.x, p.z, windU.uTime.value); }
  if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) > 45) return;
  for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, sp = .6 + Math.random() * 1.4; stage.fx.spawn({ pos: V(p.x, -.3, p.z), vel: V(Math.cos(a) * sp, 2 + Math.random() * 2.2, Math.sin(a) * sp), life: .7, size: .05 + Math.random() * .05, color: '#e8f6ff', grav: -9 }); }
}
function footFx(pos, heading, run, patch) {
  footSide = -footSide;
  const foot = pos.clone().add(V(Math.cos(heading) * .15 * footSide, .05, -Math.sin(heading) * .15 * footSide));
  prints.add(foot.x, foot.z, heading, footSide);
  const back = V(-Math.sin(heading), 0, -Math.cos(heading));
  const lakeD = Math.hypot(pos.x - LAKE.x, pos.z - LAKE.z);
  if (patch) {
    for (let i = 0; i < (run ? 4 : 2); i++) stage.fx.spawn({ pos: foot.clone().add(V(0, .5 + Math.random() * .4, 0)), vel: V((Math.random() - .5) * 1.5, 1.2 + Math.random(), (Math.random() - .5) * 1.5).addScaledVector(back, .8), life: .7, size: .09, color: Math.random() < .5 ? '#7cc456' : '#a6e06a', leaf: true, solid: true, spin: 8, grav: -4 });
  } else if (lakeD < LAKE.r + 2.5) {
    for (let i = 0; i < 6; i++) stage.fx.spawn({ pos: foot.clone(), vel: V((Math.random() - .5) * 1.6, 1.5 + Math.random() * 1.5, (Math.random() - .5) * 1.6), life: .45, size: .05, color: '#d8f4ff', grav: -9 });
  } else if (run || pathDist(pos.x, pos.z) < 3) {
    const n = run ? 3 : 1;
    for (let i = 0; i < n; i++) stage.fx.spawn({ pos: foot.clone().add(V((Math.random() - .5) * .3, .1, (Math.random() - .5) * .3)), vel: back.clone().multiplyScalar(.6 + Math.random() * .6).add(V(0, .35, 0)), life: .8, size: .16, grow: 2.2, soft: true, alpha: run ? .38 : .22, color: '#d9c4a0', drag: .96 });
  }
}

// ---------- main loop ----------------------------------------------------------------------------------------------------------
const clock = new THREE.Clock();
let actualSpeedNow = 0;
let lastArea = '', hudT = 0, stepT = 0, titleT = 0, spotCheckT = 0;
const tmpV = V();

function updateWorld(dt) {
  const s = S();
  input.poll(dt, ui.active());
  const vr = renderer.xr.isPresenting;
  if (vr) { input.pollXR(renderer.xr.getSession(), dt); watchHQ(dt); }
  // actions
  for (const ev of input.take()) {
    if (ui.active()) { ui.handle(ev); continue; }
    if (mode === 'title') { titleNav(ev); continue; }
    if (wmap.open) { wmap.handle(ev); continue; }
    if (mode !== 'world' || busy) continue;
    if (ev === 'map') { openMap(); continue; }
    if (ev === 'ok') { const fn = nearestInteract(); if (fn) { busy = true; Promise.resolve(fn()).finally(() => { if (mode === 'world') busy = false; }); } }
    if (ev === 'menu') pauseMenu();
  }
  { const cu = windU.uClear.value, want = mode === 'battle' ? 1 : 0; if (want && cu.w < .01) cu.set(P.pos.x + Math.sin(P.heading) * 2.6, P.pos.z + Math.cos(P.heading) * 2.6, 6.5, cu.w); cu.w += (want - cu.w) * Math.min(1, dt * 3); }
  if (mode !== 'world') return;
  { let vy = camYaw; if (vr) { const q = new THREE.Quaternion(); camera.getWorldQuaternion(q); vy = new THREE.Euler().setFromQuaternion(q, 'YXZ').y; } wmap.player.x = P.pos.x; wmap.player.z = P.pos.z; wmap.player.h = P.heading; wmap.player.viewH = vy - Math.PI; }
  wmap.update(dt, input, vr ? renderer.xr.getSession() : null);
  s.playtime = (s.playtime || 0) + dt;
  // movement
  let mx = input.move.x, my = input.move.y;
  if (busy || ui.active()) { mx = 0; my = 0; }
  let yaw = camYaw;
  if (vr) { const q = new THREE.Quaternion(); camera.getWorldQuaternion(q); const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); yaw = e.y; }
  const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw)), right = V(Math.cos(yaw), 0, -Math.sin(yaw));
  const want = fwd.multiplyScalar(my).add(right.multiplyScalar(mx));
  const mag = Math.min(1, want.length());
  const run = input.run && mag > .3;
  const maxSp = (run ? 7.8 : 4.3) * mag;
  let turnRate = 0;
  if (mag > .05) { want.normalize(); const targetH = Math.atan2(want.x, want.z); let dh = targetH - P.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const step = dh * Math.min(1, dt * 12); P.heading += step; turnRate = step / Math.max(dt, 1e-4); }
  // hills: a little slower going up, a little quicker coming down
  let slopeK = 1;
  if (mag > .05) { const g = (height(P.pos.x + want.x * .6, P.pos.z + want.z * .6) - height(P.pos.x, P.pos.z)) / .6; slopeK = Math.max(.72, Math.min(1.15, 1 - g * .45)); }
  const prevSp = P.speed;
  P.speed += (maxSp * slopeK - P.speed) * Math.min(1, dt * (maxSp > P.speed ? 8 : 10));
  const accel = (P.speed - prevSp) / Math.max(dt, 1e-4);
  const before = P.pos.clone();
  if (P.speed > .01) {
    const mvDir = mag > .05 ? want : V(Math.sin(P.heading), 0, Math.cos(P.heading));
    P.pos.addScaledVector(mvDir, P.speed * dt);
  }
  resolveCollision(world, P.pos, .45);
  // NPC collision
  for (const n of npcs) if (!n.hidden) { const d = Math.hypot(P.pos.x - n.pos.x, P.pos.z - n.pos.z); if (d < .9 && d > 1e-3) { P.pos.x = n.pos.x + (P.pos.x - n.pos.x) / d * .9; P.pos.z = n.pos.z + (P.pos.z - n.pos.z) / d * .9; } }
  // before you have a partner, stay in town
  // before you have a partner, the edge of town acts like a soft wall:
  // you simply can't step past it, and Mom's reminder shows at most once every few seconds
  const gated = (x, z) => !s.flags.starter && (!!world.patchAt(x, z) || z < 96 || x > 36);
  if (gated(P.pos.x, P.pos.z)) {
    P.pos.copy(before);
    for (let k = 0; k < 40 && gated(P.pos.x, P.pos.z); k++) { const d = V(-P.pos.x, 0, 125 - P.pos.z).normalize(); P.pos.addScaledVector(d, .5); }
    P.speed = 0;
    const now = performance.now();
    if (!busy && !ui.active() && gateArmed && now - gateMsgAt > 4000) {
      gateMsgAt = now; gateArmed = false; gateSpot.copy(P.pos); busy = true;
      ui.say(STORY.tooEarly, { who: 'Mom' }).then(() => { busy = false; gateMsgAt = performance.now(); });
    }
  } else if (!gateArmed && P.pos.distanceTo(gateSpot) > 8) gateArmed = true;
  const patch = world.patchAt(P.pos.x, P.pos.z);
  P.pos.y = height(P.pos.x, P.pos.z);
  const moved = Math.hypot(P.pos.x - before.x, P.pos.z - before.z);
  const actualSpeed = moved / Math.max(dt, 1e-4);
  actualSpeedNow = actualSpeed;
  player.root.position.copy(P.pos); player.root.rotation.y = P.heading;
  // body lean: tip forward when speeding up or running, back a touch when stopping, and bank into turns
  const sp01 = Math.min(1, actualSpeed / 7.8);
  // whole-body tilt from the feet stays small: the spine carries the running lean, and turns bank only slightly so nobody tips sideways
  const leanWant = Math.max(-.06, Math.min(.1, sp01 * (run ? .07 : .03) + accel * .006));
  const rollWant = Math.max(-.05, Math.min(.05, -turnRate * sp01 * .015));
  P.lean = (P.lean || 0) + (leanWant - (P.lean || 0)) * Math.min(1, dt * 7);
  P.roll = (P.roll || 0) + (rollWant - (P.roll || 0)) * Math.min(1, dt * 6);
  player.root.rotation.order = 'YXZ'; player.root.rotation.x = P.lean; player.root.rotation.z = P.roll;
  // the player glances at what is around: someone they are talking to, people and Wildkin close by, or their napping partner;
  // the first look at a person gets a small smile and a nod
  {
    P.glanceT = (P.glanceT || 0) - dt; let tgt = P.glance || null;
    const talkN = npcs.find(n => n.talking);
    const rel = (x, z) => { const y = Math.atan2(x - P.pos.x, z - P.pos.z) - P.heading; return Math.atan2(Math.sin(y), Math.cos(y)); };
    if (talkN) tgt = talkN;
    else if (P.glanceT <= 0) {
      P.glanceT = 1.5 + Math.random() * 2.5; let best = null, bs = 0;
      for (const n of npcs) { if (!n.rig.root.visible) continue; const d = Math.hypot(n.pos.x - P.pos.x, n.pos.z - P.pos.z); if (d > 7.5 || d < .6) continue; const r = rel(n.pos.x, n.pos.z); if (Math.abs(r) > 1.6) continue; const sc = (1 - d / 7.5) * (1.2 - Math.abs(r) / 1.6) + Math.random() * .25; if (sc > bs) { bs = sc; best = n; } }
      for (const a of ambient) { const d = Math.hypot(a.pos.x - P.pos.x, a.pos.z - P.pos.z); if (d > 6 || d < .6) continue; const r = rel(a.pos.x, a.pos.z); if (Math.abs(r) > 1.5) continue; const sc = (1 - d / 6) * (1 - Math.abs(r) / 1.5) * .8 + Math.random() * .2; if (sc > bs) { bs = sc; best = a; } }
      if (follower && actualSpeed < .5) { const d = Math.hypot(follower.pos.x - P.pos.x, follower.pos.z - P.pos.z); const r = rel(follower.pos.x, follower.pos.z); if (d < 5 && Math.abs(r) < (follower.rig.napK > .5 ? 2.4 : 1.6)) { const sc = (follower.rig.napK > .5 ? .9 : .35) + Math.random() * .3; if (sc > bs) { bs = sc; best = follower; } } }
      if (Math.random() < .2) best = null; // sometimes just look ahead
      tgt = best;
    }
    if (tgt && tgt !== talkN) { const d = Math.hypot(tgt.pos.x - P.pos.x, tgt.pos.z - P.pos.z); if (d > 9 || Math.abs(rel(tgt.pos.x, tgt.pos.z)) > (tgt === follower ? 2.5 : 1.75)) tgt = null; }
    if (tgt && tgt !== P.glance && npcs.includes(tgt) && !busy && actualSpeed < 5) {
      P.greeted = P.greeted || new Map(); const last = P.greeted.get(tgt.id) || -1e9, now = performance.now();
      if (now - last > 45000) { P.greeted.set(tgt.id, now); player.nodT = .65; if (!player.expr) { player.expr = 'happy'; player.exprT = 1.1; } if (tgt.rig && !tgt.talking && !tgt.wander) { tgt.rig.nodT = .65; } }
    }
    P.glance = tgt; P.glanceYaw = tgt ? rel(tgt.pos.x, tgt.pos.z) : null;
  }
  player.lanternOn = NIGHT > .45;
  // wading at the lake shore soaks your trouser legs and shoes; out of the water they drip for a while and dry slowly
  const pLake = Math.hypot(P.pos.x - LAKE.x, P.pos.z - LAKE.z), inWater = pLake < LAKE.r + 1.6;
  player.wet = inWater ? Math.min(1, (player.wet || 0) + dt * .6) : Math.max(0, (player.wet || 0) - dt * .016);
  { const snowy = Math.hypot(P.pos.x - 100, P.pos.z + 150) < 45, onGrass = !!world.patchAt(P.pos.x, P.pos.z);
    player.dust = player.wet > .25 ? Math.max(0, (player.dust || 0) - dt * .5) : !snowy && !onGrass && !inWater ? Math.min(1, (player.dust || 0) + dt * .012 * Math.min(1, actualSpeedNow || 0)) : (player.dust || 0); }
  if (!inWater && player.wet > .2 && Math.random() < dt * 7 * player.wet) { const a = Math.random() * Math.PI * 2;
    stage.fx.spawn({ pos: P.pos.clone().add(V(Math.cos(a) * .12, .12 + Math.random() * .25, Math.sin(a) * .12)), vel: V(0, -.4, 0), life: .35, size: .025, color: '#d8f4ff', grav: -9 }); }
  { const ax = P.pos.x + Math.sin(P.heading) * 5, az = P.pos.z + Math.cos(P.heading) * 5; player.facingWater = pLake < LAKE.r + 4 && Math.hypot(ax - LAKE.x, az - LAKE.z) < LAKE.r - 1.5; }
  // when the partner has dropped behind, you glance back over your shoulder for it every few seconds as you go
  let lookBack; if (follower && actualSpeed > .5) { const fd = Math.hypot(follower.pos.x - P.pos.x, follower.pos.z - P.pos.z);
    P.backT = (P.backT ?? 1) - dt; if (fd > 5 && P.backT < 0) { P.backT = 3.5 + Math.random() * 2; P.backOn = .9; }
    if (P.backOn > 0) { P.backOn -= dt; const y = Math.atan2(follower.pos.x - P.pos.x, follower.pos.z - P.pos.z) - P.heading; lookBack = Math.atan2(Math.sin(y), Math.cos(y)); } }
  animatePerson(player, dt, Math.min(1, actualSpeed / 7.8), { lookAt: lookBack != null ? lookBack : P.glanceYaw != null ? P.glanceYaw : undefined, twist: lookBack, grass: !!patch && actualSpeed > .5 });
  if (player.skipRelease) { player.skipRelease = false; skipStone.launch(P.pos, P.heading); }
  windU.uPlayer.value.copy(P.pos);
  // footsteps
  stepT += moved; if (stepT > (run ? 1.6 : 1.1)) { stepT = 0; audio.step(!!patch); footFx(P.pos, P.heading, run, patch); }
  prints.update(dt);
  // encounters
  if (patch && moved > .001 && s.flags.starter && !busy && s.team.some(m => m.hp > 0)) {
    stepAcc += moved;
    if (stepAcc > 1.4) { stepAcc = 0; if (Math.random() < .09) wildEncounter(patch); }
  }
  // trainers spotting you
  spotCheckT -= dt;
  if (spotCheckT < 0 && !busy && s.flags.starter && !ui.active()) {
    spotCheckT = .2;
    for (const n of npcs) {
      if (!n.trainer || n.hidden || s.beaten.includes(n.trainer)) continue;
      if (TRAINERS[n.trainer].needCrest && s.crests.length < TRAINERS[n.trainer].needCrest) continue;
      const dx = P.pos.x - n.pos.x, dz = P.pos.z - n.pos.z; const d = Math.hypot(dx, dz);
      const fwdN = V(Math.sin(n.rig.root.rotation.y), 0, Math.cos(n.rig.root.rotation.y));
      const cone = (dx * fwdN.x + dz * fwdN.z) / Math.max(.01, d);
      const range = n.trainer === 'tavi' ? 9 : n.trainer === 'bram' ? 9 : 8;
      if (d < range && (cone > .55 || n.trainer === 'tavi' || d < 2.5) && s.team.some(m => m.hp > 0)) { trainerBattle(n); break; }
    }
  }
  // area banner + music
  hudT -= dt;
  if (hudT < 0) {
    hudT = .5; const a = areaName(P.pos.x, P.pos.z);
    if (a !== lastArea) { if (lastArea) { $('banner').textContent = a; $('banner').classList.remove('go'); void $('banner').offsetWidth; $('banner').classList.add('go'); } lastArea = a; audio.music(musicFor()); }
    refreshHud();
    if (performance.now() - lastSave > 90000 && !busy) doSave(true);
  }
  // camera
  if (vr) {
    if (input.xrTurn && !wmap.open) { rig.rotation.y -= input.xrTurn * Math.PI / 6; }
    rig.position.set(P.pos.x, P.pos.y, P.pos.z);
  } else {
    if (wmap.open) { input.look.x = 0; input.look.y = 0; }
    camYaw -= input.look.x; camPitch += (settings.invert ? -1 : 1) * input.look.y;
    camPitch = Math.max(.08, Math.min(1.1, camPitch));
    if (Math.abs(input.look.x) + Math.abs(input.look.y) > .0005) lastLook = 0; else lastLook += dt;
    if (lastLook > 1.2 && P.speed > 1 && mag > .05) {
      const behind = P.heading + Math.PI; let d = behind - camYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 2.4) camYaw += d * dt * .9;
    }
    // speed feel: the camera eases back a little and looks a step ahead when you move, more when running
    const spF = Math.min(1, actualSpeed / 7.8);
    P.camSp = (P.camSp || 0) + (spF - (P.camSp || 0)) * Math.min(1, dt * 3);
    const cd = camDist + P.camSp * 1.1;
    const ahead = P.camSp * 1.3, bob = Math.sin(P.camBobT = (P.camBobT || 0) + actualSpeed * dt * 1.9) * .035 * P.camSp;
    camWant.pos.set(P.pos.x + Math.sin(camYaw) * Math.cos(camPitch) * cd, P.pos.y + 1.4 + camLookY + Math.sin(camPitch) * cd, P.pos.z + Math.cos(camYaw) * Math.cos(camPitch) * cd);
    const gh = height(camWant.pos.x, camWant.pos.z) + .8; if (camWant.pos.y < gh) camWant.pos.y = gh;
    camWant.look.set(P.pos.x + Math.sin(P.heading) * ahead, P.pos.y + 1.35 + camLookY + bob, P.pos.z + Math.cos(P.heading) * ahead);
    camWant.pos.y += bob * .5;
  }
}

function updateFollower(dt) {
  if (!follower || mode === 'title') return;
  // bigger partners keep a bigger gap, so they never stand inside the ranger
  const gsz = SPECIES[follower.sp] && SPECIES[follower.sp].size || 1, gb = 1.7 + (gsz - 1) * 1.6, gs = .85 + (gsz - 1) * .8;
  const behind = P.pos.clone().add(V(-Math.sin(P.heading) * gb + Math.cos(P.heading) * gs, 0, -Math.cos(P.heading) * gb - Math.sin(P.heading) * gs));
  behind.y = follower.pos.y; // compare on the ground plane only: on slopes and at the shore the heights differ and the partner would walk on the spot
  const d = follower.pos.distanceTo(behind);
  let state = 'idle', sp = 0;
  // woken from a nap by you moving off, the partner first has a good stretch, front paws out and rump up, and a
  // yawn, then trots after you
  const fr = follower.rig;
  if ((fr.napK || 0) > .6 && d > .6 && !(follower.stretchT > 0) && !fr.fly) { follower.stretchT = 2.4; fr.idleT = 0; fr.act = fr.legs.length >= 2 ? 'bow' : 'yawn'; fr.actP = 0; fr.actLen = 1.4; follower.yawned = false; }
  if (follower.stretchT > 0) { follower.stretchT -= dt; if (follower.stretchT < 1 && !follower.yawned) { follower.yawned = true; fr.act = 'yawn'; fr.actP = 0; fr.actLen = 1; } }
  if (d > .35 && !(follower.stretchT > 0)) {
    const dir = behind.clone().sub(follower.pos).setY(0).normalize();
    const v = Math.min(d * 3.2, 9); follower.pos.addScaledVector(dir, v * dt);
    const th = Math.atan2(dir.x, dir.z); let dh = th - follower.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); follower.heading += dh * Math.min(1, dt * 10);
    state = 'walk'; sp = v / 9;
    follower.stepT = (follower.stepT || 0) + v * dt;
    if (follower.rig.slide) { follower.slimeT = (follower.slimeT || 0) + v * dt; if (follower.slimeT > .1) { follower.slimeT = 0; const ss = (SPECIES[follower.sp].size || 1); prints.addSlime(follower.pos.x - Math.sin(follower.heading) * .2 * ss, follower.pos.z - Math.cos(follower.heading) * .2 * ss, follower.heading, ss); } }
    follower.pawT = (follower.pawT || 0) + v * dt; if (follower.pawT > .45 && !follower.rig.fly && !follower.rig.slide) { follower.pawT = 0; follower.pawSide = -(follower.pawSide || 1); const hd = follower.heading, ps = .78 * (SPECIES[follower.sp].size || 1); prints.addPaw(follower.pos.x + Math.cos(hd) * .13 * ps * follower.pawSide, follower.pos.z - Math.sin(hd) * .13 * ps * follower.pawSide, hd, follower.pawSide, ps * 1.15); }
    if (follower.stepT > 1.4) { follower.stepT = 0; if (v > 5) stage.fx.spawn({ pos: follower.pos.clone().add(V(0, .1, 0)), vel: V(0, .3, 0), life: .7, size: .14, grow: 2, soft: true, alpha: .25, color: '#d9c4a0' }); }
  } else { let dh = P.heading - follower.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); follower.heading += dh * dt * 3; }
  if (d > 14) follower.pos.copy(behind);
  follower.pos.y = height(follower.pos.x, follower.pos.z);
  follower.rig.root.position.copy(follower.pos); follower.rig.root.rotation.y = follower.heading;
  // now and then the partner looks up at you, tail wagging, ears up; it watches you more right after a battle
  follower.watchT = (follower.watchT ?? 4) - dt;
  if (follower.watchT <= 0) { follower.watching = !follower.watching; follower.watchT = follower.watching ? 1.8 + Math.random() * 1.6 : 4 + Math.random() * 6; follower.rig.watchTilt = (Math.random() < .5 ? -1 : 1) * (.15 + Math.random() * .15); }
  if (follower.happyT > 0) { follower.happyT -= dt; if (state === 'idle') state = 'happy'; }
  follower.rig.watch = follower.watching && state !== 'walk' ? { x: P.pos.x, z: P.pos.z } : null;
  // a skipping stone catches the partner's eye: head, ears and gaze follow it out across the water with the tail
  // going, and when it finally sinks after a good run of skips it gives a little hop of excitement
  // meeting another Wildkin: when a town Wildkin is close by, the partner turns to look at it with ears up and a
  // quicker wag, and the other one looks back (the stone still wins its attention)
  follower.metKin = null; if (state !== 'walk') { let bd = 3.2; for (const a2 of ambient) { if (!a2.c.root.visible) continue; const d2 = Math.hypot(a2.pos.x - follower.pos.x, a2.pos.z - follower.pos.z); if (d2 < bd) { bd = d2; follower.metKin = a2; } } }
  if (follower.metKin) { follower.rig.watch = { x: follower.metKin.pos.x, z: follower.metKin.pos.z }; follower.rig.watchTilt = .18; }
  // chasing bugs: a firefly at night or a butterfly by day drifting close catches the partner's eye; it follows it
  // with its head and now and then bats at it when it comes within reach
  follower.bug = null; if (state !== 'walk' && !follower.metKin && !((follower.rig.napK || 0) > .3)) { let bd = 3; const lists = [fireflies.on ? fireflies.list : [], butterflies.list || []];
    for (const L2 of lists) for (const bgg of L2) { const q = bgg.cur || bgg.pos; if (!q || (bgg.g && !bgg.g.visible)) continue; const d3 = Math.hypot(q.x - follower.pos.x, q.z - follower.pos.z); if (d3 < bd && q.y - follower.pos.y < 2.2) { bd = d3; follower.bug = q; } }
    if (follower.bug) { follower.rig.watch = { x: follower.bug.x, z: follower.bug.z }; follower.rig.watchTilt = -.15;
      follower.swatT = (follower.swatT ?? 2) - dt; if (follower.swatT < 0 && bd < 1.6 && !follower.rig.act && !follower.rig.fly) { follower.swatT = 4 + Math.random() * 4; follower.rig.act = 'swat'; follower.rig.actP = 0; follower.rig.actLen = 1.3; } } }
  if (skipStone.on && state !== 'walk') { const sp2 = skipStone.m.position; follower.rig.watch = { x: sp2.x, z: sp2.z }; follower.rig.watchTilt = .12; follower.rig.idleT = 0; follower.stoneSeen = true; }
  else if (follower.stoneSeen && !skipStone.on) { follower.stoneSeen = false; if (skipStone.hops >= 3 && state !== 'walk') follower.happyT = 1.4; }
  // wading at the lake shore soaks the partner's coat; once it stops on dry ground it shakes itself off,
  // flinging a spray of droplets, then the coat dries slowly back to its usual colour
  const fw = follower.rig, lakeD = Math.hypot(follower.pos.x - LAKE.x, follower.pos.z - LAKE.z);
  fw.nearWater = lakeD < LAKE.r + 3.5;
  if (fw.act === 'drink' && fw.lapK > .3 && Math.random() < dt * 8) { const sz = (SPECIES[follower.sp] || {}).size || 1, fx2 = Math.sin(follower.heading), fz = Math.cos(follower.heading);
    stage.fx.spawn({ pos: follower.pos.clone().add(V(fx2 * .5 * sz, .06, fz * .5 * sz)), vel: V((Math.random() - .5) * .6, .6 + Math.random() * .5, (Math.random() - .5) * .6), life: .35, size: .03, color: '#d8f4ff', grav: -9 }); }
  if (lakeD < LAKE.r + 2.2 && !fw.fly) { fw.wet = Math.min(1, (fw.wet || 0) + dt * .8); if (fw.wet > .45 && !fw.slide) follower.needShake = true; }
  else if (fw.wet > 0) {
    if (follower.needShake && state === 'idle' && !fw.act && !(fw.napK > .05) && !(fw.pantK > .3)) { follower.needShake = false; fw.act = 'shake'; fw.actP = 0; fw.actLen = 1.3; fw.actT = 9 + Math.random() * 6; }
    const shaking = fw.act === 'shake';
    fw.wet = Math.max(0, fw.wet - dt * (shaking ? .45 : .022));
    if (shaking && fw.wet > .04 && Math.random() < dt * 40) { const sz = (SPECIES[follower.sp] || {}).size || 1, a = Math.random() * Math.PI * 2, r = .3 * sz;
      stage.fx.spawn({ pos: follower.pos.clone().add(V(Math.cos(a) * r, (.35 + Math.random() * .3) * sz, Math.sin(a) * r)), vel: V(Math.cos(a) * (2 + Math.random() * 2), .8 + Math.random() * 1.6, Math.sin(a) * (2 + Math.random() * 2)), life: .55, size: .045, color: '#d8f4ff', grav: -9 }); }
  }
  // walking the Rimecrest drifts packs little clumps of snow into the partner's paw and belly fur; once back off
  // the snow it shakes them loose in a white puff, or they melt away slowly (Ember types melt it as it lands)
  { const ty = (SPECIES[follower.sp] || {}).types || [], c = fw.cold || 0;
    if (!ty.includes('Ember') && !fw.fly && !fw.slide && c > .4 && state === 'walk') fw.snow = Math.min(1, (fw.snow || 0) + dt * .06 * c);
    else if (fw.snow > 0) { if (c < .2 && fw.snow > .2) follower.needShake = true;
      if (follower.needShake && state === 'idle' && !fw.act && !(fw.napK > .05) && !(fw.pantK > .3) && !(fw.wet > 0)) { follower.needShake = false; fw.act = 'shake'; fw.actP = 0; fw.actLen = 1.3; fw.actT = 9 + Math.random() * 6; }
      const sh = fw.act === 'shake'; fw.snow = Math.max(0, fw.snow - dt * (sh ? .9 : c < .2 ? .012 : 0));
      if (sh && fw.snow > .03 && Math.random() < dt * 30) { const sz = (SPECIES[follower.sp] || {}).size || 1, a = Math.random() * Math.PI * 2, r = .25 * sz;
        stage.fx.spawn({ pos: follower.pos.clone().add(V(Math.cos(a) * r, (.12 + Math.random() * .25) * sz, Math.sin(a) * r)), vel: V(Math.cos(a) * (1.2 + Math.random()), .5 + Math.random(), Math.sin(a) * (1.2 + Math.random())), life: .6, size: .05, color: '#f4f8ff', grav: -6 }); } } }
  // in tall grass the partner bounds along in arcs, kicking up grass bits each time it lands
  follower.rig.inGrass = !!world.patchAt(follower.pos.x, follower.pos.z);
  if ((follower.rig.landed || 0) !== (follower.landSeen || 0)) { follower.landSeen = follower.rig.landed; if (follower.rig.inGrass) for (let i = 0; i < 3; i++) stage.fx.spawn({ pos: follower.pos.clone().add(V((Math.random() - .5) * .4, .3 + Math.random() * .3, (Math.random() - .5) * .4)), vel: V((Math.random() - .5) * 1.4, 1 + Math.random(), (Math.random() - .5) * 1.4), life: .6, size: .08, color: Math.random() < .5 ? '#7cc456' : '#a6e06a', leaf: true, solid: true, spin: 8, grav: -4 }); }
  // at night the partner now and then lifts its head and calls softly into the dark
  follower.rig.nightCall = NIGHT > .6 && !follower.rig.fly;
  follower.rig.cold = THREE.MathUtils.smoothstep(60 - Math.hypot(follower.pos.x - 100, follower.pos.z + 150), 0, 25);
  if (follower.rig.act === 'call' && follower.lastAct !== 'call') audio.cry(follower.sp, .3); follower.lastAct = follower.rig.act;
  follower.rig.listen = skipStone.on ? { x: skipStone.m.position.x, z: skipStone.m.position.z } : actualSpeedNow > .5 || (follower.watching && state !== 'walk') ? { x: P.pos.x, z: P.pos.z } : null;
  animateCreature(follower.rig, dt, state, sp);
}
function updateNpcs(dt) {
  for (const n of npcs) {
    if (n.hidden) continue;
    // far-away people are hidden, and those at middle distance animate a little less often
    const dP = Math.hypot(n.pos.x - P.pos.x, n.pos.z - P.pos.z); const far = dP > 85; if (n.rig.root.visible === far) n.rig.root.visible = !far;
    if (far && !n.wander) continue;
    n.lodT = (n.lodT || 0) + dt; if (dP > 30 && n.lodT < .05) continue; const ndt = n.lodT; n.lodT = 0;
    let sp = 0;
    if (n.wander && !busy) {
      n.wait -= ndt;
      if (!n.target && n.wait < 0) { const a = Math.random() * 6.28, r = Math.random() * n.wander; n.target = n.home.clone().add(V(Math.cos(a) * r, 0, Math.sin(a) * r)); }
      if (n.target) {
        const dir = n.target.clone().sub(n.pos).setY(0); const d = dir.length();
        if (d < .2) { n.target = null; n.wait = 2 + Math.random() * 4; }
        else { dir.normalize(); n.pos.addScaledVector(dir, 1.6 * ndt); n.rig.root.rotation.y = Math.atan2(dir.x, dir.z); sp = .4; }
      }
      n.pos.y = height(n.pos.x, n.pos.z); n.rig.root.position.copy(n.pos);
    }
    let lookAt = null;
    if (dP < 6 && sp === 0) { const yaw = Math.atan2(P.pos.x - n.pos.x, P.pos.z - n.pos.z) - n.rig.root.rotation.y; lookAt = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(lookAt) > 1.6) lookAt = null; }
    // with nobody to talk to, townsfolk now and then watch Wildkin pottering past: for a few seconds the head
    // follows the nearest one close by, with a small smile the first time it comes near
    n.kinT = (n.kinT ?? Math.random() * 6) - ndt; if (n.kinT < -(3 + (n.kinLen || 1))) { n.kinT = 5 + Math.random() * 5; n.kinLen = Math.random() * 2; }
    if (lookAt == null && sp === 0 && !far && !n.talking && n.kinT < 0) { let best = null, bd = 5;
      const cand = follower ? [follower.pos] : []; for (const a of ambient) if (a.c.root.visible) cand.push(a.pos);
      for (const q of cand) { const d = Math.hypot(q.x - n.pos.x, q.z - n.pos.z); if (d < bd) { bd = d; best = q; } }
      if (best) { const yaw = Math.atan2(best.x - n.pos.x, best.z - n.pos.z) - n.rig.root.rotation.y; const la = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        if (Math.abs(la) < 1.5) { lookAt = la; if (!n.kinSmile && !n.rig.expr) { n.rig.expr = 'happy'; n.rig.exprT = 1.4; } n.kinSmile = true; } }
      else n.kinSmile = false; }
    // a goodbye wave: once a chat ends and you walk off, the person you were talking to raises a hand and waves
    // you off for a moment, looking after you (not after a trainer's challenge)
    if (n.wasTalking && !n.talking && !n.trainer) n.byeT = 2.6; n.wasTalking = !!n.talking;
    let wave = false; if (n.byeT > 0) { n.byeT -= ndt; if (dP > 2.4 && dP < 14 && sp === 0) { wave = true; const yaw = Math.atan2(P.pos.x - n.pos.x, P.pos.z - n.pos.z) - n.rig.root.rotation.y; const la = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(la) < 1.6) lookAt = la; } }
    n.rig.lanternOn = NIGHT > .45; if (!far) animatePerson(n.rig, ndt, sp, { lookAt, talk: !!n.talking && !!(ui.dialog), wave });
  }
  for (const a of ambient) {
    const dA = Math.hypot(a.pos.x - P.pos.x, a.pos.z - P.pos.z); const farA = dA > 70; if (a.c.root.visible === farA) a.c.root.visible = !farA;
    if (farA) continue;
    a.wait -= dt; let st = 'idle';
    if (!a.target && a.wait < 0) { const ang = Math.random() * 6.28, r = Math.random() * a.r; a.target = a.home.clone().add(V(Math.cos(ang) * r, 0, Math.sin(ang) * r)); }
    if (a.target) {
      const dir = a.target.clone().sub(a.pos).setY(0); const d = dir.length();
      if (d < .2) { a.target = null; a.wait = Math.random() < .25 ? 25 + Math.random() * 25 : 1.5 + Math.random() * 4; } else { dir.normalize(); a.pos.addScaledVector(dir, 1.4 * dt); a.heading = Math.atan2(dir.x, dir.z); st = 'walk'; }
    }
    a.pos.y = height(a.pos.x, a.pos.z); a.c.root.position.copy(a.pos); a.c.root.rotation.y = a.heading;
    a.c.inGrass = !!world.patchAt(a.pos.x, a.pos.z);
    a.c.cold = THREE.MathUtils.smoothstep(60 - Math.hypot(a.pos.x - 100, a.pos.z + 150), 0, 25);
    a.c.snow = Math.max(0, Math.min(1, (a.c.snow || 0) + dt * (a.c.cold > .4 && st === 'walk' && !((SPECIES[a.c.sp] || {}).types || []).includes('Ember') ? .06 * a.c.cold : a.c.cold < .2 ? -.012 : 0)));
    a.c.watch = follower && follower.metKin === a && st !== 'walk' ? { x: follower.pos.x, z: follower.pos.z } : null;
    a.c.listen = dA < 12 && (actualSpeedNow > .5 || dA < 4) ? { x: P.pos.x, z: P.pos.z } : null;
    animateCreature(a.c, dt, st, .3);
  }
}
function titleNav(ev) {
  const open = (id) => !$(id).classList.contains('hide');
  // VR: the title screens are HTML the headset can't show, so slots are picked on the floating panel
  if (renderer.xr.isPresenting) { if (!vrPicking && (ev === 'ok' || ev === 'menu')) vrSlots(); return; }
  // pop-up boxes first, so a controller or keyboard can always get through them
  if (open('confirm')) {
    if (ev === 'left' || ev === 'right' || ev === 'up' || ev === 'down') confirmFocus = 1 - confirmFocus;
    if (ev === 'ok') (confirmFocus ? $('confirmYes') : $('confirmNo')).click();
    if (ev === 'back') $('confirmNo').click();
    markConfirm(); return;
  }
  if (open('namebox')) {
    if (ev === 'ok') $('nameGo').click();
    if (ev === 'back') { show('namebox', false); show('slots', true); focusSlots(); }
    return;
  }
  if (open('settings')) { if (ev === 'back' || ev === 'ok') $('setClose').click(); return; }
  if (open('help')) { if (ev === 'back' || ev === 'ok') $('helpClose').click(); return; }
  if (open('title')) { if (ev === 'ok') openSlots(); return; }
  if (!$('slots').classList.contains('hide')) {
    const bs = [...document.querySelectorAll('#slots button')];
    if (ev === 'down' || ev === 'right') slotFocus = (slotFocus + 1) % bs.length;
    if (ev === 'up' || ev === 'left') slotFocus = (slotFocus - 1 + bs.length) % bs.length;
    if (ev === 'ok') bs[slotFocus]?.click();
    if (ev === 'back') $('slotBack').click();
    focusSlots();
  }
}

let smallT = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(.05, clock.getDelta());
  windU.uTime.value += dt;
  updateWorld(dt);
  if (mode === 'title') {
    titleT += dt * .05;
    camWant.pos.set(Math.sin(titleT) * 34, 16, 120 + Math.cos(titleT) * 34); camWant.look.set(0, 2, 120);
    animatePerson(player, dt, 0); player.root.position.set(-16, height(-16, 137), 137);
    // in VR the title view stands you in Fernhollow instead of under the ground at the map's center
    if (renderer.xr.isPresenting) rig.position.set(-16, height(-16, 137), 137);
  }
  if (mode === 'battle' && stage.active) { stage.camPose(camWant); } else stage.vrFaced = false;
  if (!renderer.xr.isPresenting) {
    const k = mode === 'battle' ? Math.min(1, dt * 3.2) : Math.min(1, dt * 9);
    camCur.pos.lerp(camWant.pos, k); camCur.look.lerp(camWant.look, k);
    camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
    // field of view widens a touch when running, and settles back for battles and menus
    const fovWant = mode === 'world' ? 58 + 7 * Math.max(0, (P.camSp || 0) - .55) / .45 : 58;
    if (Math.abs(camera.fov - fovWant) > .01) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
  } else if (mode === 'battle' && stage.active) {
    const p = stage.origin.clone().addScaledVector(stage.f, -1.6).addScaledVector(stage.s, -1.2);
    rig.position.lerp(p, Math.min(1, dt * 4));
    if (!stage.vrFaced) { stage.vrFaced = true; rig.rotation.y = Math.atan2(-stage.f.x, -stage.f.z); }
  }
  stage.update(dt);
  updateFish(dt); skipStone.update(dt);
  updateFollower(dt); updateNpcs(dt);
  // VR panel placement
  if (ui.vr) { const need = ui.active() || !!ui.hudData; if (need && !ui._wasShown) ui.placePanel(camera); ui._wasShown = need; }
  ui.update(dt);
  // springs bubble, clouds drift
  for (const sp of world.springs) { if (sp.quiet) continue; sp.bubbles.forEach((b, i) => { const t = (windU.uTime.value * .6 + i / 8) % 1; b.position.set(Math.cos(i * 2.4) * .9 * (1 - t), .6 + t * 1.6, Math.sin(i * 2.4) * .9 * (1 - t)); b.scale.setScalar(.06 * (1 - t) + .02); }); sp.gem.position.y = 2.7 + Math.sin(windU.uTime.value * 2) * .1; }
  if (mode === 'title') DAY.t = .56; else if (S()) { DAY.t = (DAY.t + dt / DAY.len) % 1; S().time = DAY.t; }
  const nightK = applyTime(DAY.t);
  fireflies(dt, mode === 'title' ? V(0, 0, 120) : P.pos, nightK);
  leafSys(dt, mode === 'title' ? V(0, 0, 120) : P.pos);
  butterflies(dt, mode === 'title' ? V(0, 0, 120) : P.pos, nightK);
  if (world.circle) { const tt = windU.uTime.value; world.circle.ringMat.emissiveIntensity = .4 + Math.sin(tt * 1.6) * .3; world.circle.runeMat.emissiveIntensity = 1.1 + Math.sin(tt * 2.2) * .5; world.circle.crest.rotation.y = tt * .6; }
  world.clouds.forEach((c, i) => { c.position.x += dt * (1.2 + i % 3 * .4); if (c.position.x > 320) c.position.x = -320; });
  // sun shadows follow the action
  const focus = mode === 'battle' && stage.active ? stage.allySpot : (mode === 'title' ? V(0, 0, 120) : P.pos);
  // snap the shadow area to whole shadow-map texels, so shadow edges stay still instead of crawling as you move
  { const ts = (2 * SC) / sun.shadow.mapSize.x; shZ.copy(LIGHT_DIR).normalize(); shX.set(0, 1, 0).cross(shZ); if (shX.lengthSq() < 1e-6) shX.set(1, 0, 0); shX.normalize(); shY.copy(shZ).cross(shX);
    const a = focus.dot(shX), b = focus.dot(shY); shF.copy(focus).addScaledVector(shX, Math.round(a / ts) * ts - a).addScaledVector(shY, Math.round(b / ts) * ts - b);
    sun.position.copy(shF).addScaledVector(LIGHT_DIR, 120); sun.target.position.copy(shF); }
  camera.getWorldPosition(tmpV); world.sky.position.copy(tmpV); HQ.cam.copy(tmpV); HQ.player = player;
  // far-off grass and flowers are smaller than a pixel and mostly hidden by haze: skip drawing them
  smallT -= dt; if (smallT < 0 && world.small) { smallT = .3; const lim = Math.min(quality ? 170 : 130, HQ_SMALL[hq.tier]); if (!hq.tier && world.chunks) for (const m of world.chunks) { const bs = m.boundingSphere, vis = Math.hypot(bs.center.x - tmpV.x, bs.center.z - tmpV.z) - bs.radius < 110; if (m.visible !== vis) m.visible = vis; } for (const m of world.small) { const bs = m.boundingSphere; const vis = Math.hypot(bs.center.x - tmpV.x, bs.center.z - tmpV.z) - bs.radius < lim; if (m.visible !== vis) m.visible = vis; } }
  world.horizon.position.set(tmpV.x, 0, tmpV.z);
  world.sunSprite.position.copy(tmpV).addScaledVector(SUN_DIR, 360 * (hq.skyK || 1)); starGroup.position.copy(tmpV);
  fx.setNight(nightK);
  camFill.position.copy(camera.position); camFill.position.y += 1.2; camFill.target.position.copy(P.pos); camFill.target.position.y += 1.1;
  fx.render(tmpV);
});

// ---------- boot ----------------------------------------------------------------------------------------------------
$('loading').classList.add('hide'); show('title', true);
audio.music('title');
addEventListener('pointerdown', () => audio.init(), { once: true });
addEventListener('keydown', () => audio.init(), { once: true });
saves.init().then(() => { if (!$('slots').classList.contains('hide')) openSlots(); });
saves.onChange(() => { if (!$('slots').classList.contains('hide')) openSlots(); });
window.__wm = { Frustum: THREE.Frustum, perf: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, hq: hq.tier, quest1: QUEST1 }), dbg: { S: () => S(), setFollower: () => setFollower(), DAY, makeMon, follower: () => follower, settings }, kin: { buildCreature, animateCreature, SPECIES, scene }, cam: { get yaw() { return camYaw; }, set yaw(v) { camYaw = v; }, get pitch() { return camPitch; }, set pitch(v) { camPitch = v; }, get dist() { return camDist; }, set dist(v) { camDist = v; }, get lookY() { return camLookY; }, set lookY(v) { camLookY = v; } }, G, P, player, skipStone, ambient, butterflies, fireflies, npcs, stage, saves, world, wmap, prints, startGame, input, ui, talkTo, wildEncounter, trainerBattle, getMode: () => mode, isBusy: () => busy, follower: () => follower };
