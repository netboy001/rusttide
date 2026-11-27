'use strict';
/* =====================================================================
   锈潮 RUSTTIDE — 单文件程序化 FPS
   0. 基础工具 / 1. 音频合成 / 2. 程序化纹理
   ===================================================================== */

/* ------------------------------ 0. 工具 ------------------------------ */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const V3 = (x, y, z) => new THREE.Vector3(x || 0, y || 0, z || 0);

function hash2i(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2i(xi, yi, s), b = hash2i(xi + 1, yi, s);
  const c = hash2i(xi, yi + 1, s), d = hash2i(xi + 1, yi + 1, s);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm(x, y, s, oct = 4) {
  let v = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += amp * vnoise(x * f, y * f, s + i * 131); f *= 2; amp *= 0.5; }
  return v;
}

/* ------------------------------ 1. 音频 ------------------------------ */
const Snd = {
  ctx: null, master: null, noise: null, rainG: null, muted: false, thunderAt: 0,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 20; comp.ratio.value = 5;
    comp.attack.value = 0.004; comp.release.value = 0.22;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.72;
    this.master.connect(comp);

    const n = ctx.sampleRate * 2, buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    this.noise = buf;
    this.startMusic();
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  /* ---------------- 紧张背景音乐（程序化合成，无采样） ---------------- */
  startMusic() {
    const ctx = this.ctx;
    if (this.music) return;
    const out = this.music = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    out.gain.linearRampToValueAtTime(0.34, ctx.currentTime + 2.4);

    /* 低频持续音：压迫感底噪 */
    const drone = (type, freq, gain, lp) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
      const g = ctx.createGain(); g.gain.value = gain;
      o.connect(f); f.connect(g); g.connect(out); o.start();
      return o;
    };
    this.mDrone = drone('sawtooth', 36.71, 0.34, 105);   // D1
    this.mDrone2 = drone('sine', 73.42, 0.24, 420);      // D2

    /* 慢颤音的紧张弦乐（小二度叠置） */
    const p1 = ctx.createOscillator(); p1.type = 'sawtooth'; p1.frequency.value = 146.83;  // D3
    const p2 = ctx.createOscillator(); p2.type = 'sawtooth'; p2.frequency.value = 155.56;  // Eb3
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 820;
    const pg = ctx.createGain(); pg.gain.value = 0.045;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.21;
    const lg = ctx.createGain(); lg.gain.value = 0.038;
    lfo.connect(lg); lg.connect(pg.gain);
    p1.connect(pf); p2.connect(pf); pf.connect(pg); pg.connect(out);
    p1.start(); p2.start(); lfo.start();

    /* 节拍调度（lookahead） */
    this.mStep = 0;
    this.mBpm = 96;
    this.mIntensity = 0;
    this.mNext = ctx.currentTime + 0.2;
    this.mTimer = setInterval(() => this.musicTick(), 55);
  },
  musicTick() {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    const spb = 60 / this.mBpm / 2;                       // 八分音符
    while (this.mNext < ctx.currentTime + 0.32) {
      this.musicStep(this.mStep, this.mNext);
      this.mNext += spb;
      this.mStep = (this.mStep + 1) % 64;
    }
  },
  musicStep(s, t) {
    const lv = this.mIntensity || 0;
    /* 心跳式底鼓 */
    if (s % 8 === 0 || (lv >= 2 && s % 8 === 6)) {
      this.mTone('sine', 92, 40, 0.34, 0.52 + lv * 0.05, t);
      this.mBurst(0.09, 'lowpass', 190, 0.9, 0.20, 0.9, t);
    }
    /* 闭镲 */
    if (s % 2 === 1) this.mBurst(0.032, 'highpass', 7800, 0.9, 0.030 + lv * 0.007, 1, t, 0.28);
    /* 低音进行：D 小调 */
    const BASS = [0, 0, 0, 3, 0, 0, 1, 0, 0, 0, 0, 3, 0, 6, 5, 0];
    if (s % 2 === 0) {
      const f = 73.42 * Math.pow(2, BASS[(s / 2) % 16] / 12);
      this.mTone('sawtooth', f, f, 0.26, 0.26, t, 0, 250);
    }
    /* 小二度弦乐重音 */
    if (s % 16 === 0) {
      this.mTone('sawtooth', 293.66, 293.66, 1.7, 0.055, t, -0.35, 1500);
      this.mTone('sawtooth', 311.13, 311.13, 1.7, 0.055, t, 0.35, 1500);
    }
    /* 金属撞击 */
    if (s === 0 || s === 32) this.mBurst(0.55, 'bandpass', 2700, 8, 0.095, 0.68, t, -0.2);
    /* 高强度：急促高音音型 */
    if (lv >= 3 && s % 4 === 2) this.mTone('square', 587.33, 622.25, 0.12, 0.045, t, 0.5);
  },
  mTone(type, f0, f1, dur, gain, at, pan = 0, lp = 0) {
    const ctx = this.ctx; if (!ctx || !this.music) return;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(Math.max(f0, 1), at);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), at + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    let node = g;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); f.connect(g); }
    else o.connect(g);
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); node.connect(p); node = p; }
    node.connect(this.music);
    o.start(at); o.stop(at + dur + 0.04);
  },
  mBurst(dur, type, freq, q, gain, rate, at, pan = 0) {
    const ctx = this.ctx; if (!ctx || !this.music) return;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.0002), at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    let node = g;
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); node.connect(p); node = p; }
    s.connect(f); f.connect(g); node.connect(this.music);
    s.start(at); s.stop(at + dur + 0.04);
  },
  setMusicLevel(n) { this.mIntensity = clamp(n, 0, 3); },
  duckMusic(v) {
    if (!this.ctx || !this.music) return;
    this.music.gain.setTargetAtTime(0.34 * v, this.ctx.currentTime, 0.18);
  },
  stopMusic(fade = 1.1) {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    if (this.mTimer) { clearInterval(this.mTimer); this.mTimer = null; }
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    const d1 = this.mDrone, d2 = this.mDrone2, g = this.music;
    setTimeout(() => {
      try { d1.stop(); d2.stop(); } catch (e) { }
      try { g.disconnect(); } catch (e) { }
    }, fade * 1000 + 250);
    this.music = null;
  },
  burst(dur, type, freq, q, gain, rate = 1, when = 0, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.001), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    let node = g;
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    s.connect(f); f.connect(g); node.connect(this.master);
    s.start(t); s.stop(t + dur + 0.05);
  },
  tone(type, f0, f1, dur, gain, when = 0, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(Math.max(f0, 1), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.001), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    let node = g;
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    o.connect(g); node.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  gunshot() {
    this.burst(0.13, 'bandpass', 1500, 0.7, 0.55, rand(0.92, 1.1));
    this.burst(0.05, 'highpass', 3800, 0.8, 0.35, rand(0.9, 1.2));
    this.tone('sine', 150, 44, 0.14, 0.55);
    this.burst(0.35, 'lowpass', 420, 0.4, 0.16, 0.7, 0.02);
  },
  dry() { this.burst(0.05, 'bandpass', 2400, 2, 0.18); this.tone('square', 900, 500, 0.03, 0.05); },
  reload() {
    this.burst(0.05, 'bandpass', 1800, 3, 0.2);
    this.burst(0.06, 'bandpass', 1200, 3, 0.22, 1, 0.55);
    this.burst(0.04, 'bandpass', 2600, 2, 0.16, 1, 1.25);
    this.tone('square', 420, 300, 0.04, 0.06, 1.25);
  },
  hit() { this.tone('square', 1400, 1150, 0.05, 0.12); },
  headshot() { this.tone('square', 2100, 1500, 0.07, 0.16); this.tone('sine', 900, 1200, 0.06, 0.1); },
  hurt() { this.tone('sine', 120, 55, 0.3, 0.45); this.burst(0.22, 'lowpass', 900, 0.6, 0.3); },
  footstep(run) { this.burst(run ? 0.07 : 0.05, 'lowpass', run ? 340 : 260, 0.8, run ? 0.11 : 0.07, rand(0.85, 1.15)); },
  jump() { this.burst(0.1, 'lowpass', 500, 0.7, 0.1); },
  melee() { this.burst(0.16, 'bandpass', 900, 1.4, 0.3, 0.8); this.tone('sine', 220, 80, 0.16, 0.2); },
  pickup() { this.tone('sine', 660, 660, 0.08, 0.12); this.tone('sine', 990, 990, 0.1, 0.1, 0.07); },
  ui() { this.tone('square', 1200, 900, 0.04, 0.06); },
  relayBeep(k) { this.tone('square', 880 + k * 60, 880 + k * 60, 0.07, 0.07); },
  relayDown() {
    this.tone('sawtooth', 700, 60, 0.9, 0.18);
    this.burst(0.7, 'lowpass', 600, 0.5, 0.4);
    this.burst(1.2, 'lowpass', 220, 0.4, 0.25, 0.6, 0.1);
  },
  enemyShot(pos, kind) {
    const sp = spatial(pos);
    const pan = sp.pan, vol = sp.gain;
    if (vol <= 0.01) return;
    this.burst(0.12, 'bandpass', kind === 'drone' ? 2600 : 1700, 1.2, 0.22 * vol, 1, 0, pan);
    this.tone('sawtooth', kind === 'drone' ? 1200 : 700, 220, 0.14, 0.14 * vol, 0, pan);
  },
  explosion(pos, big) {
    const sp = spatial(pos);
    if (sp.gain <= 0.005) return;
    const v = sp.gain;
    const pw = big ? 1.35 : 1.0;
    this.burst(big ? 1.8 : 1.0, 'lowpass', 760, 0.55, 0.72 * v * pw, 0.7, 0, sp.pan);
    this.tone('sine', 120, 24, big ? 1.3 : 0.7, 0.66 * v * pw, 0, sp.pan);
    this.tone('sine', 55, 22, big ? 0.9 : 0.5, 0.42 * v * pw, 0.02, sp.pan);
    this.burst(0.34, 'highpass', 2200, 0.9, 0.38 * v * pw, 1.25, 0, sp.pan);
  },
  thunder() {
    const d = rand(1.4, 2.6);
    this.burst(d, 'lowpass', 140, 0.5, 0.5, 0.55);
    this.burst(d * 0.6, 'lowpass', 320, 0.5, 0.3, 0.7, 0.12);
    this.tone('sine', 60, 22, d, 0.25);
  },
  win() { [0, 4, 7, 12].forEach((n, i) => this.tone('sine', 440 * Math.pow(2, n / 12), 440 * Math.pow(2, n / 12), 0.5, 0.14, i * 0.16)); },
  lose() { [0, -3, -7].forEach((n, i) => this.tone('sawtooth', 220 * Math.pow(2, n / 12), 110, 0.8, 0.12, i * 0.3)); },
  motor(e) {
    const ctx = this.ctx; if (!ctx || e.motor) return;
    const drone = e.type === 'drone';
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = drone ? 200 : 78;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = drone ? 16 : 6.5;
    const lg = ctx.createGain(); lg.gain.value = drone ? 45 : 16;
    const p = ctx.createStereoPanner(); p.pan.value = 0;
    const g = ctx.createGain(); g.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = drone ? 1600 : 420;
    lfo.connect(lg); lg.connect(o.frequency);
    o.connect(lp); lp.connect(p); p.connect(g); g.connect(this.master);
    o.start(); lfo.start();
    e.motor = { o, lfo, g, p };
  },
  motorUpdate(e) {
    if (!e.motor) return;
    const sp = spatial(e.pos);
    const base = e.type === 'drone' ? 0.10 : 0.075;
    e.motor.g.gain.setTargetAtTime(base * sp.gain * (e.alert ? 1 : 0.45), this.ctx.currentTime, 0.1);
    e.motor.p.pan.setTargetAtTime(sp.pan * 0.85, this.ctx.currentTime, 0.08);
    if (e.type === 'drone') e.motor.o.frequency.setTargetAtTime(200 * (e.alert ? 1.15 : 1), this.ctx.currentTime, 0.2);
  },
  motorStop(e) {
    if (!e.motor) return;
    const m = e.motor; e.motor = null;
    try { m.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); m.o.stop(this.ctx.currentTime + 0.3); m.lfo.stop(this.ctx.currentTime + 0.3); } catch (err) { }
  },
  motorStopAll() {
    for (const e of enemies) {
      if (!e.motor) continue;
      const m = e.motor; e.motor = null;
      try { m.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); m.o.stop(this.ctx.currentTime + 0.3); m.lfo.stop(this.ctx.currentTime + 0.3); } catch (err) { }
    }
  },
};

