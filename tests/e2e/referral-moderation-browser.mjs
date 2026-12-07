// Moderators remove referrals straight from /referrals (the ⋯ menu on each card),
// in a real browser against the REAL Worker over an isolated in-memory database
// (tests/e2e/harness.mjs). Production is never contacted. The program is switched
// to active and two fictional listings are posted on the local fixture only.
//
//   node tests/e2e/referral-moderation-browser.mjs [outDir]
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
  page.on('pageerror', e => { if (!/maplibregl is not defined/.test(e.message)) pageErrors.push(`${path}: ${e.message}`); });
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  return { ctx, page };
}
const listingStatus = async code => {
  const r = await api('GET', `/api/moderation/referrals?q=${encodeURIComponent(code)}`, { session: 's-mod' });
  const l = (r.body.listings || []).find(x => x.code === code);
  return l ? l.status : null;
};

// ---------- Fixtures (local only) ----------
const set = await api('PUT', '/api/moderation/referrals/settings', { session: 's-mod', json: { status: 'active', submissions_enabled: true } });
check('fixture: program active locally', set.status === 200);
const a = await api('POST', '/api/referrals', { session: 's-alice', json: { code: 'LOCALALICE1' } });
const b = await api('POST', '/api/referrals', { session: 's-bob', json: { code: 'LOCALBOB22' } });
check('fixture: two fictional listings posted', a.status < 300 && b.status < 300);
const aliceId = a.body.listing.id;

// ---------- Signed out ----------
{
  const { ctx, page } = await open('/referrals.html');
  await page.waitForSelector('.ref-card');
  check('signed out: two cards, no moderator menu', (await page.$$('.ref-card')).length === 2 && (await page.$$('.ref-mod')).length === 0);
  await ctx.close();
  const r = await api('POST', '/api/moderation/referrals/action', { json: { listing_id: aliceId, action: 'remove', reason: 'x' } });
  check('signed out: the moderation API refuses (401)', r.status === 401);
  check('…and the listing is still active', (await listingStatus('LOCALALICE1')) === 'active');
}

// ---------- A regular user ----------
{
  const { ctx, page } = await open('/referrals.html', { session: 's-bob' });
  await page.waitForSelector('.ref-card');
  await page.waitForFunction(() => !document.getElementById('refMineBody').textContent.includes('Loading'));
  await page.waitForTimeout(300);
  check('regular user: no moderator menu', (await page.$$('.ref-mod')).length === 0);
  check('regular user: Report still offered', (await page.$$('.ref-card [data-report]')).length === 2);
  await ctx.close();
  const r = await api('POST', '/api/moderation/referrals/action', { session: 's-bob', json: { listing_id: aliceId, action: 'remove', reason: 'x' } });
  check('regular user: calling the API directly is refused (403 forbidden)', r.status === 403 && r.body.error === 'forbidden');
  check('…and Alice\'s listing is still active', (await listingStatus('LOCALALICE1')) === 'active');
}

