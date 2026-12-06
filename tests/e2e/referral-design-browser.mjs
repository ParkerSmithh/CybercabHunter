// Homepage Robotaxi Referrals card, the hero's Submit Referral button and the
// redesigned /referrals page, in a real browser (Chromium via Playwright) against
// the REAL Worker over an isolated in-memory database (tests/e2e/harness.mjs).
// Production is never contacted. Program states come from local fixtures only:
// awaiting launch (the migration's default), then active with submissions open,
// set through the local moderator API.
//
//   node tests/e2e/referral-design-browser.mjs [outDir]
//   PW_CHANNEL=chromium  — use the full Chromium build instead of the headless shell
import fs from 'node:fs';
import { makeApp, startServer, newContext, loadPlaywright } from './harness.mjs';
import { makeCheck } from '../helpers/env.mjs';

const pw = loadPlaywright();
if (!pw) { console.log('Playwright is not installed: skipping the browser tests.'); process.exit(0); }
const t = makeCheck();
const { check } = t;
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const shot = async (target, name, opts = {}) => { if (OUT) await target.screenshot({ path: `${OUT}/${name}.png`, ...opts }); };

const app = await makeApp();
const { server, origin } = await startServer(app);
const browser = await pw.chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : (fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}));
const pageErrors = [];
const api = async (method, p, { session, json } = {}) => {
  const headers = { Origin: 'https://cybercabhunter.com' };
  if (session) headers.Authorization = `Bearer ${session}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(origin + p, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
  let body = null; try { body = await r.json(); } catch (e) { /* none */ }
  return { status: r.status, body };
};
async function open(path, opts = {}) {
  const ctx = await newContext(browser, { origin, ...opts });
  const page = await ctx.newPage();
  const requests = [];
  page.on('pageerror', e => { if (!/maplibregl is not defined/.test(e.message)) pageErrors.push(`${path}: ${e.message}`); }); // the harness blocks the map library
  page.on('request', r => requests.push(r.url()));
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  return { ctx, page, requests };
}
// Lazy images and the fade-in sections: scroll the whole page once, then back up.
async function settle(page) {
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } scrollTo(0, 0); });
  await page.waitForTimeout(400);
}
const box = (page, sel) => page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, w: r.width, h: r.height }; });
const overflowX = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const results = [];

// ---------- 1. Awaiting launch (the migration's default) ----------
{
  const prog = await api('GET', '/api/referrals/program');
  check('fixture: the program starts awaiting launch, submissions off', prog.body.program.status === 'awaiting_launch' && prog.body.program.submissions_open === false);

  const { ctx, page, requests } = await open('/');
  await settle(page);
  const order = await page.evaluate(() => { const d = document.getElementById('cybercabDaily'), r = document.getElementById('homeReferrals'); return d.nextElementSibling === r && d.parentElement === r.parentElement; });
  check('the referral card comes directly after Cybercab Daily', order);
  const d = await box(page, '#cybercabDaily'), r = await box(page, '#homeReferrals');
  check('it sits below Daily, not beside or over it', r.y >= d.y + d.h);
  check('desktop 1440: same width and height as Daily', Math.abs(d.w - r.w) < 0.5 && Math.abs(d.h - r.h) < 0.5);
  results.push(`1440 Daily ${d.w}x${d.h}, Referrals ${r.w}x${r.h}, gap ${(r.y - d.y - d.h).toFixed(1)}`);
  const radius = await page.evaluate(() => ['cybercabDaily', 'homeReferrals'].map(id => getComputedStyle(document.getElementById(id)).borderRadius));
  check('same corner radius', radius[0] === radius[1]);
  await page.waitForFunction(() => document.getElementById('homeReferrals').dataset.status === 'awaiting_launch');
  check('status from the program settings: Awaiting official launch', (await page.textContent('#homeReferralsStatus')) === 'Awaiting official launch');
  check('it says submissions are not open', /aren.t open yet/.test(await page.textContent('#homeReferralsNote')));
  const text = await page.textContent('#homeReferrals');
  check('no invented rewards, credits, eligibility or dates', !/\$\d|credit|reward|eligib|20\d\d|launch date/i.test(text.replace('Awaiting official launch', '')));
  check('one program request, made once', requests.filter(u => u.includes('/api/referrals/program')).length === 1);
  check('the card car loads', await page.$eval('#homeReferrals .hr-car', i => i.complete && i.naturalWidth > 0));
  const btn = await box(page, '#homeReferrals .hr-btn');
  check('Explore Referrals is at least 44 px tall', btn.h >= 44);
  check('Explore Referrals goes to /referrals', (await page.getAttribute('#homeReferrals .hr-btn', 'href')) === '/referrals');

  // The hero: Submit Referral where Explore service zones was; the zones are still there.
  const hero = await page.$$eval('#hero a', as => as.map(a => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href'), h: a.getBoundingClientRect().height })));
  check('the hero has Submit Referral to /referrals', hero.some(a => a.text === 'Submit Referral' && a.href === '/referrals' && a.h >= 44));
  check('Explore service zones is gone from the hero', !hero.some(a => /service zones/i.test(a.text)));
  check('View News is unchanged', hero.some(a => a.text.endsWith('View News') && a.href === '/news'));
  check('service zones remain: the map section, the nav and the footer', await page.evaluate(() => !!document.getElementById('map') && !!document.querySelector('.site-nav a[href="infrastructure.html"]') && !!document.querySelector('footer a[href="infrastructure.html"]') && !!document.getElementById('homeZoneAustin')));
  await shot(page, 'desktop-home-hero');
  await shot(page.locator('.home-card-stack'), 'desktop-home-daily-and-referrals');

  // Keyboard: the hero button and the card button take focus and open /referrals.
  await page.focus('#heroSubmitReferral');
  check('Submit Referral is keyboard-focusable', await page.evaluate(() => document.activeElement.id === 'heroSubmitReferral'));
  await Promise.all([page.waitForURL(/\/referrals$/), page.keyboard.press('Enter')]);
  check('Submit Referral (Enter) opens /referrals', new URL(page.url()).pathname === '/referrals');
  await page.goto(origin + '/', { waitUntil: 'networkidle' });
  await page.locator('#homeReferrals .hr-btn').scrollIntoViewIfNeeded();
  await Promise.all([page.waitForURL(/\/referrals$/), page.click('#homeReferrals .hr-btn')]);
  check('Explore Referrals (click) opens /referrals', new URL(page.url()).pathname === '/referrals');
  await ctx.close();

  // The referrals page, signed out.
  const R = await open('/referrals.html');
  await settle(R.page);
  const p = R.page;
  await p.waitForFunction(() => document.getElementById('refStatus').dataset.status === 'awaiting_launch');
  check('hero: AWAITING OFFICIAL LAUNCH', (await p.textContent('#refStatusLabel')) === 'AWAITING OFFICIAL LAUNCH');
  check('hero image loads', await p.$eval('.ref-hero-img', i => i.complete && i.naturalWidth > 0));
  check('hero image has alternative text', ((await p.getAttribute('.ref-hero-img', 'alt')) || '').length > 10);
  check('before launch the hero offers status and how it works', (await p.textContent('#refHeroPrimary')) === 'See program status' && (await p.getAttribute('#refHeroPrimary', 'href')) === '#refProgram' && (await p.textContent('#refHeroSecondary')) === 'How it works');
  const track = await p.$$eval('#refTrack li', ls => ls.map(l => l.dataset.state));
  check('track: directory ready, Tesla details and submissions pending', track.join() === 'done,pending,pending');
  check('rewards stay TBD', (await p.textContent('#refStatNew')) === 'TBD' && (await p.textContent('#refStatReferrer')) === 'TBD');
  check('the empty directory explains the launch, with its art loaded', /Referrals open when Tesla launches/.test(await p.textContent('#refEmpty')) && await p.$eval('.ref-empty-art img', i => i.complete && i.naturalWidth > 0));
  check('no fictional listings', (await p.$$('.ref-card')).length === 0);
  check('How it works: Find, Use, Share', (await p.$$eval('.ref-steps h3', hs => hs.map(h => h.textContent))).join('|') === 'Find a referral|Use a referral|Share your referral');
  check('sorting: Recommended, Newest, Random', (await p.$$eval('.ref-seg [data-sort]', bs => bs.map(b => b.dataset.sort))).join() === 'recommended,newest,random');
  await p.click('.ref-seg [data-sort="newest"]');
  check('a sort button switches', (await p.getAttribute('.ref-seg [data-sort="newest"]', 'aria-pressed')) === 'true');
  check('FAQ: 13 questions, none about the app', (await p.$$('#refFaq details')).length === 13 && !/CybercabHunter app|Home screen/.test(await p.textContent('#refFaq')));
  await p.click('#refFaq details:first-of-type summary');
  check('an FAQ answer opens', await p.$eval('#refFaq details:first-of-type', d => d.open));
  check('the independence disclosure stays', /not affiliated with, endorsed by or sponsored by Tesla/.test(await p.textContent('.ref-legal')));
  check('signed out: Sign in to post', (await p.textContent('#refMineBody')).includes('Sign in to post'));
  check('the title is just the brand', (await p.title()) === 'CybercabHunter');
  await shot(p, 'desktop-referrals-prelaunch-full', { fullPage: true });
  await R.ctx.close();

  // Signed in, before launch: the post button is disabled and the server refuses.
  const S = await open('/referrals.html', { session: 's-alice' });
  await S.page.waitForSelector('#refPost');
  check('signed in before launch: Post your referral is disabled', await S.page.$eval('#refPost', b => b.disabled));
  const refused = await api('POST', '/api/referrals', { session: 's-alice', json: { code: 'LOCALTEST1' } });
  check('the server still refuses a pre-launch submission', refused.status >= 400 && refused.body && refused.body.error === 'submissions_closed');
  await shot(S.page.locator('.ref-grid'), 'desktop-referrals-prelaunch-signed-in');
  await S.ctx.close();
}

// ---------- 2. Responsive sweep (awaiting launch) ----------
for (const [w, h, mobile, name] of [[1920, 1080], [1440, 900], [1280, 800], [1100, 800], [1024, 768], [820, 1180, true], [768, 1024, true], [600, 900, true], [390, 844, true], [375, 667, true], [320, 640, true], [844, 390, true, 'landscape']]) {
  const label = name ? `${w}x${h} ${name}` : `${w}`;
  const H = await open('/', { width: w, height: h, mobile: !!mobile });
  await settle(H.page);
  const d = await box(H.page, '#cybercabDaily'), r = await box(H.page, '#homeReferrals');
  const clipped = await H.page.$$eval('#homeReferrals *', els => els.filter(e => { const s = getComputedStyle(e); return (s.overflow === 'hidden' || s.textOverflow === 'ellipsis') && e.scrollHeight > e.clientHeight + 1; }).length);
  const btn = await box(H.page, '#homeReferrals .hr-btn');
  const inside = btn.x >= r.x - 0.5 && btn.x + btn.w <= r.x + r.w + 0.5 && btn.y >= r.y - 0.5 && btn.y + btn.h <= r.y + r.h + 0.5;
  const textOverCar = await H.page.evaluate(() => { const c = document.querySelector('#homeReferrals .hr-car').getBoundingClientRect(), b = document.querySelector('#homeReferrals .hr-btn').getBoundingClientRect(); return !(b.right <= c.left || b.left >= c.right || b.bottom <= c.top || b.top >= c.bottom) && innerWidth >= 640 ? 'button over car (intended)' : ''; });
  const homeOver = await overflowX(H.page);
  check(`${label}: homepage has no horizontal overflow`, !homeOver);
  check(`${label}: the referral card is below Daily with nothing clipped`, r.y >= d.y + d.h && clipped === 0);
  check(`${label}: Explore Referrals inside the card, 44 px`, inside && btn.h >= 44);
  if (w >= 1024 && !mobile) check(`${label}: same size as Daily`, Math.abs(d.w - r.w) < 0.5 && Math.abs(d.h - r.h) < 0.5);
  results.push(`${label}: Daily ${d.w.toFixed(0)}x${d.h.toFixed(1)}, Referrals ${r.w.toFixed(0)}x${r.h.toFixed(1)}${textOverCar ? '' : ''}`);
  if ([390, 320].includes(w) || name) await shot(H.page.locator('.home-card-stack'), `home-cards-${w}${name ? '-' + name : ''}`);
  if (w === 390) await shot(H.page, 'mobile-home-hero');
  await H.ctx.close();

  const R = await open('/referrals.html', { width: w, height: h, mobile: !!mobile });
  await settle(R.page);
  const refOver = await overflowX(R.page);
  const heroBtns = await R.page.$$eval('.ref-hero-actions .ref-btn', bs => bs.map(b => b.getBoundingClientRect()).map(r => ({ h: r.height, w: r.width, right: r.right })));
  const overlap = await R.page.evaluate(() => { const t = document.querySelector('.ref-title').getBoundingClientRect(), s = document.querySelector('.ref-sub').getBoundingClientRect(); return t.bottom > s.top + 1; });
  check(`${label}: /referrals has no horizontal overflow`, !refOver);
  check(`${label}: hero buttons are 44 px or taller and on screen`, heroBtns.every(b => b.h >= 44 && b.right <= w + 0.5));
  check(`${label}: the title doesn't run into the description`, !overlap);
  if ([390, 320].includes(w) || name) await shot(R.page, `referrals-${w}${name ? '-' + name : ''}-full`, { fullPage: true });
  await R.ctx.close();
}

