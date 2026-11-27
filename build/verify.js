const { chromium } = require('playwright');
const FILE = 'file:///' + encodeURI('G:/DouBaoCode/rusttide/锈潮.html');
const OUT = 'G:/DouBaoCode/rusttide/build/';

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
  });
  const logs = [];
  page.on('pageerror', e => logs.push('[PAGEERROR] ' + e.message));
  page.on('console', m => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
  const q = (fn, arg) => page.evaluate(fn, arg);

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(3500);
  await page.click('#btnStart');
  await page.waitForTimeout(1400);

  /* 1. 敌人血量 / 体积 / 数量 */
  console.log('enemy stats:', JSON.stringify(await q(() => {
    const alive = window.__RT.enemies.filter(e => !e.dead);
    return {
      alive: alive.length,
      types: alive.map(e => ({ type: e.type, hp: e.hp, maxHp: e.maxHp, scale: e.def.scale }))
    };
  })));

  /* 2. 血包回血：设为 60 血，传送到医疗包上 */
  await q(() => {
    const R = window.__RT;
    const hp = R.World.pickups.find(p => p.type === 'health');
    R.Player.hp = 60;
    R.Player.pos.set(hp.pos.x, 0, hp.pos.z);
    R.Player.vel.set(0, 0, 0);
  });
  await page.waitForTimeout(500);
  console.log('health pack:', JSON.stringify(await q(() => {
    const pack = window.__RT.World.pickups.find(p => p.type === 'health' && !p.active);
    return { after: window.__RT.Player.hp, consumedPack: !!pack };
  })));

  /* 3. 弹道起点是否在枪口附近（相对主相机距离应很短） */
  await q(() => {
    const R = window.__RT;
    R.Player.ammo = 30;
    R.shoot();
    R.shoot();
  });
  console.log('tracer:', JSON.stringify(await q(() => {
    const R = window.__RT;
    if (!R.tracers.length) return { n: 0, shots: R.Player.shots };
    const t = R.tracers[R.tracers.length - 1];
    const core = t.core;
    const len = core.scale.y;
    const cp = core.position;
    const cam = R.camera.position;
    const mid = Math.hypot(cp.x - cam.x, cp.y - cam.y, cp.z - cam.z);
    return {
      n: R.tracers.length, hasCore: !!t.core, hasGlow: !!t.glow,
      len: +len.toFixed(2), midDist: +mid.toFixed(2),
      startDist: +(mid - len / 2).toFixed(2),
      shots: R.Player.shots
    };
  })));
  await page.screenshot({ path: OUT + 'v-fire2.png' });

  /* 4. 无人机死后冒烟：直接击杀一架无人机，检查灰烟粒子 */
  await q(() => {
    const d = window.__RT.enemies.find(e => e.type === 'drone' && !e.dead);
    if (d) window.__RT.killEnemy(d, false);
  });
  await page.waitForTimeout(700);
  console.log('drone smoke:', JSON.stringify(await q(() => {
    const R = window.__RT;
    const deadDrones = R.enemies.filter(e => e.type === 'drone' && e.dead);
    const smoke = R.parts.filter(p => p.r < 0.55 && p.g < 0.55 && p.b < 0.55 && p.vy > 0.5);
    return { deadDrones: deadDrones.length, smokeParts: smoke.length, totalParts: R.parts.length };
  })));
  await page.screenshot({ path: OUT + 'v-smoke.png' });

  console.log('console:', logs.length ? logs.join('\n') : '(clean)');
  await browser.close();
})();
