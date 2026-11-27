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
  page.on('pageerror', e => logs.push(`[PAGEERROR] ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`));

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(4000);

  const diag = await page.evaluate(() => {
    const ld = document.getElementById('loading');
    return {
      loadText: document.getElementById('loadText').textContent,
      loadingClass: ld ? ld.className : '(removed)',
      loadingVisible: ld ? getComputedStyle(ld).visibility : 'n/a',
      hasRT: !!window.__RT,
      state: window.__RT ? window.__RT.Game.state : null,
      canvasSize: [document.getElementById('gl').width, document.getElementById('gl').height],
    };
  });
  console.log('DIAG', JSON.stringify(diag, null, 1));
  console.log('--- console ---');
  console.log(logs.join('\n') || '(none)');
  await page.screenshot({ path: OUT + 'shot-title.png' });
  await browser.close();
})();
