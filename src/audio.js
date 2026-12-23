// Every sound is synthesised, so the game ships without audio files.
import { clamp } from './gfx.js';

export class Audio {
  constructor(muted) { this.muted = muted; this.ctx = null; this.last = {}; this.listener = null; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    this.low = c.createBiquadFilter(); this.low.type = 'lowpass'; this.low.frequency.value = 18000;
    const comp = c.createDynamicsCompressor();
    this.low.connect(comp).connect(this.master).connect(c.destination);
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // engine: two detuned oscillators through a moving low-pass, plus wind
    this.eng = c.createGain(); this.eng.gain.value = 0;
    this.engF = c.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.Q.value = 4;
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square';
    const g2 = c.createGain(); g2.gain.value = 0.5;
    this.o1.connect(this.engF); this.o2.connect(g2).connect(this.engF); this.engF.connect(this.eng).connect(this.low);
    this.o1.start(); this.o2.start();
    const w = c.createBufferSource(); w.buffer = n; w.loop = true;
    this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 700; this.windF.Q.value = 0.6;
    this.wind = c.createGain(); this.wind.gain.value = 0;
    w.connect(this.windF).connect(this.wind).connect(this.low); w.start();
    this.music = c.createGain(); this.music.gain.value = 0.16; this.music.connect(this.low);
    this.beat = 0; this.nextBeat = c.currentTime + 0.1;
  }

