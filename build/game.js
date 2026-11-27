function bootGame(){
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

'use strict';
/* =====================================================================
   3. 渲染基础 / 4. 程序化场景搭建
   ===================================================================== */

/* --------------------------- 3. 渲染基础 --------------------------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.42;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a1620, 0.0078);
const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.06, 700);
camera.rotation.order = 'YXZ';

const pmrem = new THREE.PMREMGenerator(renderer);
const envSrc = texEnv();
scene.environment = pmrem.fromEquirectangular(envSrc).texture;
envSrc.dispose();
pmrem.dispose();

const World = {
  colliders: [],
  relays: [],
  pickups: [],
  bounds: { minX: -76, maxX: 76, minZ: -92, maxZ: 90 },
};

function addSolid(x, y, z, w, h, d) {
  const b = { x0: x - w / 2, y0: y, z0: z - d / 2, x1: x + w / 2, y1: y + h, z1: z + d / 2 };
  World.colliders.push(b);
  return b;
}
function resolveCircle(px, pz, r, y0, y1) {
  let x = px, z = pz;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    if (y1 <= b.y0 || y0 >= b.y1) continue;
    /* 台阶容差：顶面只比脚高出一点点时不做水平阻挡，交给支撑面吸附 */
    if (b.y1 - y0 < 0.35) continue;
    const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
    const dx = x - cx, dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-7) {
        const d = Math.sqrt(d2), push = (r - d) / d;
        x += dx * push; z += dz * push;
      } else {
        const l = x - b.x0, rr = b.x1 - x, t = z - b.z0, bb = b.z1 - z;
        const m = Math.min(l, rr, t, bb);
        if (m === l) x = b.x0 - r; else if (m === rr) x = b.x1 + r;
        else if (m === t) z = b.z0 - r; else z = b.z1 + r;
      }
    }
  }
  return [x, z];
}
function segAABB(ax, ay, az, bx, by, bz, b) {
  let tmin = 0, tmax = 1;
  const o = [ax, ay, az], d = [bx - ax, by - ay, bz - az];
  const mn = [b.x0, b.y0, b.z0], mx = [b.x1, b.y1, b.z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return false; }
    else {
      let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
  }
  return true;
}
function losBlocked(ax, ay, az, bx, by, bz) {
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) if (segAABB(ax, ay, az, bx, by, bz, cs[i])) return true;
  return false;
}
/* 射线打世界，返回最近距离（无遮挡返回 Infinity） */
function rayWorldDist(o, d, maxDist) {
  let best = maxDist;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    let tmin = 0, tmax = best;
    let hit = true;
    for (let k = 0; k < 3; k++) {
      const oo = k === 0 ? o.x : k === 1 ? o.y : o.z;
      const dd = k === 0 ? d.x : k === 1 ? d.y : d.z;
      const mn = k === 0 ? b.x0 : k === 1 ? b.y0 : b.z0;
      const mx = k === 0 ? b.x1 : k === 1 ? b.y1 : b.z1;
      if (Math.abs(dd) < 1e-9) { if (oo < mn || oo > mx) { hit = false; break; } }
      else {
        let t1 = (mn - oo) / dd, t2 = (mx - oo) / dd;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { hit = false; break; }
      }
    }
    if (hit && tmin < best && tmin > 0.001) best = tmin;
  }
  return best;
}

/* --------------------------- 4. 场景搭建 --------------------------- */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(420, 24, 14),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform float uTime;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        vec3 d=normalize(vP);
        vec3 top=vec3(0.008,0.016,0.030);
        vec3 hor=vec3(0.050,0.098,0.135);
        vec3 col=mix(hor,top,pow(clamp(d.y,0.0,1.0),0.55));
        float c=n(d.xz*4.0/(0.28+abs(d.y))+uTime*0.008);
        col+=vec3(0.045,0.062,0.080)*smoothstep(0.42,0.95,c)*clamp(d.y*1.7,0.0,1.0);
        float glow=pow(clamp(1.0-abs(d.y)*6.0,0.0,1.0),3.0);
        col+=vec3(0.26,0.17,0.085)*glow*0.38;
        gl_FragColor=vec4(col,1.0);
      }`
  })
);
scene.add(sky);

/* 灯光 */
scene.add(new THREE.HemisphereLight(0x5b7f9e, 0x1a1e22, 2.1));
scene.add(new THREE.AmbientLight(0x2b3c4a, 1.5));
const moon = new THREE.DirectionalLight(0xa8c8ec, 3.4);
moon.position.set(-60, 95, -45);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.near = 1;
moon.shadow.camera.far = 280;
moon.shadow.camera.left = -62; moon.shadow.camera.right = 62;
moon.shadow.camera.top = 62; moon.shadow.camera.bottom = -62;
moon.shadow.bias = -0.0009;
moon.shadow.normalBias = 0.035;
scene.add(moon); scene.add(moon.target);

/* 补光：从海面方向打过来的冷色轮廓光 */
const fill = new THREE.DirectionalLight(0x6f9ec8, 1.15);
fill.position.set(45, 34, 95);
scene.add(fill);

const floodLights = [];
function addFlood(x, z, color = 0xffb066, intensity = 320, dist = 62) {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.62, metalness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 14, 8), poleMat);
  pole.position.y = 7; pole.castShadow = true; g.add(pole);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.7), poleMat);
  head.position.set(0, 14, 0.3); g.add(head);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.34, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xfff0d0 }));
  lens.position.set(0, 14, 0.68); g.add(lens);
  const l = new THREE.PointLight(color, intensity, dist, 2);
  l.position.set(0, 13.6, 0.6); g.add(l);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texGlow('rgba(255,205,150,0.95)'), color: 0xffd9a8,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55
  }));
  spr.scale.set(2.4, 2.4, 1); spr.position.set(0, 13.6, 0.7); g.add(spr);
  g.position.set(x, 0, z);
  scene.add(g);
  addSolid(x, 0, z, 0.6, 14, 0.6);
  floodLights.push(l);
  return l;
}
addFlood(-44, -34); addFlood(38, -48); addFlood(6, 2); addFlood(-34, 46); addFlood(46, 34, 0xffc98a, 280);

/* 地面 + 水 */
const groundTex = texGround();
const groundMat = new THREE.MeshStandardMaterial({
  map: groundTex.map, roughnessMap: groundTex.rough,
  roughness: 1, metalness: 0.18, color: 0xc4cacd, envMapIntensity: 0.9
});
const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, 0, -88);
ground.receiveShadow = true;
scene.add(ground);

const waterMat = new THREE.ShaderMaterial({
  fog: true,
  uniforms: THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x04121c) } }
  ]),
  vertexShader: `#include <fog_pars_vertex>
    varying vec3 vW;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vW = wp.xyz;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `#include <fog_pars_fragment>
    uniform float uTime; uniform vec3 uColor; varying vec3 vW;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    void main(){
      vec2 p = vW.xz * 0.30;
      float w = sin(p.x*1.3 + uTime*1.1)*0.5
              + sin(p.y*1.7 - uTime*1.7)*0.5
              + sin((p.x+p.y)*0.8 + uTime*0.6)*0.5;
      vec3 V = normalize(cameraPosition - vW);
      float fres = pow(1.0 - max(V.y, 0.0), 3.0);
      vec3 col = uColor * (0.55 + 0.45 * w);
      col += vec3(0.10, 0.19, 0.26) * fres * 0.62;
      col += vec3(0.03, 0.06, 0.08) * pow(max(w,0.0), 3.0);
      float d = length(fract(p*0.55) - 0.5);
      float rip = sin(d*70.0 - uTime*7.0)*0.5+0.5;
      col += vec3(0.04,0.07,0.09) * rip * 0.14;
      gl_FragColor = vec4(col, 1.0);
      #include <fog_fragment>
    }`
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(620, 380, 1, 1), waterMat);
water.rotation.x = -Math.PI / 2;
water.position.set(0, -1.35, 258);
scene.add(water);

/* 码头边缘 */
const edgeMat = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.85, metalness: 0.2 });
const edge = new THREE.Mesh(new THREE.BoxGeometry(420, 3.2, 1.2), edgeMat);
edge.position.set(0, -1.5, 70.2);
edge.receiveShadow = true;
scene.add(edge);

/* ------------------------- 集装箱堆场 ------------------------- */
const CONT_W = 12.19, CONT_H = 2.59, CONT_D = 2.44;
const contGeo = new THREE.BoxGeometry(CONT_W, CONT_H, CONT_D);
const contTex = texCorrugated();
const contMat = new THREE.MeshStandardMaterial({ map: contTex, roughness: 0.66, metalness: 0.32, envMapIntensity: 1.1 });
const CONT_COLORS = [0xc2564a, 0x4a86b8, 0x6aa87a, 0xb89a6a, 0x8b939b, 0xd08b3a, 0x3d6f92, 0x9a4a5a, 0x6f7f8c];

const stacks = [];
const relaySpots = [[-44, -16], [46, -38], [-18, 44]];
const LOOT_SPOTS = [[-26, 14], [6, -38], [54, 24]];
function nearSpot(x, z, r, list) {
  for (const s of list) if (Math.hypot(x - s[0], z - s[1]) < r) return true;
  return false;
}
for (let zi = 0; zi < 11; zi++) {
  const z = -56 + zi * 7.2;
  for (let xi = 0; xi < 11; xi++) {
    const x = -70 + xi * 14.0;
    if (x > 22 && x < 70 && z > -58 && z < -18) continue;      // 仓库区
    if (nearSpot(x, z, 11, relaySpots)) continue;
    if (nearSpot(x, z, 6.5, LOOT_SPOTS)) continue;              // 物资点留空
    if (Math.random() < 0.13) continue;                          // 随机留出横向通道
    const h = Math.random() < 0.34 ? 1 : Math.random() < 0.62 ? 2 : 3;
    stacks.push({ x, z, h, color: pick(CONT_COLORS) });
  }
}
/* 码头前沿零散箱垛（掩体） */
[[-48, 30, 2], [-30, 56, 1], [30, 30, 2], [48, 54, 1], [8, 40, 2], [-8, 24, 1], [58, 8, 2]].forEach(s => {
  stacks.push({ x: s[0], z: s[1], h: s[2], color: pick(CONT_COLORS) });
});

/* 逐层实例化：总箱数 = 各垛高度之和，避免只画顶层导致箱体悬空 */
const TOTAL_CONT = stacks.reduce((a, s) => a + s.h, 0);
const inst = new THREE.InstancedMesh(contGeo, contMat, TOTAL_CONT);
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();
let _ii = 0;
stacks.forEach((s) => {
  for (let k = 0; k < s.h; k++) {
    _p.set(s.x, CONT_H / 2 + k * CONT_H, s.z);
    _m4.compose(_p, _q, _s);
    inst.setMatrixAt(_ii, _m4);
    _col.setHex(s.color).offsetHSL(0, 0, rand(-0.05, 0.05));
    inst.setColorAt(_ii, _col);
    _ii++;
  }
});
inst.castShadow = true; inst.receiveShadow = true;
inst.instanceMatrix.needsUpdate = true;
if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
scene.add(inst);
stacks.forEach(s => addSolid(s.x, 0, s.z, CONT_W, s.h * CONT_H, CONT_D));

/* ------------------------- 仓库（Shed） ------------------------- */
const metalTex = texMetal();
const steelMat = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x8a9199, roughness: 0.58, metalness: 0.72, envMapIntensity: 0.9 });
const darkSteel = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x565d64, roughness: 0.62, metalness: 0.75 });
const shedWallMat = new THREE.MeshStandardMaterial({ map: texShedWall(), color: 0x7e878d, roughness: 0.74, metalness: 0.32, envMapIntensity: 0.7 });

function box(w, h, d, x, y, z, mat, solid = true, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = true;
  scene.add(m);
  if (solid) addSolid(x, y - h / 2, z, w, h, d);
  return m;
}

/* 仓库主体：x 26..66, z -54..-22 */
box(40, 0.7, 32, 46, 9.2, -38, darkSteel, true);       // 屋顶
box(40, 8.6, 0.5, 46, 4.3, -54, shedWallMat);          // 后墙
box(0.5, 8.6, 32, 26, 4.3, -38, shedWallMat);          // 左墙
box(0.5, 8.6, 32, 66, 4.3, -38, shedWallMat);          // 右墙
box(12, 8.6, 0.5, 32, 4.3, -22, shedWallMat);          // 前墙左段
box(12, 8.6, 0.5, 60, 4.3, -22, shedWallMat);          // 前墙右段
box(6, 3.4, 0.5, 46, 7.5, -22, shedWallMat);           // 门楣
for (let i = 0; i < 4; i++) {
  box(0.7, 9, 0.7, 30 + i * 10.5, 4.5, -46, steelMat);
  box(0.7, 9, 0.7, 30 + i * 10.5, 4.5, -30, steelMat);
}
/* 仓库内景：货架与板条箱 */
for (let i = 0; i < 6; i++) {
  const x = 32 + (i % 3) * 11, z = -50 + Math.floor(i / 3) * 16;
  box(4.5, 1.3, 3.4, x, 0.65, z, new THREE.MeshStandardMaterial({ color: 0x6a5a44, roughness: 0.9, metalness: 0.05 }));
  box(3.6, 1.1, 2.8, x + 0.3, 1.85, z - 0.2, new THREE.MeshStandardMaterial({ color: 0x4d5a3c, roughness: 0.85, metalness: 0.1 }));
}
const shedLight1 = new THREE.PointLight(0xffc98a, 150, 32, 2);
shedLight1.position.set(40, 7.6, -36); scene.add(shedLight1);
const shedLight2 = new THREE.PointLight(0x9fd4ff, 110, 28, 2);
shedLight2.position.set(58, 7.6, -42); scene.add(shedLight2);
const shedGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texGlow('rgba(255,200,140,0.9)'), color: 0xffd9a8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6 }));
shedGlow.scale.set(9, 9, 1); shedGlow.position.set(40, 7.4, -36); scene.add(shedGlow);

/* 仓库标牌 */
const signMat = new THREE.MeshStandardMaterial({
  map: texSign('RUSTTIDE', 'WAREHOUSE 04 · BERTH 4', '#ffb454'),
  emissive: 0xffb454, emissiveIntensity: 0.55, emissiveMap: texSign('RUSTTIDE', 'WAREHOUSE 04 · BERTH 4', '#ffb454'),
  roughness: 0.6, metalness: 0.3
});
const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.4), signMat);
sign.position.set(46, 10.6, -21.6);
scene.add(sign);

