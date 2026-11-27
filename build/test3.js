const { chromium } = require('playwright');
const FILE = 'file:///' + encodeURI('G:/DouBaoCode/rusttide/锈潮.html');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('[ERR]', e.message));
  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(3500);
  await page.click('#btnStart');
  await page.waitForTimeout(1000);

  const q = (fn, arg) => page.evaluate(fn, arg);

  await q(() => {
    const R = window.__RT;
    R.Player.pos.set(46, 0, -35);
    R.Player.hp = 1000;
    R.Input.yaw = Math.PI;
    // 清场，避免被打断
    for (const e of R.enemies) { e.dead = true; e.group.visible = false; }
  });
  await page.waitForTimeout(500);
  console.log('before:', JSON.stringify(await q(() => {
    const R = window.__RT;
    return {
      pos: [+R.Player.pos.x.toFixed(2), +R.Player.pos.z.toFixed(2)],
      d: +Math.hypot(R.World.relays[1].pos.x - R.Player.pos.x, R.World.relays[1].pos.z - R.Player.pos.z).toFixed(2),
      prompt: document.getElementById('prompt').style.display,
      label: document.getElementById('promptLabel').textContent,
    };
  })));

  await page.keyboard.down('KeyE');
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(1000);
    console.log(i, JSON.stringify(await q(() => {
      const R = window.__RT;
      return {
        t: +R.Game.time.toFixed(2), hold: +R.World.relays[1].hold.toFixed(2),
        destroyed: R.World.relays[1].destroyed, use: R.Input.useHold,
        key: !!R.Input.keys['KeyE'], state: R.Game.state,
        pos: [+R.Player.pos.x.toFixed(2), +R.Player.pos.z.toFixed(2)],
      };
    })));
  }
  await page.keyboard.up('KeyE');
  await browser.close();
})();
