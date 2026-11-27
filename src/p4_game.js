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
