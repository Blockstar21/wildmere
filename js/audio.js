// Wildmere — all sound is synthesized: original little tunes, effects and creature cries.
import { SPECIES } from './data.js';

const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
// tracks: steps are 8th notes; numbers are MIDI notes, 0 = rest
const TRACKS = {
  title: { bpm: 92, wave: 'triangle', lead: [72, 0, 76, 79, 81, 0, 79, 76, 74, 0, 76, 74, 72, 0, 67, 0, 69, 0, 72, 76, 74, 0, 72, 69, 67, 0, 69, 72, 71, 0, 0, 0], bass: [48, 55, 52, 55, 45, 52, 48, 52, 41, 48, 45, 48, 43, 50, 47, 50] },
  town: { bpm: 100, wave: 'triangle', lead: [76, 0, 74, 72, 74, 0, 76, 79, 81, 79, 76, 0, 74, 0, 0, 0, 72, 0, 74, 76, 79, 0, 76, 74, 72, 74, 72, 0, 69, 0, 0, 0], bass: [48, 55, 48, 55, 41, 48, 41, 48, 45, 52, 45, 52, 43, 50, 43, 50] },
  route: { bpm: 126, wave: 'square', lead: [67, 72, 76, 0, 74, 72, 74, 76, 79, 0, 76, 74, 72, 0, 74, 0, 69, 72, 74, 0, 76, 74, 72, 69, 71, 0, 67, 69, 71, 74, 72, 0], bass: [48, 48, 55, 55, 53, 53, 48, 48, 45, 45, 52, 52, 43, 43, 50, 50] },
  wild: { bpm: 156, wave: 'square', lead: [69, 72, 76, 72, 77, 76, 72, 69, 68, 71, 74, 71, 76, 74, 71, 68, 69, 72, 76, 81, 79, 77, 76, 74, 72, 74, 76, 0, 64, 0, 68, 0], bass: [45, 45, 57, 45, 41, 41, 53, 41, 40, 40, 52, 40, 45, 52, 40, 44] },
  trainer: { bpm: 162, wave: 'square', lead: [74, 0, 77, 81, 79, 77, 74, 72, 74, 0, 77, 79, 81, 84, 81, 0, 79, 0, 76, 72, 74, 76, 79, 77, 76, 74, 72, 71, 72, 0, 69, 0], bass: [38, 50, 38, 50, 41, 53, 41, 53, 36, 48, 36, 48, 43, 55, 45, 57] },
  leader: { bpm: 168, wave: 'sawtooth', lead: [69, 0, 72, 76, 81, 0, 79, 76, 77, 0, 74, 77, 81, 0, 84, 83, 81, 79, 77, 76, 74, 76, 77, 79, 81, 0, 76, 0, 80, 0, 83, 0], bass: [33, 45, 33, 45, 38, 50, 38, 50, 41, 53, 43, 55, 40, 52, 40, 52] },
  victory: { bpm: 140, wave: 'triangle', once: true, lead: [72, 76, 79, 84, 0, 79, 84, 0, 86, 0, 84, 0, 0, 0, 0, 0], bass: [48, 55, 52, 48, 43, 50, 48, 0] },
  rest: { bpm: 110, wave: 'sine', once: true, lead: [72, 76, 79, 84, 83, 79, 84, 0], bass: [48, 0, 55, 0] },
};

