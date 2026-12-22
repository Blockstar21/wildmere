// Wildmere — three save slots, kept in the player's Claude account when available,
// with a copy on this device as a backup.
const KEY = (n) => 'wildmere-slot-' + n;
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

export class Saves {
  constructor() { this.db = null; this.uid = null; this.mode = 'device'; this.ready = false; this.busy = Promise.resolve(); this.listeners = []; }
  async init() {
    try {
      if (!window.claude || !window.claude.use) { this.ready = true; return; }
      const go = (async () => {
        const db = await window.claude.use('db'); const user = await window.claude.use('user');
        if (!db || !user) return false;
        const id = await user.id(); if (!id) return false;
        this.db = db; this.uid = id; this.mode = 'account'; return true;
      })();
      const ok = await withTimeout(go, 7000);
      if (!ok) go.then(v => { if (v) { this.listeners.forEach(f => f()); } }).catch(() => { });
    } catch (e) { /* stay on device */ }
    this.ready = true;
  }
  onChange(f) { this.listeners.push(f); }
  path(n) { return `data/users/${this.uid}/slot${n}`; }
  local(n) { try { const s = localStorage.getItem(KEY(n)); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  async read(n) {
    const loc = this.local(n);
    if (this.mode !== 'account') return loc;
    try {
      const snap = await withTimeout(this.db.doc(this.path(n)).get(), 8000);
      if (!snap) return loc;
      const acc = snap.exists ? snap.data() : null;
      // a slot deleted from the account stays empty, unless this device saved a newer journey there afterwards
      const d = acc && acc.data ? JSON.parse(acc.data) : null;
      if (acc && acc.deleted && (!d || (d.savedAt || 0) <= (acc.savedAt || 0))) return loc && (loc.savedAt || 0) > (acc.savedAt || 0) ? loc : null;
      if (d) { if (!loc || (d.savedAt || 0) >= (loc.savedAt || 0)) return d; }
      return loc;
    } catch (e) { return loc; }
  }
  async list() { return Promise.all([1, 2, 3].map(n => this.read(n))); }
  save(n, state) {
    state.savedAt = Date.now();
    const json = JSON.stringify(state);
    try { localStorage.setItem(KEY(n), json); } catch (e) { }
    if (this.mode !== 'account') return Promise.resolve('device');
    // one write at a time
    this.busy = this.busy.then(async () => {
      try { await this.db.doc(this.path(n)).set({ data: json, savedAt: state.savedAt, name: state.name || '', v: 1, deleted: false }); return 'account'; }
      catch (e) { return 'device'; }
    });
    return this.busy;
  }
  async remove(n) {
    try { localStorage.removeItem(KEY(n)); } catch (e) { }
    if (this.mode === 'account') { try { await this.db.doc(this.path(n)).delete(); } catch (e) { try { await this.db.doc(this.path(n)).set({ deleted: true, savedAt: Date.now() }); } catch (e2) { } } }
  }
}
