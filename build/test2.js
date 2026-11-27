const { chromium } = require('playwright');

const FILE = 'file:///' + encodeURI('G:/DouBaoCode/rusttide/锈潮.html');
const OUT = 'G:/DouBaoCode/rusttide/build/';

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('console', m => { if (m.type() !== 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`));

  const q = (fn, arg) => page.evaluate(fn, arg);
  const dump = () => console.log('--- console ---\n' + (logs.join('\n') || '(clean)'));

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(3500);
  await page.click('#btnStart');
  await page.waitForTimeout(1200);

  console.log('t0:', JSON.stringify(await q(() => ({ state: window.__RT.Game.state, time: +window.__RT.Game.time.toFixed(2), locked: !!document.pointerLockElement }))));
  if (logs.length) dump();

  // 射击
  console.log('fire:', JSON.stringify(await q(() => {
    const c = document.getElementById('gl');
    c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    return { fire: window.__RT.Input.fire, state: window.__RT.Game.state };
  })));
  await page.waitForTimeout(900);
  console.log('after fire:', JSON.stringify(await q(() => ({ time: +window.__RT.Game.time.toFixed(2), shots: window.__RT.Player.shots, ammo: window.__RT.Player.ammo, fire: window.__RT.Input.fire }))));
  await q(() => document.getElementById('gl').dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })));
  if (logs.length) dump();

  // 敌人移动
  const e0 = await q(() => window.__RT.enemies.map(e => [+e.pos.x.toFixed(1), +e.pos.z.toFixed(1)]));
  await page.waitForTimeout(2000);
  const e1 = await q(() => window.__RT.enemies.map(e => [+e.pos.x.toFixed(1), +e.pos.z.toFixed(1), e.alert]));
  let moved = 0;
  for (let i = 0; i < Math.min(e0.length, e1.length); i++) if (Math.hypot(e1[i][0] - e0[i][0], e1[i][1] - e0[i][1]) > 0.5) moved++;
  console.log('enemies moved:', moved, '/', e0.length, JSON.stringify(e1.slice(0, 3)));

  // 切断中继站
  async function cutRelay(idx, x, z) {
    await q(([x, z]) => {
      const R = window.__RT;
      R.Player.pos.set(x, 0, z);
      R.Player.hp = 100;
      R.Input.yaw = Math.PI;
    }, [x, z]);
    await page.waitForTimeout(400);
    await page.keyboard.down('KeyE');
    await page.waitForTimeout(6500);
    await page.keyboard.up('KeyE');
    await page.waitForTimeout(300);
    return q((i) => ({ destroyed: window.__RT.World.relays[i].destroyed, down: window.__RT.Game.relaysDown, aggr: window.__RT.Game.aggression }), idx);
  }
  console.log('relay A:', JSON.stringify(await cutRelay(0, -44, -13)));
  console.log('relay B:', JSON.stringify(await cutRelay(1, 46, -35)));
  console.log('relay C:', JSON.stringify(await cutRelay(2, -18, 47)));
  if (logs.length) dump();

  await page.screenshot({ path: OUT + 'shot-after-relays.png' });

  /* 搜刮三处补给（撤离前置条件） */
  for (let i = 0; i < 3; i++) {
    await q((i) => {
      const R = window.__RT;
      const L = R.World.loot[i];
      R.Player.pos.set(L.pos.x + 2.2, 0, L.pos.z);
      R.Player.hp = 100;
      R.Player.vel.set(0, 0, 0);
    }, i);
    await page.waitForTimeout(450);
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(600);
  }
  console.log('looted:', JSON.stringify(await q(() => ({ n: window.__RT.Game.looted, hud: document.getElementById('obj-EXFIL').querySelector('.obj-state').textContent }))));

  await q(() => { window.__RT.Player.pos.set(0, 0, 84); });
  await page.waitForTimeout(900);
  console.log('exfil:', JSON.stringify(await q(() => ({ state: window.__RT.Game.state, rating: document.getElementById('winRating').textContent, pts: document.getElementById('winPoints').textContent }))));
  await page.screenshot({ path: OUT + 'shot-win.png' });

  await page.click('#btnAgain');
  await page.waitForTimeout(1200);
  await q(() => { window.__RT.Player.hp = 4; window.__RT.Player.lastHurt = window.__RT.Game.time; });
  await page.waitForTimeout(300);
  await q(() => { window.__RT.hurtPlayer(120); });
  await page.waitForTimeout(1200);
  console.log('death:', JSON.stringify(await q(() => ({ state: window.__RT.Game.state, hp: window.__RT.Player.hp, deaths: window.__RT.Player.deaths, music: !!window.__RT.Snd.music }))));
  await page.screenshot({ path: OUT + 'shot-dead.png' });

  dump();
  await browser.close();
})();
