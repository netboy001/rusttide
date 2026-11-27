const { chromium } = require('playwright');
const FILE = 'file:///' + encodeURI('G:/DouBaoCode/rusttide/锈潮.html');
const OUT = 'G:/DouBaoCode/rusttide/build/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('[ERR]', e.message));
  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + 'v-title.png' });

  await page.click('#btnStart');
  await page.waitForTimeout(1500);

  const q = (fn, arg) => page.evaluate(fn, arg);

  // 把敌人摆到玩家面前，摆拍
  await q(() => {
    const R = window.__RT;
    R.Player.pos.set(0, 0, -70);
    R.Player.yaw = Math.PI; R.Input.yaw = Math.PI; R.Input.pitch = -0.03;
    R.Player.hp = 100;
    const spots = [[-5, -60], [4, -56], [-8, -52], [7, -63], [0, -48]];
    R.enemies.forEach((e, i) => {
      const s = spots[i % spots.length];
      e.pos.set(s[0], e.type === 'drone' ? 5.5 : 0, s[1]);
      e.alert = false; e.grace = 99;
    });
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + 'v-enemies.png' });

  // 瞄准状态
  await q(() => { window.__RT.Input.adsHeld = true; });
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + 'v-ads.png' });

  // 开火
  await q(() => {
    const c = document.getElementById('gl');
    c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: OUT + 'v-fire.png' });
  await q(() => document.getElementById('gl').dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })));

  // 码头边看海
  await q(() => {
    const R = window.__RT;
    R.Player.pos.set(0, 0, 58); R.Input.yaw = Math.PI + 0.15; R.Input.pitch = -0.02;
    R.Input.adsHeld = false;
    for (const e of R.enemies) { e.pos.set(60 + Math.random() * 10, 6, 40); }
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + 'v-quay.png' });

  // 仓库内
  await q(() => {
    const R = window.__RT;
    R.Player.pos.set(38, 0, -28); R.Input.yaw = Math.PI - 0.9; R.Input.pitch = 0.02;
    for (const e of R.enemies) { e.pos.set(46, e.type === 'drone' ? 5 : 0, -40); }
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + 'v-shed.png' });

  console.log('shots done');
  await browser.close();
})();
