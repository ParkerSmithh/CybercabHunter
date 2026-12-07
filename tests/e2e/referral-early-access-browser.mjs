// Moderator early access on /referrals, in a real browser (Chromium via Playwright)
// against the REAL Worker over an isolated in-memory database (tests/e2e/harness.mjs).
// Production is never contacted; the program stays awaiting launch (the migration's
// default) with submissions off. Fictional codes only.
//
//   node tests/e2e/referral-early-access-browser.mjs [outDir]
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
async function open(opts = {}) {
  const ctx = await newContext(browser, { origin, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.goto(origin + '/referrals.html', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !/Loading/.test(document.getElementById('refMineBody').textContent));
  return { ctx, page };
}
const visible = (page, sel) => page.isVisible(sel);
// The removed moderator early-access badge and message must not appear anywhere.
const noLabel = async page => !(await page.$('.ref-early, .ref-early-badge, #refFormEarly')) && !/Moderator Early Access|As a moderator, you can submit/.test(await page.textContent('body'));
const program = async () => (await (await fetch(origin + '/api/referrals/program')).json()).program;
const contrast = (page, sel) => page.$eval(sel, el => {
  const parse = c => { const p = c.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const lum = c => c.slice(0, 3).reduce((s, v, i) => { v /= 255; v = v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return s + [0.2126, 0.7152, 0.0722][i] * v; }, 0);
  const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } }
  let bg = [255, 255, 255, 1]; for (let i = stack.length - 1; i >= 0; i--) bg = over(stack[i], bg);
  const a = lum(over(parse(getComputedStyle(el).color), bg)), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});

console.log('1. Before any listing: signed out, a regular user');
{
  const S = await open();
  check('signed out: no early-access label, sign-in prompt, no form button', !(await S.page.$('.ref-early, .ref-early-badge')) && (await visible(S.page, '#refSignIn')) && !(await S.page.$('#refPost')));
  check('the empty directory shows CybercabFlipped', await S.page.isVisible('.ref-empty-art img'));
  check('no pre-launch listings note when there are no listings', !(await visible(S.page, '#refPrelaunch')));
  await S.ctx.close();
  const A = await open({ session: 's-alice' });
  check('regular user: "Post your referral" is disabled', await A.page.$eval('#refPost', b => b.disabled));
  check('regular user: no Moderator Early Access note anywhere', (await A.page.$$('.ref-early-badge')).length === 0 && !/Moderator Early Access/.test(await A.page.textContent('main')));
  check('regular user: the hero still says awaiting launch', /AWAITING OFFICIAL LAUNCH/.test(await A.page.textContent('#refStatusLabel')));
  await A.ctx.close();
}

console.log('2. A moderator posts early');
{
  const M = await open({ session: 's-mod' });
  check('moderator: no early-access badge or message in My Referral', await noLabel(M.page));
  check('moderator: the ordinary posting text shows', /Share your Tesla Robotaxi referral with riders\./.test(await M.page.textContent('#refMineBody')));
  check('moderator: "Post your referral" is enabled', !(await M.page.$eval('#refPost', b => b.disabled)));
  await shot(M.page.locator('#refMine'), 'desktop-moderator-my-referral-empty');
  await M.page.click('#refPost');
  check('the form opens, with no early-access badge or message', (await visible(M.page, '#refFormDialog')) && await noLabel(M.page));
  check('the form starts with its title, then the usual instructions', await M.page.$eval('#refFormTitle', h => h.nextElementSibling.classList.contains('ref-muted')));
  check('the link field stays disabled (no official domain configured)', await M.page.$eval('#refFormLink', i => i.disabled));
  await shot(M.page.locator('#refFormDialog'), 'desktop-moderator-form');
  await M.page.fill('#refFormCode', 'modearly1');
  await M.page.click('#refFormSubmit');
  await M.page.waitForSelector('#refMineBody .ref-code');
  check('posted: My Referral shows the code, with no early-access label', (await M.page.textContent('#refMineBody .ref-code')) === 'MODEARLY1' && await noLabel(M.page));
  check('My Referral starts with the code (no leftover container or gap)', await M.page.$eval('#refMineBody', b => b.firstElementChild.classList.contains('ref-code')));
  await M.page.waitForSelector('#refCards .ref-card');
  check('it appears in the directory, and the pre-launch note shows above it', (await M.page.$$('#refCards .ref-card')).length === 1 && await visible(M.page, '#refPrelaunch'));
  check('the hero still says awaiting launch; the empty message is gone', /AWAITING OFFICIAL LAUNCH/.test(await M.page.textContent('#refStatusLabel')) && !(await visible(M.page, '#refEmpty')));
  check('the program API: still awaiting launch, submissions off', (await program()).status === 'awaiting_launch' && (await program()).submissions_open === false);
  await shot(M.page.locator('#refMine'), 'desktop-moderator-my-referral-listed');
  // Edit
  await M.page.click('#refEdit');
  check('edit opens with no early-access label', (await visible(M.page, '#refFormDialog')) && await noLabel(M.page));
  await M.page.fill('#refFormCode', 'MODEARLY2');
  await M.page.click('#refFormSubmit');
  await M.page.waitForFunction(() => document.querySelector('#refMineBody .ref-code')?.textContent === 'MODEARLY2');
  check('edited', true);
  // Delete and replace
  await M.page.click('#refDelete');
  await M.page.click('#refDeleteConfirm');
  await M.page.waitForSelector('#refPost');
  check('deleted: the form button is back, enabled', !(await M.page.$eval('#refPost', b => b.disabled)));
  await M.page.click('#refPost');
  await M.page.fill('#refFormCode', 'MODEARLY3');
  await M.page.click('#refFormSubmit');
  await M.page.waitForFunction(() => document.querySelector('#refMineBody .ref-code')?.textContent === 'MODEARLY3');
  check('replaced', true);
  await M.page.waitForFunction(() => [...document.querySelectorAll('#refCards .ref-code')].map(x => x.textContent).join() === 'MODEARLY3');
  check('the directory shows only the replacement', true);
  check('the moderator keeps the ⋯ menu on cards', (await M.page.$$('#refCards .ref-mod')).length === 1);
  await M.page.evaluate(() => document.getElementById('refDirectory').scrollIntoView());
  await shot(M.page, 'desktop-moderator-directory', { fullPage: false });
  // Light theme
  await M.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  check('light theme: still no early-access label', await noLabel(M.page));
  const cp = await contrast(M.page, '#refMineBody .ref-note');
  check(`light theme: My Referral text is at least 4.5:1 (${cp.toFixed(2)}:1)`, cp >= 4.5);
  await M.page.evaluate(() => document.getElementById('refMine').scrollIntoView({ block: 'center' }));
  await shot(M.page.locator('#refMine'), 'desktop-moderator-my-referral-light');
  check('no horizontal overflow (moderator, desktop)', !(await M.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  await M.ctx.close();
}

console.log('3. Everyone else sees the listing, not the privilege');
{
  const S = await open();
  await S.page.waitForSelector('#refCards .ref-card');
  check('signed out: the moderator\'s referral is listed, with Copy code', (await S.page.textContent('#refCards .ref-code')) === 'MODEARLY3' && !!(await S.page.$('#refCards [data-copy="code"]')));
  check('signed out: the pre-launch note explains these are not Tesla-confirmed', (await visible(S.page, '#refPrelaunch')) && /hasn't officially launched/.test(await S.page.textContent('#refPrelaunch')));
  check('signed out: no moderator menu, no early-access note', (await S.page.$$('.ref-mod')).length === 0 && (await S.page.$$('.ref-early-badge')).length === 0);
  await S.page.evaluate(() => document.getElementById('refDirectory').scrollIntoView());
  await shot(S.page, 'desktop-signed-out-directory');
  await S.ctx.close();
  const A = await open({ session: 's-alice' });
  await A.page.waitForSelector('#refCards .ref-card');
  check('regular user: sees and can copy the referral', !!(await A.page.$('#refCards [data-copy="code"]')));
  await A.page.click('#refCards [data-copy="code"]');
  check('copying shows a confirmation', await A.page.waitForSelector('text=Code copied', { timeout: 3000 }).then(() => true).catch(() => false));
  check('regular user: still cannot post, no early-access note', (await A.page.$eval('#refPost', b => b.disabled)) && (await A.page.$$('.ref-early-badge')).length === 0);
  check('regular user: can open Report on it', await A.page.$('#refCards [data-report]').then(b => b.click()).then(() => A.page.isVisible('#refReportDialog')));
  await A.page.keyboard.press('Escape');
  await A.page.evaluate(() => document.getElementById('refMine').scrollIntoView({ block: 'center' }));
  await shot(A.page.locator('#refMine'), 'desktop-regular-user-my-referral');
  const forced = await A.page.evaluate(async () => (await fetch('/api/referrals', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer s-alice' }, body: JSON.stringify({ code: 'ALICEHAX1', moderator: true, early_access: true }) })).status);
  check('regular user: a direct API call from the page is refused (403)', forced === 403);
  await A.ctx.close();
}

console.log('4. Phones');
{
  const M = await open({ session: 's-mod', width: 390, height: 844, mobile: true });
  check('390, moderator: the code shows with no early-access label, no horizontal overflow', (await visible(M.page, '#refMineBody .ref-code')) && await noLabel(M.page) && !(await M.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  await M.page.evaluate(() => document.getElementById('refMine').scrollIntoView());
  await shot(M.page, 'mobile-moderator-my-referral');
  await M.page.click('#refEdit');
  check('390: the edit form fits the screen, no early-access label', (await M.page.$eval('#refFormDialog', d => d.getBoundingClientRect().width <= innerWidth)) && await noLabel(M.page));
  await shot(M.page, 'mobile-moderator-form');
  await M.ctx.close();
  const A = await open({ session: 's-alice', width: 390, height: 844, mobile: true });
  await A.page.waitForSelector('#refCards .ref-card');
  check('390, regular user: no overflow, pre-launch note visible', !(await A.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) && await visible(A.page, '#refPrelaunch'));
  await A.page.evaluate(() => document.getElementById('refDirectory').scrollIntoView());
  await shot(A.page, 'mobile-regular-user-directory');
  await A.ctx.close();
}

check('no page errors', pageErrors.length === 0);
if (pageErrors.length) console.log(pageErrors.join('\n'));
await browser.close();
server.close();
t.finish();