/* ------------------------- 龙门吊 ------------------------- */
function buildCrane(zc) {
  const legX = 36, legH = 26;
  for (const sx of [-legX, legX]) {
    for (const sz of [-6.5, 6.5]) {
      box(1.9, legH, 1.9, sx, legH / 2, zc + sz, darkSteel);
      box(3.2, 0.9, 3.2, sx, 0.45, zc + sz, steelMat);
    }
    /* 斜撑 */
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.7, 15, 0.7), darkSteel);
    br.position.set(sx * 0.86, 18, zc);
    br.rotation.z = sx > 0 ? 0.28 : -0.28;
    br.castShadow = true; scene.add(br);
  }
  box(78, 2.4, 3.4, 0, legH, zc, darkSteel);                     // 主梁
  box(78, 0.5, 3.0, 0, legH + 1.5, zc, steelMat);
  box(9, 4.2, 7, 0, legH + 3.6, zc, steelMat);                   // 机械房
  const boom = new THREE.Mesh(new THREE.BoxGeometry(34, 1.4, 2.6), darkSteel);
  boom.position.set(0, legH + 5.6, zc + 19); boom.castShadow = true; scene.add(boom);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3, 3.4), new THREE.MeshStandardMaterial({ color: 0x2c3338, roughness: 0.5, metalness: 0.6, emissive: 0x2a3a22, emissiveIntensity: 0.5 }));
  cab.position.set(0, legH - 1.6, zc + 3.4); cab.castShadow = true; scene.add(cab);
  /* 吊具 */
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 12, 4), darkSteel);
  cable.position.set(10, legH - 6, zc + 18); scene.add(cable);
  const spreader = new THREE.Mesh(new THREE.BoxGeometry(6, 0.7, 1.2), steelMat);
  spreader.position.set(10, legH - 12, zc + 18); spreader.castShadow = true; scene.add(spreader);
  const warn = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 0.2), new THREE.MeshBasicMaterial({ color: 0xff7a3c }));
  warn.position.set(0, legH + 1.9, zc + 1.8); scene.add(warn);
}
buildCrane(34);
buildCrane(52);

/* 码头系缆桩 */
const bollardMat = new THREE.MeshStandardMaterial({ color: 0x2a2f34, roughness: 0.7, metalness: 0.65 });
for (let i = -5; i <= 5; i++) {
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 1.0, 10), bollardMat);
  b.position.set(i * 14, 0.5, 68.4); b.castShadow = true; b.receiveShadow = true; scene.add(b);
  addSolid(i * 14, 0, 68.4, 0.8, 1, 0.8);
}

/* 零散掩体：混凝土墩、油桶 */
const concMat = new THREE.MeshStandardMaterial({ color: 0x6b7074, roughness: 0.92, metalness: 0.05 });
[[-22, 6, 0.5], [12, -6, -0.5], [-52, 12, 0.2], [26, 14, 0.9], [-6, 60, 0.1], [34, 62, -0.7]].forEach(b => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 1.0), concMat);
  m.position.set(b[0], 0.55, b[1]); m.rotation.y = b[2];
  m.castShadow = true; m.receiveShadow = true; scene.add(m);
  addSolid(b[0], 0, b[1], 4.4, 1.1, 3.4);
});
const barrelMat = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.62, metalness: 0.55 });
[[-38, -6], [-36.6, -7.2], [22, -30], [54, 26], [-14, 50], [4, -70], [6, -68], [-6, -72]].forEach(p => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 10), barrelMat);
  m.position.set(p[0], 0.53, p[1]); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  addSolid(p[0], 0, p[1], 0.86, 1.05, 0.86);
});

/* ------------------------- 中继站 ------------------------- */
const relayDefs = [
  { id: 'A', name: '堆场中继站', pos: V3(-44, 0, -16), zone: '堆场' },
  { id: 'B', name: '仓库中继站', pos: V3(46, 0, -38), zone: '仓库' },
  { id: 'C', name: '码头中继站', pos: V3(-18, 0, 44), zone: '码头岸边' },
];
const glowTexCyan = texGlow('rgba(120,230,255,0.95)');
const glowTexRed = texGlow('rgba(255,120,90,0.95)');

function buildRelay(def) {
  const g = new THREE.Group();
  g.position.copy(def.pos);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.6, 0.35, 8), steelMat);
  base.position.y = 0.17; base.castShadow = true; base.receiveShadow = true; g.add(base);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.6, 0.5), darkSteel);
  mast.position.y = 2.6; mast.castShadow = true; g.add(mast);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.1, 1.9), steelMat);
  head.position.y = 5.1; head.castShadow = true; g.add(head);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.07, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: 0.9 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 3.6; g.add(ring);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.15, 0.35, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x8b939b, roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide }));
  dish.position.set(0, 5.9, 0); dish.rotation.x = 0.7; g.add(dish);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x62d8ff, transparent: true, opacity: 0.16,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.5, 16, 12, 1, true), beamMat);
  beam.position.y = 8.5; g.add(beam);
  const lamp = new THREE.PointLight(0x62d8ff, 160, 26, 2);
  lamp.position.y = 5.6; g.add(lamp);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexCyan, color: 0x8fe9ff, blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, opacity: 0.9
  }));
  spr.scale.set(3.2, 3.2, 1); spr.position.y = 5.4; g.add(spr);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.0),
    new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.4, metalness: 0.6, emissive: 0x2fd0ff, emissiveIntensity: 1.2 }));
  panel.position.set(0, 1.5, 0.42); g.add(panel);
  scene.add(g);
  addSolid(def.pos.x, 0, def.pos.z, 2.9, 1.4, 2.9);

  const r = {
    id: def.id, name: def.name, zone: def.zone,
    pos: def.pos, group: g, ring, beam, lamp, spr, panel,
    destroyed: false, hold: 0, sparkT: 0, smokeT: 0,
  };
  World.relays.push(r);
  return r;
}
relayDefs.forEach(buildRelay);

/* ------------------------- 补给点 ------------------------- */
const ammoMat = new THREE.MeshStandardMaterial({ color: 0x1f5fd0, roughness: 0.40, metalness: 0.45, emissive: 0x1a6bff, emissiveIntensity: 0.62 });
const medMat = new THREE.MeshStandardMaterial({ color: 0x1f9e4a, roughness: 0.40, metalness: 0.35, emissive: 0x2bff7a, emissiveIntensity: 0.66 });
const ammoTrimMat = new THREE.MeshStandardMaterial({ color: 0x9fb6cc, roughness: 0.48, metalness: 0.55 });
const ammoDarkMat = new THREE.MeshStandardMaterial({ color: 0x0d2f6b, roughness: 0.52, metalness: 0.40 });
const medCoreMat = new THREE.MeshStandardMaterial({ color: 0xeafff0, roughness: 0.38, metalness: 0.10, emissive: 0x9dffc0, emissiveIntensity: 0.55 });

function addPickup(x, z, type) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (type === 'ammo') {
    /* 长方形弹药箱 */
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.46, 0.60), ammoMat);
    body.position.y = 0.30; body.castShadow = true; g.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.10, 0.66), ammoTrimMat);
    lid.position.y = 0.57; g.add(lid);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.50, 0.64), ammoDarkMat);
    band.position.y = 0.32; g.add(band);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.06, 0.62), ammoTrimMat);
    stripe.position.y = 0.14; g.add(stripe);
  } else {
    /* 加号医疗箱 */
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.95, 0.30), medMat);
    v.position.y = 0.56; v.castShadow = true; g.add(v);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.30, 0.30), medMat);
    h.position.y = 0.56; h.castShadow = true; g.add(h);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), medCoreMat);
    core.position.y = 0.56; g.add(core);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.10, 0.55), new THREE.MeshStandardMaterial({ color: 0x123a22, roughness: 0.6, metalness: 0.3 }));
    base.position.y = 0.05; g.add(base);
  }
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: type === 'ammo' ? texGlow('rgba(90,170,255,0.95)') : texGlow('rgba(120,255,170,0.95)'),
    color: type === 'ammo' ? 0x6fb4ff : 0x8affb0,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
  }));
  spr.scale.set(2.4, 2.4, 1); spr.position.y = 0.9; g.add(spr);
  scene.add(g);
  World.pickups.push({ type, pos: V3(x, 0, z), group: g, active: true, respawn: 0, t: rand(0, 6) });
}
[[-40, -12, 'ammo'], [-50, -22, 'health'], [42, -30, 'ammo'], [52, -46, 'health'],
[-22, 40, 'ammo'], [-12, 50, 'health'], [6, -80, 'ammo'], [-6, -80, 'health'],
[26, 6, 'ammo'], [-26, 26, 'health'], [40, 44, 'ammo'], [-4, 62, 'ammo']].forEach(p => addPickup(p[0], p[1], p[2]));

/* ------------------------- 物资搜索点（按 E 搜刮） ------------------------- */
World.loot = [];
const LOOT_NAMES = ['堆场', '中心场', '码头前沿'];
const lootBodyMat = new THREE.MeshStandardMaterial({ color: 0x3d4238, roughness: 0.62, metalness: 0.42, emissive: 0x2a3024, emissiveIntensity: 0.5 });
const lootTrimMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.42, metalness: 0.72 });
const lootBeamMat = new THREE.MeshBasicMaterial({
  color: 0xffb454, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending,
  depthWrite: false, side: THREE.DoubleSide
});
const lootLampMat = new THREE.MeshBasicMaterial({ color: 0xffb454 });
const lootLampOff = new THREE.MeshBasicMaterial({ color: 0x3a3f42 });

function buildLoot(x, z, idx) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.15, 1.5), lootBodyMat);
  body.position.y = 0.58; body.castShadow = true; body.receiveShadow = true; g.add(body);
  /* 包边 */
  for (const sy of [0.06, 1.10]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.10, 1.58), lootTrimMat);
    t.position.y = sy; g.add(t);
  }
  for (const [ox, oz, w, d] of [[-1.0, 0, 0.09, 1.5], [1.0, 0, 0.09, 1.5], [0, -0.75, 2.0, 0.09], [0, 0.75, 2.0, 0.09]]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(w, 1.15, d), lootTrimMat);
    t.position.set(ox, 0.58, oz); g.add(t);
  }
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.10, 0.78), lootLampMat);
  lamp.position.y = 1.24; g.add(lamp);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 1.0, 10, 12, 1, true), lootBeamMat);
  beam.position.y = 6.2; g.add(beam);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texGlow('rgba(255,180,90,0.95)'), color: 0xffc879,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
  }));
  spr.scale.set(3.6, 3.6, 1); spr.position.y = 1.35; g.add(spr);
  const light = new THREE.PointLight(0xffb454, 18, 12, 2);
  light.position.set(x, 1.9, z); scene.add(light);
  scene.add(g);
  addSolid(x, 0, z, 2.0, 1.15, 1.5);
  World.loot.push({
    idx, name: LOOT_NAMES[idx], pos: V3(x, 0, z), group: g,
    lamp, spr, beam, light, looted: false, t: rand(0, 6)
  });}
LOOT_SPOTS.forEach((s, i) => buildLoot(s[0], s[1], i));

/* ------------------------- 撤离码头与艇 ------------------------- */
const dockMat = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x6a7178, roughness: 0.7, metalness: 0.6 });
const dock = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 24), dockMat);
dock.position.set(0, -0.25, 78); dock.receiveShadow = true; dock.castShadow = true; scene.add(dock);
addSolid(0, -0.5, 78, 9, 0.5, 24);
/* 栏杆 */
for (const sx of [-4.4, 4.4]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 24), darkSteel);
  rail.position.set(sx, 0.52, 78); rail.castShadow = true; scene.add(rail);
  addSolid(sx, 0, 78, 0.16, 1.05, 24);
}
/* 撤离艇 */
const boat = new THREE.Group();
const hull = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.6, 11), new THREE.MeshStandardMaterial({ color: 0x2f3a3c, roughness: 0.55, metalness: 0.45 }));
hull.position.y = 0.3; hull.castShadow = true; boat.add(hull);
const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 3.1, 5, 4, 1), new THREE.MeshStandardMaterial({ color: 0x37474a, roughness: 0.5, metalness: 0.45 }));
bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.position.set(0, 0.3, -7.6); bow.scale.set(1, 1, 0.55); boat.add(bow);
const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 3.6), new THREE.MeshStandardMaterial({ color: 0x3a4a4c, roughness: 0.6, metalness: 0.3, emissive: 0x203a30, emissiveIntensity: 0.6 }));
cabin.position.set(0, 1.9, 1.6); cabin.castShadow = true; boat.add(cabin);
const boatLight = new THREE.PointLight(0x6fffc0, 220, 26, 2);
boatLight.position.set(0, 3.4, 1.6); boat.add(boatLight);
const boatGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texGlow('rgba(120,255,190,0.9)'), color: 0x8fffc8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.75 }));
boatGlow.scale.set(6, 6, 1); boatGlow.position.set(0, 3.2, 1.6); boat.add(boatGlow);
boat.position.set(0, -0.35, 92);
scene.add(boat);
const dockLight = new THREE.PointLight(0xffb877, 320, 30, 2);
dockLight.position.set(0, 4.2, 76);
scene.add(dockLight);
const dockLamp = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.6), new THREE.MeshBasicMaterial({ color: 0xfff0d8 }));
dockLamp.position.set(0, 4.3, 76);
scene.add(dockLamp);