// ---------- 3. Light theme: the hero keeps its dark scrim and light text ----------
{
  const R = await open('/referrals.html');
  await R.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  const color = await R.page.$eval('.ref-title', el => getComputedStyle(el).color);
  check('light theme, desktop: the hero title stays white over its scrim', color === 'rgb(255, 255, 255)');
  check('light theme: no horizontal overflow', !(await overflowX(R.page)));
  await shot(R.page, 'desktop-referrals-light-hero');
  await R.ctx.close();
}

// ---------- 4. Active, submissions open (local fixture via the moderator API) ----------
{
  const set = await api('PUT', '/api/moderation/referrals/settings', { session: 's-mod', json: { status: 'active', submissions_enabled: true, allowed_domains: ['ref.example-tesla.test'], code_hint: 'Test codes only (local).' } });
  check('fixture: the local moderator activates the program', set.status === 200);
  const H = await open('/');
  await H.page.locator('#homeReferrals').scrollIntoViewIfNeeded();
  await H.page.waitForFunction(() => document.getElementById('homeReferrals').dataset.status === 'active');
  check('the homepage card follows: Program active', (await H.page.textContent('#homeReferralsStatus')) === 'Program active');
  check('…and says submissions are open', /Submissions are open/.test(await H.page.textContent('#homeReferralsNote')));
  await shot(H.page.locator('.home-card-stack'), 'desktop-home-cards-active');
  await H.ctx.close();

  const S = await open('/referrals.html', { session: 's-alice' });
  await S.page.waitForSelector('#refPost:not([disabled])');
  check('active: the hero offers the directory and posting', (await S.page.textContent('#refHeroPrimary')) === 'Browse referrals' && (await S.page.textContent('#refHeroSecondary')) === 'Post your referral' && (await S.page.getAttribute('#refHeroSecondary', 'href')) === '#refMine');
  check('active: the track shows all three done', (await S.page.$$eval('#refTrack li', ls => ls.map(l => l.dataset.state))).join() === 'done,done,done');
  await S.page.click('#refPost');
  await S.page.fill('#refFormCode', 'LOCALTEST1');
  await S.page.click('#refFormSubmit');
  await S.page.waitForSelector('#refMine .ref-code');
  check('signed in: a (fictional, local) referral posts and shows in My Referral', (await S.page.textContent('#refMine .ref-code')) === 'LOCALTEST1');
  await S.page.waitForSelector('.ref-card');
  check('the directory card has copy and report', !!(await S.page.$('.ref-card [data-copy="code"]')) && !!(await S.page.$('.ref-card [data-report]')));
  check('edit, share and delete stay in My Referral', !!(await S.page.$('#refEdit')) && !!(await S.page.$('#refShare')) && !!(await S.page.$('#refDelete')));
  const second = await api('POST', '/api/referrals', { session: 's-alice', json: { code: 'LOCALTEST2' } });
  check('one active listing per account still holds', second.status >= 400 && second.body.error === 'already_active');
  await S.page.evaluate(() => scrollTo(0, 0)); await S.page.waitForTimeout(300);
  await shot(S.page, 'desktop-referrals-active-full', { fullPage: true });
  await S.ctx.close();

  const M = await open('/referrals.html', { session: 's-alice', width: 390, height: 844, mobile: true });
  await settle(M.page);
  check('active, 390: no horizontal overflow', !(await overflowX(M.page)));
  await shot(M.page, 'mobile-referrals-active-full', { fullPage: true });
  await M.ctx.close();

  const mod = await api('GET', '/api/moderation/referrals/settings', { session: 's-mod' });
  check('moderation still reads the settings', mod.status === 200);
  const Mo = await open('/moderation.html', { session: 's-mod' });
  check('the moderation page still loads', (await Mo.page.title()) === 'CybercabHunter');
  await Mo.ctx.close();
}

check('no page errors', pageErrors.length === 0);
if (pageErrors.length) console.log(pageErrors.join('\n'));
if (OUT) fs.writeFileSync(`${OUT}/measurements.txt`, results.join('\n') + '\n');
console.log(results.join('\n'));
await browser.close();
server.close();
t.finish();
