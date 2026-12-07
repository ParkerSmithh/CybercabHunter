// Primary navigation at every window size (css/site-nav.css, js/main.js initSiteMenu):
// exactly one of the header tabs, the header menu and the phone bottom bar, always seven pages.
import fs from 'node:fs';
import { makeCheck } from './helpers/env.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const t = makeCheck(); const { check } = t;
const ROOT = new URL('..', import.meta.url).pathname;
const read = f => fs.readFileSync(ROOT + f, 'utf8');
const css = read('public/css/site-nav.css').replace(/\/\*[\s\S]*?\*\//g, '');

console.log('1. Which control shows');
// The stylesheet's rules for the three controls, in order, with their media condition.
const rules = [];
for (let i = 0, media = null, depth = 0, buf = ''; i < css.length; i++) {
  const ch = css[i];
  if (ch === '{') {
    const head = buf.trim(); buf = '';
    if (head.startsWith('@media')) { media = head.slice(6).trim(); depth = 1; } else { const end = css.indexOf('}', i); rules.push({ media, sel: head.split(',').map(x => x.trim()), body: css.slice(i + 1, end) }); i = end; }
  } else if (ch === '}') { media = null; buf = ''; } else buf += ch;
}
const matches = (media, v) => !media || media.split(',').some(q => [...q.matchAll(/\(([\w-]+):\s*([^)]+)\)/g)].every(([, k, x]) => {
  const n = parseFloat(x);
  if (k === 'max-width') return v.w <= n; if (k === 'min-width') return v.w >= n; if (k === 'max-height') return v.h <= n;
  if (k === 'pointer') return x === (v.touch ? 'coarse' : 'fine'); if (k === 'prefers-reduced-motion') return false;
  throw new Error('condition ' + k);
}));
const CONTROLS = { tabs: 'header .site-nav', menu: '.site-menu-btn', bar: '#mobileBottomNav' };
const shown = v => Object.entries(CONTROLS).filter(([, sel]) => {
  let d = null;
  for (const r of rules) if (r.sel.includes(sel) && matches(r.media, v)) { const m = r.body.match(/(?:^|;)\s*display:\s*([\w-]+)/); if (m) d = m[1]; }
  return d && d !== 'none';
}).map(([k]) => k);
let gaps = [];
for (const touch of [false, true]) for (const h of [360, 499, 500, 844, 1200]) for (let w = 240; w <= 2600; w += 1) for (const f of [0, 0.5]) {
  const s = shown({ w: w + f, h, touch });
  if (s.length !== 1) gaps.push([w + f, h, touch, s.join('+')].join(' '));
}
check(`exactly one control at every width from 240 to 2600 (mouse and touch, short and tall) ${gaps.slice(0, 3)}`, gaps.length === 0);
const is = (w, kind, o = {}) => shown({ w, h: 900, touch: false, ...o }).join() === kind;
check('the range where a desktop window lost its tabs (768-1023) shows tabs', [768, 800, 900, 960, 1000, 1022, 1023, 1100, 1279].every(w => is(w, 'tabs')));
check('a desktop window never depends on the bottom edge from 400px up', Array.from({ length: 368 }, (_, i) => 400 + i).every(w => is(w, 'menu')));
check('full width is the tabs', [1024, 1280, 1440, 1920, 2560].every(w => is(w, 'tabs')));
check('phones keep the bottom bar', [320, 375, 390, 430, 639].every(w => is(w, 'bar', { touch: true })) && [667, 844, 932].every(w => is(w, 'bar', { touch: true, h: 390 })));
check('tablets: tabs from 768, the menu below', [768, 820, 834, 1023].every(w => is(w, 'tabs', { touch: true, h: 1100 })) && [640, 700, 744, 767].every(w => is(w, 'menu', { touch: true, h: 1000 })));