/* ------------------------- 雨 ------------------------- */
const RAIN_N = 1100;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_N * 6);
const rainDrop = [];
for (let i = 0; i < RAIN_N; i++) {
  rainDrop.push({
    x: rand(-36, 36), y: rand(0, 34), z: rand(-36, 36),
    v: rand(16, 26), l: rand(0.45, 1.1)
  });
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.LineBasicMaterial({
  color: 0x9dc8e8, transparent: true, opacity: 0.30,
  blending: THREE.AdditiveBlending, depthWrite: false, fog: true
});
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.frustumCulled = false;
scene.add(rain);

function updateRain(dt) {
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  const arr = rainPos;
  for (let i = 0; i < RAIN_N; i++) {
    const d = rainDrop[i];
    d.y -= d.v * dt;
    d.x += dt * 2.2;
    if (d.y < -2) { d.y = rand(24, 36); d.x = rand(-36, 36); d.z = rand(-36, 36); }
    if (d.x > 36) d.x -= 72;
    const o = i * 6;
    arr[o] = d.x; arr[o + 1] = d.y; arr[o + 2] = d.z;
    arr[o + 3] = d.x - 0.10; arr[o + 4] = d.y + d.l; arr[o + 5] = d.z;
  }
  rainGeo.attributes.position.needsUpdate = true;
  rain.position.set(cx, 0, cz);
  rain.position.y = cy - 12;
}

/* 水面网格不需要顶点动画，仅更新 uniform */
function updateWorld(dt, t) {
  waterMat.uniforms.uTime.value = t;
  sky.material.uniforms.uTime.value = t;
  sky.position.copy(camera.position);
  for (const r of World.relays) {
    if (r.destroyed) continue;
    r.ring.rotation.z += dt * 1.1;
    r.ring.position.y = 3.6 + Math.sin(t * 2.2 + r.id.charCodeAt(0)) * 0.12;
    r.spr.material.opacity = 0.62 + Math.sin(t * 3.4 + 1.3) * 0.18;
    r.beam.material.opacity = 0.10 + Math.sin(t * 2.0) * 0.05;
    r.lamp.intensity = 130 + Math.sin(t * 5.0) * 45;
  }
  for (const p of World.pickups) {
    if (!p.active) continue;
    p.t += dt;
    p.group.position.y = Math.sin(p.t * 2.2) * 0.10;
    p.group.rotation.y += dt * 0.9;
  }
  boat.position.y = -0.35 + Math.sin(t * 1.3) * 0.10;
  boat.rotation.z = Math.sin(t * 1.1) * 0.012;
}

/* 阴影相机跟随玩家 */
function updateShadow(px, pz) {
  moon.position.set(px - 60, 95, pz - 45);
  moon.target.position.set(px, 0, pz);
  moon.target.updateMatrixWorld();
}

/* 场景内其它标牌 */
function addSign(text, sub, x, y, z, ry, w = 10, h = 3.2, color = '#ffb454') {
  const t = texSign(text, sub, color);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.42, roughness: 0.6, metalness: 0.3
  }));
  m.position.set(x, y, z); m.rotation.y = ry;
  scene.add(m);
}
addSign('BERTH 04', 'SALTLINE PORT AUTHORITY', -46, 8.4, -21.6, 0, 16, 4.6, '#7fe6ff');
addSign('YARD A', 'KEEP CLEAR', -70, 7.2, -30, Math.PI / 2, 12, 3.6);
addSign('QUAY C', 'NO ENTRY', -18, 5.4, 62, 0, 10, 3.0, '#ff6a5a');

'use strict';
/* =====================================================================
   5. 玩家 / 6. 武器 / 7. 敌人 / 8. 弹道与特效
   ===================================================================== */

/* ------------------------------ 5. 玩家 ------------------------------ */
const Player = {
  pos: V3(0, 0, -84), vel: V3(),
  yaw: 0, pitch: 0, onGround: true,
  hp: 100, maxHp: 100, lastHurt: -99,
  crouch: false, sprint: false, ads: false, adsT: 0,
  eyeH: 1.62, radius: 0.38, height: 1.78,
  ammo: 30, reserve: 120, magSize: 30, reserveMax: 300,
  reloading: 0, fireCd: 0, meleeCd: 0, meleeT: 0,
  dead: false, deadT: 0,
  kills: 0, shots: 0, hits: 0, headshots: 0, deaths: 0,
  bobT: 0, speedNow: 0, landT: 0, hurtDir: 0,
  climb: null, climbCd: 0, climbPitch: 0,
  reloadTime: 1.85,
};

function playerReset(full) {
  const P = Player;
  P.pos.set(0, 0, -84);
  P.vel.set(0, 0, 0);
  P.yaw = 0; P.pitch = 0;
  P.hp = P.maxHp;
  P.dead = false;
  P.reloading = 0; P.fireCd = 0; P.meleeCd = 0;
  if (full) { P.ammo = 30; P.reserve = 120; }
}

function updatePlayer(dt) {
  const P = Player;
  if (P.dead) { P.vel.set(0, 0, 0); return; }
  const I = Input;
  P.yaw = I.yaw; P.pitch = I.pitch;
  P.crouch = I.crouch;
  P.ads = I.ads && !P.sprint;
  P.adsT = damp(P.adsT, P.ads ? 1 : 0, 12, dt);

  /* 移动输入 */
  let ix = 0, iz = 0;
  if (I.keys['KeyW'] || I.keys['ArrowUp']) iz += 1;
  if (I.keys['KeyS'] || I.keys['ArrowDown']) iz -= 1;
  if (I.keys['KeyA'] || I.keys['ArrowLeft']) ix -= 1;
  if (I.keys['KeyD'] || I.keys['ArrowRight']) ix += 1;
  ix += I.moveX; iz += I.moveZ;
  const mag = Math.hypot(ix, iz);
  if (mag > 1) { ix /= mag; iz /= mag; }

  const wantSprint = I.sprint && iz > 0.1 && !P.ads && !P.crouch;
  P.sprint = wantSprint;
  let speed = 4.8;
  if (P.sprint) speed = 7.8;
  if (P.crouch) speed = 2.35;
  if (P.ads) speed = 2.7;

  const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
  /* forward = (-sin, 0, -cos), right = (cos, 0, -sin) */
  const wx = (-sy) * iz + cy * ix;
  const wz = (-cy) * iz + (-sy) * ix;

  /* 攀爬中：沿弧线翻上箱顶，跳过重力与碰撞 */
  if (P.climb) {
    const c = P.climb;
    c.t += dt;
    const k = clamp(c.t / c.dur, 0, 1);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    P.pos.x = c.sx + (c.ex - c.sx) * e;
    P.pos.z = c.sz + (c.ez - c.sz) * e;
    P.pos.y = c.sy + (c.ey - c.sy) * Math.min(1, k * 1.55);
    P.climbPitch = Math.sin(k * Math.PI) * 0.16;
    P.vel.set(0, 0, 0);
    P.onGround = false;
    P.speedNow = 0;
    P.bobT = damp(P.bobT, 0, 8, dt);
    if (k >= 1) {
      P.pos.y = c.ey;
      P.climb = null;
      P.onGround = true;
      P.climbCd = 0.30;
      Snd.burst(0.10, 'lowpass', 420, 0.9, 0.16);
    }
  } else {
    P.climbPitch = damp(P.climbPitch || 0, 0, 10, dt);
    P.climbCd = Math.max(0, P.climbCd - dt);

    const accel = P.onGround ? 15 : 3.2;
    P.vel.x = damp(P.vel.x, wx * speed, accel, dt);
    P.vel.z = damp(P.vel.z, wz * speed, accel, dt);

    if (I.jump && P.onGround) {
      P.vel.y = 7.0; P.onGround = false; Snd.jump(); I.jump = false;
    }
    P.vel.y -= 22 * dt;

    P.pos.x += P.vel.x * dt;
    P.pos.z += P.vel.z * dt;
    P.pos.y += P.vel.y * dt;

    const r = resolveCircle(P.pos.x, P.pos.z, P.radius, P.pos.y + 0.05, P.pos.y + P.height);
    P.pos.x = r[0]; P.pos.z = r[1];
    P.pos.x = clamp(P.pos.x, World.bounds.minX, World.bounds.maxX);
    P.pos.z = clamp(P.pos.z, World.bounds.minZ, World.bounds.maxZ);

    /* 支撑面高度：地面或箱顶 */
    const groundY = supportHeight(P.pos.x, P.pos.z, P.radius, P.pos.y);
    if (P.pos.y <= groundY) {
      if (!P.onGround && P.vel.y < -9) { P.landT = 0.18; Snd.burst(0.08, 'lowpass', 300, 0.7, 0.12); }
      P.pos.y = groundY; P.vel.y = 0; P.onGround = true;
    } else P.onGround = false;

    P.speedNow = Math.hypot(P.vel.x, P.vel.z);
  }

  /* 脚步声 */
  if (P.onGround && P.speedNow > 1.2) {
    P.bobT += dt * (P.sprint ? 11 : 7.5);
    P.stepT = (P.stepT || 0) - dt;
    if (P.stepT <= 0) { Snd.footstep(P.sprint); P.stepT = P.sprint ? 0.30 : 0.44; }
  } else {
    P.bobT = damp(P.bobT, 0, 6, dt);
    P.stepT = 0.05;
  }

  /* 回血 */
  if (Game.time - P.lastHurt > 4 && P.hp < P.maxHp) {
    P.hp = Math.min(P.maxHp, P.hp + 15 * dt);
  }
  P.landT = Math.max(0, P.landT - dt);

  /* 换弹 */
  if (P.reloading > 0) {
    P.reloading -= dt;
    if (P.reloading <= 0) {
      const need = P.magSize - P.ammo;
      const take = Math.min(need, P.reserve);
      P.ammo += take; P.reserve -= take;
      Snd.reload();
      hudDirty = true;
    }
  }
  P.fireCd = Math.max(0, P.fireCd - dt);
  P.meleeCd = Math.max(0, P.meleeCd - dt);
  P.meleeT = Math.max(0, P.meleeT - dt);

  /* 相机 */
  const bobAmp = P.ads ? 0.006 : (P.sprint ? 0.045 : 0.022);
  const bob = Math.sin(P.bobT) * bobAmp * clamp(P.speedNow / 5, 0, 1);
  const bob2 = Math.abs(Math.cos(P.bobT)) * bobAmp * 0.7 * clamp(P.speedNow / 5, 0, 1);
  const eye = P.crouch ? 1.02 : P.eyeH;
  P.curEye = damp(P.curEye === undefined ? eye : P.curEye, eye, 12, dt);
  camera.position.set(P.pos.x, P.pos.y + P.curEye + bob2 - P.landT * 0.35, P.pos.z);
  P.recoilP = damp(P.recoilP || 0, 0, 10, dt);
  P.recoilY = damp(P.recoilY || 0, 0, 10, dt);
  camera.rotation.set(
    P.pitch + (P.recoilP || 0) + (P.climbPitch || 0),
    P.yaw + (P.recoilY || 0),
    -I_strafe() * 0.014 * (1 - P.adsT)
  );

  const targetFov = lerp(76, 50, P.adsT) + (P.sprint ? 3 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = damp(camera.fov, targetFov, 14, dt);
    camera.updateProjectionMatrix();
  }
  updateWeapon(dt);
}

/* 脚下支撑面：地面 0 或最近可站立箱体的顶面 */
function supportHeight(x, z, r, feetY) {
  let best = 0;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    if (b.y1 > feetY + 0.42 || b.y1 <= best) continue;
    const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r * 0.85) best = b.y1;
  }
  return best;
}

/* 攀爬：面向箱体按 B 翻上去 */
function tryClimb() {
  const P = Player;
  if (P.dead || P.climb || (P.climbCd || 0) > 0 || Game.state !== 'play') return;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let best = null, bestD = 1e9;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    if (b.y1 < P.pos.y + 0.50 || b.y1 > P.pos.y + 3.45) continue;
    const cx = clamp(P.pos.x, b.x0, b.x1), cz = clamp(P.pos.z, b.z0, b.z1);
    const dx = P.pos.x - cx, dz = P.pos.z - cz;
    const d = Math.hypot(dx, dz);
    if (d < 0.001 || d > 2.10) continue;
    const nx = -dx / d, nz = -dz / d;
    if (nx * fx + nz * fz < 0.30) continue;
    if (d < bestD) { bestD = d; best = { b, nx, nz }; }
  }
  if (!best) return;
  const b = best.b;
  const ex = clamp(P.pos.x + best.nx * 1.0, b.x0 + 0.55, b.x1 - 0.55);
  const ez = clamp(P.pos.z + best.nz * 1.0, b.z0 + 0.55, b.z1 - 0.55);
  P.climb = {
    t: 0, dur: 0.62,
    sx: P.pos.x, sy: P.pos.y, sz: P.pos.z,
    ex, ey: b.y1 + 0.02, ez
  };
  P.vel.set(0, 0, 0);
  Snd.burst(0.22, 'lowpass', 520, 1.0, 0.15);
}

function hurtPlayer(dmg, fromPos) {
  const P = Player;
  if (P.dead || Game.state !== 'play') return;
  P.hp -= dmg;
  P.lastHurt = Game.time;
  Snd.hurt();
  hudFlash(dmg);
  if (fromPos) {
    const dx = fromPos.x - P.pos.x, dz = fromPos.z - P.pos.z;
    const ang = Math.atan2(dx, -dz) - P.yaw;
    P.hurtDir = ang;
  }
  if (P.hp <= 0) { P.hp = 0; playerDie(); }
  hudDirty = true;
}

function playerDie() {
  const P = Player;
  P.dead = true; P.deadT = 0; P.deaths++;
  P.reloading = 0;
  Snd.lose();
  Snd.stopMusic(0.7);
  Snd.motorStopAll && Snd.motorStopAll();
  if (document.pointerLockElement) document.exitPointerLock();
  showScreen('dead');
  Game.state = 'dead';
}

/* ------------------------------ 6. 武器 ------------------------------ */
const vmScene = new THREE.Scene();
const vmCamera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.01, 12);
vmScene.environment = scene.environment;
vmScene.add(new THREE.HemisphereLight(0xa8c8e6, 0x1c2228, 0.80));
const vmKey = new THREE.DirectionalLight(0xe0efff, 1.45);
vmKey.position.set(-1.2, 2.2, 1.4);
vmScene.add(vmKey);
const vmRim = new THREE.DirectionalLight(0xffb066, 0.55);
vmRim.position.set(1.6, 0.4, -1.6);
vmScene.add(vmRim);

const gunMat = new THREE.MeshStandardMaterial({ color: 0x444b52, roughness: 0.44, metalness: 0.34, envMapIntensity: 0.34 });
const gunMat2 = new THREE.MeshStandardMaterial({ color: 0xa08763, roughness: 0.54, metalness: 0.18, envMapIntensity: 0.30 });
const gunAccent = new THREE.MeshStandardMaterial({ color: 0x232830, roughness: 0.38, metalness: 0.42, envMapIntensity: 0.32 });
const gunWood = new THREE.MeshStandardMaterial({ color: 0x2b2119, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.12 });
const gunGlow = new THREE.MeshBasicMaterial({ color: 0xff5a1e, transparent: true, opacity: 0.5, depthWrite: false });
const gunGlassMat = new THREE.MeshBasicMaterial({
  color: 0xcfeaff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false
});

