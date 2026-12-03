// js/zone-frame.js: the default framing shows the whole zone, clear of the map's controls.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
const check = (name, ok) => { assert.ok(ok, name); console.log('ok — ' + name); };
const ctx = { window: {} }; vm.runInNewContext(read('js/zone-frame.js'), ctx);
const F = ctx.window.CCCZoneFrame;
const html = read('infrastructure.html');
const austin = JSON.parse('[' + html.match(/const serviceZoneCoords = \[([\s\S]*?)\n  \];/)[1] + ']');
const dallas = JSON.parse('[' + read('js/austin-map.js').match(/DALLAS_SERVICE_ZONE = \[([\s\S]*?)\n\s*\];/)[1].replace(/,\s*$/, '') + ']');
// The Zones controls as laid out (measured in Chrome): top row, three rows bottom right, attribution.
const phone = (w, h) => ({ w, h, base: { top: 14, right: 14, bottom: 14, left: 14 }, rects: [
  { left: 8, top: 8, right: 126, bottom: 48 }, { left: 152, top: 8, right: w - 8, bottom: 48 },
  { left: w - 180, top: h - 208, right: w - 8, bottom: h - 68 }, { left: 10, top: h - 50, right: w - 10, bottom: h - 10 }] });
const desk = (w, h) => ({ w, h, base: { top: 48, right: 48, bottom: 48, left: 384 }, rects: [
  { left: 352, top: 16, right: 608, bottom: 56 }, { left: w - 120, top: 16, right: w - 16, bottom: 56 },
  { left: w - 340, top: h - 190, right: w - 12, bottom: h - 52 }, { left: w - 350, top: h - 36, right: w - 10, bottom: h - 10 }] });
for (const [name, v] of Object.entries({ 'small phone': phone(300, 390), phone: phone(315, 567), 'large phone': phone(355, 650), tablet: phone(744, 780), laptop: desk(1280, 640), desktop: desk(1392, 820), wide: desk(1872, 1000) })) {
  for (const [city, ring] of [['Austin', austin], ['Dallas', dallas]]) {
    const pad = F.pick(ring, v, v.base, v.rects), fit = F.project(ring, v, pad);
    check(`${city}, ${name}: the whole zone is on the map`, fit.ring.every(([x, y]) => x >= 8 && y >= 8 && x <= v.w - 8 && y <= v.h - 8));
    check(`${city}, ${name}: no control covers the zone`, !v.rects.some(r => F.covers(fit.ring, r)));
  }
}
const v = phone(315, 567);
check('the old fixed padding did cover the Austin zone on a phone', v.rects.some(r => F.covers(F.project(austin, v, v.base).ring, r)));
check('no controls: the base padding is kept', JSON.stringify(F.pick(austin, v, v.base, [])) === JSON.stringify(v.base));
check('a map with no room keeps the base padding', F.pick(austin, { w: 100, h: 100 }, v.base, [{ left: 0, top: 0, right: 100, bottom: 100 }]) === v.base);
check('the page frames with it, and loads it', /CCCZoneFrame\.pick\(/.test(html) && /js\/zone-frame\.js\?v=1/.test(html));

const home = read('index.html');
check('both minimaps are labeled estimated, none published', (home.match(/<p>Estimated service zone<\/p>/g) || []).length === 2 && !/[Pp]ublished (service zone|Austin geofence|geofence)/.test(home));
const swift = f => fs.readFileSync(new URL('../ios-native/CybercabHunter/' + f, import.meta.url), 'utf8');
check('the app says the same', /"Estimated service zone"/.test(swift('Features/Home/HomeSections.swift')) && !/Published service/.test(swift('Features/Home/HomeSections.swift') + swift('Features/Intents/SiriQuestions.swift')));
check('a city switch records where it ends, so a later rotation frames that city again', /const frameZone = \(city, bounds\) => \{[\s\S]{0,400}framed = to && /.test(html));