console.log('2. Every page with the navigation');
const pages = fs.readdirSync(ROOT + 'public').filter(f => f.endsWith('.html') && read('public/' + f).includes('id="mobileBottomNav"'));
const NAV = ['vehicles', 'infrastructure', 'sightings', 'simulation', 'referrals', 'news', 'community'];
check('17 pages', pages.length === 17);
const order = html => [...html.matchAll(/data-nav="(\w+)"/g)].map(m => m[1]).join();
for (const f of pages) {
  const s = read('public/' + f), head = s.slice(s.indexOf('<header class="sticky'), s.indexOf('</header>'));
  const tabs = head.split('class="site-nav')[1].split('</nav>')[0], bar = s.split('id="mobileBottomNav"')[1].split('</nav>')[0];
  check(`${f}: tabs and bottom bar link the seven pages, one menu button, the stylesheet and script`,
    order(tabs) === NAV.join() && order(bar) === NAV.join() && (head.match(/id="siteMenuButton"/g) || []).length === 1 && /aria-controls="siteMenu"/.test(head)
    && /css\/site-nav\.css\?v=3/.test(s) && s.indexOf('css/site-nav.css') > s.indexOf('css/brand-type.css') && /js\/main\.js\?v=36/.test(s)
    && !/id="mobileBottomNav"[^>]*class="[^"]*(lg:hidden|\bflex\b)/.test(s) && !/hidden lg:flex items-center gap-8/.test(s));
}

console.log('3. The menu (jsdom)');
{
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(read('public/news.html').replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'https://cybercabhunter.com/news', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.fetch = () => new Promise(() => {}); w.scrollTo = () => {};
  w.eval(read('public/js/calc.js')); w.eval(read('public/js/main.js') + ';window.__CCC = typeof CCC !== "undefined" ? CCC : window.CCC;');
  try { w.__CCC.init(); } catch (e) { console.log('init:', e.message); }
  const btn = d.getElementById('siteMenuButton'), menu = d.getElementById('siteMenu');
  const open = () => menu.classList.contains('is-open') && btn.getAttribute('aria-expanded') === 'true';
  const key = k => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  check('seven links, the same as the tabs', [...menu.querySelectorAll('a')].map(a => a.getAttribute('href')).join() === [...d.querySelectorAll('.site-nav a[data-nav]')].map(a => a.getAttribute('href')).join() && menu.querySelectorAll('a').length === 7);
  check('a labeled landmark, closed at first', menu.tagName === 'NAV' && !!menu.getAttribute('aria-label') && btn.getAttribute('aria-label') === 'Menu' && !open());
  check('the current page is marked', menu.querySelector('[aria-current="page"]')?.textContent === 'News' && menu.querySelectorAll('[aria-current]').length === 1);
  btn.focus(); btn.click(); check('the button opens it', open() && btn.getAttribute('aria-label') === 'Close menu');
  key('ArrowDown'); check('Arrow Down reaches the first page', d.activeElement.textContent === 'Cars');
  key('ArrowUp'); check('...and wraps to the last', d.activeElement.textContent === 'Community');
  key('Home'); check('Home is the first', d.activeElement.textContent === 'Cars');
  key('Escape'); check('Escape closes it and returns focus to the button', !open() && d.activeElement === btn);
  btn.click(); d.body.click(); check('a click outside closes it', !open());
  btn.click(); const a = menu.querySelector('a'); a.addEventListener('click', e => e.preventDefault()); a.click(); check('choosing a page closes it', !open());
  btn.click(); btn.style.display = 'none'; w.dispatchEvent(new w.Event('resize')); check('growing back to the tabs closes it', !open());
  btn.style.display = ''; btn.click(); d.getElementById('openSightingDrawer').focus(); check('focus leaving it closes it', !open());
}
console.log('4. The referral page');
{
  const ref = read('public/referrals.html');
  check('/referrals is its own page, with Referrals as the fifth tab (before News), marked by the shared nav highlight', /data-nav="referrals"/.test(ref) && order(ref.slice(ref.indexOf('class="site-nav'), ref.indexOf('</nav>', ref.indexOf('class="site-nav')))) === NAV.join());
  check('its title is just the brand; search wording lives in description and og tags', /<title>CybercabHunter<\/title>/.test(ref) && /og:title" content="Tesla Robotaxi Referral/.test(ref) && /rel="canonical" href="https:\/\/cybercabhunter.com\/referrals"/.test(ref));
  check('not inside Community or Social', !/referral/i.test(read('public/community.html').replace(/data-nav="referrals"[\s\S]*?<\/a>/g, '').replace(/href="\/referrals"/g, '')));
}
t.finish();