const _spF = new THREE.Vector3();
function spatial(pos) {
  if (!camera) return { pan: 0, gain: 0, dist: 999 };
  const dx = pos.x - camera.position.x, dz = pos.z - camera.position.z;
  const dist = Math.hypot(dx, dz);
  camera.getWorldDirection(_spF);
  const rx = _spF.z, rz = -_spF.x;
  const pan = dist > 0.001 ? clamp((dx * rx + dz * rz) / dist, -1, 1) * 0.85 : 0;
  const gain = Math.pow(clamp(1 - dist / 70, 0, 1), 1.35);
  return { pan, gain, dist };
}

/* --------------------------- 2. 程序化纹理 --------------------------- */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h || w;
  return [c, c.getContext('2d')];
}
function toTex(c, rx, ry, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (rx) t.repeat.set(rx, ry || rx);
  return t;
}

/* 波纹集装箱钢板（近中性灰，靠 instanceColor 上色） */
function texCorrugated() {
  const S = 512, [c, g] = makeCanvas(S);
  g.fillStyle = '#ccd1d5'; g.fillRect(0, 0, S, S);
  const n = 30, w = S / n;
  for (let i = 0; i < n; i++) {
    const x = i * w;
    const gr = g.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.36)');
    gr.addColorStop(0.26, 'rgba(255,255,255,0.22)');
    gr.addColorStop(0.52, 'rgba(255,255,255,0.05)');
    gr.addColorStop(0.78, 'rgba(0,0,0,0.18)');
    gr.addColorStop(1, 'rgba(0,0,0,0.42)');
    g.fillStyle = gr; g.fillRect(x, 0, w + 0.7, S);
  }
  for (let y = 0; y < S; y += 128) {
    g.fillStyle = 'rgba(0,0,0,0.40)'; g.fillRect(0, y, S, 3);
    g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(0, y + 3, S, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, 5, S); g.fillRect(S - 5, 0, 5, S);
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(5, 0, 2, S); g.fillRect(S - 7, 0, 2, S);
  // 铆钉
  g.fillStyle = 'rgba(0,0,0,0.30)';
  for (let y = 16; y < S; y += 64) for (let x = 8; x < S; x += 64) { g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fill(); }
  // 锈斑
  for (let i = 0; i < 110; i++) {
    const x = rand(0, S), y = rand(0, S), r = rand(4, 42);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const a = rand(0.05, 0.32);
    gr.addColorStop(0, `rgba(${110 + randInt(0, 40)},${64 + randInt(0, 22)},${34 + randInt(0, 14)},${a})`);
    gr.addColorStop(0.6, `rgba(70,42,24,${a * 0.45})`);
    gr.addColorStop(1, 'rgba(60,35,20,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  for (let i = 0; i < 46; i++) {
    const x = rand(0, S), y = rand(0, S * 0.55), h = rand(50, 300), w2 = rand(1, 7);
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(72,40,22,0.40)');
    gr.addColorStop(1, 'rgba(72,40,22,0)');
    g.fillStyle = gr; g.fillRect(x, y, w2, h);
  }
  const gr2 = g.createLinearGradient(0, S * 0.68, 0, S);
  gr2.addColorStop(0, 'rgba(0,0,0,0)'); gr2.addColorStop(1, 'rgba(8,9,10,0.60)');
  g.fillStyle = gr2; g.fillRect(0, S * 0.68, S, S * 0.32);
  const gr3 = g.createLinearGradient(0, 0, 0, S * 0.16);
  gr3.addColorStop(0, 'rgba(190,200,205,0.16)'); gr3.addColorStop(1, 'rgba(190,200,205,0)');
  g.fillStyle = gr3; g.fillRect(0, 0, S, S * 0.16);
  return toTex(c);
}

/* 湿混凝土（颜色 + 粗糙度，水洼处低粗糙度） */
function texGround() {
  const S = 512, [c, g] = makeCanvas(S), [rc, rg] = makeCanvas(S);
  const img = g.createImageData(S, S), rimg = rg.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n1 = fbm(x / 96, y / 96, 3, 4);
      const n2 = fbm(x / 24, y / 24, 17, 3);
      const grit = vnoise(x / 2.6, y / 2.6, 5);
      let v = 40 + n1 * 52 + (n2 - 0.5) * 18 + (grit - 0.5) * 15;
      const gx = Math.abs(((x / S) * 8) % 1 - 0.5), gy = Math.abs(((y / S) * 8) % 1 - 0.5);
      if (gx > 0.475 || gy > 0.475) v *= 0.58;
      const i = (y * S + x) * 4;
      img.data[i] = v * 1.03; img.data[i + 1] = v; img.data[i + 2] = v * 0.96; img.data[i + 3] = 255;
      let rough = 195 + (n2 - 0.5) * 36;
      const pud = fbm(x / 54 + 9, y / 54 + 9, 23, 3);
      if (pud > 0.60) rough = 34;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rough; rimg.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0); rg.putImageData(rimg, 0, 0);
  g.strokeStyle = 'rgba(6,8,10,0.55)'; g.lineWidth = 1.3;
  for (let i = 0; i < 16; i++) {
    g.beginPath(); let x = rand(0, S), y = rand(0, S); g.moveTo(x, y);
    for (let k = 0; k < 9; k++) { x += rand(-46, 46); y += rand(-46, 46); g.lineTo(x, y); }
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,0.20)';
  for (let i = 0; i < 40; i++) { g.beginPath(); g.ellipse(rand(0, S), rand(0, S), rand(6, 40), rand(3, 16), rand(0, TAU), 0, TAU); g.fill(); }
  return { map: toTex(c, 70, 70), rough: toTex(rc, 70, 70, false) };
}