const gun = new THREE.Group();
function gpart(w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  gun.add(m);
  return m;
}
function gcyl(r, len, x, y, z, mat, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  gun.add(m);
  return m;
}

/* ---------------- 机匣 ---------------- */
gpart(0.086, 0.104, 0.30, 0, 0.006, -0.13, gunMat);
gpart(0.076, 0.030, 0.30, 0, 0.066, -0.13, gunAccent);
/* 侧向导轨 */
gpart(0.010, 0.026, 0.22, 0.044, 0.014, -0.15, gunAccent);
gpart(0.010, 0.026, 0.22, -0.044, 0.014, -0.15, gunAccent);

/* ---------------- 护木（沙色） ---------------- */
gpart(0.080, 0.078, 0.40, 0, 0.002, -0.50, gunMat2);
gpart(0.072, 0.016, 0.40, 0, 0.046, -0.50, gunAccent);
/* M-LOK 开槽 */
for (let i = 0; i < 5; i++) {
  const z = -0.355 - i * 0.068;
  gpart(0.052, 0.015, 0.030, 0, -0.014, z, gunAccent);
  gpart(0.012, 0.015, 0.030, 0.041, -0.014, z, gunAccent);
  gpart(0.012, 0.015, 0.030, -0.041, -0.014, z, gunAccent);
}
/* 顶部战术导轨齿 */
for (let i = 0; i < 12; i++) {
  gpart(0.070, 0.011, 0.013, 0, 0.0595, -0.325 - i * 0.030, gunAccent);
}
for (let i = 0; i < 9; i++) {
  gpart(0.066, 0.011, 0.013, 0, 0.0815, -0.275 + i * 0.030, gunAccent);
}

/* ---------------- 枪管与消音器 ---------------- */
gcyl(0.017, 0.14, 0, 0.012, -0.755, gunAccent, 10);
const suppressor = gcyl(0.031, 0.22, 0, 0.012, -0.885, gunAccent, 14);
gcyl(0.033, 0.014, 0, 0.012, -0.778, gunMat, 14);
gcyl(0.033, 0.014, 0, 0.012, -0.992, gunMat, 14);
gcyl(0.026, 0.020, 0, 0.012, -1.005, gunMat, 14);
const muzzleTip = new THREE.Object3D();
muzzleTip.position.set(0, 0.012, -1.02);
gun.add(muzzleTip);

/* ---------------- 枪托 ---------------- */
gpart(0.060, 0.090, 0.24, 0, -0.006, 0.13, gunMat);
gpart(0.048, 0.018, 0.15, 0, 0.044, 0.13, gunAccent);
const buttpad = gpart(0.068, 0.124, 0.038, 0, -0.014, 0.262, gunWood);
gpart(0.052, 0.030, 0.030, 0, -0.048, 0.246, gunAccent);

/* ---------------- 弹匣 / 握把 ---------------- */
const magMesh = gpart(0.052, 0.168, 0.088, 0, -0.120, -0.095, gunAccent);
magMesh.rotation.x = -0.14;
gpart(0.058, 0.014, 0.094, 0, -0.204, -0.107, gunMat);
const gripMesh = gpart(0.046, 0.130, 0.060, 0, -0.098, 0.018, gunMat2);
gripMesh.rotation.x = -0.30;
gpart(0.030, 0.010, 0.080, 0, -0.056, -0.048, gunAccent);

/* ---------------- 全息瞄具（EOTech 样式） ---------------- */
gpart(0.098, 0.030, 0.155, 0, 0.084, -0.115, gunAccent);
gpart(0.118, 0.017, 0.108, 0, 0.1075, -0.115, gunAccent);
gpart(0.118, 0.017, 0.108, 0, 0.2125, -0.115, gunAccent);
gpart(0.017, 0.122, 0.108, -0.0505, 0.160, -0.115, gunAccent);
gpart(0.017, 0.122, 0.108, 0.0505, 0.160, -0.115, gunAccent);
gpart(0.030, 0.022, 0.040, 0.062, 0.160, -0.115, gunAccent);
gpart(0.030, 0.022, 0.040, -0.062, 0.160, -0.115, gunAccent);
const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.084, 0.088), gunGlassMat);
glass.position.set(0, 0.160, -0.072);
gun.add(glass);
/* 分划：橙色圆环 + 中心点 */
const reticle = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0021, 6, 28), gunGlow);
reticle.position.set(0, 0.160, -0.098);
gun.add(reticle);
const sightPost = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), gunGlow);
sightPost.position.set(0, 0.160, -0.098);
gun.add(sightPost);
const reticleGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: texGlow('rgba(255,110,40,1)'), color: 0xff6a28,
  blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.28
}));
reticleGlow.scale.set(0.055, 0.055, 1);
reticleGlow.position.set(0, 0.160, -0.096);
gun.add(reticleGlow);

/* ---------------- 弹量计数器 ---------------- */
const ammoLED = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.015), new THREE.MeshBasicMaterial({ color: 0x7fffd8 }));
ammoLED.position.set(0.0435, 0.030, -0.115);
ammoLED.rotation.y = Math.PI / 2;
gun.add(ammoLED);

/* ---------------- 表面水珠（实例化） ---------------- */
const DROP_N = 150;
const drops = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.0034, 5, 4),
  new THREE.MeshStandardMaterial({ color: 0xd2e8f4, roughness: 0.05, metalness: 0.0, envMapIntensity: 2.4 }),
  DROP_N
);
{
  const dm = new THREE.Matrix4();
  for (let i = 0; i < DROP_N; i++) {
    const r = Math.random();
    let x, y, z;
    if (r < 0.40) { x = rand(-0.036, 0.036); z = rand(-0.695, -0.305); y = 0.0415; }
    else if (r < 0.66) { x = rand(-0.032, 0.032); z = rand(-0.285, 0.005); y = 0.0815; }
    else if (r < 0.82) { x = rand(-0.034, 0.034); z = rand(-0.695, -0.315); y = 0.0655; }
    else if (r < 0.93) { x = rand(-0.028, 0.028); z = rand(0.005, 0.245); y = 0.0395; }
    else { x = rand(-0.036, 0.036); z = rand(-0.285, 0.005); y = 0.0525; }
    dm.makeScale(1, 0.5, 1);
    dm.setPosition(x, y, z);
    drops.setMatrixAt(i, dm);
  }
  drops.instanceMatrix.needsUpdate = true;
  gun.add(drops);
}

const flashTex = texGlow('rgba(255,225,170,1)');
const muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({
  map: flashTex, color: 0xffd9a0, blending: THREE.AdditiveBlending,
  transparent: true, depthWrite: false, depthTest: false, opacity: 0
}));
muzzleFlash.scale.set(0.46, 0.46, 1);
muzzleFlash.position.set(0, 0.012, -1.04);
gun.add(muzzleFlash);
const muzzleLight = new THREE.PointLight(0xffc070, 0, 6, 2);
muzzleLight.position.set(0, 0.03, -1.0);
gun.add(muzzleLight);
vmScene.add(gun);

const GUN_HIP = V3(0.235, -0.255, -0.50);
const GUN_ADS = V3(0.0, -0.184, -0.52);
let gunKick = 0, gunKickRot = 0, gunSwayX = 0, gunSwayY = 0, swayT = 0, flashT = 0;

function updateWeapon(dt) {
  const P = Player;
  const t = Game.time;
  swayT += dt;
  const speedF = clamp(P.speedNow / 5, 0, 1);
  const bobX = Math.sin(P.bobT * 0.5) * 0.012 * speedF;
  const bobY = Math.abs(Math.cos(P.bobT * 0.5)) * 0.010 * speedF;

  const adsK = P.adsT;
  const px = lerp(GUN_HIP.x, GUN_ADS.x, adsK) + bobX * (1 - adsK) + gunSwayX;
  const py = lerp(GUN_HIP.y, GUN_ADS.y, adsK) + bobY * (1 - adsK) + gunSwayY;
  const pz = lerp(GUN_HIP.z, GUN_ADS.z, adsK) + gunKick * 0.045;

  let rx = gunKickRot * 0.22;
  let rz = -I_strafe() * 0.03 * (1 - adsK);
  if (P.reloading > 0) {
    const k = Math.sin(clamp(1 - P.reloading / P.reloadTime, 0, 1) * Math.PI);
    rx += k * 0.42; rz += k * 0.30;
  }
  if (P.meleeT > 0) {
    const k = P.meleeT / 0.26;
    rx -= Math.sin(k * Math.PI) * 0.34;
    gun.position.x += Math.sin(k * Math.PI) * 0.12;
  }

  gun.position.set(px, py, pz);
  gun.scale.setScalar(lerp(1.0, 1.15, adsK));
  gun.rotation.set(rx, 0.035 * (1 - adsK) + rz * 0.35, rz);

  gunKick = damp(gunKick, 0, 16, dt);
  gunKickRot = damp(gunKickRot, 0, 14, dt);

  flashT -= dt;
  muzzleFlash.material.opacity = flashT > 0 ? clamp(flashT / 0.05, 0, 1) : 0;
  muzzleFlash.material.rotation += dt * 30;
  muzzleLight.intensity = flashT > 0 ? 22 : 0;

  vmCamera.fov = camera.fov;
  vmCamera.aspect = camera.aspect;
  vmCamera.updateProjectionMatrix();
}
function I_strafe() {
  const I = Input;
  let ix = 0;
  if (I.keys['KeyA'] || I.keys['ArrowLeft']) ix -= 1;
  if (I.keys['KeyD'] || I.keys['ArrowRight']) ix += 1;
  ix += I.moveX;
  return clamp(ix, -1, 1);
}

/* 射击 */
const _dir = new THREE.Vector3(), _rt = new THREE.Vector3(), _up = new THREE.Vector3();
const _o = new THREE.Vector3(), _mzl = new THREE.Vector3(), _vmMzl = new THREE.Vector3();

/* 把 VM 场景中的枪口位置投影到主相机视角：先经 vmCamera 得到 NDC，再按主相机 FOV/方位反推到前方 d 米处 */
function muzzleToMain(fwd, right, up) {
  muzzleTip.getWorldPosition(_vmMzl);
  _vmMzl.project(vmCamera);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const d = 0.48;
  _mzl.copy(camera.position)
    .addScaledVector(fwd, d)
    .addScaledVector(right, _vmMzl.x * tanHalf * camera.aspect * d)
    .addScaledVector(up, _vmMzl.y * tanHalf * d);
  return _mzl;
}

function currentSpread() {
  const P = Player;
  let s = P.ads ? 0.0032 : 0.0165;
  s *= 1 + clamp(P.speedNow / 8, 0, 1) * 0.9;
  if (P.crouch) s *= 0.72;
  if (!P.onGround) s *= 1.7;
  return s;
}

function shoot() {
  const P = Player;
  if (P.dead || P.reloading > 0 || P.fireCd > 0) return;
  if (P.ammo <= 0) {
    Snd.dry(); P.fireCd = 0.22;
    if (P.reserve > 0) startReload();
    return;
  }
  P.ammo--; P.fireCd = 0.086; P.shots++;
  Snd.gunshot();
  gunKick = 1; gunKickRot = 1;
  flashT = 0.05;
  P.recoilP = (P.recoilP || 0) + (P.ads ? 0.0075 : 0.0125);
  P.recoilY = (P.recoilY || 0) + rand(-0.005, 0.005);

  camera.getWorldDirection(_dir);
  _rt.set(-_dir.z, 0, _dir.x);
  if (_rt.lengthSq() < 1e-5) _rt.set(1, 0, 0);
  _rt.normalize();
  _up.crossVectors(_rt, _dir).normalize();
  const sp = currentSpread();
  _dir.addScaledVector(_rt, rand(-sp, sp)).addScaledVector(_up, rand(-sp, sp)).normalize();

  _o.copy(camera.position);
  const res = traceShot(_o, _dir);
  const hitPoint = _o.clone().addScaledVector(_dir, res.t);

  /* 枪口起点：把 VM 场景里的枪口投影到主相机视角（枪在独立 VM 场景，不能直接取其世界坐标） */
  spawnTracer(muzzleToMain(_dir, _rt, _up), hitPoint.clone());

  if (res.enemy) {
    const dmg = res.head ? 28 * 2.2 : 28;
    damageEnemy(res.enemy, dmg, res.head, hitPoint);
    P.hits++;
    if (res.head) P.headshots++;
    Snd[res.head ? 'headshot' : 'hit']();
    hudHitmarker(res.head);
  } else if (res.t < 190) {
    spawnImpact(hitPoint, _dir);
  }
  hudDirty = true;
}

function traceShot(o, d) {
  let worldT = rayWorldDist(o, d, 190);
  let bestT = worldT, bestE = null, bestHead = false;
  for (const e of enemies) {
    if (e.dead) continue;
    const k = e.def.scale;
    const hr = (e.type === 'drone' ? 0.34 : 0.27) * k;
    const br = (e.type === 'drone' ? 0.58 : 0.52) * k;
    let t = raySphere(o, d, headWorld(e, _tmpA), hr);
    if (t > 0 && t < bestT) { bestT = t; bestE = e; bestHead = true; }
    t = raySphere(o, d, bodyWorld(e, _tmpB), br);
    if (t > 0 && t < bestT) { bestT = t; bestE = e; bestHead = false; }
  }
  return { t: bestT, enemy: bestE, head: bestHead };
}
const _tmpA = new THREE.Vector3(), _tmpB = new THREE.Vector3();

function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0.02 ? t : -1;
}

function startReload() {
  const P = Player;
  if (P.reloading > 0 || P.ammo >= P.magSize || P.reserve <= 0) return;
  P.reloading = P.reloadTime;
  Snd.reload();
  hudDirty = true;
}

function meleeAttack() {
  const P = Player;
  if (P.dead || P.meleeCd > 0) return;
  P.meleeCd = 0.72; P.meleeT = 0.26;
  Snd.melee();
  camera.getWorldDirection(_dir);
  _o.copy(camera.position);
  let bestT = 2.6, bestE = null;
  for (const e of enemies) {
    if (e.dead) continue;
    const t = raySphere(_o, _dir, bodyWorld(e, _tmpB), 0.85);
    if (t > 0 && t < bestT) { bestT = t; bestE = e; }
  }
  if (bestE) {
    damageEnemy(bestE, 55, false, bodyWorld(bestE, _tmpB), true);
    Snd.hit(); hudHitmarker(false);
  }
}

