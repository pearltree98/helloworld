// Opens dist/chord-finder.html from disk (file://) in headless Chromium with
// every network request blocked, emulating an Android phone, and exercises it:
// demo analysis, a user file, PNG/TXT export, and the mic tab's message.
//
//   node tools/check-offline.cjs [audio file to upload] [output dir] [--video]
//
// --video also records the play-along video (takes as long as the song).
//
// Needs Playwright with Chromium (preinstalled in many CI images).

const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const args = process.argv.slice(2);
  const wantVideo = args.includes('--video');
  const [upload, outDir = path.join(__dirname, '..', 'dist')] = args.filter((a) => !a.startsWith('--'));
  const file = 'file://' + path.resolve(__dirname, '..', 'dist', 'chord-finder.html');
  // A UTF-8 locale, as on real devices; without it Chromium drops Korean download names.
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
  const blocked = [];
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('file:') || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  await ctx.addInitScript(() => {
    const W = window.Worker;
    window.__workers = { made: 0, failed: 0 };
    window.Worker = function (...a) {
      const w = new W(...a);
      window.__workers.made++;
      w.addEventListener('error', () => window.__workers.failed++);
      return w;
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(file);
  await page.waitForFunction(() => document.querySelectorAll('.bar').length > 0, null, { timeout: 30000 });
  const bars = () => page.$$eval('.bar', (els) => els.map((e) => [...e.querySelectorAll('.c')].map((c) => c.textContent).join(' ')).join(' | '));
  console.log('demo  :', await page.textContent('#status'));
  console.log('        ', await bars());
  console.log('worker:', JSON.stringify(await page.evaluate(() => window.__workers)));
  console.log('width :', await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]));
  await page.screenshot({ path: path.join(outDir, 'offline-phone.png') });

  if (upload) {
    await page.setInputFiles('#pick', upload);
    await page.waitForFunction(() => /분석/.test(document.querySelector('#status').textContent) && !/데모/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
    console.log('upload:', await page.textContent('#status'));
    console.log('        ', await page.textContent('#meta'));
    console.log('        ', await bars());
  }
  const saved = [];
  page.on('download', async (dl) => {
    const to = path.join(outDir, 'export-' + dl.suggestedFilename());
    await dl.saveAs(to);
    saved.push(to);
    console.log(`export: ${dl.suggestedFilename()} (${fs.statSync(to).size} bytes)`);
  });
  await page.click('#save');
  await page.waitForFunction(() => /저장/.test(document.querySelector('#save').textContent));
  await page.click('#saveImg');
  await page.waitForFunction(() => /저장/.test(document.querySelector('#saveImg').textContent), null, { timeout: 30000 });
  if (wantVideo) {
    const dur = await page.evaluate(() => document.querySelector('#audio').duration || 60);
    await page.click('#makeVideo');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(outDir, 'offline-video-making.png') });
    await page.waitForFunction(() => /완성|못했|지원하지/.test(document.querySelector('#vstatus').textContent), null, { timeout: (dur + 60) * 1000 });
    console.log('video :', await page.textContent('#vstatus'));
    await page.waitForTimeout(1500);
  }
  await page.click('#tab-live');
  console.log('mic   :', await page.textContent('#micWarn'), '| button disabled:', await page.isDisabled('#micBtn'));
  console.log('blocked network requests:', blocked.length ? blocked : 'none');
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
