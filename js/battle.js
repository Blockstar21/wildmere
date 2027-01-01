// Wildmere — turn-based battles staged right in the open world.
import * as THREE from 'three';
import { SPECIES, MOVES, ITEMS, TYPE_COLORS, typeMult, STATUS } from './data.js';
import { buildCreature, animateCreature, setFlash, setOpacity, buildPod, M } from './models.js';
import { stats, nameOf, calcDamage, gainXp, xpReward, catchChance, xpFrac, stageMult, movesFor } from './mon.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = (k) => k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
const FX = {
  hit: ['#ffffff', '#ffe9a8'], ember: ['#ff7a2a', '#ffd23f'], water: ['#3d9bff', '#bfe8ff'], leaf: ['#4fc45a', '#b8f06a'],
  volt: ['#ffe23f', '#ffffff'], rock: ['#9a8a70', '#c9b48d'], wind: ['#e8fbff', '#9fe0f0'], frost: ['#bfeaff', '#ffffff'],
  shade: ['#8a5ad6', '#ff7ad9'], buff: ['#7fffb0', '#ffffff'], debuff: ['#7fb8ff', '#3d5aa8'],
};

// ---------- particles -------------------------------------------------------------
class Particles {
  constructor(scene) {
    this.scene = scene; this.list = [];
    this.geo = new THREE.SphereGeometry(1, 10, 8);
    this.leafGeo = new THREE.SphereGeometry(1, 10, 6); this.leafGeo.scale(1, .25, .55);
    this.mats = new Map();
  }
  mat(c) { if (!this.mats.has(c)) this.mats.set(c, new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); return this.mats.get(c); }
  // a soft round puff that fades to nothing at its edge (dust, steam, mist), drawn as a sprite that always faces the camera
  softTex() { if (this._softTex !== undefined) return this._softTex; this._softTex = null; if (typeof document === 'undefined') return null;
    try { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); if (!g) return null; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.6)'); gr.addColorStop(.7, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      // a few lumps so each puff is a cloud of dust rather than a perfect circle
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28, x = 32 + Math.cos(a) * 12, y = 32 + Math.sin(a) * 12, r2 = g.createRadialGradient(x, y, 0, x, y, 13); r2.addColorStop(0, 'rgba(255,255,255,.25)'); r2.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r2; g.fillRect(0, 0, 64, 64); }
      this._softTex = new THREE.CanvasTexture(c); } catch (e) { this._softTex = null; } return this._softTex; }
  spawn(o) {
    const st = o.soft && !o.solid ? this.softTex() : null;
    const m = st ? new THREE.Sprite(new THREE.SpriteMaterial({ map: st, color: o.color, transparent: true, depthWrite: false, opacity: o.alpha ?? .5 })) : new THREE.Mesh(o.leaf ? this.leafGeo : this.geo, o.solid ? M(o.color) : o.soft ? new THREE.MeshBasicMaterial({ color: o.color, transparent: true, depthWrite: false, opacity: o.alpha ?? .5 }) : this.mat(o.color).clone());
    if (st) { o = Object.assign({}, o, { size: (o.size || .08) * 2.4 }); m.material.rotation = Math.random() * 6.28; }
    m.position.copy(o.pos); m.scale.setScalar(o.size || .08); this.scene.add(m);
    this.list.push({ m, v: o.vel ? o.vel.clone() : V(), life: o.life || .6, age: 0, g: o.grav ?? 0, drag: o.drag ?? 1, size: o.size || .08, spin: o.spin || 0, grow: o.grow || 0, solid: o.solid, a0: o.soft ? (o.alpha ?? .5) : 1 });
  }
  burst(pos, kind, n = 18, spread = 1) {
    const [a, b] = FX[kind] || FX.hit;
    for (let i = 0; i < n; i++) {
      const d = V(Math.random() - .5, Math.random() * .8 - .1, Math.random() - .5).normalize().multiplyScalar((1.5 + Math.random() * 3) * spread);
      const o = { pos: pos.clone(), vel: d, life: .4 + Math.random() * .5, size: .05 + Math.random() * .09, color: Math.random() < .5 ? a : b, grav: -3 };
      if (kind === 'leaf') { o.leaf = true; o.size = .12; o.spin = 8; o.grav = -1; o.solid = true; }
      if (kind === 'rock') { o.solid = true; o.size = .1 + Math.random() * .12; o.grav = -14; o.vel.y = 3 + Math.random() * 3; }
      if (kind === 'ember') { o.grav = 3; }
      if (kind === 'water') { o.grav = -9; o.vel.y += 2; }
      if (kind === 'frost') { o.grav = -.5; o.size *= .8; }
      if (kind === 'shade') { o.grav = 1.2; o.grow = .4; }
      if (kind === 'wind') { o.grav = 0; o.drag = .9; }
      this.spawn(o);
    }
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.age += dt;
      if (p.age >= p.life) { this.scene.remove(p.m); if (!p.solid) p.m.material.dispose(); this.list.splice(i, 1); continue; }
      p.v.y += p.g * dt; p.v.multiplyScalar(Math.pow(p.drag, dt * 60)); p.m.position.addScaledVector(p.v, dt);
      const k = p.age / p.life; const s = p.size * (1 + p.grow * k) * (p.solid || p.grow ? 1 : (1 - k * .7));
      p.m.scale.setScalar(s); if (p.spin) { p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * .7 * dt; }
      if (!p.solid) p.m.material.opacity = p.a0 * (1 - k);
    }
  }
}

