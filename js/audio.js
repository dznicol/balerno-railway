// Synthesised sound: exhaust beats, rail joints, the Caley hooter whistle, wind
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.tAt = null; }
  now() { return this.tAt ?? this.ctx.currentTime; }
  // film render: note every sound as it happens, then synthesise the film in ten-second pieces side by side
  startOffline(seconds, rate = 48000) { this.log = []; this.amb = []; this.secs = seconds; this.rate = rate; this.offline = true; }
  async renderOffline() {
    const { log, amb, secs, rate } = this, CH = 10, PRE = 1.5, n = Math.ceil(secs / CH), out = new Float32Array(Math.ceil(secs * rate)), nz = new Float32Array(rate * 2); { let b = 0; for (let i = 0; i < nz.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); nz[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; } }
    const piece = async (k) => {
      const t0 = k * CH - PRE, c = new OfflineAudioContext(1, Math.ceil((CH + PRE) * rate), rate), S = new Sound(); S.sharedNoise = nz; S.phase = ((t0 % 2) + 2) % 2; S.start(c);
      let last = -1; for (const [t, w, r] of amb) if (t >= t0 - 0.1 && t < t0 + CH + PRE && t - last > 0.1) { last = t; S.windG.gain.setTargetAtTime(w, Math.max(0, t - t0), 0.5); S.rollG.gain.setTargetAtTime(r, Math.max(0, t - t0), 0.3); }
      const a0 = amb.findLast(a => a[0] <= t0); if (a0) { S.windG.gain.value = a0[1]; S.rollG.gain.value = a0[2]; }
      for (const [t, f, ...a] of log) if (t >= t0 - 2.5 && t < t0 + CH + PRE) { if (t < t0) { if (f !== 'whistle') continue; } S.tAt = Math.max(0, t - t0); S[f](...a); }
      const buf = (await c.startRendering()).getChannelData(0), o = Math.round(k * CH * rate), p = Math.round(PRE * rate); out.set(buf.subarray(p, Math.min(buf.length, p + out.length - o)), o);
    };
    for (let k = 0; k < n; k += 8) await Promise.all(Array.from({ length: Math.min(8, n - k) }, (_, j) => piece(k + j)));
    return out;
  }
  start(ctx) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!ctx && !AC) return;
    const c = this.ctx = ctx || new AC();
    this.master = c.createGain(); this.master.gain.value = 0.8; this.master.connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; }
    if (this.sharedNoise) d.set(this.sharedNoise); this.noise = buf; const ph = this.phase || 0;
    // wind bed
    const w = c.createBufferSource(); w.buffer = buf; w.loop = true;
    const wf = c.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 500;
    this.windG = c.createGain(); this.windG.gain.value = 0.0;
    w.connect(wf).connect(this.windG).connect(this.master); w.start(0, ph);
    // rolling rumble
    const r = c.createBufferSource(); r.buffer = buf; r.loop = true;
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 180;
    this.rollG = c.createGain(); this.rollG.gain.value = 0;
    r.connect(rf).connect(this.rollG).connect(this.master); r.start(0, ph);
  }
  setOn(v) { this.on = v; if (this.log) return; if (this.master) this.master.gain.setTargetAtTime(v ? 0.8 : 0, this.now(), 0.1); }
  chuff(vol, bright, tunnel) {
    if (this.log) { if (this.on && vol >= 0.01) this.log.push([this.tAt, 'chuff', vol, bright, tunnel]); return; }
    if (!this.ctx || !this.on || vol < 0.01) return;
    const c = this.ctx, t = this.now();
    const s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.2;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 380 + bright * 500; f.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (tunnel ? 1.6 : 1), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.16 + (1 - bright) * 0.2);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.5);
  }
  click(vol) {
    if (this.log) { if (this.on && vol >= 0.01) this.log.push([this.tAt, 'click', vol]); return; }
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
    if (this.log) { if (this.on) this.log.push([this.tAt, 'whistle', dur, vol]); return; }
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
    if (this.log) { this.amb.push([this.tAt, wind, roll]); return; }
    if (!this.ctx) return;
    const t = this.now();
    this.windG.gain.setTargetAtTime(wind, t, 0.5); this.rollG.gain.setTargetAtTime(roll, t, 0.3);
  }
}
