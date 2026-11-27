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
  page.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
  const q = (fn, arg) => page.evaluate(fn, arg);

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(3200);
  await page.click('#btnStart');
  await page.waitForTimeout(1400);

  /* 站在物资点前 */
  await q(() => {
    const R = window.__RT;
    const L = R.World.loot[0];
    R.Player.pos.set(L.pos.x + 3.4, 0, L.pos.z + 0.4);
    R.Player.vel.set(0, 0, 0);
    R.Player.hp = 100;
    R.Input.yaw = Math.PI / 2;   // 朝 -X
    R.Input.pitch = -0.12;
  });
  await page.waitForTimeout(1400);
  await page.screenshot({ path: OUT + 'n-loot.png' });

  /* 站上箱顶 */
  await q(() => {
    const R = window.__RT;
    R.Player.pos.set(-70, 2.59, -56);
    R.Player.vel.set(0, 0, 0);
    R.Player.hp = 100;
    R.Input.yaw = Math.PI * 0.75;
    R.Input.pitch = -0.22;
  });
  await page.waitForTimeout(1400);
  await page.screenshot({ path: OUT + 'n-rooftop.png' });

  /* 暂停界面 + 灵敏度 */
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + 'n-pause.png' });

  console.log('pause visible:', await q(() => !document.getElementById('screen-pause').classList.contains('hidden')));
  console.log('console:', logs.length ? logs.join('\n') : '(clean)');
  await browser.close();
})();