  setMuted(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03); }
  suspend(v) { if (this.ctx) v ? this.ctx.suspend() : this.ctx.resume(); }

  update(speed, boosting, slow, engineOn, mood) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, gear = speed < 14 ? speed / 14 : speed < 30 ? (speed - 14) / 16 : speed < 50 ? (speed - 30) / 20 : (speed - 50) / 30;
    const f = 48 + 62 * clamp(gear, 0, 1.2) + speed * 0.5;
    this.o1.frequency.setTargetAtTime(f, t, 0.05); this.o2.frequency.setTargetAtTime(f * 0.502, t, 0.05);
    this.engF.frequency.setTargetAtTime(260 + speed * 22 + (boosting ? 900 : 0), t, 0.08);
    this.eng.gain.setTargetAtTime(engineOn ? 0.13 : 0, t, 0.08);
    this.wind.gain.setTargetAtTime(engineOn ? speed * 0.0018 + (boosting ? 0.18 : 0) : 0, t, 0.1);
    this.windF.frequency.setTargetAtTime(boosting ? 1300 : 600 + speed * 6, t, 0.1);
    this.low.frequency.setTargetAtTime(slow < 0.6 ? 900 : 18000, t, 0.06);
    // sequencer
    while (this.nextBeat < t + 0.12) {
      const s = this.beat++ % 64, at = Math.max(this.nextBeat, t);
      this.nextBeat = at + 60 / (mood === 'drive' ? 158 : 118) / 4;
      if (mood === 'crash') { if (s % 8 === 0) this.kick(at, 0.5); continue; }
      const root = [41, 41, 44, 39][s >> 4];
      if (s % 4 === 0) this.kick(at, 0.9);
      if (s % 8 === 4) this.hiss(at, 0.13, 1800, 0.55);
      if (s % 2 === 0) this.hiss(at, 0.03, 8000, 0.22);
      if ([0, 3, 6, 8, 11, 14].includes(s % 16)) this.note(root + (s % 16 === 14 ? 12 : 0), at, 0.13, 'sawtooth', 0.42, 600);
      if (mood === 'drive' && s % 16 >= 8 && s % 2 === 0) this.note(root + 24 + [0, 3, 7, 10][(s >> 1) % 4], at, 0.09, 'square', 0.13, 2400);
    }
  }

  note(midi, at, len, type, vol, cut) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.value = 440 * 2 ** ((midi - 69) / 12); f.type = 'lowpass'; f.frequency.value = cut;
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(f).connect(g).connect(this.music); o.start(at); o.stop(at + len + 0.02);
  }
  kick(at, v) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.12);
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
    o.connect(g).connect(this.music); o.start(at); o.stop(at + 0.22);
  }
  hiss(at, len, freq, v, out = this.music, type = 'highpass') {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
    s.connect(f).connect(g).connect(out); s.start(at, Math.random()); s.stop(at + len + 0.02);
    return f;
  }
  tone(type, f0, f1, len, v, delay = 0) {
    const c = this.ctx, at = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + len);
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.low); o.start(at); o.stop(at + len + 0.02);
  }

  play(name, vol = 1, pos = null) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime;
    if (t - (this.last[name] || 0) < ({ crash: 0.05, crumble: 0.08, boom: 0.07, clank: 0.05, skid: 0.2, tick: 0.05, horn: 0.3 }[name] || 0)) return;
    this.last[name] = t;
    if (pos && this.listener) vol *= clamp(1.3 - this.listener.distanceTo(pos) / 130, 0.08, 1);
    const L = this.low;
    if (name === 'crash') {
      this.hiss(t, 0.14 + vol * 0.4, 900, vol * 0.85, L, 'lowpass');
      this.hiss(t, 0.08 + vol * 0.2, 3200, vol * 0.4, L);
      for (let i = 0; i < 3; i++) this.tone('square', 300 + Math.random() * 1500, 120 + Math.random() * 300, 0.07 + Math.random() * 0.14, vol * 0.09);
      if (vol > 0.5) this.hiss(t + 0.05, 0.5, 5200, vol * 0.2, L); // glass
    } else if (name === 'boom') {
      const f = this.hiss(t, 0.9 + vol, 1400, vol * 1.3, L, 'lowpass');
      f.frequency.exponentialRampToValueAtTime(70, t + 0.9 + vol);
      this.tone('sine', 110, 26, 0.7 + vol * 0.4, vol * 1.1);
    } else if (name === 'crumble') { this.hiss(t, 0.6, 380, vol * 0.8, L, 'lowpass'); this.tone('triangle', 80, 34, 0.3, vol * 0.5); }
    else if (name === 'clank') { this.tone('square', 900 + Math.random() * 500, 420, 0.09, vol * 0.12); this.hiss(t, 0.06, 2600, vol * 0.25, L); }
    else if (name === 'boost') { this.tone('sawtooth', 180, 900, 0.35, 0.16); this.hiss(t, 0.6, 1500, 0.3, L, 'bandpass'); [0, 0.06, 0.12].forEach((d, i) => this.tone('square', 660 * 1.26 ** i, 660 * 1.26 ** i, 0.09, 0.1, d)); }
    else if (name === 'cash') [0, 0.07].forEach((d, i) => this.tone('square', 990 + i * 330, 990 + i * 330, 0.13, 0.16, d));
    else if (name === 'mult') [0, 0.08, 0.16, 0.26].forEach((d, i) => this.tone('square', 523 * [1, 1.26, 1.5, 2][i], 523 * [1, 1.26, 1.5, 2][i], 0.17, 0.17, d));
    else if (name === 'ready') [0, 0.1].forEach((d) => this.tone('sawtooth', 440, 880, 0.09, 0.15, d));
    else if (name === 'skid') { this.hiss(t, 0.28, 1500 + Math.random() * 500, vol * 0.3, L, 'bandpass'); this.tone('sawtooth', 760, 690, 0.22, vol * 0.035); }
    else if (name === 'tick') this.tone('square', 1300, 1300, 0.02, 0.05);
    else if (name === 'ui') this.tone('square', 520, 780, 0.06, 0.1);
    else if (name === 'horn') { const f = 330 + Math.random() * 160; this.tone('sawtooth', f, f * 0.98, 0.45, vol * 0.09); this.tone('sawtooth', f * 1.26, f * 1.24, 0.45, vol * 0.09); }
  }
}