// ---------- staging -----------------------------------------------------------------
export class Stage {
  constructor(G) { this.G = G; this.fx = new Particles(G.scene); this.tweens = []; this.active = false; this.ally = null; this.foe = null; this.shake = 0; }
  tween(dur, fn) { return new Promise(res => this.tweens.push({ t: 0, dur, fn, res })); }
  wait(s) { return this.tween(s, () => { }); }
  update(dt) {
    for (let i = this.tweens.length - 1; i >= 0; i--) { const tw = this.tweens[i]; tw.t += dt; const k = Math.min(1, tw.t / tw.dur); tw.fn(k); if (k >= 1) { this.tweens.splice(i, 1); tw.res(); } }
    this.fx.update(dt);
    for (const s of [this.ally, this.foe]) if (s && s.rig && !s.frozen) animateCreature(s.rig, dt, s.happy ? 'happy' : 'idle');
    this.shake = Math.max(0, this.shake - dt * 3);
  }
  begin(origin, dir, foeDist = 6.5) {
    const f = dir.clone().setY(0).normalize(); const s = V(-f.z, 0, f.x);
    const h = this.G.world.height;
    const at = (v) => { v.y = h(v.x, v.z); return v; };
    this.f = f; this.s = s; this.origin = origin.clone();
    this.allySpot = at(origin.clone().addScaledVector(f, 2.2).addScaledVector(s, 1.1));
    this.foeSpot = at(origin.clone().addScaledVector(f, foeDist));
    this.active = true; this.view = 'wide';
  }
  // camera framing for the battle
  camPose(out) {
    const mid = this.allySpot.clone().lerp(this.foeSpot, .5);
    const v = this.view;
    if (v === 'foe') { out.pos.copy(this.foeSpot).addScaledVector(this.f, -4.2).addScaledVector(this.s, -1.4).add(V(0, 1.7, 0)); out.look.copy(this.foeSpot).add(V(0, .9, 0)); }
    else if (v === 'ally') { out.pos.copy(this.allySpot).addScaledVector(this.f, 3.4).addScaledVector(this.s, 1.8).add(V(0, 1.4, 0)); out.look.copy(this.allySpot).add(V(0, .8, 0)); }
    else { out.pos.copy(this.origin).addScaledVector(this.f, -2.6).addScaledVector(this.s, -3.4).add(V(0, 2.6, 0)); out.look.copy(mid).add(V(0, .7, 0)).addScaledVector(this.f, .8); }
    if (this.shake > 0) out.pos.add(V((Math.random() - .5) * this.shake * .3, (Math.random() - .5) * this.shake * .3, 0));
  }
  place(side, mon) {
    const spot = side === 'ally' ? this.allySpot : this.foeSpot;
    const rig = buildCreature(mon.sp); rig.root.position.copy(spot);
    const to = side === 'ally' ? this.foeSpot : this.allySpot;
    rig.root.rotation.y = Math.atan2(to.x - spot.x, to.z - spot.z);
    this.G.scene.add(rig.root);
    const slot = { rig, spot, mon }; this[side] = slot; return slot;
  }
  remove(side) { const s = this[side]; if (s) { this.G.scene.remove(s.rig.root); this[side] = null; } }
  async wildAppear(mon) {
    const slot = this.place('foe', mon); const r = slot.rig.root;
    const start = this.foeSpot.clone().addScaledVector(this.f, 1.6).add(V(0, -.6, 0));
    this.view = 'foe'; this.G.audio.rustle();
    this.fx.burst(start.clone().add(V(0, .6, 0)), 'leaf', 16, .8);
    await this.tween(.55, k => { r.position.lerpVectors(start, this.foeSpot, k); r.position.y += Math.sin(k * Math.PI) * 1.6; r.scale.setScalar(.6 + .4 * k); });
    this.fx.burst(this.foeSpot.clone().add(V(0, .2, 0)), 'hit', 8, .5);
    this.G.audio.cry(mon.sp);
    await this.tween(.35, k => { r.scale.set(1 + Math.sin(k * Math.PI) * .15, 1 - Math.sin(k * Math.PI) * .12, 1); });
  }
  async sendOut(side, mon, fromPos) {
    const slot = this.place(side, mon); const r = slot.rig.root; r.scale.setScalar(.01);
    this.view = side === 'ally' ? 'ally' : 'foe';
    const pod = buildPod(); this.G.scene.add(pod);
    const a = fromPos ? fromPos.clone() : slot.spot.clone().addScaledVector(this.f, side === 'ally' ? -1.5 : 1.5).add(V(0, 1.4, 0));
    const b = slot.spot.clone().add(V(0, .4, 0));
    this.G.audio.whoosh();
    await this.tween(.45, k => { pod.position.lerpVectors(a, b, k); pod.position.y += Math.sin(k * Math.PI) * 1.2; pod.rotation.x += .4; });
    pod.userData.top.rotation.x = -1.2; this.fx.burst(b, 'buff', 20, .9); this.G.audio.pop();
    setFlash(slot.rig, 3, '#bffff0');
    await this.tween(.4, k => { r.scale.setScalar(Math.max(.01, ease(k) * (1 + Math.sin(k * Math.PI) * .1))); pod.scale.setScalar(1 - k); });
    this.G.scene.remove(pod);
    await this.tween(.25, k => setFlash(slot.rig, 3 * (1 - k), '#bffff0'));
    setFlash(slot.rig, 0);
    this.G.audio.cry(mon.sp);
  }
  async grow(side, mon) {
    const s = this[side]; if (!s) return;
    this.view = side;
    for (let i = 0; i < 5; i++) await this.tween(.3 - i * .04, k => setFlash(s.rig, 3.5 * Math.sin(k * Math.PI), '#ffffff'));
    this.screenFlash('rgba(255,255,255,.9)'); this.fx.burst(s.spot.clone().add(V(0, .8, 0)), 'buff', 40, 1.4);
    const spot = s.spot; this.remove(side);
    const slot = this.place(side, mon); const r = slot.rig.root; setFlash(slot.rig, 3, '#ffffff');
    await this.tween(.7, k => { r.scale.setScalar(.6 + .4 * ease(k)); setFlash(slot.rig, 3 * (1 - k), '#ffffff'); });
    setFlash(slot.rig, 0); this.ring(spot.clone().add(V(0, .1, 0)), '#ffe08a', 3, .6); this.G.audio.cry(mon.sp);
  }
  async recall(side) {
    const s = this[side]; if (!s) return;
    setFlash(s.rig, 2, '#bffff0'); this.G.audio.pop();
    await this.tween(.35, k => s.rig.root.scale.setScalar(1 - k * .99));
    this.remove(side);
  }
  async attack(side, moveId, res) {
    const A = this[side], T = this[side === 'ally' ? 'foe' : 'ally']; if (!A || !T) return;
    const mv = MOVES[moveId]; const ar = A.rig.root;
    A.rig.mood = 'fierce'; A.rig.moodT = 1.2;
    const home = A.spot.clone(); const dir = T.spot.clone().sub(A.spot); dir.y = 0;
    this.view = 'wide';
    const tgt = T.spot.clone().add(V(0, T.rig.height * .5, 0));
    if (!mv.pow) {
      // status move: glow on self or target
      const who = mv.self ? A : T; const kind = mv.self ? 'buff' : 'debuff';
      await this.tween(.3, k => { ar.position.y = home.y + Math.sin(k * Math.PI) * .4; });
      this.G.audio.status(!!mv.self);
      for (let i = 0; i < 3; i++) { this.fx.burst(who.spot.clone().add(V(0, .3 + i * .4, 0)), kind, 10, .5); await this.wait(.12); }
      return;
    }
    const contact = mv.contact || mv.fx === 'hit' || mv.fx === 'rock' && mv.pow > 60;
    if (contact) {
      this.G.audio.whoosh();
      await this.tween(.22, k => { ar.position.copy(home).addScaledVector(dir, ease(k) * .62); ar.position.y += Math.sin(k * Math.PI) * .5; });
    } else {
      await this.tween(.2, k => { ar.position.copy(home).addScaledVector(dir, -.08 * Math.sin(k * Math.PI)); ar.scale.set(1, 1 - Math.sin(k * Math.PI) * .12, 1); });
      // projectile
      const start = A.spot.clone().add(V(0, A.rig.height * .6, 0));
      this.G.audio.fx(mv.fx);
      if (mv.fx === 'volt') this.bolt(start, tgt);
      const kind = mv.fx; const [c1, c2] = FX[kind] || FX.hit;
      await this.tween(.35, k => {
        const p = start.clone().lerp(tgt, k); p.y += Math.sin(k * Math.PI) * (kind === 'water' ? .8 : .3);
        for (let i = 0; i < 2; i++) this.fx.spawn({ pos: p.clone().add(V((Math.random() - .5) * .2, (Math.random() - .5) * .2, (Math.random() - .5) * .2)), vel: V(0, kind === 'ember' ? 1 : 0, 0), life: .3, size: .12 + Math.random() * .1, color: Math.random() < .5 ? c1 : c2, leaf: kind === 'leaf', solid: kind === 'leaf' || kind === 'rock' });
      });
    }
    if (res.miss) {
      const tr = T.rig.root; const tHome = T.spot.clone(); const side2 = this.s.clone();
      this.G.audio.miss();
      await this.tween(.3, k => { tr.position.copy(tHome).addScaledVector(side2, Math.sin(k * Math.PI) * .8); });
    } else {
      this.fx.burst(tgt, mv.fx, res.mult > 1 ? 30 : 18, res.mult > 1 ? 1.3 : 1);
      this.fx.burst(tgt, 'hit', 8, .6);
      T.rig.mood = 'hurt'; T.rig.moodT = res.mult > 1 || res.crit ? 1.1 : .8;
      this.signature(mv.fx, T);
      this.ring(tgt, (FX[mv.fx] || FX.hit)[0], res.mult > 1 ? 3.2 : 2.2, .4, false);
      if (res.dmg) this.number(tgt.clone().add(V(0, T.rig.height * .6, 0)), '-' + res.dmg, res.mult > 1 ? '#ffd25a' : res.mult < 1 ? '#c9d6e2' : '#ffffff');
      if (res.mult > 1 || res.crit) this.screenFlash((FX[mv.fx] || FX.hit)[0]);
      this.G.audio.hit(res.mult);
      this.shake = res.mult > 1 || res.crit ? 1 : .5;
      const tr = T.rig.root; const tHome = T.spot.clone();
      await this.tween(.42, k => {
        setFlash(T.rig, (Math.floor(k * 8) % 2 === 0) ? 1.4 * (1 - k) : 0, '#ffffff');
        tr.position.copy(tHome).addScaledVector(dir.clone().normalize(), Math.sin(k * Math.PI) * .25);
        tr.rotation.z = Math.sin(k * 20) * .12 * (1 - k);
      });
      setFlash(T.rig, 0); tr.rotation.z = 0;
    }
    if (contact) await this.tween(.25, k => { ar.position.copy(home).addScaledVector(dir, (1 - ease(k)) * .62); });
    ar.position.copy(home); ar.scale.set(1, 1, 1);
  }
  bolt(a, b) {
    const pts = []; for (let i = 0; i <= 10; i++) { const p = a.clone().lerp(b, i / 10); if (i > 0 && i < 10) p.add(V((Math.random() - .5) * .5, (Math.random() - .5) * .5, (Math.random() - .5) * .5)); pts.push(p); }
    const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), 40, .04, 6), new THREE.MeshBasicMaterial({ color: '#fff7a0', transparent: true, blending: THREE.AdditiveBlending }));
    this.G.scene.add(line);
    this.tween(.35, k => { line.material.opacity = 1 - k; }).then(() => { this.G.scene.remove(line); line.geometry.dispose(); });
  }
  // ---- bigger effects
  ring(pos, color, size = 2.2, dur = .45, flat = true) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(.5, .06, 8, 40), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(pos); if (flat) m.rotation.x = Math.PI / 2; else m.lookAt(this.G.camera.getWorldPosition(V()));
    this.G.scene.add(m);
    this.tween(dur, k => { m.scale.setScalar(.2 + k * size); m.material.opacity = 1 - k; }).then(() => { this.G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
  }
  glow(pos, color, size = 2.5, dur = .35) {
    if (!this.glowTex) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); if (g && g.createRadialGradient) { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } this.glowTex = new THREE.CanvasTexture(c); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.position.copy(pos); this.G.scene.add(sp);
    this.tween(dur, k => { sp.scale.setScalar(size * (.5 + k)); sp.material.opacity = 1 - k; }).then(() => { this.G.scene.remove(sp); sp.material.dispose(); });
  }
  number(pos, text, color = '#ffffff') {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    if (g && g.fillText) { g.font = 'bold 84px Fredoka, Nunito, sans-serif'; g.textAlign = 'center'; g.lineWidth = 12; g.strokeStyle = 'rgba(20,30,40,.85)'; g.strokeText(text, 128, 92); g.fillStyle = color; g.fillText(text, 128, 92); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.renderOrder = 997;
    sp.position.copy(pos); sp.scale.set(1.2, .6, 1); this.G.scene.add(sp);
    const y0 = pos.y;
    this.tween(1.1, k => { sp.position.y = y0 + k * 1.1; sp.material.opacity = k < .7 ? 1 : 1 - (k - .7) / .3; const sc = 1 + Math.sin(Math.min(1, k * 4) * Math.PI) * .25; sp.scale.set(1.2 * sc, .6 * sc, 1); }).then(() => { this.G.scene.remove(sp); t.dispose(); sp.material.dispose(); });
  }
  signature(kind, T) {
    const base = T.spot.clone(), h = T.rig.height, mid = base.clone().add(V(0, h * .5, 0));
    const [c1, c2] = FX[kind] || FX.hit;
    if (kind === 'ember') {
      this.tween(.6, k => { for (let i = 0; i < 3; i++) { const a = k * 14 + i * 2.1, r = .9 * (1 - k * .5); this.fx.spawn({ pos: base.clone().add(V(Math.cos(a) * r, k * h * 1.2, Math.sin(a) * r)), vel: V(0, 1.5, 0), life: .45, size: .16, color: i % 2 ? c1 : c2, grav: 1 }); } });
      this.glow(mid, '#ff9a3a', 3.4, .5);
    } else if (kind === 'water') {
      this.tween(.55, k => { for (let i = 0; i < 2; i++) { const a = -k * 12 + i * Math.PI, r = 1 - k * .6; this.fx.spawn({ pos: base.clone().add(V(Math.cos(a) * r, .2 + k * h, Math.sin(a) * r)), vel: V(0, -1, 0), life: .5, size: .13, color: i ? c1 : c2, grav: -6 }); } });
      this.ring(base.clone().add(V(0, .08, 0)), '#bfe8ff', 3, .6);
    } else if (kind === 'leaf') {
      this.tween(.7, k => { const a = k * 16, r = 1.1 - k * .4; this.fx.spawn({ pos: base.clone().add(V(Math.cos(a) * r, k * h * 1.3, Math.sin(a) * r)), vel: V(-Math.sin(a), .5, Math.cos(a)).multiplyScalar(1.5), life: .6, size: .13, color: c1, leaf: true, solid: true, spin: 9 }); });
    } else if (kind === 'volt') {
      for (let i = 0; i < 3; i++) setTimeout(() => this.bolt(mid.clone().add(V((Math.random() - .5) * 1.2, 5, (Math.random() - .5) * 1.2)), mid.clone().add(V(0, -.3, 0))), i * 90);
      this.glow(mid, '#fff6a0', 4, .4);
      this.ring(base.clone().add(V(0, .08, 0)), '#ffe23f', 2.6, .5);
    } else if (kind === 'rock') {
      for (let i = 0; i < 6; i++) this.fx.spawn({ pos: mid.clone().add(V((Math.random() - .5) * 1.4, 3 + Math.random() * 1.5, (Math.random() - .5) * 1.4)), vel: V(0, -4, 0), life: .7, size: .14 + Math.random() * .14, color: '#9a8a70', solid: true, grav: -18 });
      this.ring(base.clone().add(V(0, .08, 0)), '#d8c8a0', 2.4, .5);
    } else if (kind === 'wind') {
      for (let i = 0; i < 3; i++) setTimeout(() => this.ring(mid.clone().add(V(0, (i - 1) * .35, 0)), '#e8fbff', 1.8, .45), i * 70);
    } else if (kind === 'frost') {
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; this.fx.spawn({ pos: mid.clone(), vel: V(Math.cos(a) * 3, (Math.random() - .3) * 2, Math.sin(a) * 3), life: .5, size: .1, color: i % 2 ? '#ffffff' : '#bfeaff', grav: -2 }); }
      this.glow(mid, '#cfefff', 3, .45);
    } else if (kind === 'shade') {
      this.tween(.5, k => { for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28, r = 1.5 * (1 - k); this.fx.spawn({ pos: mid.clone().add(V(Math.cos(a) * r, (Math.random() - .5) * r, Math.sin(a) * r)), life: .25, size: .12, color: i ? c1 : c2 }); } });
      this.glow(mid, '#b07aff', 3.2, .55);
    } else this.glow(mid, '#ffffff', 2.4, .3);
  }
  screenFlash(color) { const f = document.getElementById('flash'); if (!f) return; f.style.background = color; f.classList.remove('hit'); void f.offsetWidth; f.classList.add('hit'); }

  async faint(side) {
    const s = this[side]; if (!s) return; s.frozen = true;
    this.G.audio.faint();
    s.rig.eyes.forEach(e => { e.scale.set(1.1, .08, 1); }); if (s.rig.brows) s.rig.brows.forEach(b => { b.visible = false; });
    const r = s.rig.root; const y0 = r.position.y;
    await this.tween(.8, k => { r.position.y = y0 - k * .5; r.scale.setScalar(1 - k * .5); r.rotation.z = k * .6; setOpacity(s.rig, 1 - k); });
    this.remove(side);
  }
  async throwPod(shakes, success, glow = false) {
    const T = this.foe; const pod = buildPod(); this.G.scene.add(pod);
    if (glow && pod.userData.gem) { const gm = pod.userData.gem.material.clone(); gm.color && gm.color.set('#ffd65a'); gm.emissive && gm.emissive.set('#ffb52e'); pod.userData.gem.material = gm; }
    const a = this.origin.clone().add(V(0, 1.5, 0)).addScaledVector(this.s, .3);
    const b = T.spot.clone().add(V(0, T.rig.height * .6, 0));
    this.view = 'foe';
    this.G.audio.whoosh();
    await this.tween(.7, k => { pod.position.lerpVectors(a, b, k); pod.position.y += Math.sin(k * Math.PI) * 2.2; pod.rotation.x -= .35; });
    pod.rotation.set(0, 0, 0); pod.lookAt(this.origin.x, pod.position.y, this.origin.z);
    pod.userData.top.rotation.x = -1.3; this.G.audio.pop();
    this.fx.burst(b, 'buff', 24, 1);
    const r = T.rig.root;
    setFlash(T.rig, 3, '#bffff0');
    await this.tween(.45, k => { r.scale.setScalar(Math.max(.01, 1 - k)); r.position.lerpVectors(T.spot, b, k); });
    r.visible = false;
    pod.userData.top.rotation.x = 0;
    const ground = T.spot.clone().add(V(0, .2, 0));
    await this.tween(.4, k => { pod.position.lerpVectors(b, ground, k); pod.position.y += Math.abs(Math.sin(k * Math.PI * 2)) * .3 * (1 - k); });
    for (let i = 0; i < shakes; i++) {
      await this.wait(.35); this.G.audio.shake();
      await this.tween(.45, k => { pod.rotation.z = Math.sin(k * Math.PI * 2) * .5; pod.userData.gem.material.emissiveIntensity = 1.6 + Math.sin(k * Math.PI) * 2; });
    }
    await this.wait(.3);
    if (success) {
      this.G.audio.caught();
      for (let i = 0; i < 3; i++) { this.fx.burst(ground.clone().add(V(0, .3, 0)), 'volt', 10, .5); await this.wait(.12); }
      this.foe.caught = true; this.foePod = pod; this.remove('foe');
      return true;
    }
    pod.userData.top.rotation.x = -1.4; this.fx.burst(ground, 'buff', 20, 1); this.G.audio.pop();
    r.visible = true; setFlash(T.rig, 2, '#bffff0');
    await this.tween(.35, k => { r.scale.setScalar(Math.max(.01, k)); r.position.lerpVectors(ground, T.spot, k); pod.scale.setScalar(1 - k); });
    setFlash(T.rig, 0); this.G.scene.remove(pod);
    return false;
  }
  end() {
    this.remove('ally'); this.remove('foe');
    if (this.foePod) { const p = this.foePod; this.foePod = null; this.tween(.4, k => p.scale.setScalar(1 - k)).then(() => this.G.scene.remove(p)); }
    this.active = false;
  }
}