export class Audio {
  constructor() { this.ctx = null; this.vol = .7; this.musicVol = .5; this.track = null; this.after = null; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
      this.mbus = this.ctx.createGain(); this.mbus.gain.value = this.musicVol * .35; this.mbus.connect(this.master);
      const len = this.ctx.sampleRate; this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.tick(), 40);
      if (this.pending) { const p = this.pending; this.pending = null; this.music(p); }
    } catch (e) { this.ctx = null; }
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setMusic(v) { this.musicVol = v; if (this.mbus) this.mbus.gain.value = v * .35; }
  tone(f, dur, type = 'sine', vol = .3, t0 = 0, slide = 0, dest) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + t0;
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(dest || this.master); o.start(t); o.stop(t + dur + .05);
  }
  noiseBurst(dur, freq, vol = .3, q = 1, t0 = 0, type = 'bandpass') {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + t0;
    const s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * .5); s.stop(t + dur + .05);
  }
  blip() { this.tone(880, .06, 'square', .06); }
  confirm() { this.tone(988, .05, 'square', .07); this.tone(1319, .08, 'square', .06, .05); }
  back() { this.tone(660, .06, 'square', .06); this.tone(440, .08, 'square', .05, .05); }
  rustle() { for (let i = 0; i < 5; i++) this.noiseBurst(.12, 2500 + Math.random() * 2000, .18, 2, i * .07); }
  step(grass) { this.noiseBurst(.05, grass ? 3200 : 900, grass ? .05 : .035, 1.5); }
  whoosh() { this.noiseBurst(.3, 1200, .15, .8); }
  pop() { this.tone(500, .12, 'sine', .25, 0, 2.4); this.noiseBurst(.08, 4000, .1, 1); }
  miss() { this.tone(400, .2, 'sine', .15, 0, .5); }
  hit(mult) { this.noiseBurst(.18, 600, .4, .7, 0, 'lowpass'); this.tone(mult > 1 ? 220 : 160, .15, 'square', .15, 0, .5); if (mult > 1) this.tone(880, .1, 'square', .08, .05, 1.5); }
  faint() { this.tone(500, .7, 'triangle', .2, 0, .25); }
  shake() { this.tone(300, .05, 'square', .12); this.tone(220, .06, 'square', .1, .07); }
  caught() { [72, 76, 79, 84].forEach((n, i) => this.tone(N(n), .25, 'triangle', .2, i * .1)); }
  levelUp() { [67, 72, 76, 79, 84].forEach((n, i) => this.tone(N(n), .18, 'square', .1, i * .07)); }
  heal() { [72, 79, 84, 88].forEach((n, i) => this.tone(N(n), .4, 'sine', .15, i * .12)); }
  status(up) { for (let i = 0; i < 4; i++) this.tone(up ? 400 + i * 150 : 900 - i * 150, .12, 'sine', .1, i * .08); }
  run() { for (let i = 0; i < 3; i++) this.noiseBurst(.06, 1500, .1, 1, i * .1); }
  encounter() { [0, 1, 2, 3, 4, 5].forEach(i => this.tone(N(60 + (i % 2 ? 7 : 0) + i * 2), .08, 'square', .1, i * .05)); }
  fx(kind) {
    if (kind === 'ember') { this.noiseBurst(.4, 800, .25, .6, 0, 'lowpass'); }
    else if (kind === 'water') { for (let i = 0; i < 4; i++) this.tone(300 + Math.random() * 400, .1, 'sine', .15, i * .06, 2); }
    else if (kind === 'volt') { for (let i = 0; i < 6; i++) this.tone(1200 + Math.random() * 1500, .04, 'sawtooth', .07, i * .03); }
    else if (kind === 'leaf' || kind === 'wind') this.noiseBurst(.4, 2500, .15, .5);
    else if (kind === 'frost') { for (let i = 0; i < 5; i++) this.tone(2000 + i * 300, .1, 'sine', .06, i * .04); }
    else if (kind === 'shade') this.tone(200, .4, 'sine', .2, 0, .6);
    else if (kind === 'rock') this.noiseBurst(.3, 300, .35, .5, 0, 'lowpass');
  }
  cry(sp, vol = 1) {
    const s = SPECIES[sp]; if (!s || !this.ctx) return; const [f, w] = s.cry;
    const c = this.ctx, t = c.currentTime; const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.25, t + .12); o.frequency.exponentialRampToValueAtTime(f * .7, t + .45);
    lfo.frequency.value = 18 + w * 6; lg.gain.value = f * .06 * w; lfo.connect(lg); lg.connect(o.frequency);
    const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = f * 3;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.18 * vol, t + .03); g.gain.exponentialRampToValueAtTime(.001, t + .5);
    o.connect(filt); filt.connect(g); g.connect(this.master); o.start(t); lfo.start(t); o.stop(t + .55); lfo.stop(t + .55);
  }
  // ---- music
  music(name) {
    if (!this.ctx) { this.pending = name; return; }
    if (this.track && this.track.name === name) return;
    const tr = TRACKS[name]; if (!tr) { this.track = null; return; }
    if (tr.once && this.track && !TRACKS[this.track.name].once) this.after = this.track.name;
    this.track = { name, tr, step: 0, next: this.ctx.currentTime + .1 };
  }
  stopMusic() { this.track = null; }
  tick() {
    const T = this.track; if (!T || !this.ctx) return;
    const spb = 60 / T.tr.bpm / 2;
    while (T.next < this.ctx.currentTime + .2) {
      const i = T.step, L = T.tr.lead, B = T.tr.bass;
      const n = L[i % L.length]; if (n) this.note(N(n), spb * .9, T.tr.wave, .22, T.next);
      if (i % 2 === 0) { const b = B[(i / 2) % B.length]; if (b) this.note(N(b), spb * 1.8, 'triangle', .35, T.next); }
      if (T.tr.bpm > 140 && i % 2 === 1) this.hat(T.next);
      T.step++; T.next += spb;
      if (T.tr.once && T.step >= L.length) { const a = this.after; this.after = null; this.track = null; if (a) this.music(a); return; }
    }
  }
  note(f, dur, type, vol, t) {
    const c = this.ctx; const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.setTargetAtTime(0, t + dur * .6, dur * .25);
    o.connect(g); g.connect(this.mbus); o.start(t); o.stop(t + dur + .2);
  }
  hat(t) {
    const c = this.ctx; const s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = c.createGain(); g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); s.connect(f); f.connect(g); g.connect(this.mbus); s.start(t, Math.random()); s.stop(t + .06);
  }
}
