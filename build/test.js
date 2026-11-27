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
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message}\n${(e.stack || '').split('\n').slice(0, 5).join('\n')}`));

  const t0 = Date.now();
  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  console.log('boot ms:', Date.now() - t0);

  const info = await page.evaluate(() => {
    const R = window.__RT;
    const ld = document.getElementById('loading');
    return {
      state: R.Game.state,
      loading: ld ? ld.className : 'removed',
      colliders: R.World.colliders.length,
      relays: R.World.relays.length,
      pickups: R.World.pickups.length,
      calls: R.renderer.info.render.calls,
      tris: R.renderer.info.render.triangles,
      progs: R.renderer.info.programs.length,
      memTex: R.renderer.info.memory.textures,
    };
  });
  console.log('scene:', JSON.stringify(info));
  await page.screenshot({ path: OUT + 'shot-title.png' });

  await page.click('#btnStart');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: OUT + 'shot-play1.png' });

  const s1 = await page.evaluate(() => {
    const R = window.__RT;
    return {
      state: R.Game.state, enemies: R.enemies.length,
      pos: [+R.Player.pos.x.toFixed(1), +R.Player.pos.z.toFixed(1)],
      yaw: +R.Player.yaw.toFixed(2), hp: R.Player.hp,
      calls: R.renderer.info.render.calls, tris: R.renderer.info.render.triangles,
    };
  });
  console.log('after start:', JSON.stringify(s1));

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2500);
  await page.keyboard.up('KeyW');
  await page.mouse.move(640, 360);
  await page.mouse.move(820, 360, { steps: 12 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: OUT + 'shot-play2.png' });

  const s2 = await page.evaluate(() => {
    const R = window.__RT;
    return {
      pos: [+R.Player.pos.x.toFixed(1), +R.Player.pos.y.toFixed(1), +R.Player.pos.z.toFixed(1)],
      yaw: +R.Player.yaw.toFixed(2), ammo: R.Player.ammo,
      alive: R.enemies.filter(e => !e.dead).length,
    };
  });
  console.log('after move:', JSON.stringify(s2));

  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + 'shot-play3.png' });

  const s3 = await page.evaluate(() => {
    const R = window.__RT;
    return { ammo: R.Player.ammo, shots: R.Player.shots, hits: R.Player.hits, hp: R.Player.hp, alive: R.enemies.filter(e => !e.dead).length };
  });
  console.log('after fire:', JSON.stringify(s3));

  const fps = await page.evaluate(() => new Promise(res => {
    let n = 0; const t = performance.now();
    (function tick() { n++; if (performance.now() - t < 1500) requestAnimationFrame(tick); else res(+(n / ((performance.now() - t) / 1000)).toFixed(1)); })();
  }));
  console.log('fps(swiftshader):', fps);

  console.log('--- console ---');
  console.log(logs.slice(0, 30).join('\n') || '(none)');
  await browser.close();
})();