/* ------------------------------ 7. 敌人 ------------------------------ */
const enemies = [];
const ENEMY_DEF = {
  drone: { hp: 200, speed: 9.5, dmg: 9, burst: 3, telegraph: 0.55, cool: 1.55, range: 34, name: 'Gull', scale: 1.5 },
  hound: { hp: 300, speed: 6.4, dmg: 8, burst: 4, telegraph: 0.50, cool: 1.35, range: 30, name: 'Hound', scale: 1.3 },
};
const droneBodyMat = new THREE.MeshStandardMaterial({ color: 0x6a7883, roughness: 0.40, metalness: 0.72, envMapIntensity: 1.3, emissive: 0x0a1a24, emissiveIntensity: 0.7 });
const droneDarkMat = new THREE.MeshStandardMaterial({ color: 0x39434c, roughness: 0.46, metalness: 0.68, emissive: 0x061018, emissiveIntensity: 0.6 });
const houndMat = new THREE.MeshStandardMaterial({ color: 0x6d7a84, roughness: 0.44, metalness: 0.7, envMapIntensity: 1.3, emissive: 0x0c161c, emissiveIntensity: 0.7 });
const houndDarkMat = new THREE.MeshStandardMaterial({ color: 0x3c464f, roughness: 0.5, metalness: 0.66, emissive: 0x081218, emissiveIntensity: 0.6 });
const eyeCyanMat = new THREE.MeshBasicMaterial({ color: 0x8ff0ff });
const eyeRedMat = new THREE.MeshBasicMaterial({ color: 0xff5646 });
const rotorMat = new THREE.MeshBasicMaterial({ color: 0x9fe4ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });

function makeDrone() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.33, 1), droneBodyMat);
  core.castShadow = true; g.add(core);
  const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.22, 8), droneDarkMat);
  belly.position.y = -0.22; g.add(belly);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 6, 18), droneDarkMat);
  ring.rotation.x = Math.PI / 2; g.add(ring);
  const rotors = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.045, 0.06), droneDarkMat);
    arm.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
    arm.rotation.y = -a; g.add(arm);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 8), droneBodyMat);
    hub.position.set(Math.cos(a) * 0.66, 0.02, Math.sin(a) * 0.66); g.add(hub);
    const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.26, 12), rotorMat);
    rotor.rotation.x = -Math.PI / 2;
    rotor.position.set(Math.cos(a) * 0.66, 0.06, Math.sin(a) * 0.66);
    g.add(rotor); rotors.push(rotor);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), eyeCyanMat);
  eye.position.set(0, 0.02, -0.30); g.add(eye);
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexCyan, color: 0x8fe9ff, blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, opacity: 0.45
  }));
  eyeGlow.scale.set(0.55, 0.55, 1); eyeGlow.position.set(0, 0.02, -0.34); g.add(eyeGlow);
  g.userData.rotors = rotors;
  g.userData.eye = eye;
  g.userData.eyeGlow = eyeGlow;
  g.scale.setScalar(1.5);
  return g;
}

const houndLegGeo = new THREE.BoxGeometry(0.11, 0.62, 0.13);
houndLegGeo.translate(0, -0.31, 0);
const houndShinGeo = new THREE.BoxGeometry(0.085, 0.5, 0.1);
houndShinGeo.translate(0, -0.25, 0);

function makeHound() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 1.16), houndMat);
  body.position.y = 0.70; body.castShadow = true; g.add(body);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.9), houndDarkMat);
  spine.position.y = 0.96; g.add(spine);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.33, 0.46), houndMat);
  head.position.set(0, 0.88, -0.76); head.castShadow = true; g.add(head);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3), houndDarkMat);
  jaw.position.set(0, 0.73, -0.84); g.add(jaw);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.05), eyeRedMat);
  eye.position.set(0, 0.90, -0.995); g.add(eye);
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexRed, color: 0xff7a60, blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, opacity: 0.6
  }));
  eyeGlow.scale.set(0.42, 0.42, 1); eyeGlow.position.set(0, 0.90, -1.02); g.add(eyeGlow);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 4), houndDarkMat);
  tail.position.set(0, 1.0, 0.62); tail.rotation.x = -0.5; g.add(tail);
  const legs = [];
  const pos = [[-0.24, -0.42], [0.24, -0.42], [-0.24, 0.42], [0.24, 0.42]];
  for (const p of pos) {
    const hip = new THREE.Group();
    hip.position.set(p[0], 0.72, p[1]);
    const upper = new THREE.Mesh(houndLegGeo, houndDarkMat);
    upper.castShadow = true; hip.add(upper);
    const knee = new THREE.Group();
    knee.position.y = -0.62;
    const lower = new THREE.Mesh(houndShinGeo, houndMat);
    lower.castShadow = true; knee.add(lower);
    hip.add(knee);
    hip.userData.knee = knee;
    g.add(hip); legs.push(hip);
  }
  g.userData.legs = legs;
  g.userData.eye = eye;
  g.userData.eyeGlow = eyeGlow;
  g.userData.head = head;
  g.scale.setScalar(1.3);
  return g;
}

function headWorld(e, out) {
  const k = e.def.scale;
  if (e.type === 'drone') return out.set(e.pos.x, e.pos.y + 0.03 * k, e.pos.z);
  const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
  return out.set(e.pos.x - 0.76 * k * s, e.pos.y + 0.88 * k, e.pos.z - 0.76 * k * c);
}
function bodyWorld(e, out) {
  const k = e.def.scale;
  if (e.type === 'drone') return out.set(e.pos.x, e.pos.y, e.pos.z);
  return out.set(e.pos.x, e.pos.y + 0.70 * k, e.pos.z);
}

function spawnEnemy(type, x, z, opts = {}) {
  const def = ENEMY_DEF[type];
  const e = {
    type, def, hp: def.hp, maxHp: def.hp,
    pos: V3(x, type === 'drone' ? rand(5, 8) : 0, z),
    vel: V3(), yaw: rand(0, TAU),
    radius: (type === 'drone' ? 0.6 : 0.52) * def.scale,
    alert: false, lastSeen: 99, alertDelay: rand(0.2, 0.8),
    telegraph: 0, pendingBurst: 0, burstLeft: 0, burstGap: 0, cool: rand(0.4, 1.6),
    orbit: rand(0, TAU), orbitDir: Math.random() < 0.5 ? -1 : 1,
    phase: rand(0, TAU), dead: false, deathT: 0, lungeCd: 0, lungeT: 0,
    stuckT: 0, grace: opts.grace === undefined ? 0.9 : opts.grace,
    spawnX: x, spawnZ: z, wanderT: 0, wanderA: rand(0, TAU),
    hitFlash: 0, group: type === 'drone' ? makeDrone() : makeHound(),
    telegraphT: 0, moving: 0,
  };
  e.group.position.copy(e.pos);
  e.group.rotation.y = e.yaw;
  scene.add(e.group);
  Snd.motor(e);
  enemies.push(e);
  return e;
}

function damageEnemy(e, dmg, isHead, at, melee) {
  if (e.dead) return;
  e.hp -= dmg;
  e.hitFlash = 0.12;
  e.alert = true;
  e.lastSeen = 0;
  spawnBlood(at, isHead);
  if (e.hp <= 0) killEnemy(e, isHead);
  else if (melee) {
    const dx = e.pos.x - Player.pos.x, dz = e.pos.z - Player.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    e.vel.x += dx / d * 5; e.vel.z += dz / d * 5;
  }
}

function killEnemy(e, isHead) {
  e.dead = true; e.deathT = 0;
  e.group.visible = false;
  Player.kills++;
  Snd.motorStop(e);
  const p = e.pos.clone();
  if (e.type === 'drone') {
    /* 无人机自爆：范围与伤害随体型提升 */
    explosion(p, 5.2, 0, true, 2.4);
    Snd.explosion(p, true);
    const d = Math.hypot(p.x - Player.pos.x, p.y - (Player.pos.y + 1.2), p.z - Player.pos.z);
    if (d < 5.0) hurtPlayer(45, p);
  } else {
    explosion(p, 3.4, 0, true, 1.5);
    Snd.explosion(p, true);
  }
  hudDirty = true;
}

function updateEnemies(dt) {
  const P = Player;
  const px = P.pos.x, py = P.pos.y, pz = P.pos.z;
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) {
      e.deathT += dt;
      /* 无人机坠毁后持续冒烟 */
      if (e.type === 'drone' && e.deathT < 1.8) {
        e.smokeT = (e.smokeT || 0) - dt;
        while (e.smokeT <= 0) {
          e.smokeT += 0.07;
          spawnParticle(
            e.pos.x + rand(-0.22, 0.22), e.pos.y + rand(-0.1, 0.25), e.pos.z + rand(-0.22, 0.22),
            rand(-0.4, 0.4), rand(1.2, 2.4), rand(-0.4, 0.4),
            rand(0.9, 1.6), rand(0.32, 0.45), rand(0.32, 0.45), rand(0.34, 0.42), -1.2);
        }
      }
      if (e.deathT > 2.4) { scene.remove(e.group); enemies.splice(i, 1); }
      continue;
    }
    const grp = e.group;
    const dx = px - e.pos.x, dz = pz - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const aggr = 1 + Game.aggression * 0.075;

    /* 感知 */
    const eyeY = e.type === 'drone' ? e.pos.y : e.pos.y + 0.9;
    let seen = false;
    if (dist < 62) {
      const tY = P.pos.y + (P.crouch ? 0.9 : 1.5);
      if (!losBlocked(e.pos.x, eyeY, e.pos.z, px, tY, pz)) seen = true;
    }
    if (seen) { e.lastSeen = 0; e.alert = true; }
    else e.lastSeen += dt;
    if (e.alert && e.lastSeen > 9) e.alert = false;

    /* 目标朝向 */
    if (e.alert && dist > 0.1) {
      const wantYaw = Math.atan2(-dx, -dz);
      let d = wantYaw - e.yaw;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      e.yaw += clamp(d, -3.4 * dt, 3.4 * dt);
    }

    /* 移动 */
    let mvx = 0, mvz = 0, mvy = 0;
    if (e.type === 'drone') {
      if (!e.alert) {
        e.wanderT -= dt;
        if (e.wanderT <= 0) { e.wanderT = rand(2, 5); e.wanderA = rand(0, TAU); }
        const tx = e.spawnX + Math.cos(e.wanderA) * 7;
        const tz = e.spawnZ + Math.sin(e.wanderA) * 7;
        mvx = (tx - e.pos.x) * 0.5; mvz = (tz - e.pos.z) * 0.5;
        mvy = (6.5 + Math.sin(Game.time * 0.7 + e.phase) * 0.9) - e.pos.y;
      } else {
        e.orbit += dt * e.orbitDir * 0.42;
        const want = clamp(dist, 13, 24);
        const tx = px + Math.cos(e.orbit) * want;
        const tz = pz + Math.sin(e.orbit) * want;
        const ty = clamp(4.6 + Math.sin(Game.time * 0.9 + e.phase) * 2.0, 3.2, 9.5);
        mvx = (tx - e.pos.x) * 0.55;
        mvz = (tz - e.pos.z) * 0.55;
        mvy = (ty - e.pos.y) * 0.9;
      }
      const sp = e.def.speed * aggr * (e.alert ? 1 : 0.55);
      const l = Math.hypot(mvx, mvz);
      if (l > 0.001) { mvx = mvx / l * Math.min(sp, l * 1.6); mvz = mvz / l * Math.min(sp, l * 1.6); }
      e.vel.x = damp(e.vel.x, mvx, 2.2, dt);
      e.vel.z = damp(e.vel.z, mvz, 2.2, dt);
      e.vel.y = damp(e.vel.y, clamp(mvy * 1.4, -3.4, 3.4), 2.4, dt);
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
      e.pos.y += e.vel.y * dt;
      e.pos.y = clamp(e.pos.y, 1.6, 16);
      /* 无人机不穿墙 */
      const rr = resolveCircle(e.pos.x, e.pos.z, 0.7, e.pos.y - 0.4, e.pos.y + 0.4);
      if (Math.abs(rr[0] - e.pos.x) > 0.02 || Math.abs(rr[1] - e.pos.z) > 0.02) {
        e.pos.x = rr[0]; e.pos.z = rr[1];
        e.vel.x *= 0.2; e.vel.z *= 0.2;
        e.orbitDir *= -1;
      }
      grp.rotation.set(Math.sin(Game.time * 1.7 + e.phase) * 0.10, e.yaw, -e.vel.x * 0.03);
      if (grp.userData.rotors) for (const r of grp.userData.rotors) r.rotation.z += dt * 45;
    } else {
      /* Hound 地面 */
      let wantDist = e.alert ? 11 : 0;
      let dirx = 0, dirz = 0;
      if (e.alert) {
        if (dist > 17) { dirx = dx / dist; dirz = dz / dist; }
        else if (dist < 7) { dirx = -dx / dist; dirz = -dz / dist; }
        else {
          /* 侧向游走 */
          dirx = -dz / dist * e.orbitDir * 0.75 + dx / dist * 0.15;
          dirz = dx / dist * e.orbitDir * 0.75 + dz / dist * 0.15;
        }
        if (Math.random() < dt * 0.35) e.orbitDir *= -1;
      } else {
        e.wanderT -= dt;
        if (e.wanderT <= 0) { e.wanderT = rand(2.5, 6); e.wanderA = rand(0, TAU); }
        const tx = e.spawnX + Math.cos(e.wanderA) * 8 - e.pos.x;
        const tz = e.spawnZ + Math.sin(e.wanderA) * 8 - e.pos.z;
        const l = Math.hypot(tx, tz);
        if (l > 0.5) { dirx = tx / l; dirz = tz / l; }
      }
      const st = steerAvoid(e, dirx, dirz);
      const sp = e.def.speed * aggr * (e.alert ? 1 : 0.5);
      e.vel.x = damp(e.vel.x, st[0] * sp, 5.5, dt);
      e.vel.z = damp(e.vel.z, st[1] * sp, 5.5, dt);
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
      e.pos.y = 0;
      const rr = resolveCircle(e.pos.x, e.pos.z, e.radius, 0.1, 1.2);
      e.pos.x = rr[0]; e.pos.z = rr[1];
      e.moving = Math.hypot(e.vel.x, e.vel.z);
      grp.rotation.y = e.yaw;
      grp.position.y = Math.sin(Game.time * 9 + e.phase) * 0.02 * clamp(e.moving / 4, 0, 1);

      /* 扑咬 */
      e.lungeCd -= dt;
      if (e.lungeT > 0) {
        e.lungeT -= dt;
        e.pos.x += -Math.sin(e.yaw) * 11 * dt;
        e.pos.z += -Math.cos(e.yaw) * 11 * dt;
      } else if (e.alert && dist < 3.4 && e.lungeCd <= 0) {
        e.lungeT = 0.22; e.lungeCd = 2.6;
        hurtPlayer(15, e.pos);
        Snd.burst(0.2, 'bandpass', 700, 1.2, 0.3);
      }

      /* 腿部动画 */
      const legs = grp.userData.legs;
      if (legs) {
        const ph = Game.time * (e.moving > 0.5 ? 11 : 1.5);
        const amp = clamp(e.moving / 6, 0.08, 1) * 0.75;
        for (let k = 0; k < legs.length; k++) {
          const off = (k % 2) * Math.PI + (k > 1 ? Math.PI : 0);
          legs[k].rotation.x = Math.sin(ph + off) * amp;
          const knee = legs[k].userData.knee;
          if (knee) knee.rotation.x = Math.max(0, Math.sin(ph + off - 0.9)) * amp * 1.5;
        }
      }
    }

    /* 受击闪烁 */
    if (e.hitFlash > 0) {
      e.hitFlash -= dt;
      const s = 1 + e.hitFlash * 8;
      if (grp.userData.eyeGlow) grp.userData.eyeGlow.scale.set(0.42 * s, 0.42 * s, 1);
    } else if (grp.userData.eyeGlow) {
      grp.userData.eyeGlow.scale.set(0.42, 0.42, 1);
    }

    /* 开火 */
    if (e.grace > 0) { e.grace -= dt; }
    else if (e.alert) {
      const inRange = dist < e.def.range;
      const los = !losBlocked(e.pos.x, e.type === 'drone' ? e.pos.y : e.pos.y + 0.9, e.pos.z, px, P.pos.y + 1.4, pz);
      if (e.telegraph > 0) {
        e.telegraph -= dt;
        e.telegraphT += dt;
        if (grp.userData.eye) grp.userData.eye.material = (Math.floor(e.telegraphT * 18) % 2) ? eyeRedMat : eyeCyanMat;
        if (grp.userData.eyeGlow) grp.userData.eyeGlow.material.color.setHex(0xff6a50);
        if (e.telegraph <= 0) {
          e.burstLeft = e.def.burst;
          e.burstGap = 0;
          if (grp.userData.eye) grp.userData.eye.material = eyeCyanMat;
          if (grp.userData.eyeGlow) grp.userData.eyeGlow.material.color.setHex(e.type === 'drone' ? 0x8fe9ff : 0xff7a60);
        }
      } else if (e.burstLeft > 0) {
        e.burstGap -= dt;
        if (e.burstGap <= 0) {
          fireEnemyShot(e);
          e.burstLeft--;
          e.burstGap = e.type === 'drone' ? 0.10 : 0.115;
          if (e.burstLeft <= 0) e.cool = e.def.cool * (1 - Game.aggression * 0.09);
        }
      } else if (inRange && los) {
        e.cool -= dt;
        if (e.cool <= 0) { e.telegraph = e.def.telegraph; e.telegraphT = 0; }
      }
    }

    grp.position.set(e.pos.x, e.pos.y, e.pos.z);
    Snd.motorUpdate(e);
  }
}

