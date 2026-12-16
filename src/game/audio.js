// صداهای کاملاً تولیدشده با WebAudio — بدون هیچ فایل خارجی
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this._noiseBuf = null;
  }
  ensure() {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      return true;
    } catch { return false; }
  }
  resume() {
    if (this.ensure() && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.55 : 0;
  }
  _noise() {
    if (!this._noiseBuf) {
      const len = this.ctx.sampleRate * 1;
      this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._noiseBuf;
  }
  _osc(type, f0, f1, dur, gain = 0.3, when = 0) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  _noiseBurst(dur, { f0 = 800, f1 = 200, q = 1, gain = 0.4, type = 'lowpass' } = {}) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    flt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  // ── افکت‌ها ──
  pickup()   { this._osc('sine', 520, 1040, 0.14, 0.28); this._osc('sine', 780, 1560, 0.12, 0.16, 0.05); }
  powerup()  { this._osc('triangle', 440, 880, 0.1, 0.25); this._osc('triangle', 660, 1320, 0.12, 0.22, 0.08); this._osc('triangle', 880, 1760, 0.16, 0.2, 0.16); }
  hit()      { this._noiseBurst(0.12, { f0: 2400, f1: 300, gain: 0.55 }); this._osc('square', 160, 60, 0.1, 0.3); }
  hurt()     { this._osc('sawtooth', 300, 120, 0.22, 0.28); this._noiseBurst(0.1, { f0: 900, f1: 200, gain: 0.3 }); }
  eat()      { this._noiseBurst(0.09, { f0: 1500, f1: 400, gain: 0.4, type: 'bandpass', q: 2 }); setTimeout(() => this._noiseBurst(0.1, { f0: 1000, f1: 250, gain: 0.35, type: 'bandpass', q: 2 }), 110); }
  fart() {
    // گوز کلاسیک: صدای بریده با افت فرکانس 😄
    this._osc('sawtooth', 130, 55, 0.42, 0.34);
    this._osc('square', 98, 44, 0.38, 0.18);
    this._noiseBurst(0.36, { f0: 700, f1: 140, gain: 0.4, q: 4 });
    this._osc('sine', 62, 38, 0.5, 0.22, 0.1);
  }
  dash()     { this._noiseBurst(0.24, { f0: 500, f1: 2600, gain: 0.3, type: 'bandpass', q: 1.5 }); }
  shield()   { this._osc('sine', 300, 720, 0.3, 0.24); this._osc('sine', 450, 900, 0.3, 0.16, 0.06); }
  magnet()   { this._osc('sine', 200, 900, 0.4, 0.2); this._osc('sine', 260, 1200, 0.35, 0.14, 0.05); }
  death()    { this._osc('sawtooth', 400, 60, 0.6, 0.3); this._noiseBurst(0.4, { f0: 1200, f1: 80, gain: 0.3 }); }
  beep(hi = false) { this._osc('sine', hi ? 880 : 550, hi ? 880 : 550, 0.13, 0.3); }
  go()       { this._osc('sine', 660, 1320, 0.4, 0.3); this._osc('sine', 880, 1760, 0.45, 0.22, 0.08); }
  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this._osc('triangle', f, f, 0.28, 0.26, i * 0.13));
    this._osc('triangle', 1047, 1568, 0.5, 0.22, 0.55);
  }
  lose() { this._osc('sawtooth', 400, 200, 0.3, 0.25); this._osc('sawtooth', 300, 140, 0.5, 0.22, 0.25); }
  click() { this._osc('square', 700, 500, 0.05, 0.14); }
  whoosh() { this._noiseBurst(0.3, { f0: 300, f1: 1800, gain: 0.22, type: 'bandpass', q: 1 }); }
}