// ---------- the battle itself -------------------------------------------------------------
const STAT_NAMES = { atk: 'Attack', def: 'Defense', spd: 'Speed' };

export async function runBattle(G, opts) {
  const { ui, stage, audio } = G; const st = G.state;
  const say = (t, auto = .95) => ui.say(t, { auto });
  const kind = opts.trainer ? 'trainer' : 'wild';
  const foes = opts.foes; let fi = 0;
  const stages = { ally: {}, foe: {} };
  const team = st.team;
  let ai = team.findIndex(m => m.hp > 0);
  const participants = new Set();
  let runTries = 0;
  const disp = { ally: 0, foe: 0 };
  const seen = (sp) => { if (!st.dex.seen.includes(sp)) st.dex.seen.push(sp); };

  const card = (m, side) => {
    const s = stats(m);
    const c = { name: nameOf(m), lvl: m.lvl, hp: disp[side], maxhp: s.maxhp, types: SPECIES[m.sp].types, st: m.st ? STATUS[m.st.k] : null };
    if (side === 'ally') { c.showNum = true; c.xp = xpFrac(m); c.team = team.map(t => t.hp > 0); }
    else { c.caught = st.dex.caught.includes(m.sp); if (kind === 'trainer') c.team = foes.map(t => t.hp > 0); }
    return c;
  };
  const refresh = () => ui.hud({ foe: foes[fi] ? card(foes[fi], 'foe') : null, ally: team[ai] ? card(team[ai], 'ally') : null });
  const animHp = async (side, to) => {
    const from = disp[side]; await stage.tween(.5, k => { disp[side] = from + (to - from) * k; refresh(); });
  };

  // intro
  stage.begin(opts.origin, opts.dir, opts.foeDist);
  audio.music(opts.trainer?.leader ? 'leader' : kind === 'trainer' ? 'trainer' : 'wild');
  if (kind === 'wild') {
    disp.foe = foes[0].hp; seen(foes[0].sp);
    await stage.wildAppear(foes[0]); refresh();
    await say(`A wild ${nameOf(foes[0])} jumped out of the grass!`, 1.2);
  } else {
    await ui.say(opts.trainer.intro, { who: opts.trainer.name });
    disp.foe = foes[0].hp; seen(foes[0].sp);
    stage.view = 'foe';
    await stage.sendOut('foe', foes[0], opts.trainerPos ? opts.trainerPos.clone().add(V(0, 1.4, 0)) : null); refresh();
    await say(`${opts.trainer.name} sent out ${nameOf(foes[0])}!`);
  }
  disp.ally = team[ai].hp;
  await stage.sendOut('ally', team[ai], opts.origin.clone().add(V(0, 1.4, 0))); refresh();
  participants.add(team[ai].uid);
  await say(`Go, ${nameOf(team[ai])}!`, .8);

  const doMove = async (side, moveId) => {
    const A = side === 'ally' ? team[ai] : foes[fi], D = side === 'ally' ? foes[fi] : team[ai];
    const os = side === 'ally' ? 'foe' : 'ally';
    const mv = MOVES[moveId];
    if (A.st) {
      const k = A.st.k;
      if (k === 'drowse') {
        if (A.st.turns-- > 0) { sfx(side, 'debuff', 8, .3, 1.4); await say(`${nameOf(A)} is fast asleep...`, .8); return; }
        delete A.st; refresh(); await say(`${nameOf(A)} woke up!`, .7);
      } else if (k === 'shock' && Math.random() < .25) { sfx(side, 'volt', 12, .5); await say(`${nameOf(A)} is locked up by static!`, .8); return; }
      else if (k === 'chill' && Math.random() < .2) { sfx(side, 'frost', 12, .5); await say(`${nameOf(A)} is too chilled to move!`, .8); return; }
    }
    await say(`${side === 'foe' && kind === 'wild' ? 'The wild ' : side === 'foe' ? 'The foe\'s ' : ''}${nameOf(A)} used ${mv.name}!`, .7);
    const res = calcDamage(A, D, moveId, stages[side], stages[os]);
    if (A.st && A.st.k === 'burn' && res.dmg) res.dmg = Math.max(1, Math.floor(res.dmg * .75));
    if (!mv.pow && !res.miss) res.mult = 1;
    await stage.attack(side, moveId, res);
    if (res.miss) { await say(`${nameOf(A)}'s attack missed!`, .8); return; }
    if (mv.pow) {
      D.hp = Math.max(0, D.hp - res.dmg); await animHp(os, D.hp);
      if (res.crit) await say('A critical hit!', .7);
      if (res.mult > 1) await say("It's super effective!", .8);
      else if (res.mult > 0 && res.mult < 1) await say("It's not very effective...", .8);
      if (mv.drain && res.dmg > 0) { const mh = stats(A).maxhp; A.hp = Math.min(mh, A.hp + Math.ceil(res.dmg * mv.drain)); await animHp(side, A.hp); await say(`${nameOf(A)} drank in some energy.`, .7); }
      if (mv.status && D.hp > 0 && !D.st && Math.random() < mv.status[1]) {
        const k = mv.status[0]; D.st = { k, turns: k === 'drowse' ? 1 + Math.floor(Math.random() * 3) : 0 };
        sfx(os, { burn: 'ember', shock: 'volt', chill: 'frost', sap: 'leaf', drowse: 'shade' }[k], 22, .8);
        refresh(); await say(`${nameOf(D)} ${STATUS[k].msg}`, .9);
      }
    } else {
      const eff = mv.self ? [side, mv.self, A] : [os, mv.foe, D];
      for (const [k, d] of Object.entries(eff[1])) {
        const cur = stages[eff[0]][k] || 0; const nv = Math.max(-4, Math.min(4, cur + d));
        if (nv === cur) await say(`${nameOf(eff[2])}'s ${STAT_NAMES[k]} won't go any ${d > 0 ? 'higher' : 'lower'}!`, .8);
        else { stages[eff[0]][k] = nv; await say(`${nameOf(eff[2])}'s ${STAT_NAMES[k]} ${d > 0 ? 'rose' : 'fell'}!`, .8); }
      }
    }
  };
  const foeMove = () => {
    const f = foes[fi]; const list = f.moves.length ? f.moves : movesFor(f.sp, f.lvl);
    const scored = list.map(id => { const mv = MOVES[id]; const w = mv.pow ? mv.pow * typeMult(mv.type, SPECIES[team[ai].sp].types) * (SPECIES[f.sp].types.includes(mv.type) ? 1.5 : 1) : 30; return { id, w: w * (Math.random() * .6 + .7) }; });
    scored.sort((a, b) => b.w - a.w); return Math.random() < .7 ? scored[0].id : list[Math.floor(Math.random() * list.length)];
  };
  const sfx = (side, kind, n, sp, h = .8) => { const o = stage[side]; if (stage.fx && o && o.spot) stage.fx.burst(o.spot.clone().add(new THREE.Vector3(0, h, 0)), kind, n, sp); };
  const speed = (side) => { const m = side === 'ally' ? team[ai] : foes[fi]; return stats(m).spd * stageMult(stages[side].spd || 0) * (m.st && m.st.k === 'chill' ? .5 : 1); };

  const chooseTeam = async (forced) => {
    for (; ;) {
      const items = team.map((m, i) => ({ label: nameOf(m), sub: `Lv ${m.lvl}  ${m.hp}/${stats(m).maxhp}`, bar: m.hp / stats(m).maxhp, disabled: m.hp <= 0 || (i === ai && !forced) || (forced && i === ai) }));
      const i = await ui.choose(forced ? 'Choose who goes next' : 'Switch to who?', items, { cancel: !forced });
      if (i < 0) return -1;
      return i;
    }
  };
  const switchTo = async (i) => {
    if (team[ai] && team[ai].hp > 0) { await say(`Come back, ${nameOf(team[ai])}!`, .6); await stage.recall('ally'); }
    ai = i; stages.ally = {}; disp.ally = team[ai].hp; participants.add(team[ai].uid);
    await stage.sendOut('ally', team[ai], opts.origin.clone().add(V(0, 1.4, 0))); refresh();
    await say(`Go, ${nameOf(team[ai])}!`, .7);
  };
  const growQ = [];
  const awardXp = async () => {
    const foe = foes[fi]; const total = xpReward(foe, kind === 'trainer');
    const alive = team.filter(m => participants.has(m.uid) && m.hp > 0);
    for (const m of alive) {
      const amt = m === team[ai] ? total : Math.floor(total / 2);
      await say(`${nameOf(m)} gained ${amt} XP!`, .7);
      const evs = gainXp(m, amt);
      if (m === team[ai]) { disp.ally = m.hp; refresh(); }
      for (const ev of evs) {
        if (ev.type === 'level') { audio.levelUp(); if (m === team[ai]) { if (stage.ally) stage.ally.happy = true; disp.ally = m.hp; refresh(); } await ui.say(`${nameOf(m)} grew to level ${ev.lvl}!`); if (stage.ally) stage.ally.happy = false; }
        if (ev.type === 'learn') await learnMove(m, ev.move);
      }
      const gr = SPECIES[m.sp].grows; if (gr && m.lvl >= gr[0] && evs.some(e => e.type === 'level') && !growQ.includes(m)) growQ.push(m);
    }
    participants.clear(); if (team[ai]) participants.add(team[ai].uid);
  };
  const learnMove = async (m, mv) => {
    if (m.moves.length < 4) { m.moves.push(mv); audio.levelUp(); await ui.say(`${nameOf(m)} learned ${MOVES[mv].name}!`); return; }
    await ui.say([`${nameOf(m)} wants to learn ${MOVES[mv].name}, but already knows four moves.`, 'Pick a move to forget, or keep the old ones.']);
    const items = m.moves.map(id => ({ label: MOVES[id].name, sub: `${MOVES[id].type} ${MOVES[id].pow || '-'}`, color: TYPE_COLORS[MOVES[id].type] }));
    items.push({ label: `Skip ${MOVES[mv].name}` });
    const i = await ui.choose(`Forget a move for ${MOVES[mv].name}?`, items, { cancel: false });
    if (i < 0 || i === 4) { await ui.say(`${nameOf(m)} did not learn ${MOVES[mv].name}.`); return; }
    const old = m.moves[i]; m.moves[i] = mv; await ui.say(`${nameOf(m)} forgot ${MOVES[old].name} and learned ${MOVES[mv].name}!`);
  };

  let result = null;
  while (!result) {
    // ---- player's choice
    let action = null;
    while (!action) {
      const c = await ui.choose(`What will ${nameOf(team[ai])} do?`, [
        { label: 'Fight', color: '#ff7a5a' }, { label: 'Bag', color: '#ffc83a' },
        { label: 'Team', color: '#4cd964' }, { label: 'Run', color: '#5aa8ff', disabled: kind === 'trainer' },
      ], { cols: 2, cancel: false, cls: 'battle' });
      if (c === 0) {
        const mons = team[ai].moves;
        const k = await ui.choose('Moves', mons.map(id => { const mv = MOVES[id]; return { label: mv.name, sub: mv.type, right: mv.pow ? `Pow ${mv.pow}` : 'Status', color: TYPE_COLORS[mv.type] }; }), { cols: 2, cls: 'battle moves' });
        if (k >= 0) action = { t: 'move', id: mons[k] };
      } else if (c === 1) {
        const its = ['pod', 'glowpod', 'salve', 'tonic', 'sprig'].filter(id => (st.bag[id] || 0) > 0);
        if (!its.length) { await ui.say('Your bag is empty.'); continue; }
        const k = await ui.choose('Bag', its.map(id => ({ label: ITEMS[id].name, right: 'x' + st.bag[id], disabled: (id === 'pod' || id === 'glowpod') && kind === 'trainer' })), {});
        if (k < 0) continue;
        const id = its[k];
        if (id === 'pod' || id === 'glowpod') action = { t: 'pod', id };
        else {
          const rev = id === 'sprig';
          const t = await ui.choose(`Use ${ITEMS[id].name} on?`, team.map(m => ({ label: nameOf(m), sub: m.hp <= 0 ? 'Fainted' : `${m.hp}/${stats(m).maxhp}`, bar: m.hp / stats(m).maxhp, disabled: rev ? m.hp > 0 : (m.hp <= 0 || m.hp >= stats(m).maxhp) })), {});
          if (t >= 0) action = { t: 'heal', id, target: t };
        }
      } else if (c === 2) {
        const i = await chooseTeam(false); if (i >= 0) action = { t: 'switch', i };
      } else if (c === 3) action = { t: 'run' };
    }

    // ---- resolve turn
    const fMove = foeMove();
    const foeTurn = async () => { if (foes[fi].hp > 0 && team[ai].hp > 0) await doMove('foe', fMove); };
    if (action.t === 'run') {
      runTries++;
      const ok = speed('ally') >= speed('foe') || Math.random() < .45 + runTries * .2;
      if (ok) { audio.run(); await say('You got away safely!', .9); result = 'run'; break; }
      await say("Couldn't get away!", .8); await foeTurn();
    } else if (action.t === 'switch') { await switchTo(action.i); await foeTurn(); }
    else if (action.t === 'heal') {
      st.bag[action.id]--; const m = team[action.target];
      if (action.id === 'sprig') { m.hp = Math.max(1, Math.floor(stats(m).maxhp / 2)); audio.heal(); await say(`${nameOf(m)} is back on its feet!`, .8); }
      else {
        const amt = action.id === 'tonic' ? 60 : 25;
        m.hp = Math.min(stats(m).maxhp, m.hp + amt); audio.heal();
        if (action.target === ai) await animHp('ally', m.hp);
        await say(`${nameOf(m)} recovered some HP.`, .8);
      }
      await foeTurn();
    } else if (action.t === 'pod') {
      const pid = action.id || 'pod'; const glow = pid === 'glowpod';
      st.bag[pid]--;
      await say(`You threw a ${ITEMS[pid].name}!`, .5);
      const p = catchChance(foes[fi], (glow ? 1.8 : 1) * (foes[fi].st ? 1.5 : 1)); const success = Math.random() < p;
      const shakes = success ? 3 : (Math.random() < p * 1.6 ? 2 : Math.random() < .5 ? 1 : 0);
      ui.hud(null);
      const ok = await stage.throwPod(shakes, success, glow);
      refresh();
      if (ok) {
        const m = foes[fi]; ui.hud(null);
        if (!st.dex.caught.includes(m.sp)) st.dex.caught.push(m.sp);
        await ui.say(`Gotcha! ${nameOf(m)} was befriended!`);
        if (team.length < 6) { team.push(m); await ui.say(`${nameOf(m)} joined your team.`); }
        else { st.box.push(m); await ui.say(`Your team is full, so ${nameOf(m)} was sent to the Box at the Rest Spring.`); }
        result = 'caught'; break;
      }
      await say(['Oh no! It broke free!', 'Almost had it!', 'So close!', 'Argh, nearly!'][shakes], .9);
      await foeTurn();
    } else {
      const allyFirst = speed('ally') > speed('foe') || (speed('ally') === speed('foe') && Math.random() < .5);
      if (allyFirst) { await doMove('ally', action.id); await foeTurn(); }
      else { await doMove('foe', fMove); if (team[ai].hp > 0 && foes[fi].hp > 0) await doMove('ally', action.id); }
    }

    // ---- end of turn: burns and thorns
    for (const [side2, m] of [['ally', team[ai]], ['foe', foes[fi]]]) {
      if (!m || m.hp <= 0 || !m.st || !['burn', 'sap'].includes(m.st.k)) continue;
      const chip = Math.max(1, Math.floor(stats(m).maxhp / 12)); m.hp = Math.max(0, m.hp - chip);
      sfx(side2, m.st.k === 'burn' ? 'ember' : 'leaf', 12, .5, .7);
      await animHp(side2, m.hp); await say(`${nameOf(m)} is hurt by its ${m.st.k === 'burn' ? 'burn' : 'thorns'}!`, .8);
    }

    // ---- faint checks
    if (foes[fi].hp <= 0) {
      await stage.faint('foe');
      await say(`${kind === 'wild' ? 'The wild ' : 'The foe\'s '}${nameOf(foes[fi])} fainted!`, .9);
      await awardXp();
      if (fi + 1 < foes.length) {
        fi++; disp.foe = foes[fi].hp; seen(foes[fi].sp); stages.foe = {};
        await stage.sendOut('foe', foes[fi], opts.trainerPos ? opts.trainerPos.clone().add(V(0, 1.4, 0)) : null); refresh();
        await say(`${opts.trainer.name} sent out ${nameOf(foes[fi])}!`, .9);
      } else { result = 'win'; }
    }
    if (!result && team[ai].hp <= 0) {
      await stage.faint('ally');
      await say(`${nameOf(team[ai])} fainted!`, .9);
      if (!team.some(m => m.hp > 0)) { result = 'lose'; break; }
      const i = await chooseTeam(true); await switchTo(i);
    }
    refresh();
  }

  if (result === 'win' && kind === 'trainer') {
    audio.music('victory');
    await ui.say(`You defeated ${opts.trainer.name}!`);
    await ui.say(opts.trainer.lose, { who: opts.trainer.name });
    st.coins += opts.trainer.reward; await ui.say(`You received ${opts.trainer.reward} coins.`);
  } else if (result === 'win') { audio.music('victory'); if (stage.ally && stage.wait && team[ai] && team[ai].hp > 0) { stage.ally.happy = true; await stage.wait(1.2); stage.ally.happy = false; } }
  if (result === 'lose') {
    ui.hud(null);
    await ui.say(['You have no Wildkin left who can battle!', 'You hurried back to the last Rest Spring to recover...']);
  }
  // creatures that reached their growing level can grow now (the player can say not yet; it asks again next level)
  if (result !== 'lose') for (const m of growQ) {
    const gr = SPECIES[m.sp].grows; if (!gr || !team.includes(m)) continue;
    const oldName = nameOf(m), to = gr[1];
    await ui.say(`What's this? ${oldName} is starting to grow!`);
    const c = await ui.choose(`Let ${oldName} grow?`, [{ label: 'Let it grow' }, { label: 'Not yet' }], { cancel: true });
    if (c !== 0) { await ui.say(`${oldName} stayed just as it is. It can grow after its next level.`); continue; }
    const before = stats(m).maxhp; m.sp = to; m.hp = Math.max(0, Math.min(stats(m).maxhp, m.hp + stats(m).maxhp - before));
    if (!st.dex.seen.includes(to)) st.dex.seen.push(to); if (!st.dex.caught.includes(to)) st.dex.caught.push(to);
    if (stage.grow && stage.ally && team[ai] === m) await stage.grow('ally', m);
    audio.levelUp(); await ui.say(`${oldName} grew into ${SPECIES[to].name}!`);
    for (const [l, mv] of SPECIES[to].learn) if (l === m.lvl && !m.moves.includes(mv)) await learnMove(m, mv);
  }
  team.forEach(m => { delete m.st; }); foes.forEach(m => { delete m.st; }); (st.box || []).forEach(m => { delete m.st; });
  ui.hud(null); stage.end();
  return result;
}