/* 地面敌人避障 */
function steerAvoid(e, dx, dz) {
  const l = Math.hypot(dx, dz) || 1;
  const nx = dx / l, nz = dz / l;
  const free = (ax, az) => {
    const tx = e.pos.x + ax * 1.7, tz = e.pos.z + az * 1.7;
    const r = resolveCircle(tx, tz, e.radius + 0.1, 0.1, 1.2);
    return Math.abs(r[0] - tx) < 0.03 && Math.abs(r[1] - tz) < 0.03;
  };
  if (free(nx, nz)) return [nx, nz];
  for (const a of [0.55, -0.55, 1.05, -1.05, 1.6, -1.6, 2.2, -2.2]) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = nx * ca - nz * sa, rz = nx * sa + nz * ca;
    if (free(rx, rz)) return [rx, rz];
  }
  return [-nx, -nz];
}

/* ------------------------------ 8. 弹道与特效 ------------------------------ */
const projectiles = [];
const projGeo = new THREE.SphereGeometry(0.085, 8, 6);
const projMatA = new THREE.MeshBasicMaterial({ color: 0x9ff0ff });
const projMatB = new THREE.MeshBasicMaterial({ color: 0xffb08a });
const projPool = [];
function getProj(type) {
  let p = projPool.pop();
  if (!p) {
    const m = new THREE.Mesh(projGeo, type === 'drone' ? projMatA : projMatB);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: type === 'drone' ? glowTexCyan : glowTexRed,
      color: type === 'drone' ? 0x8fe9ff : 0xff9a70,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
    }));
    s.scale.set(0.9, 0.9, 1); m.add(s);
    p = { mesh: m, vel: V3(), life: 0, dmg: 0, type, active: false };
  }
  p.mesh.material = type === 'drone' ? projMatA : projMatB;
  p.mesh.visible = true;
  scene.add(p.mesh);
  return p;
}

function fireEnemyShot(e) {
  const from = headWorld(e, new THREE.Vector3());
  const target = new THREE.Vector3(Player.pos.x, Player.pos.y + (Player.crouch ? 0.9 : 1.35), Player.pos.z);
  const d = target.sub(from);
  const dist = d.length();
  d.normalize();
  const spread = e.type === 'drone' ? 0.035 : 0.028;
  d.x += rand(-spread, spread); d.y += rand(-spread, spread) * 0.6; d.z += rand(-spread, spread);
  d.normalize();
  const p = getProj(e.type);
  p.mesh.position.copy(from);
  p.vel.copy(d).multiplyScalar(46);
  p.life = 2.2;
  p.dmg = e.def.dmg;
  p.type = e.type;
  p.active = true;
  projectiles.push(p);
  Snd.enemyShot(e.pos, e.type);
}

function updateProjectiles(dt) {
  const P = Player;
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    const prev = p.mesh.position.clone();
    p.mesh.position.addScaledVector(p.vel, dt);
    const now = p.mesh.position;

    /* 撞世界 */
    const dir = now.clone().sub(prev);
    const len = dir.length();
    if (len > 0.0001) {
      dir.divideScalar(len);
      const tw = rayWorldDist(prev, dir, len + 0.2);
      if (tw <= len + 0.15) {
        spawnImpact(prev.clone().addScaledVector(dir, tw), dir);
        killProj(p, i); continue;
      }
    }
    /* 撞玩家 */
    const cy = P.pos.y + (P.crouch ? 0.75 : 1.15);
    const dx = now.x - P.pos.x, dy = now.y - cy, dz = now.z - P.pos.z;
    if (dx * dx + dy * dy + dz * dz < 0.55 * 0.55) {
      hurtPlayer(p.dmg, p.mesh.position);
      spawnImpact(now.clone(), dir);
      killProj(p, i); continue;
    }
    if (p.life <= 0) { killProj(p, i); continue; }
  }
}
function killProj(p, i) {
  p.active = false; p.mesh.visible = false;
  scene.remove(p.mesh);
  projPool.push(p);
  projectiles.splice(i, 1);
}

/* 粒子 */
const MAXP = 900;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(MAXP * 3);
const pCol = new Float32Array(MAXP * 3);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pMat = new THREE.PointsMaterial({
  size: 0.14, map: texGlow('rgba(255,255,255,1)'), vertexColors: true,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
});
const pPoints = new THREE.Points(pGeo, pMat);
pPoints.frustumCulled = false;
scene.add(pPoints);
const parts = [];
function spawnParticle(x, y, z, vx, vy, vz, life, r, g, b, grav = 12) {
  if (parts.length >= MAXP) return;
  parts.push({ x, y, z, vx, vy, vz, life, max: life, r, g, b, grav });
}
function updateParticles(dt) {
  let n = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.vy -= p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
    const a = p.life / p.max;
    pPos[n * 3] = p.x; pPos[n * 3 + 1] = p.y; pPos[n * 3 + 2] = p.z;
    pCol[n * 3] = p.r * a; pCol[n * 3 + 1] = p.g * a; pCol[n * 3 + 2] = p.b * a;
    n++;
  }
  pGeo.setDrawRange(0, n);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}
function spawnImpact(p, dir) {
  for (let i = 0; i < 7; i++) {
    spawnParticle(p.x, p.y, p.z,
      dir.x * rand(1, 5) + rand(-2, 2), rand(0.5, 3.5), dir.z * rand(1, 5) + rand(-2, 2),
      rand(0.15, 0.4), 1.0, rand(0.55, 0.85), rand(0.15, 0.35), 14);
  }
}
function spawnBlood(p, head) {
  for (let i = 0; i < (head ? 16 : 10); i++) {
    spawnParticle(p.x, p.y, p.z, rand(-3, 3), rand(-1, 4), rand(-3, 3),
      rand(0.2, 0.55), rand(0.3, 0.8), rand(0.85, 1.0), rand(0.85, 1.0), 9);
  }
}
function explosion(p, radius, dmg, shockwave, power = 1) {
  const n = Math.round(40 * power);
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), ph = rand(-0.6, 1.2), sp = rand(4, 16) * (0.7 + power * 0.35);
    spawnParticle(p.x, p.y, p.z,
      Math.cos(a) * Math.cos(ph) * sp, Math.sin(ph) * sp + 3, Math.sin(a) * Math.cos(ph) * sp,
      rand(0.4, 1.1) * (0.8 + power * 0.3), 1.0, rand(0.45, 0.8), rand(0.1, 0.3), 9);
  }
  for (let i = 0; i < Math.round(22 * power); i++) {
    spawnParticle(p.x, p.y, p.z, rand(-1.4, 1.4) * power, rand(0.4, 2.6), rand(-1.4, 1.4) * power,
      rand(1.0, 2.2) * (0.8 + power * 0.3), 0.18, 0.19, 0.21, -0.6);
  }
  /* 火球 */
  const fireball = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texGlow('rgba(255,170,70,1)'), color: 0xffb060,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.95
  }));
  const fs = 3.4 * power;
  fireball.scale.set(fs, fs, 1);
  fireball.position.copy(p);
  scene.add(fireball);
  fireballs.push({ m: fireball, t: 0, s: fs });

  if (shockwave) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xffcf8a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(p);
    scene.add(ring);
    rings.push({ m: ring, t: 0, s: power });
  }
  const l = new THREE.PointLight(0xffb060, 900 * power, 24 + 8 * power, 2);
  l.position.copy(p); l.position.y += 1;
  scene.add(l);
  flashes.push({ l, t: 0.35 + 0.12 * power });
}
const rings = [];
const flashes = [];
const fireballs = [];
function updateFX(dt) {
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.t += dt * 3.2;
    const s = 1 + r.t * 9 * (r.s || 1);
    r.m.scale.set(s, s, s);
    r.m.material.opacity = Math.max(0, 0.9 - r.t);
    if (r.t >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); rings.splice(i, 1); }
  }
  for (let i = fireballs.length - 1; i >= 0; i--) {
    const f = fireballs[i];
    f.t += dt * 2.6;
    const k = f.t;
    f.m.scale.setScalar(f.s * (1 + k * 1.6));
    f.m.material.opacity = Math.max(0, 0.95 * (1 - k));
    if (k >= 1) { scene.remove(f.m); f.m.material.map && f.m.material.map.dispose(); f.m.material.dispose(); fireballs.splice(i, 1); }
  }
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t -= dt;
    f.l.intensity = Math.max(0, f.t / 0.35) * 900;
    if (f.t <= 0) { scene.remove(f.l); flashes.splice(i, 1); }
  }
  updateParticles(dt);
}