/* 深色工业钢材 */
function texMetal() {
  const S = 256, [c, g] = makeCanvas(S);
  g.fillStyle = '#5b636b'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${randInt(20, 90)},${randInt(24, 96)},${randInt(28, 104)},${rand(0.05, 0.22)})`;
    g.fillRect(rand(0, S), rand(0, S), rand(1, 3), rand(1, 3));
  }
  for (let i = 0; i < 24; i++) {
    g.strokeStyle = `rgba(10,12,14,${rand(0.1, 0.4)})`; g.lineWidth = rand(0.5, 2);
    g.beginPath(); const y = rand(0, S); g.moveTo(0, y); g.lineTo(S, y + rand(-10, 10)); g.stroke();
  }
  for (let i = 0; i < 30; i++) {
    const x = rand(0, S), y = rand(0, S), r = rand(3, 22);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(96,56,30,${rand(0.15, 0.45)})`);
    gr.addColorStop(1, 'rgba(60,35,20,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  return toTex(c, 4, 4);
}

/* 仓库波纹墙板（水平瓦楞） */
function texShedWall() {
  const S = 512, [c, g] = makeCanvas(S);
  g.fillStyle = '#8d969c'; g.fillRect(0, 0, S, S);
  const n = 26, h = S / n;
  for (let i = 0; i < n; i++) {
    const y = i * h;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(0,0,0,0.34)');
    gr.addColorStop(0.3, 'rgba(255,255,255,0.18)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.04)');
    gr.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = gr; g.fillRect(0, y, S, h + 0.7);
  }
  for (let i = 0; i < 55; i++) {
    const x = rand(0, S), y = rand(0, S), w = rand(2, 12), h2 = rand(20, 160);
    const gr = g.createLinearGradient(0, y, 0, y + h2);
    gr.addColorStop(0, `rgba(88,50,28,${rand(0.2, 0.5)})`);
    gr.addColorStop(1, 'rgba(70,40,22,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, h2);
  }
  const gr2 = g.createLinearGradient(0, S * 0.72, 0, S);
  gr2.addColorStop(0, 'rgba(0,0,0,0)'); gr2.addColorStop(1, 'rgba(6,8,9,0.65)');
  g.fillStyle = gr2; g.fillRect(0, S * 0.72, S, S * 0.28);
  return toTex(c, 6, 2);
}

/* 标识牌 */
function texSign(text, sub, color = '#ffb454') {
  const W = 512, H = 160, [c, g] = makeCanvas(W, H);
  g.fillStyle = '#14181b'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 4; g.strokeRect(6, 6, W - 12, H - 12);
  g.fillStyle = color;
  g.font = 'bold 76px "Bahnschrift","Arial Narrow",Impact,sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, W / 2, H / 2 - 12);
  if (sub) {
    g.fillStyle = 'rgba(220,228,232,0.72)';
    g.font = '26px "Bahnschrift","Arial Narrow",sans-serif';
    g.fillText(sub, W / 2, H / 2 + 46);
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(90,52,28,${rand(0.04, 0.2)})`;
    g.fillRect(rand(0, W), rand(0, H), rand(2, 26), rand(1, 8));
  }
  return toTex(c);
}

/* 径向发光贴图 */
function texGlow(color = '#9fe6ff') {
  const S = 128, [c, g] = makeCanvas(S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, color);
  gr.addColorStop(0.25, color);
  gr.addColorStop(0.55, 'rgba(120,200,255,0.28)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* 环境反射用的夜景等距柱状图 */
function texEnv() {
  const W = 512, H = 256, [c, g] = makeCanvas(W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#03060b');
  gr.addColorStop(0.40, '#08131e');
  gr.addColorStop(0.50, '#123043');
  gr.addColorStop(0.54, '#0d1f2c');
  gr.addColorStop(0.62, '#070f16');
  gr.addColorStop(1, '#010203');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 12; i++) {
    const x = rand(0, W), y = H * 0.47 + rand(-6, 6), r = rand(2, 7);
    const gg = g.createRadialGradient(x, y, 0, x, y, r * 6);
    gg.addColorStop(0, 'rgba(255,190,120,0.5)');
    gg.addColorStop(1, 'rgba(255,180,110,0)');
    g.fillStyle = gg; g.beginPath(); g.arc(x, y, r * 6, 0, TAU); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
