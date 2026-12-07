// The /referrals hero photo at laptop and ultrawide sizes, and the empty-state car,
// in a real browser against the local Worker (tests/e2e/harness.mjs). Production is
// never contacted.
//   - Laptops: the ROBOTAXI REFERRALS heading never covers the Cybercab.
//   - Wide screens (up to 3440×1440): the photo is shown whole, never upscaled past
//     its file, so it isn't blown up and cropped to a slice.
//   - The pre-launch empty state shows CybercabFlipped (as WebP).
//
//   node tests/e2e/referral-hero-browser.mjs
//   PW_CHANNEL=chromium  — use the full Chromium build instead of the headless shell
import fs from 'node:fs';
import { makeApp, startServer, newContext, loadPlaywright } from './harness.mjs';
import { makeCheck } from '../helpers/env.mjs';

const pw = loadPlaywright();
if (!pw) { console.log('Playwright is not installed: skipping the browser tests.'); process.exit(0); }
const t = makeCheck();
const { check } = t;
const app = await makeApp();
const { server, origin } = await startServer(app);
const browser = await pw.chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : (fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}));

// Where the car is in robotaxi-night-*.webp: about 42%–93.5% across, 29%–63% down.
const measure = page => page.evaluate(() => {
  const img = document.querySelector('.ref-hero-img');
  const ir = img.getBoundingClientRect();
  const s = Math.max(ir.width / img.naturalWidth, ir.height / img.naturalHeight);
  const rw = img.naturalWidth * s, rh = img.naturalHeight * s;
  const pos = getComputedStyle(img).objectPosition.split(' ').map(v => parseFloat(v) / 100);
  const ox = ir.left + (ir.width - rw) * pos[0], oy = ir.top + (ir.height - rh) * pos[1];
  const car = { left: ox + rw * 0.42, right: ox + rw * 0.935, top: oy + rh * 0.29, bottom: oy + rh * 0.63 };
  const textRight = el => { const rg = document.createRange(); rg.selectNodeContents(el); return Math.max(...[...rg.getClientRects()].map(r => r.right)); };
  // The rest of the hero text: the eyebrow and paragraph by their text, the status and buttons by their boxes.
  const others = [textRight(document.querySelector('.ref-eyebrow')), textRight(document.querySelector('.ref-sub')), document.querySelector('.ref-status').getBoundingClientRect().right, ...[...document.querySelectorAll('.ref-hero-actions > *')].map(e => e.getBoundingClientRect().right)];
  const visW = Math.min(ir.right, innerWidth) - Math.max(ir.left, 0); // the part of the photo box on screen
  return { scale: s * img.naturalWidth / 1536, shown: (visW * ir.height) / (rw * rh), gap: car.left - textRight(document.querySelector('.ref-title')), textGap: car.left - Math.max(...others),
    stacked: getComputedStyle(img).position === 'relative',
    whole: car.left >= ir.left - 1 && car.right <= Math.min(ir.right, innerWidth) + 1 && car.top >= ir.top - 1 && car.bottom <= ir.bottom + 1,
    overflow: document.documentElement.scrollWidth > innerWidth + 1 };
});

// Includes sizes around 1024×768 and zoom/scaling equivalents (as the CSS viewports they
// produce): 1366×768 at 125% = 1093×614, 1280×800 at 120% zoom = 1067×667.
for (const [w, h] of [[1280, 800], [1440, 900], [1512, 982], [1728, 1117], [1920, 1080], [2560, 1440], [3440, 1440], [1024, 768], [1024, 1000], [1060, 795], [1093, 614], [1067, 667], [1180, 820], [1366, 768], [1309, 818], [1600, 1000]]) {
  const ctx = await newContext(browser, { origin, width: w, height: h });
  const page = await ctx.newPage();
  await page.goto(origin + '/referrals.html', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const i = document.querySelector('.ref-hero-img'); return i.complete && i.naturalWidth > 0; });
  const m = await measure(page);
  check(w >= 1280 ? `${w}×${h}: the Cybercab sits 40–70 px after the heading (gap ${Math.round(m.gap)} px)` : `${w}×${h}: the heading stays clear of the Cybercab (gap ${Math.round(m.gap)} px)`, w >= 1280 ? m.gap >= 40 && m.gap <= 70 : m.gap >= 0);
  check(`${w}×${h}: the rest of the hero text stays clear of the car too (gap ${Math.round(m.textGap)} px)`, m.textGap >= 0);
  check(`${w}×${h}: the whole car is on screen`, m.whole);
  // 1024–1279 landscape: the photo sits 5% further right (street beyond the car's rear).
  check(`${w}×${h}: the photo isn't upscaled (${m.scale.toFixed(2)}× its file) or cropped (${Math.round(m.shown * 100)}% shown)`, m.scale <= 1 && m.shown >= (w >= 1280 ? 0.99 : 0.94));
  check(`${w}×${h}: no horizontal overflow`, !m.overflow);
  await ctx.close();
}

// Portrait tablets, and everything under 1024 px wide (landscape phones, 1024×768 at 110%
// zoom = 931×698), stack the photo above the text, with the whole car in it.
for (const [w, h] of [[820, 1180], [1024, 1366], [931, 698], [844, 390]]) {
  const ctx = await newContext(browser, { origin, width: w, height: h, mobile: h < 500 });
  const page = await ctx.newPage();
  await page.goto(origin + '/referrals.html', { waitUntil: 'networkidle' });
  const stacked = await page.evaluate(() => { const i = document.querySelector('.ref-hero-img').getBoundingClientRect(), t = document.querySelector('.ref-title').getBoundingClientRect(); return getComputedStyle(document.querySelector('.ref-hero-img')).position === 'relative' && t.top >= i.top + i.height * 0.75; });
  await page.waitForFunction(() => { const i = document.querySelector('.ref-hero-img'); return i.complete && i.naturalWidth > 0; });
  const m = await measure(page);
  check(`${w}×${h}: the photo sits above the heading`, stacked);
  check(`${w}×${h}: the whole car is in the stacked photo`, m.whole);
  check(`${w}×${h}: no horizontal overflow`, !m.overflow);
  await ctx.close();
}

for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await newContext(browser, { origin, width: w, height: h, mobile: w < 768 });
  const page = await ctx.newPage();
  await page.goto(origin + '/referrals.html', { waitUntil: 'networkidle' });
  await page.locator('#refEmpty').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => { const i = document.querySelector('.ref-empty-art img'); return i && i.complete && i.naturalWidth > 0; });
  check(`${w}: the empty state shows CybercabFlipped`, /cybercab-flipped-(300|525)\.webp$/.test(await page.$eval('.ref-empty-art img', i => i.currentSrc)));
  if (w < 768) check('390: the phone layout keeps the photo above the text, full width', await page.$eval('.ref-hero-img', i => i.getBoundingClientRect().width === innerWidth && getComputedStyle(i).position === 'relative'));
  await ctx.close();
}

await browser.close();
server.close();
t.finish();