/* 曳光弹：双层发光圆柱（亮核心 + 暖色光晕），比 1px 线更清晰 */
const tracerCoreGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 1, 6, 1, true);
const tracerGlowGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 8, 1, true);
const _cylUp = new THREE.Vector3(0, 1, 0);
const tracers = [];
function spawnTracer(a, b) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 0.001) return;
  dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(_cylUp, dir);
  const core = new THREE.Mesh(tracerCoreGeo, new THREE.MeshBasicMaterial({
    color: 0xfff3d6, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  const glow = new THREE.Mesh(tracerGlowGeo, new THREE.MeshBasicMaterial({
    color: 0xffb45e, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  const mid = a.clone().addScaledVector(dir, len / 2);
  core.position.copy(mid); glow.position.copy(mid);
  core.quaternion.copy(q); glow.quaternion.copy(q);
  core.scale.y = len; glow.scale.y = len;
  scene.add(core); scene.add(glow);
  tracers.push({ core, glow, a: a.clone(), b: b.clone(), t: 0.13, life: 0.13 });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.t -= dt;
    const k = Math.max(0, t.t / t.life);
    t.core.material.opacity = 0.95 * k;
    t.glow.material.opacity = 0.35 * k;
    if (t.t <= 0) {
      scene.remove(t.core); scene.remove(t.glow);
      t.core.material.dispose(); t.glow.material.dispose();
      tracers.splice(i, 1);
    }
  }
}

'use strict';
/* =====================================================================
   9. 输入 / 10. HUD / 11. 关卡流程 / 12. 主循环
   ===================================================================== */

const Game = {
  state: 'title', time: 0, animT: 0, startTime: 0,
  aggression: 0, relaysDown: 0, exfilMsgT: 0, msgT: 0,
  lightningT: 14, hintT: 0, spawnT: 0,
};
let hudDirty = true;
const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);

/* ------------------------------ 9. 输入 ------------------------------ */
const Input = {
  keys: Object.create(null),
  yaw: 0, pitch: 0, moveX: 0, moveZ: 0,
  jump: false, crouch: false, sprint: false, ads: false, adsHeld: false,
  fire: false, useHold: false, useTap: false, locked: false, drag: false,
  sens: 0.00215,
};

const touch = { active: false, mx: 0, mz: 0, lookId: -1, moveId: -1, lx: 0, ly: 0, fire: false, ads: false, jump: false, use: false, sprint: false, crouch: false };

function updateInputState() {
  const k = Input.keys;
  Input.crouch = !!(k['KeyC'] || k['ControlLeft'] || k['ControlRight'] || touch.crouch);
  Input.sprint = !!(k['ShiftLeft'] || k['ShiftRight'] || touch.sprint);
  Input.adsHeld = !!(Input.adsHeld || touch.ads);
  Input.ads = Input.adsHeld;
  Input.useHold = !!(k['KeyE'] || touch.use);
  Input.moveX = touch.mx;
  Input.moveZ = touch.mz;
}

function pollGamepad(dt) {
  if (!navigator.getGamepads) return;
  const pads = navigator.getGamepads();
  const gp = pads && pads[0];
  if (!gp) return;
  const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
  Input.moveX += dz(gp.axes[0] || 0);
  Input.moveZ += -dz(gp.axes[1] || 0);
  const lx = dz(gp.axes[2] || 0), ly = dz(gp.axes[3] || 0);
  if (lx || ly) {
    const kk = (camera.fov / 76);
    Input.yaw -= lx * 2.8 * dt * kk;
    Input.pitch -= ly * 2.0 * dt * kk;
    Input.pitch = clamp(Input.pitch, -1.45, 1.45);
  }
  const b = gp.buttons;
  const pressed = (i) => !!(b[i] && b[i].pressed);
  if (pressed(0)) Input.jump = true;
  if (pressed(1)) Input.crouch = true;
  if (pressed(2)) startReload();
  if (pressed(3)) meleeAttack();
  if (pressed(4) || pressed(10)) Input.sprint = true;
  if (pressed(6)) Input.adsHeld = true;
  if (pressed(7) || pressed(5)) Input.fire = true;
}

function applySens(v) {
  Input.sens = 0.0002 + clamp(v, 0, 1) * 0.0060;
}

function reqLock() {
  if (IS_TOUCH) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => { });
  } catch (e) { }
}

function bindInput() {
  const cvs = canvas;

  cvs.addEventListener('contextmenu', (e) => e.preventDefault());

  cvs.addEventListener('mousedown', (e) => {
    if (Game.state === 'title') { startGame(); return; }
    if (Game.state === 'paused') { resumeGame(); return; }
    if (Game.state !== 'play') return;
    if (e.button === 0) {
      if (!Input.locked && !IS_TOUCH) {
        try { cvs.requestPointerLock(); } catch (err) { }
      }
      Input.fire = true;
      Input.drag = true;
    }
    if (e.button === 2) Input.adsHeld = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) { Input.fire = false; Input.drag = false; }
    if (e.button === 2) Input.adsHeld = false;
  });

  document.addEventListener('mousemove', (e) => {
    if (Game.state !== 'play') return;
    if (Input.locked || Input.drag) {
      const kk = Input.sens * (camera.fov / 76);
      Input.yaw -= (e.movementX || 0) * kk;
      Input.pitch -= (e.movementY || 0) * kk;
      Input.pitch = clamp(Input.pitch, -1.45, 1.45);
    }
  });

  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === cvs;
    if (locked) wasLocked = true;
    else if (wasLocked && Game.state === 'play') { wasLocked = false; pauseGame(); }
    Input.locked = locked;
  });
  document.addEventListener('pointerlockerror', () => { Input.locked = false; });

  window.addEventListener('keydown', (e) => {
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    Input.keys[e.code] = true;
    if (Game.state === 'title' && (e.code === 'Enter' || e.code === 'Space')) { startGame(); return; }
    if (Game.state === 'dead' && (e.code === 'Enter' || e.code === 'Space')) { respawn(); return; }
    if (e.code === 'KeyR') startReload();
    if (e.code === 'KeyF' || e.code === 'KeyV') meleeAttack();
    if (e.code === 'KeyB') tryClimb();
    if (e.code === 'KeyE') Input.useTap = true;
    if (e.code === 'Space') Input.jump = true;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (Game.state === 'play') pauseGame();
      else if (Game.state === 'paused') resumeGame();
    }
  });
  window.addEventListener('keyup', (e) => { Input.keys[e.code] = false; });
  window.addEventListener('blur', () => { if (Game.state === 'play') pauseGame(); });

  /* 触屏 */
  const tEl = $('#touch');
  if (IS_TOUCH) tEl.classList.add('on');

  function tp(e) { return e.touches ? e.touches[0] : e; }

  tEl.addEventListener('touchstart', (e) => {
    const t = tp(e);
    const id = e.changedTouches ? e.changedTouches[0].identifier : 0;
    const x = t.clientX, y = t.clientY;
    if (e.target.closest('.tbtn')) {
      const b = e.target.closest('.tbtn').id;
      if (b === 'btnFire') { touch.fire = true; Input.fire = true; }
      if (b === 'btnAim') { touch.ads = !touch.ads; Input.adsHeld = touch.ads; }
      if (b === 'btnJump') { Input.jump = true; }
      if (b === 'btnReload') startReload();
      if (b === 'btnMelee') meleeAttack();
      if (b === 'btnUse') { touch.use = true; Input.useTap = true; }
      if (b === 'btnSprint') touch.sprint = !touch.sprint;
      if (b === 'btnCrouch') touch.crouch = !touch.crouch;
      e.preventDefault();
      return;
    }
    if (x < window.innerWidth * 0.42) {
      touch.moveId = id;
      touch.originX = x; touch.originY = y;
      touch.stickX = x; touch.stickY = y;
    } else {
      touch.lookId = id;
      touch.lx = x; touch.ly = y;
    }
    e.preventDefault();
  }, { passive: false });

  tEl.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === touch.moveId) {
        const dx = t.clientX - touch.originX, dy = t.clientY - touch.originY;
        const len = Math.hypot(dx, dy), max = 52;
        const k = len > max ? max / len : 1;
        touch.mx = clamp(dx * k / max, -1, 1);
        touch.mz = clamp(-dy * k / max, -1, 1);
        touch.stickX = touch.originX + dx * k;
        touch.stickY = touch.originY + dy * k;
      } else if (t.identifier === touch.lookId) {
        const dx = t.clientX - touch.lx, dy = t.clientY - touch.ly;
        touch.lx = t.clientX; touch.ly = t.clientY;
        const kk = Input.sens * (camera.fov / 76) * 1.35;
        Input.yaw -= dx * kk;
        Input.pitch -= dy * kk;
        Input.pitch = clamp(Input.pitch, -1.45, 1.45);
      }
    }
    e.preventDefault();
  }, { passive: false });

  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === touch.moveId) { touch.moveId = -1; touch.mx = 0; touch.mz = 0; }
      if (t.identifier === touch.lookId) touch.lookId = -1;
    }
  };
  tEl.addEventListener('touchend', (e) => { endTouch(e); if (e.target.closest('#btnFire')) { touch.fire = false; Input.fire = false; } if (e.target.closest('#btnUse')) touch.use = false; e.preventDefault(); }, { passive: false });
  tEl.addEventListener('touchcancel', endTouch);

  window.addEventListener('resize', resize);

  /* 鼠标灵敏度 0–1 */
  const sEl = $('#sensRange');
  if (sEl) {
    let saved = 0.35;
    try {
      const v = parseFloat(localStorage.getItem('rt_sens'));
      if (!isNaN(v)) saved = clamp(v, 0, 1);
    } catch (e) { }
    sEl.value = String(saved);
    applySens(saved);
    const lb = $('#sensVal');
    if (lb) lb.textContent = saved.toFixed(2);
    sEl.addEventListener('input', () => {
      const v = clamp(parseFloat(sEl.value) || 0, 0, 1);
      applySens(v);
      try { localStorage.setItem('rt_sens', String(v)); } catch (e) { }
      if (lb) lb.textContent = v.toFixed(2);
    });
  }

  /* 界面按钮 */
  const on = (id, fn) => { const el = $('#' + id); if (el) el.addEventListener('click', (e) => { e.stopPropagation(); Snd.init(); Snd.resume(); fn(); }); };
  on('btnStart', startGame);
  on('btnResume', resumeGame);
  on('btnRestart', () => { startGame(); });
  on('btnRespawn', respawn);
  on('btnAgain', startGame);
}

/* ------------------------------ 10. HUD ------------------------------ */
let vignT = 0, hmTimer = 0;
function hudFlash(dmg) { vignT = Math.min(1, 0.42 + dmg / 45); }
function hudHitmarker(head) {
  const el = $('#hitmarker');
  el.classList.remove('show', 'head');
  void el.offsetWidth;
  el.classList.add('show');
  if (head) el.classList.add('head');
  hmTimer = 0.14;
}
function showSubtitle(text, dur) {
  const el = $('#subtitle');
  el.textContent = text;
  el.classList.add('show');
  Game.msgT = dur || 3;
}
function refreshHUD() {
  const P = Player;
  $('#hpFill').style.width = clamp(P.hp / P.maxHp * 100, 0, 100) + '%';
  $('#hpText').textContent = Math.ceil(P.hp);
  $('#ammoText').textContent = P.ammo;
  $('#reserveText').textContent = P.reserve;
  $('#weaponName').textContent = P.reloading > 0 ? 'KR-7 // 换弹中' : 'KR-7 // 全自动';
  const on = (id, ok, txt) => {
    const el = $(id);
    if (!el) return;
    el.classList.toggle('done', ok);
    el.querySelector('.obj-state').textContent = txt;
  };
  for (const r of World.relays) {
    on('#obj-' + r.id, r.destroyed, r.destroyed ? 'OFFLINE' : 'ONLINE');
  }
  const ready = Game.relaysDown >= 3;
  on('#obj-EXFIL', ready, ready ? 'READY' : 'LOCKED');
  const lootN = (World.loot || []).filter(l => l.looted).length;
  const lootEl = $('#obj-LOOT');
  if (lootEl) lootEl.textContent = '补给点 · ' + lootN + ' / 3（可选）';
  $('#crosshair').style.opacity = P.ads ? '0.55' : '1';
}

function updateHUDFx(dt) {
  vignT = Math.max(0, vignT - dt * 1.5);
  $('#vignette').style.opacity = String(vignT);
  const low = Player.hp < 32 && !Player.dead;
  $('#lowhp').style.opacity = low ? String(0.30 + Math.sin(Game.animT * 5) * 0.12) : '0';
  if (hmTimer > 0) hmTimer -= dt;
  const chEl = document.querySelector('#crosshair');
  if (chEl) chEl.style.opacity = Player.ads ? '0.18' : '1';
  const p = $('#prompt');
  if (p.style.display !== 'none') { }
}

/* 罗盘 */
const compassMarks = [];
function buildCompass() {
  const strip = $('#compassStrip');
  const dirs = [['N', 0], ['NE', -Math.PI / 4], ['E', -Math.PI / 2], ['SE', -Math.PI * 0.75], ['S', Math.PI], ['SW', Math.PI * 0.75], ['W', Math.PI / 2], ['NW', Math.PI / 4]];
  for (const d of dirs) {
    const el = document.createElement('div');
    el.className = 'cm dir' + (d[0].length === 1 ? ' card' : '');
    el.textContent = d[0];
    strip.appendChild(el);
    compassMarks.push({ el, yaw: d[1], card: true });
  }
  for (const r of World.relays) {
    const el = document.createElement('div');
    el.className = 'cm relay';
    el.innerHTML = '<b>' + r.id + '</b><i></i>';
    strip.appendChild(el);
    compassMarks.push({ el, relay: r });
  }
  const ex = document.createElement('div');
  ex.className = 'cm exfil';
  ex.innerHTML = '<b>◆</b><i></i>';
  strip.appendChild(ex);
  compassMarks.push({ el: ex, exfil: true });
}

function updateCompass() {
  const W = $('#compassStrip').clientWidth || 320;
  const half = 1.30;
  for (const m of compassMarks) {
    let target;
    if (m.card) target = m.yaw;
    else {
      const p = m.relay ? m.relay.pos : V3(0, 0, 84);
      target = Math.atan2(-(p.x - Player.pos.x), -(p.z - Player.pos.z));
    }
    let rel = target - Player.yaw;
    while (rel > Math.PI) rel -= TAU;
    while (rel < -Math.PI) rel += TAU;
    if (Math.abs(rel) > half) { m.el.style.display = 'none'; continue; }
    m.el.style.display = 'flex';
    const x = -rel / half * W * 0.46;
    m.el.style.transform = 'translateX(' + x.toFixed(1) + 'px) translateX(-50%)';
    m.el.style.opacity = String(1 - Math.abs(rel) / half * 0.75);
    if (m.relay) {
      const d = Math.hypot(m.relay.pos.x - Player.pos.x, m.relay.pos.z - Player.pos.z);
      m.el.querySelector('i').textContent = m.relay.destroyed ? '×' : Math.round(d) + 'm';
      m.el.classList.toggle('dead', m.relay.destroyed);
    }
    if (m.exfil) {
      const d = Math.hypot(0 - Player.pos.x, 84 - Player.pos.z);
      m.el.querySelector('i').textContent = Math.round(d) + 'm';
      m.el.classList.toggle('ready', Game.relaysDown >= 3);
    }
  }
}

/* --------------------------- 11. 关卡流程 --------------------------- */
const SPAWNS = [
  [-52, -30], [52, -34], [-62, 6], [62, 6], [-34, 30], [34, 30], [0, -64],
  [-70, -58], [70, -58], [-14, 58], [22, 58], [-46, 52], [46, 44], [14, -30],
  [-24, -48], [0, 20], [-58, -8], [58, -8], [-6, 36], [8, 52]
];
const RELAY_MSG = [
  '中继站 A 已切断。机器正在赶来。',
  '中继站 B 已切断。它把剩下的全部砸向你。',
  '三座中继站全部静默。撤离通道开启 — 南端码头。'
];

function aliveCount() { return enemies.filter(e => !e.dead).length; }

function spawnWave(n, type) {
  const pts = SPAWNS.filter(p => {
    const d = Math.hypot(p[0] - Player.pos.x, p[1] - Player.pos.z);
    return d > 30 && d < 115;
  });
  const pool = pts.length ? pts : SPAWNS;
  for (let i = 0; i < n; i++) {
    if (aliveCount() >= 22) break;
    const p = pick(pool);
    spawnEnemy(type, p[0] + rand(-5, 5), p[1] + rand(-5, 5));
  }
}

