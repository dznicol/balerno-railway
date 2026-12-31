// Synthesised sound: exhaust beats, rail joints, the Caley hooter whistle, wind
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.tAt = null; }
  now() { return this.tAt ?? this.ctx.currentTime; }
  // offline: schedule everything into an OfflineAudioContext for the frame-by-frame film render
  startOffline(seconds, rate = 48000) { this.start(new OfflineAudioContext(2, Math.ceil(seconds * rate), rate)); this.offline = true; }
  start(ctx) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!ctx && !AC) return;
    const c = this.ctx = ctx || new AC();
    this.master = c.createGain(); this.master.gain.value = 0.8; this.master.connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; }
    this.noise = buf;
    // wind bed
    const w = c.createBufferSource(); w.buffer = buf; w.loop = true;
    const wf = c.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 500;
    this.windG = c.createGain(); this.windG.gain.value = 0.0;
    w.connect(wf).connect(this.windG).connect(this.master); w.start();
    // rolling rumble
    const r = c.createBufferSource(); r.buffer = buf; r.loop = true;
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 180;
    this.rollG = c.createGain(); this.rollG.gain.value = 0;
    r.connect(rf).connect(this.rollG).connect(this.master); r.start();
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.setTargetAtTime(v ? 0.8 : 0, this.now(), 0.1); }
  chuff(vol, bright, tunnel) {
    if (!this.ctx || !this.on || vol < 0.01) return;
    const c = this.ctx, t = this.now();
    const s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.2;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 380 + bright * 500; f.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (tunnel ? 1.6 : 1), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.16 + (1 - bright) * 0.2);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.5);
  }
  click(vol) {
    if (!this.ctx || !this.on || vol < 0.01) return;
    const c = this.ctx, t = this.now();
    for (const dt of [0, 0.09]) {
      const s = c.createBufferSource(); s.buffer = this.noise;
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1400;
      const g = c.createGain(); g.gain.setValueAtTime(vol * 0.5, t + dt); g.gain.exponentialRampToValueAtTime(0.0005, t + dt + 0.05);
      s.connect(f).connect(g).connect(this.master); s.start(t + dt, Math.random()); s.stop(t + dt + 0.08);
    }
  }
  whistle(dur = 1.6, vol = 0.25) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = this.now();
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.15); g.gain.setValueAtTime(vol, t + dur - 0.2); g.gain.linearRampToValueAtTime(0, t + dur);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    g.connect(f).connect(this.master);
    [[262, 1], [330, 0.6], [392, 0.45], [524, 0.25]].forEach(([fr, a]) => {   // deep chord, the Caledonian 'hooter'
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(fr * 0.97, t); o.frequency.linearRampToValueAtTime(fr, t + 0.25);
      const og = c.createGain(); og.gain.value = a * 0.25; o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.1);
    });
    const n = c.createBufferSource(); n.buffer = this.noise; const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1200; const ng = c.createGain(); ng.gain.value = 0.15;
    n.connect(nf).connect(ng).connect(g); n.start(t); n.stop(t + dur);
  }
  ambient(wind, roll) {
    if (!this.ctx) return;
    const t = this.now();
    this.windG.gain.setTargetAtTime(wind, t, 0.5); this.rollG.gain.setTargetAtTime(roll, t, 0.3);
  }
}