// ---------- A moderator, desktop ----------
{
  const { ctx, page } = await open('/referrals.html', { session: 's-mod' });
  await page.waitForSelector('.ref-card .ref-mod-btn');
  check('moderator: a ⋯ menu on every card', (await page.$$('.ref-card .ref-mod-btn')).length === 2);
  const aliceCard = `.ref-card[data-id="${aliceId}"]`;
  const btnBox = await page.$eval(`${aliceCard} .ref-mod-btn`, b => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  check('the menu button is 44 × 44', btnBox.w >= 44 && btnBox.h >= 44);
  const overlap = await page.$eval(aliceCard, c => { const a = c.querySelector('.ref-report').getBoundingClientRect(), b = c.querySelector('.ref-mod-btn').getBoundingClientRect(), n = c.querySelector('.ref-name').getBoundingClientRect(); const hit = (x, y) => !(x.right <= y.left || x.left >= y.right || x.bottom <= y.top || x.top >= y.bottom); return hit(a, b) || hit(n, b) || hit(n, a); });
  check('Report, the menu and the name don\'t overlap', !overlap);

  // Keyboard: Enter opens and focuses the first item, arrows move, Escape closes.
  await page.focus(`${aliceCard} .ref-mod-btn`);
  await page.keyboard.press('Enter');
  check('Enter opens the menu', (await page.getAttribute(`${aliceCard} .ref-mod-btn`, 'aria-expanded')) === 'true' && await page.isVisible(`${aliceCard} .ref-mod-menu`));
  check('…with focus on Remove referral', await page.evaluate(() => document.activeElement.dataset.mod === 'remove'));
  const red = await page.$eval(`${aliceCard} [data-mod="remove"] svg`, s => getComputedStyle(s).color);
  check('the trash icon is red', red === 'rgb(232, 33, 39)');
  await page.keyboard.press('ArrowDown');
  check('ArrowDown moves to View in moderation', await page.evaluate(() => document.activeElement.textContent.trim() === 'View in moderation'));
  await shot(page.locator('.ref-cards'), 'desktop-moderator-menu');
  await page.keyboard.press('Escape');
  check('Escape closes it and returns focus to ⋯', (await page.getAttribute(`${aliceCard} .ref-mod-btn`, 'aria-expanded')) === 'false' && await page.evaluate(() => document.activeElement.classList.contains('ref-mod-btn')));
  await page.click(`${aliceCard} .ref-mod-btn`);
  await page.click('h2#refDirectoryTitle, .ref-legal');
  check('a click outside closes it', await page.isHidden(`${aliceCard} .ref-mod-menu`));

  // Cancel: nothing sent, nothing changed.
  let actionCalls = 0;
  page.on('request', r => { if (r.url().includes('/api/moderation/referrals/action')) actionCalls++; });
  await page.click(`${aliceCard} .ref-mod-btn`);
  await page.click(`${aliceCard} [data-mod="remove"]`);
  await page.waitForSelector('#refModDialog[open]');
  check('the dialog shows the code', (await page.textContent('#refModWhat')) === 'LOCALALICE1');
  check('…and the owner\'s public name', (await page.textContent('#refModWho')) === 'Alice A');
  check('…and the existing moderation reasons', (await page.$$eval('#refModReason option', os => os.map(o => o.value).filter(Boolean))).join('|') === 'Invalid code|Expired|Incorrect reward info|Suspicious link|Spam|Duplicate|Other');
  await shot(page.locator('#refModDialog'), 'desktop-remove-dialog');
  await page.click('#refModDialog [data-close]');
  await page.waitForTimeout(150);   // the dialog's close event is asynchronous
  check('Cancel: the card stays and nothing was sent', !!(await page.$(aliceCard)) && actionCalls === 0 && (await listingStatus('LOCALALICE1')) === 'active');
  check('…focus goes back to ⋯', await page.evaluate(() => document.activeElement.classList.contains('ref-mod-btn')));
  await page.click(`${aliceCard} .ref-mod-btn`); await page.click(`${aliceCard} [data-mod="remove"]`);
  await page.keyboard.press('Escape');
  check('Escape on the dialog also cancels', !(await page.$('#refModDialog[open]')) && actionCalls === 0);

  // A reason is required.
  await page.click(`${aliceCard} .ref-mod-btn`); await page.click(`${aliceCard} [data-mod="remove"]`);
  await page.click('#refModConfirm');
  check('no reason: "Choose a reason", nothing sent', (await page.isVisible('#refModError')) && actionCalls === 0);

  // A failed request: the card stays, the error shows, the dialog stays open.
  await page.route('**/api/moderation/referrals/action', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false,"error":"server_error"}' }));
  await page.selectOption('#refModReason', 'Spam');
  await page.click('#refModConfirm');
  await page.waitForFunction(() => /try again/i.test(document.getElementById('refModError').textContent) && !document.getElementById('refModError').classList.contains('hidden'));
  check('server error: message shown, dialog open, card kept', /try again|wrong/i.test(await page.textContent('#refModError')) && !!(await page.$('#refModDialog[open]')) && !!(await page.$(aliceCard)));
  check('…and the button is usable again', !(await page.$eval('#refModConfirm', b => b.disabled)));
  await shot(page.locator('#refModDialog'), 'desktop-remove-error');
  await page.route('**/api/moderation/referrals/action', r => r.fulfill({ status: 403, contentType: 'application/json', body: '{"success":false,"error":"forbidden"}' }));
  await page.click('#refModConfirm');
  await page.waitForFunction(() => /Only moderators/.test(document.getElementById('refModError').textContent));
  check('forbidden: "Only moderators can remove referrals."', !!(await page.$(aliceCard)));
  await page.unroute('**/api/moderation/referrals/action');
  check('the listing is still active after the failures', (await listingStatus('LOCALALICE1')) === 'active');

  // Success.
  const before = await page.textContent('#refStatActive');
  await page.fill('#refModNote', 'local test');
  await page.click('#refModConfirm');
  await page.waitForSelector(aliceCard, { state: 'detached' });
  check('removed: the card leaves the directory', (await page.$$('.ref-card')).length === 1);
  check('the active count drops by one', before === '2' && (await page.textContent('#refStatActive')) === '1');
  check('a success toast shows (the site toast, not an alert)', /Referral removed/.test(await page.textContent('#toastRoot')));
  await shot(page, 'desktop-after-removal');
  await ctx.close();
}

// ---------- After a refresh, history, the no-repost rule, restoring ----------
{
  check('the server keeps it as "removed" (not deleted)', (await listingStatus('LOCALALICE1')) === 'removed');
  const single = await api('GET', `/api/referrals/${aliceId}`);
  check('its public link now says unavailable (410)', single.status === 410);
  const { ctx, page } = await open('/referrals.html');
  await page.waitForSelector('.ref-card');
  check('after a refresh it stays gone', !(await page.$(`.ref-card[data-id="${aliceId}"]`)) && (await page.textContent('#refStatActive')) === '1');
  await ctx.close();

  const hist = await api('GET', '/api/moderation/referrals?view=history&user=alice', { session: 's-mod' });
  const ev = (hist.body.events || []).find(e => e.action === 'removed');
  check('history: removed by the moderator, with the reason and time', ev && ev.actor_user_id === 'mod' && ev.detail.reason === 'Spam: local test' && !!ev.created_at);
  check('history keeps the earlier entries', (hist.body.events || []).some(e => e.action === 'created'));

  const again = await api('POST', '/api/referrals', { session: 's-alice', json: { code: 'LOCALALICE1' } });
  check('the removed code can\'t be posted again', again.status >= 400 && again.body.error === 'referral_blocked');
  const bobSecond = await api('POST', '/api/referrals', { session: 's-bob', json: { code: 'LOCALBOB33' } });
  check('one active listing per account still holds', bobSecond.body.error === 'already_active');

  const restore = await api('POST', '/api/moderation/referrals/action', { session: 's-mod', json: { listing_id: aliceId, action: 'restore' } });
  check('Moderation can restore it', restore.status === 200 && (await listingStatus('LOCALALICE1')) === 'active');
  const R = await open('/referrals.html');
  await R.page.waitForSelector(`.ref-card[data-id="${aliceId}"]`);
  check('…and it is back in the directory, count 2', (await R.page.textContent('#refStatActive')) === '2');
  await R.ctx.close();
}

// ---------- View in moderation ----------
{
  const { ctx, page } = await open('/referrals.html', { session: 's-mod' });
  await page.waitForSelector(`.ref-card[data-id="${aliceId}"] .ref-mod-btn`);
  await page.click(`.ref-card[data-id="${aliceId}"] .ref-mod-btn`);
  await Promise.all([page.waitForURL(/moderation(\.html)?#referrals=/), page.click(`.ref-card[data-id="${aliceId}"] a[role="menuitem"]`)]);
  await page.waitForSelector('#modRefList li', { timeout: 10000 });
  check('View in moderation: the Referrals tab, searched for the code', (await page.getAttribute('#modTabReferrals', 'aria-selected')) === 'true' && (await page.inputValue('#modRefQuery')) === 'LOCALALICE1' && /LOCALALICE1/.test(await page.textContent('#modRefList')));
  await shot(page, 'desktop-view-in-moderation');
  await ctx.close();
}

// ---------- Mobile ----------
for (const [w, h] of [[390, 844], [320, 640]]) {
  const { ctx, page } = await open('/referrals.html', { session: 's-mod', width: w, height: h, mobile: true });
  await page.waitForSelector('.ref-card .ref-mod-btn');
  const card = `.ref-card[data-id="${aliceId}"]`;
  await page.locator(card).scrollIntoViewIfNeeded();
  await page.tap(`${card} .ref-mod-btn`);
  const inView = await page.$eval(`${card} .ref-mod-menu`, m => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
  check(`${w}: the menu opens by tap and fits on screen`, await page.isVisible(`${card} .ref-mod-menu`) && inView);
  check(`${w}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const itemH = await page.$$eval(`${card} [role="menuitem"]`, is => Math.min(...is.map(i => i.getBoundingClientRect().height)));
  check(`${w}: menu items are 44 px tall`, itemH >= 44);
  if (w === 390) await shot(page, 'mobile-moderator-menu');
  await page.tap(`${card} [data-mod="remove"]`);
  await page.waitForSelector('#refModDialog[open]');
  const dlg = await page.$eval('#refModDialog', d => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
  check(`${w}: the dialog fits`, dlg);
  if (w === 390) await shot(page, 'mobile-remove-dialog');
  await page.tap('#refModDialog [data-close]');
  check(`${w}: cancel leaves it`, !!(await page.$(card)));
  await ctx.close();
}

// ---------- A private account stays anonymous in the dialog ----------
{
  app.d1.prepare(`UPDATE users SET leaderboard_opt_in = 0 WHERE id = 'bob'`)._exec();
  const { ctx, page } = await open('/referrals.html', { session: 's-mod' });
  await page.waitForSelector('.ref-card .ref-mod-btn');
  const bobCard = await page.$$eval('.ref-card', cs => { const c = cs.find(x => x.querySelector('.ref-code') && x.querySelector('.ref-code').textContent === 'LOCALBOB22'); return c && c.dataset.id; });
  await page.click(`.ref-card[data-id="${bobCard}"] .ref-mod-btn`);
  await page.click(`.ref-card[data-id="${bobCard}"] [data-mod="remove"]`);
  await page.waitForSelector('#refModDialog[open]');
  check('private account: the dialog says Anonymous, not the name', (await page.textContent('#refModWho')) === 'Anonymous' && !/Bob/.test(await page.textContent('#refModDialog')));
  await page.click('#refModDialog [data-close]');
  await ctx.close();
  app.d1.prepare(`UPDATE users SET leaderboard_opt_in = 1 WHERE id = 'bob'`)._exec();
}

// ---------- Light theme ----------
{
  const { ctx, page } = await open('/referrals.html', { session: 's-mod' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.waitForSelector('.ref-card .ref-mod-btn');
  await page.click(`.ref-card[data-id="${aliceId}"] .ref-mod-btn`);
  const c = await page.$eval(`.ref-card[data-id="${aliceId}"] [data-mod="remove"]`, b => getComputedStyle(b).color);
  check('light theme: Remove referral in the dark red text colour', c === 'rgb(180, 35, 24)');
  await shot(page.locator('.ref-cards'), 'desktop-moderator-menu-light');
  await ctx.close();
}

check('no page errors', pageErrors.length === 0);
if (pageErrors.length) console.log(pageErrors.join('\n'));
await browser.close();
server.close();
t.finish();
