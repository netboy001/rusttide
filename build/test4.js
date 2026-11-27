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
  page.on('console', m => { if (m.type() !== 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`));

  const q = (fn, arg) => page.evaluate(fn, arg);
  const dump = () => console.log('--- console ---\n' + (logs.join('\n') || '(clean)'));
  const j = (o) => JSON.stringify(o);

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(3500);
  await page.click('#btnStart');
  await page.waitForTimeout(1200);

  /* 1. 集装箱是否全部落地（实例矩阵 Y 必须是 CONT_H/2 + k*CONT_H） */
  console.log('containers:', j(await q(() => {
    const R = window.__RT;
    let bad = 0, total = 0, minY = 99;
    R.scene.traverse(o => {
      if (o.isInstancedMesh && o.geometry && Math.abs(o.geometry.parameters.width - 12.19) < 0.01) {
        const m = new THREE.Matrix4();
        total = o.count;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          const y = m.elements[13];
          minY = Math.min(minY, y);
          const k = (y - 1.295) / 2.59;
          if (Math.abs(k - Math.round(k)) > 0.02) bad++;
        }
      }
    });
    return { total, bad, minY: +minY.toFixed(3) };
  })));

  /* 2. 音乐是否启动、雨声是否已移除 */
  console.log('audio:', j(await q(() => ({
    music: !!window.__RT.Snd.music,
    musicLevel: window.__RT.Snd.mIntensity,
    timer: !!window.__RT.Snd.mTimer,
    rainG: window.__RT.Snd.rainG === null || window.__RT.Snd.rainG === undefined,
    state: window.__RT.Snd.ctx && window.__RT.Snd.ctx.state
  }))));

  /* 3. 物资点数量 */
  console.log('loot:', j(await q(() => window.__RT.World.loot.map(l => ({
    idx: l.idx, name: l.name, x: +l.pos.x.toFixed(1), z: +l.pos.z.toFixed(1), looted: l.looted
  })))));

  /* 4. 中继站未切断时撤离应被拒绝（物资点不参与撤离判定） */
  await q(() => { window.__RT.Player.pos.set(0, 0, 84); window.__RT.Player.hp = 100; });
  await page.waitForTimeout(1200);
  console.log('exfil before relays:', j(await q(() => ({
    state: window.__RT.Game.state, relays: window.__RT.Game.relaysDown,
    looted: window.__RT.Game.looted,
    hud: document.getElementById('obj-EXFIL').querySelector('.obj-state').textContent
  }))));

  /* 5. 切断三座中继站 */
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
    return q((i) => ({ destroyed: window.__RT.World.relays[i].destroyed, down: window.__RT.Game.relaysDown }), idx);
  }
  console.log('relay A:', j(await cutRelay(0, -44, -13)));
  console.log('relay B:', j(await cutRelay(1, 46, -35)));
  console.log('relay C:', j(await cutRelay(2, -18, 47)));

  /* 6. 切断后撤离（物资点可选，不影响门禁） */
  await q(() => { window.__RT.Player.pos.set(0, 0, 84); window.__RT.Player.hp = 100; });
  await page.waitForTimeout(1200);
  console.log('exfil after relays:', j(await q(() => ({
    state: window.__RT.Game.state, relays: window.__RT.Game.relaysDown,
    rating: document.getElementById('winRating').textContent,
    pts: document.getElementById('winPoints').textContent
  }))));
  await page.screenshot({ path: OUT + 'shot-win.png' });

  /* 7. 重开并测试攀爬 */
  await page.click('#btnAgain');
  await page.waitForTimeout(1500);
  const climb = await q(() => {
    const R = window.__RT;
    // 找一个 2 层高的集装箱垛
    let target = null;
    for (const b of R.World.colliders) {
      if (b.y1 > 2 && b.y1 < 3.2 && b.x1 - b.x0 > 10) { target = b; break; }
    }
    if (!target) return { err: 'no container' };
    const cx = (target.x0 + target.x1) / 2, cz = (target.z0 + target.z1) / 2;
    R.Player.pos.set(cx, 0, target.z1 + 1.2);
    R.Player.vel.set(0, 0, 0);
    R.Player.hp = 100;
    R.Input.yaw = 0;                // 朝 -Z（面向箱体）
    R.Input.pitch = 0;
    return { bx: +cx.toFixed(1), bz: +cz.toFixed(1), top: +target.y1.toFixed(2), px: +R.Player.pos.x.toFixed(1), pz: +R.Player.pos.z.toFixed(1) };
  });
  console.log('climb setup:', j(climb));
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(300);
  console.log('climb target:', j(await q(() => {
    const c = window.__RT.Player.climb;
    if (!c) return null;
    return { sx: +c.sx.toFixed(2), sy: +c.sy.toFixed(2), sz: +c.sz.toFixed(2), ex: +c.ex.toFixed(2), ey: +c.ey.toFixed(2), ez: +c.ez.toFixed(2), t: +c.t.toFixed(2) };
  })));
  await page.waitForTimeout(200);
  console.log('climbing:', j(await q(() => ({ active: !!window.__RT.Player.climb, y: +window.__RT.Player.pos.y.toFixed(2), z: +window.__RT.Player.pos.z.toFixed(2) }))));
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(400);
    console.log('  t+' + (i + 1) * 0.4 + 's', j(await q(() => {
      const R = window.__RT, c = R.Player.climb;
      return {
        active: !!c, ct: c ? +c.t.toFixed(2) : null,
        y: +R.Player.pos.y.toFixed(2), z: +R.Player.pos.z.toFixed(2),
        ground: R.Player.onGround, dead: R.Player.dead, state: R.Game.state,
        nCol: R.World.colliders.length
      };
    })));
  }
  console.log('after climb:', j(await q(() => ({
    active: !!window.__RT.Player.climb, y: +window.__RT.Player.pos.y.toFixed(2),
    onGround: window.__RT.Player.onGround, x: +window.__RT.Player.pos.x.toFixed(1), z: +window.__RT.Player.pos.z.toFixed(1)
  }))));
  await page.screenshot({ path: OUT + 'shot-climb.png' });

  /* 8. 灵敏度滑块 */
  console.log('sens before:', j(await q(() => ({ sens: window.__RT.Input.sens, val: document.getElementById('sensRange').value }))));
  await q(() => { document.getElementById('sensRange').value = '1'; document.getElementById('sensRange').dispatchEvent(new Event('input')); });
  await page.waitForTimeout(200);
  console.log('sens max:', j(await q(() => ({ sens: +window.__RT.Input.sens.toFixed(6), label: document.getElementById('sensVal').textContent }))));
  await q(() => { document.getElementById('sensRange').value = '0'; document.getElementById('sensRange').dispatchEvent(new Event('input')); });
  await page.waitForTimeout(200);
  console.log('sens zero:', j(await q(() => ({ sens: +window.__RT.Input.sens.toFixed(6), label: document.getElementById('sensVal').textContent }))));

  dump();
  await browser.close();
})();
