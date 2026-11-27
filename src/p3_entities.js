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
