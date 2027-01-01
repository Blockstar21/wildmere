// Wildmere — keyboard, touch, Bluetooth controllers and VR controllers, merged.
const $ = (id) => document.getElementById(id);

export class Input {
  constructor() {
    this.keys = new Set(); this.events = [];
    this.move = { x: 0, y: 0 }; this.look = { x: 0, y: 0 }; this.run = false;
    this.touch = { id: null, ox: 0, oy: 0, x: 0, y: 0, lookId: null, lx: 0, ly: 0, dx: 0, dy: 0, runHeld: false };
    this.padPrev = {}; this.navHold = { dir: null, t: 0 };
    this.layout = 'auto'; this.lastPadId = ''; this.usingPad = false; this.usingTouch = false;
    this.xrTurn = 0; this.xrPrev = {};
    this.mouseLook = { down: false, x: 0, y: 0 };
    this.bind();
  }
  emit(e) { this.events.push(e); }
  take() { const e = this.events; this.events = []; return e; }
  bind() {
    const map = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'ok', Space: 'ok', KeyE: 'ok', KeyZ: 'ok', Escape: 'back', Backspace: 'back', KeyX: 'back', KeyQ: 'back', KeyM: 'menu', Tab: 'menu', KeyN: 'map' };
    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT')) return;
      this.usingPad = false; this.usingTouch = false; document.body.classList.remove('touch');
      if (!e.repeat || ['up', 'down', 'left', 'right'].includes(map[e.code])) if (map[e.code]) this.emit(map[e.code]);
      this.keys.add(e.code); if (map[e.code] || e.code === 'ShiftLeft') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // touch: left half stick, right half camera drag, buttons
    const zone = $('touchzone');
    const start = (e) => {
      this.usingTouch = true; document.body.classList.add('touch');
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * .45 && this.touch.id === null) { this.touch.id = t.identifier; this.touch.ox = this.touch.x = t.clientX; this.touch.oy = this.touch.y = t.clientY; this.showStick(true); }
        else if (this.touch.lookId === null) { this.touch.lookId = t.identifier; this.touch.lx = t.clientX; this.touch.ly = t.clientY; }
      }
      e.preventDefault();
    };
    const mv = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) { this.touch.x = t.clientX; this.touch.y = t.clientY; this.showStick(true); }
        if (t.identifier === this.touch.lookId) { this.touch.dx += t.clientX - this.touch.lx; this.touch.dy += t.clientY - this.touch.ly; this.touch.lx = t.clientX; this.touch.ly = t.clientY; }
      }
      e.preventDefault();
    };
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) { this.touch.id = null; this.showStick(false); }
        if (t.identifier === this.touch.lookId) this.touch.lookId = null;
      }
    };
    zone.addEventListener('touchstart', start, { passive: false });
    zone.addEventListener('touchmove', mv, { passive: false });
    zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
    // mouse drag to look (desktop)
    zone.addEventListener('mousedown', (e) => { this.mouseLook = { down: true, x: e.clientX, y: e.clientY }; });
    addEventListener('mousemove', (e) => { if (this.mouseLook.down) { this.touch.dx += e.clientX - this.mouseLook.x; this.touch.dy += e.clientY - this.mouseLook.y; this.mouseLook.x = e.clientX; this.mouseLook.y = e.clientY; } });
    addEventListener('mouseup', () => this.mouseLook.down = false);
    const btn = (id, ev, hold) => {
      const b = $(id); if (!b) return;
      b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.usingTouch = true; document.body.classList.add('touch'); b.classList.add('on'); if (ev) this.emit(ev); if (hold) this.touch[hold] = true; }, { passive: false });
      const up = (e) => { b.classList.remove('on'); if (hold) this.touch[hold] = false; };
      b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
      b.addEventListener('mousedown', (e) => { e.stopPropagation(); if (ev) this.emit(ev); });
    };
    btn('btnA', 'ok'); btn('btnB', 'back', 'runHeld'); btn('btnMenu', 'menu'); btn('btnRun', null, 'runHeld');
    addEventListener('gamepadconnected', (e) => { this.lastPadId = e.gamepad.id; });
  }
  showStick(on) {
    const s = $('stick'), k = $('knob'); if (!s) return;
    s.style.display = on ? 'block' : 'none'; if (!on) return;
    s.style.left = this.touch.ox + 'px'; s.style.top = this.touch.oy + 'px';
    let dx = this.touch.x - this.touch.ox, dy = this.touch.y - this.touch.oy; const d = Math.hypot(dx, dy), m = 55;
    if (d > m) { dx = dx / d * m; dy = dy / d * m; }
    k.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  nintendo(pad) {
    if (this.layout === 'nintendo') return true; if (this.layout === 'xbox') return false;
    return /nintendo|pro controller|joy-con|057e/i.test(pad.id);
  }
  poll(dt, uiActive) {
    let mx = 0, my = 0, lx = 0, ly = 0, run = false;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyJ')) lx -= 1; if (this.keys.has('KeyL')) lx += 1;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) run = true;
    if (this.touch.id !== null) {
      const dx = this.touch.x - this.touch.ox, dy = this.touch.y - this.touch.oy; const d = Math.hypot(dx, dy);
      if (d > 8) { const k = Math.min(1, d / 55); mx = dx / d * k; my = -dy / d * k; if (k > .95) run = true; }
    }
    if (this.touch.runHeld) run = true;
    // gamepads
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let navDir = null;
    for (const p of pads) {
      if (!p || !p.connected || p.mapping === 'xr-standard') continue;
      const dz = (v) => Math.abs(v) < .18 ? 0 : (v - Math.sign(v) * .18) / .82;
      const ax = dz(p.axes[0] || 0), ay = dz(p.axes[1] || 0), rx = dz(p.axes[2] || 0), ry = dz(p.axes[3] || 0);
      if (Math.abs(ax) + Math.abs(ay) > 0) { mx = ax; my = -ay; this.usingPad = true; }
      lx += rx; ly += ry;
      const B = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
      const prev = this.padPrev[p.index] || {};
      const now = {};
      const nin = this.nintendo(p);
      const okB = nin ? 1 : 0, backB = nin ? 0 : 1;
      now.ok = B(okB); now.back = B(backB); now.menu = B(9); now.map = B(8);
      now.up = B(12); now.down = B(13); now.left = B(14); now.right = B(15);
      for (const k of ['ok', 'back', 'menu', 'map', 'up', 'down', 'left', 'right']) if (now[k] && !prev[k]) { this.emit(k); this.usingPad = true; }
      if (now.back || B(2) || B(7)) run = true;
      this.padPrev[p.index] = now; this.lastPadId = p.id;
      if (uiActive) { if (ay < -.6) navDir = 'up'; else if (ay > .6) navDir = 'down'; else if (ax < -.6) navDir = 'left'; else if (ax > .6) navDir = 'right'; }
    }
    if (this.usingPad) { document.body.classList.remove('touch'); }
    // stick-as-dpad for menus with repeat
    if (navDir) {
      if (this.navHold.dir !== navDir) { this.navHold = { dir: navDir, t: .38 }; this.emit(navDir); }
      else { this.navHold.t -= dt; if (this.navHold.t <= 0) { this.navHold.t = .14; this.emit(navDir); } }
    } else this.navHold.dir = null;
    this.move.x = mx; this.move.y = my;
    const tl = Math.hypot(mx, my); if (tl > 1) { this.move.x /= tl; this.move.y /= tl; }
    this.look.x = lx * dt * 2.6 + this.touch.dx * .006; this.look.y = ly * dt * 1.6 + this.touch.dy * .004;
    this.touch.dx = 0; this.touch.dy = 0;
    this.run = run;
  }
  // VR controllers (Quest): left stick moves, right stick snap-turns, A/trigger = ok, B = back, Y/X = menu
  pollXR(session, dt) {
    if (!session) return;
    this.xrTurn = 0; let mx = 0, my = 0;
    for (const src of session.inputSources) {
      const gp = src.gamepad; if (!gp) continue; const h = src.handedness;
      // xr-standard puts the thumbstick on axes 2 and 3; some older headset browsers (original Quest Touch included)
      // report only two axes, so fall back to 0 and 1 when 2 and 3 are missing
      const four = gp.axes && gp.axes.length >= 4, ax = (four ? gp.axes[2] : gp.axes && gp.axes[0]) || 0, ay = (four ? gp.axes[3] : gp.axes && gp.axes[1]) || 0;
      const prev = this.xrPrev[h] || {}; const now = {};
      const B = (i) => !!(gp.buttons && gp.buttons[i] && gp.buttons[i].pressed);
      if (h === 'left') {
        if (Math.abs(ax) > .15 || Math.abs(ay) > .15) { mx = ax; my = -ay; }
        now.menu = B(5); now.map = B(4); now.ok = B(0);
        now.up = ay < -.6; now.down = ay > .6; now.left = ax < -.6; now.right = ax > .6;
        if (B(3) || B(1)) this.run = true;
      } else {
        now.ok = B(0) || B(4); now.back = B(5);
        now.tl = ax < -.6; now.tr = ax > .6; now.up = ay < -.6; now.down = ay > .6;
        if (now.tl && !prev.tl) this.xrTurn = -1; if (now.tr && !prev.tr) this.xrTurn = 1;
      }
      for (const k of ['ok', 'back', 'menu', 'map', 'up', 'down', 'left', 'right']) if (now[k] && !prev[k]) this.emit(k);
      this.xrPrev[h] = now;
    }
    this.move.x = mx; this.move.y = my;
  }
}
