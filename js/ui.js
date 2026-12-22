// Wildmere — dialog boxes, menus, battle cards. The same state draws as HTML on
// screens and onto a floating panel inside VR.
import * as THREE from 'three';
import { TYPE_COLORS } from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor(audio) {
    this.audio = audio;
    this.dialog = null;   // {lines, i, shown, who, resolve}
    this.menu = null;     // {title, items, index, cols, cancel, resolve}
    this.hudData = null;
    this.dirty = true;
    this.vr = false;
    this.dlgEl = $('dlg'); this.menuEl = $('menu'); this.bhudEl = $('bhud');
    this.dlgEl.addEventListener('pointerdown', (e) => { e.preventDefault(); this.handle('ok'); });
    // VR panel
    this.canvas = document.createElement('canvas'); this.canvas.width = 1024; this.canvas.height = 768;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, .9), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.panel.renderOrder = 999; this.panel.visible = false;
  }
  active() { return !!(this.dialog || this.menu); }

  say(lines, opts = {}) {
    if (!Array.isArray(lines)) lines = [lines];
    return new Promise((resolve) => {
      this.dialog = { lines, i: 0, shown: 0, who: opts.who || '', resolve, auto: opts.auto || 0, t: 0 };
      this.dirty = true;
    });
  }
  choose(title, items, opts = {}) {
    return new Promise((resolve) => {
      const first = items.findIndex(it => !it.disabled);
      this.menu = { title, items, index: opts.index ?? Math.max(0, first), cols: opts.cols || 1, cancel: opts.cancel !== false, resolve, cls: opts.cls || '' };
      this.dirty = true;
    });
  }
  closeMenu(v) { const m = this.menu; this.menu = null; this.dirty = true; if (m) m.resolve(v); }
  hud(data) { this.hudData = data; this.dirty = true; }
  toast(text, ms = 2200) {
    const t = $('toast'); t.textContent = text; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), ms);
  }

  handle(action) {
    if (this.menu) {
      const m = this.menu, n = m.items.length, c = m.cols;
      // an empty list can only be closed
      if (!n) { if (action === 'back' || action === 'ok') { this.audio?.back(); this.closeMenu(-1); } return true; }
      const move = (d) => { let i = m.index; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!m.items[i].disabled) break; } m.index = i; this.audio?.blip(); this.dirty = true; };
      if (action === 'up') move(-c); else if (action === 'down') move(c);
      else if (action === 'left') move(-1); else if (action === 'right') move(1);
      else if (action === 'ok') { if (m.items[m.index] && !m.items[m.index].disabled) { this.audio?.confirm(); this.closeMenu(m.index); } }
      else if (action === 'back' && m.cancel) { this.audio?.back(); this.closeMenu(-1); }
      return true;
    }
    if (this.dialog) {
      if (action === 'ok' || action === 'back') {
        const d = this.dialog, line = d.lines[d.i];
        if (d.shown < line.length) { d.shown = line.length; this.dirty = true; return true; }
        d.i++; d.shown = 0; this.audio?.blip();
        if (d.i >= d.lines.length) { this.dialog = null; this.dirty = true; d.resolve(); }
        else this.dirty = true;
      }
      return true;
    }
    return false;
  }

  update(dt) {
    const d = this.dialog;
    if (d) {
      const line = d.lines[d.i];
      if (d.shown < line.length) { d.shown = Math.min(line.length, d.shown + dt * 55); this.dirty = true; }
      else if (d.auto) { d.t += dt; if (d.t > d.auto) { d.t = 0; this.handle('ok'); } }
    }
    if (this.dirty) { this.render(); this.dirty = false; }
  }

  hpColor(f) { return f > .5 ? '#4cd964' : f > .2 ? '#ffc83a' : '#ff5a4a'; }
  render() {
    // dialog
    const d = this.dialog;
    if (d) {
      const line = d.lines[d.i];
      this.dlgEl.style.display = 'block';
      this.dlgEl.innerHTML = (d.who ? `<b class="who">${esc(d.who)}</b>` : '') + `<p>${esc(line.slice(0, Math.floor(d.shown)))}</p>` + (d.shown >= line.length ? '<i class="more">▼</i>' : '');
    } else this.dlgEl.style.display = 'none';
    // menu: rebuilt only when a new menu opens, so scrolling and taps are not interrupted
    const m = this.menu;
    if (m) {
      this.menuEl.style.display = 'block';
      if (m !== this._lastMenu) {
        this._lastMenu = m; this._lastIdx = -1;
        this.menuEl.className = m.cls + (m.cols > 1 ? ' grid' : '');
        this.menuEl.innerHTML = (m.title ? `<h3>${esc(m.title)}</h3>` : '') + `<div class="items" style="--cols:${m.cols}">` + m.items.map((it, i) =>
          `<button data-i="${i}" class="${it.disabled ? 'off' : ''}" style="${it.color ? `--tc:${it.color}` : ''}">` +
          `<span class="l">${esc(it.label)}</span>${it.sub ? `<span class="s">${esc(it.sub)}</span>` : ''}${it.right ? `<span class="r">${esc(it.right)}</span>` : ''}` +
          (it.bar != null ? `<span class="bar"><span style="width:${Math.round(it.bar * 100)}%;background:${this.hpColor(it.bar)}"></span></span>` : '') + `</button>`).join('') + `</div>` +
          (m.cancel ? `<button class="back" data-i="-1">Back</button>` : '');
        this.menuEl.scrollTop = 0;
        // a tap selects; a drag scrolls the list instead
        this.menuEl.querySelectorAll('button').forEach(b => {
          let st = null;
          b.addEventListener('pointerdown', (e) => { e.stopPropagation(); st = { x: e.clientX, y: e.clientY, id: e.pointerId, top: this.menuEl.scrollTop }; });
          b.addEventListener('pointercancel', () => { st = null; });
          b.addEventListener('pointerup', (e) => {
            e.stopPropagation();
            if (!st || st.id !== e.pointerId) return;
            const moved = Math.hypot(e.clientX - st.x, e.clientY - st.y) + Math.abs(this.menuEl.scrollTop - st.top); st = null;
            if (moved > 12 || this.menu !== m) return;
            e.preventDefault(); const i = +b.dataset.i;
            if (i < 0) { this.audio?.back(); this.closeMenu(-1); return; }
            if (m.items[i].disabled) return; m.index = i; this.audio?.confirm(); this.closeMenu(i);
          });
        });
      }
      if (m.index !== this._lastIdx) {
        this._lastIdx = m.index;
        this.menuEl.querySelectorAll('.items button').forEach((b, i) => b.classList.toggle('sel', i === m.index));
        const sel = this.menuEl.querySelector('.items button.sel'); if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
      }
    } else { this.menuEl.style.display = 'none'; this._lastMenu = null; }
    // battle cards
    const h = this.hudData;
    if (h) {
      this.bhudEl.style.display = 'block';
      const card = (c, cls) => c ? `<div class="card ${cls}"><div class="nm">${esc(c.name)} <small>Lv ${c.lvl}</small></div>` +
        `<div class="types">${c.types.map(t => `<span style="background:${TYPE_COLORS[t]}">${t}</span>`).join('')}${c.caught ? '<span class="cg">◆</span>' : ''}${c.st ? `<span style="background:${c.st.color}">${c.st.name}</span>` : ''}</div>` +
        `<div class="hp"><em>HP</em><span class="bar"><span style="width:${Math.max(0, c.hp / c.maxhp * 100)}%;background:${this.hpColor(c.hp / c.maxhp)}"></span></span></div>` +
        (c.showNum ? `<div class="num">${Math.ceil(c.hp)} / ${c.maxhp}</div>` : '') +
        (c.xp != null ? `<div class="xp"><span style="width:${c.xp * 100}%"></span></div>` : '') +
        (c.team ? `<div class="dots">${c.team.map(a => `<i class="${a ? '' : 'out'}"></i>`).join('')}</div>` : '') + `</div>` : '';
      this.bhudEl.innerHTML = card(h.foe, 'foe') + card(h.ally, 'ally');
    } else this.bhudEl.style.display = 'none';
    if (this.vr) this.drawVR();
  }

  // ---- VR panel
  drawVR() {
    const g = this.ctx, W = 1024, H = 768; g.clearRect(0, 0, W, H);
    const show = !!(this.dialog || this.menu || this.hudData);
    this.panel.visible = show; if (!show) return;
    const rr = (x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };
    const h = this.hudData;
    if (h) {
      const card = (c, x, y) => {
        if (!c) return; rr(x, y, 470, 150, 24, 'rgba(18,40,34,.88)');
        g.fillStyle = '#fff'; g.font = 'bold 40px Nunito, sans-serif'; g.fillText(c.name, x + 24, y + 54);
        g.font = '600 30px Nunito, sans-serif'; g.fillText('Lv ' + c.lvl, x + 360, y + 54);
        rr(x + 24, y + 80, 420, 26, 13, '#0b1a16'); rr(x + 24, y + 80, Math.max(0, 420 * c.hp / c.maxhp), 26, 13, this.hpColor(c.hp / c.maxhp));
        if (c.showNum) { g.font = '600 26px Nunito, sans-serif'; g.fillText(`${Math.ceil(c.hp)} / ${c.maxhp}`, x + 24, y + 140); }
      };
      card(h.foe, 20, 16); card(h.ally, 534, 16);
    }
    const d = this.dialog, m = this.menu;
    let y = h ? 190 : 30;
    if (d) {
      rr(20, y, 984, 190, 28, 'rgba(250,246,236,.96)');
      g.fillStyle = '#1d2a26'; g.font = '600 38px Nunito, sans-serif';
      const text = d.lines[d.i].slice(0, Math.floor(d.shown));
      const words = text.split(' '); let line = '', ly = y + 62;
      if (d.who) { g.fillStyle = '#2f8f6b'; g.font = 'bold 30px Nunito, sans-serif'; g.fillText(d.who, 48, y + 40); ly += 18; g.fillStyle = '#1d2a26'; g.font = '600 36px Nunito, sans-serif'; }
      for (const w of words) { const t = line + w + ' '; if (g.measureText(t).width > 920) { g.fillText(line, 48, ly); line = w + ' '; ly += 46; } else line = t; }
      g.fillText(line, 48, ly);
      y += 210;
    }
    if (m) {
      const rows = Math.ceil(m.items.length / m.cols); const ih = Math.min(74, (H - y - 20) / Math.max(1, rows + (m.title ? .7 : 0)));
      if (m.title) { g.fillStyle = '#fff'; g.font = 'bold 34px Nunito, sans-serif'; g.fillText(m.title, 30, y + 34); y += 48; }
      const cw = (984 - (m.cols - 1) * 12) / m.cols;
      m.items.forEach((it, i) => {
        const cx = 20 + (i % m.cols) * (cw + 12), cy = y + Math.floor(i / m.cols) * (ih + 8);
        rr(cx, cy, cw, ih, 18, i === m.index ? '#ffd25a' : 'rgba(250,246,236,.94)');
        if (it.color) rr(cx, cy, 14, ih, 7, it.color);
        g.fillStyle = it.disabled ? '#999' : '#1d2a26'; g.font = `bold ${Math.round(ih * .45)}px Nunito, sans-serif`;
        g.fillText(it.label, cx + 30, cy + ih * .64);
        if (it.right || it.sub) { g.font = `600 ${Math.round(ih * .34)}px Nunito, sans-serif`; const s = it.right || it.sub; g.fillText(s, cx + cw - g.measureText(s).width - 20, cy + ih * .64); }
      });
    }
    this.tex.needsUpdate = true;
  }
  placePanel(camera, dist = 1.4) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(); camera.getWorldPosition(p); camera.getWorldQuaternion(q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fwd.y = 0; fwd.normalize();
    this.panel.position.copy(p).addScaledVector(fwd, dist); this.panel.position.y = p.y - .15;
    this.panel.lookAt(p.x, this.panel.position.y, p.z);
  }
}