/* 持续增援：场上敌人偏少就补一批，避免空场 */
function reinforce(dt) {
  Game.spawnT -= dt;
  if (Game.spawnT > 0) return;
  Game.spawnT = 4.5;
  const target = 8 + Game.aggression * 3;
  if (aliveCount() >= target) return;
  const n = Math.min(2, target - aliveCount());
  for (let i = 0; i < n; i++) spawnWave(1, Math.random() < 0.55 ? 'drone' : 'hound');
}

function destroyRelay(r) {
  r.destroyed = true;
  r.hold = 0;
  r.lamp.intensity = 0;
  r.ring.material.color.setHex(0x202428);
  r.ring.material.opacity = 0.35;
  r.beam.material.opacity = 0;
  r.spr.material.opacity = 0;
  r.panel.material.emissiveIntensity = 0;
  Game.relaysDown++;
  Game.aggression = Math.min(3, Game.aggression + 1);
  Snd.relayDown();
  explosion(V3(r.pos.x, r.pos.y + 4.5, r.pos.z), 0, 0, true);
  Snd.explosion(r.pos, true);
  for (let i = 0; i < 30; i++) {
    spawnParticle(r.pos.x, r.pos.y + 5, r.pos.z,
      rand(-6, 6), rand(-2, 7), rand(-6, 6), rand(0.5, 1.4), 1.0, rand(0.5, 0.85), rand(0.1, 0.3), 9);
  }
  showSubtitle(RELAY_MSG[Math.min(Game.relaysDown - 1, 2)], 4.5);
  if (Game.relaysDown === 1) { spawnWave(7, 'drone'); spawnWave(6, 'hound'); }
  else if (Game.relaysDown === 2) { spawnWave(9, 'drone'); spawnWave(8, 'hound'); }
  else if (Game.relaysDown === 3) { spawnWave(9, 'drone'); spawnWave(8, 'hound'); }
  Snd.setMusicLevel(Math.min(3, Game.relaysDown + 1));
  hudDirty = true;
}

/* 搜刮物资点 */
function lootCrate(L) {
  if (L.looted) return;
  L.looted = true;
  Game.looted = (Game.looted || 0) + 1;
  Player.reserve = Math.min(Player.reserveMax, Player.reserve + 60);
  Player.hp = Math.min(Player.maxHp, Player.hp + 30);
  Snd.pickup();
  explosion(V3(L.pos.x, 1.4, L.pos.z), 0, 0, false);
  L.lamp.material = lootLampOff;
  L.beam.visible = false;
  L.spr.visible = false;
  if (L.light) L.light.intensity = 0;
  hudDirty = true;
  const n = Game.looted;
  showSubtitle('补给已回收 · ' + n + ' / 3（可选）', 2.6);
}

function updateInteract(dt) {
  const P = Player;
  const prompt = $('#prompt');

  /* 1) 物资搜索点：单按 E */
  let loot = null, lootD = 3.5;
  for (const L of World.loot) {
    if (L.looted) continue;
    const d = Math.hypot(L.pos.x - P.pos.x, L.pos.z - P.pos.z);
    if (d < lootD) { lootD = d; loot = L; }
  }
  if (loot) {
    prompt.style.display = 'flex';
    $('#promptLabel').textContent = '按 E 搜刮 · 补给点 ' + (loot.idx + 1) + ' · ' + loot.name;
    $('#promptFill').style.width = '100%';
    if (Input.useTap) { lootCrate(loot); }
    Input.useTap = false;
    return;
  }

  /* 2) 中继站：长按 E */
  let near = null, best = 4.2;
  for (const r of World.relays) {
    if (r.destroyed) { r.hold = 0; continue; }
    const d = Math.hypot(r.pos.x - P.pos.x, r.pos.z - P.pos.z);
    if (d < best) { best = d; near = r; }
  }
  Input.useTap = false;
  if (!near) { prompt.style.display = 'none'; return; }
  prompt.style.display = 'flex';
  $('#promptLabel').textContent = '按住 E 切断 · ' + near.name;
  if (Input.useHold) {
    near.hold += (Game.rawDt || dt);
    near.beepT = (near.beepT || 0) - dt;
    if (near.beepT <= 0) { Snd.relayBeep(Math.floor(clamp(near.hold / 2.2, 0, 1) * 6)); near.beepT = 0.20; }
    if (near.hold >= 2.2) { near.hold = 0; destroyRelay(near); }
  } else {
    near.hold = Math.max(0, near.hold - (Game.rawDt || dt) * 1.8);
  }
  $('#promptFill').style.width = (clamp(near.hold / 2.2, 0, 1) * 100).toFixed(1) + '%';
}

function updateExfil(dt) {
  const d = Math.hypot(0 - Player.pos.x, 84 - Player.pos.z);
  if (d < 7.5) {
    if (Game.relaysDown >= 3) { winGame(); return; }
    Game.exfilMsgT -= dt;
    if (Game.exfilMsgT <= 0) {
      showSubtitle('撤离艇不会在交火中等你。先切断三座上行中继站（' + Game.relaysDown + ' / 3）。', 3.5);
      Game.exfilMsgT = 5;
    }
  }
}

function rating() {
  const t = Game.time - Game.startTime;
  let pts = 0;
  if (t < 270) pts += 2; else if (t < 400) pts += 1;
  const acc = Player.shots ? Player.hits / Player.shots : 0;
  if (acc >= 0.5) pts += 2; else if (acc >= 0.3) pts += 1;
  if (Player.deaths === 0) pts += 1;
  const names = ['Messy', 'Loud', 'Steady', 'Clean', 'Sharp', 'Surgical'];
  return { pts, name: names[clamp(pts, 0, 5)], acc, t };
}
function fmtTime(s) {
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return m + ':' + (r < 10 ? '0' : '') + r;
}

/* 闪电 */
function updateLightning(dt) {
  Game.lightningT -= dt;
  if (Game.lightningT <= 0) {
    Game.lightningT = rand(17, 38);
    const f = $('#flash');
    f.style.transition = 'none';
    f.style.opacity = '0.42';
    requestAnimationFrame(() => {
      f.style.transition = 'opacity 0.45s ease-out';
      f.style.opacity = '0';
    });
    Snd.thunder();
  }
}

/* ------------------------------ 12. 流程 ------------------------------ */
function hideScreens() { $$('.screen').forEach(s => s.classList.add('hidden')); }
function showScreen(name) {
  hideScreens();
  const el = $('#screen-' + name);
  if (el) el.classList.remove('hidden');
}

function startGame() {
  Snd.init(); Snd.resume();
  if (!Snd.music) Snd.startMusic();
  Snd.setMusicLevel(0);
  hideScreens();
  Game.state = 'play';
  Game.time = 0; Game.startTime = 0;
  Game.aggression = 0; Game.relaysDown = 0; Game.exfilMsgT = 0;
  Game.looted = 0; Game.spawnT = 0;
  Player.kills = 0; Player.shots = 0; Player.hits = 0; Player.headshots = 0; Player.deaths = 0;
  Player.hp = Player.maxHp; Player.ammo = 30; Player.reserve = 120;
  Player.dead = false;
  Player.pos.set(0, 0, -84);
  Player.climb = null; Player.climbPitch = 0; Player.climbCd = 0;
  Input.yaw = Math.PI; Input.pitch = 0;
  Input.fire = false; Input.adsHeld = false; Input.useHold = false; Input.useTap = false;

  for (const e of enemies) { scene.remove(e.group); Snd.motorStop(e); }
  enemies.length = 0;
  for (const r of World.relays) {
    r.destroyed = false; r.hold = 0;
    r.lamp.intensity = 130;
    r.ring.material.color.setHex(0x7fe6ff);
    r.ring.material.opacity = 0.9;
    r.beam.material.opacity = 0.16;
    r.spr.material.opacity = 0.9;
    r.panel.material.emissiveIntensity = 1.2;
  }
  for (const p of World.pickups) { p.active = true; p.group.visible = true; p.respawn = 0; }
  /* 物资点复位 */
  for (const L of World.loot) {
    L.looted = false;
    L.lamp.material = lootLampMat;
    L.beam.visible = true;
    L.spr.visible = true;
    if (L.light) L.light.intensity = 18;
  }

  spawnWave(7, 'drone');
  spawnWave(5, 'hound');
  hudDirty = true;
  if (!IS_TOUCH) { reqLock() }
  showSubtitle('任务：切断 A / B / C 三座上行中继站，再前往南端码头撤离', 5);
}

function pauseGame() {
  if (Game.state !== 'play') return;
  Game.state = 'paused';
  Input.fire = false; Input.adsHeld = false;
  showScreen('pause');
  Snd.duckMusic(0.22);
  if (document.pointerLockElement) document.exitPointerLock();
}
function resumeGame() {
  if (Game.state !== 'paused') return;
  Game.state = 'play';
  hideScreens();
  Snd.duckMusic(1);
  if (!IS_TOUCH) { reqLock() }
}
function respawn() {
  playerReset(true);
  Player.dead = false;
  Player.pos.set(0, 0, -84);
  Player.climb = null; Player.climbPitch = 0; Player.climbCd = 0;
  Input.yaw = Math.PI; Input.pitch = 0;
  for (const e of enemies) { e.alert = false; e.lastSeen = 99; }
  Game.state = 'play';
  hideScreens();
  if (!Snd.music) Snd.startMusic();
  Snd.duckMusic(1);
  hudDirty = true;
  if (!IS_TOUCH) { reqLock() }
}

function winGame() {
  if (Game.state === 'win') return;
  Game.state = 'win';
  Input.fire = false;
  if (document.pointerLockElement) document.exitPointerLock();
  Snd.stopMusic(1.4);
  Snd.win();
  const r = rating();
  $('#winTime').textContent = fmtTime(r.t);
  $('#winKills').textContent = Player.kills;
  $('#winAcc').textContent = (r.acc * 100).toFixed(1) + '%';
  $('#winDeaths').textContent = Player.deaths;
  $('#winRating').textContent = r.name;
  $('#winPoints').textContent = r.pts + ' / 5';
  showScreen('win');
}

/* 补给拾取 */
function updatePickups(dt) {
  for (const p of World.pickups) {
    if (!p.active) {
      p.respawn -= dt;
      if (p.respawn <= 0) { p.active = true; p.group.visible = true; }
      continue;
    }
    const dx = p.pos.x - Player.pos.x, dy = p.pos.y - Player.pos.y, dz = p.pos.z - Player.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 2.5) {
      let took = false;
      if (p.type === 'ammo') {
        if (Player.reserve < Player.reserveMax) {
          Player.reserve = Math.min(Player.reserveMax, Player.reserve + 60);
          took = true;
        }
      } else {
        /* 只要不是满血就回血；满血时包保留、不消耗 */
        if (Player.hp < Player.maxHp) {
          Player.hp = Math.min(Player.maxHp, Player.hp + 45);
          took = true;
        }
      }
      if (!took) continue;
      p.active = false; p.group.visible = false; p.respawn = 26;
      Snd.pickup();
      hudDirty = true;
      showSubtitle(p.type === 'ammo' ? '弹药 +60' : '生命 +45', 1.6);
    }
  }
}

/* ------------------------------ 13. 主循环 ------------------------------ */
function update(dt) {
  updateInputState();
  pollGamepad(dt);
  updatePlayer(dt);
  if (Input.fire) shoot();
  updateEnemies(dt);
  reinforce(dt);
  updateProjectiles(dt);
  updateInteract(dt);
  updateExfil(dt);
  updatePickups(dt);
  updateLightning(dt);
  if (Game.msgT > 0) {
    Game.msgT -= dt;
    if (Game.msgT <= 0) $('#subtitle').classList.remove('show');
  }
  updateHUDFx(dt);
  updateCompass();
  if (hudDirty) { refreshHUD(); hudDirty = false; }
  /* 动态准星 */
  const sp = currentSpread();
  const gap = 6 + sp * 900;
  const ch = $('#crosshair');
  if (ch) {
    ch.style.setProperty('--gap', gap.toFixed(1) + 'px');
  }
}

function updateTitle(dt) {
  const t = Game.animT * 0.16;
  camera.position.set(Math.sin(t) * 2.5, 1.72, -84 + Math.cos(t) * 2.5);
  camera.rotation.set(-0.035 + Math.sin(t * 0.7) * 0.012, Math.PI + Math.sin(t * 0.5) * 0.28, 0);
  if (Math.abs(camera.fov - 68) > 0.1) { camera.fov = 68; camera.updateProjectionMatrix(); }
}

function render() {
  renderer.clear();
  renderer.render(scene, camera);
  if (Game.state === 'play' || Game.state === 'paused' || Game.state === 'dead' || Game.state === 'win') {
    renderer.clearDepth();
    renderer.render(vmScene, vmCamera);
  }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  vmCamera.aspect = w / h;
  vmCamera.updateProjectionMatrix();
}

let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  Game.rawDt = Math.min(dt, 0.25);
  if (dt > 0.06) dt = 0.06;
  Game.animT += dt;

  if (Game.state === 'play') {
    Game.time += dt;
    update(dt);
    updateWorld(dt, Game.animT);
    updateRain(dt);
    updateShadow(Player.pos.x, Player.pos.z);
  } else if (Game.state === 'title') {
    updateTitle(dt);
    updateWorld(dt, Game.animT);
    updateRain(dt);
    updateShadow(0, -84);
  } else {
    updateWorld(dt * 0.15, Game.animT);
    updateRain(dt * 0.15);
  }
  updateFX(dt);
  updateTracers(dt);
  render();
}

/* ------------------------------ 14. 启动 ------------------------------ */
function boot() {
  $('#loadText').textContent = '正在生成程序化纹理与几何体…';
  window.__RT = { Player, Game, enemies, World, camera, renderer, scene, vmScene, vmCamera, gun, muzzleTip, Input, Snd, hurtPlayer, tryClimb, supportHeight, parts, tracers, killEnemy, damageEnemy, shoot };
  bindInput();
  buildCompass();
  resize();
  playerReset(true);
  refreshHUD();
  showScreen('title');
  const ld = $('#loading');
  ld.classList.add('gone');
  setTimeout(() => ld.remove(), 700);
  requestAnimationFrame(frame);
}

boot();
}
