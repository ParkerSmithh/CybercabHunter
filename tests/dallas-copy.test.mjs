import { serviceAreaFor } from '../worker/service-areas.js';
// Dallas copy on infrastructure.html and the homepage. Before the Dallas
// launch the app had no authoritative source for real-world launch status, so
// placeholders described only the app's own missing functionality. Since the
// launch (2026-10-07) the Zones panel states reported facts WITH their sources
// linked; neither page may make an unsourced launch claim.
// Plain static-file checks — no DB, no jsdom needed.
// Run: node tests/dallas-copy.test.mjs

import fs from 'node:fs';
import { makeCheck } from './helpers/env.mjs';

const t = makeCheck();
const { check } = t;
const ROOT = new URL('..', import.meta.url).pathname;
const read = f => fs.readFileSync(`${ROOT}public/${f}`, 'utf8');

// Claims about real-world launch status — must never appear anywhere in either file.
const LAUNCH_CLAIMS = [
  /Cybercab service hasn'?t launched/i,
  /dispatch data[^.]*hasn'?t launched/i,
  /service goes live/i,
  /dispatch data is live/i,
  /has(?:n'?t)? launched/i   // catches "launched"/"hasn't launched" in either direction
];

function run() {
  // Zones (Dallas zone polish): the Dallas panel mirrors Austin's (zone name,
  // Operating, map key, Coverage in mi², the area and launch date); never the
  // placeholder, and never an unsourced launch claim.
  {
    const html = read('infrastructure.html');
    const start = html.indexOf('id="dallasContent"');
    check('infrastructure.html: has a #dallasContent Dallas panel', start !== -1);
    const panel = html.slice(start, html.indexOf('<!-- Map: a tall card on mobile', start));
    check('infrastructure.html: the Dallas panel is no longer a "not available" placeholder', !/isn'?t (available|built) in Cybercab Hunter/i.test(panel) && !/NOT YET AVAILABLE/.test(panel));
    const order = ['Service Zone', 'DALLAS, TX', 'Operating', 'Charging Hubs', 'Staging Grounds', 'Cybercabs', 'Coverage', 'mi²', 'Dallas • Live fleet', 'Dallas from downtown north past I-635 to the edges of Carrollton, Farmers Branch, Addison and Richardson, including Highland Park and Love Field.', 'data-robotaxi-since="dallas"', 'Fleet &amp; Fares'];
    const at = order.map(x => panel.indexOf(x));
    check('infrastructure.html: the Dallas panel has Austin\'s structure, in order', at.every((i, k) => i !== -1 && (k === 0 || i > at[k - 1])));
    check('infrastructure.html: the Dallas coverage comes from the shared config (counted up like Austin\'s)', /id="dalCoverageOut"/.test(panel) && /countUp\(document\.getElementById\('dalCoverageOut'\), [^\n]+key === 'dallas'\)\.zone\.square_miles\)/.test(html));
    check('infrastructure.html: no 2 AM, "not published" or "TxDOT cameras" left in the Dallas panel', !/2 AM|not published|TxDOT cameras/i.test(panel));
    for (const claim of LAUNCH_CLAIMS) {
      check(`infrastructure.html: the Dallas panel makes no unsourced launch claim (${claim})`, !claim.test(panel));
    }
  }

  // Homepage (Dallas launch): the "not available" note is replaced by Dallas's
  // own service-area facts (now the tiles at the top of SERVICE ZONES, drawn by
  // js/home-rows.js from the zone facts in worker/service-areas.js), minimap
  // and fleet chart; its hours are Dallas's own.
  {
    const html = read('index.html');
    check('index.html: the Dallas "not available" placeholder is gone', !/homeZoneDallasNote/.test(html) && !/isn'?t (available|built) in Cybercab Hunter/i.test(html));
    const zones = html.slice(html.indexOf('id="map"'), html.indexOf('<!-- Austin mini map -->'));
    check('index.html: the service-area facts sit at the top of SERVICE ZONES (one block for both cities)', /<div id="rowArea" data-row="area"/.test(zones) && !/homeZone(Austin|Dallas)Info/.test(html));
    const facts = serviceAreaFor('dallas').zone;
    const strip = JSON.stringify(facts);
    check('Dallas service facts come from the shared config', facts.hours.all_day && facts.hours.open === '00:00' &&
      facts.hours.close === '24:00' && facts.square_miles === 150 && facts.in_service_since === '2026-04-18');
    check('index.html: the Dallas minimap draws the Dallas service zone', /initZoneMap\('zoneMap-dallas', 'Dallas', \[[^\]]+\], CCCAustinMap\.DALLAS_SERVICE_ZONE\)/.test(html));
    for (const claim of LAUNCH_CLAIMS) {
      check(`the Dallas facts make no unsourced launch claim (${claim})`, !claim.test(strip));
    }
    check('index.html: a Dallas minimap card links to the Dallas Zones map', /id="homeZoneDallas"[\s\S]*?href="infrastructure\.html\?city=dallas"/.test(html));
  }

  // The Dallas service zone (js/austin-map.js): a closed ring inside the Dallas
  // metro, about 150 mi² since the Nov 2026 expansion (corrected Dec 2026); Fleet ETA shows 5 AM - 2 AM.
  {
    const src = fs.readFileSync(new URL('../public/js/austin-map.js', import.meta.url), 'utf8');
    const ring = JSON.parse(src.match(/const DALLAS_SERVICE_ZONE = (\[[\s\S]*?\]);/)[1].replace(/\s/g, ''));
    const closed = JSON.stringify(ring[0]) === JSON.stringify(ring.at(-1));
    const inDallas = ring.every(([lng, lat]) => lng > -97 && lng < -96.6 && lat > 32.7 && lat < 33.0);
    const k = Math.cos(32.8 * Math.PI / 180) * 111.32 * 110.57;
    let a2 = 0;
    for (let i = 0; i < ring.length - 1; i++) a2 += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    const mi2 = Math.abs(a2 / 2) * k / 2.58999;
    check(`the Dallas zone is a closed ring in Dallas, ~150 mi² (${mi2.toFixed(1)})`, closed && inDallas && ring.length > 10 && mi2 > 140 && mi2 < 156);
    const cameras = JSON.parse(read('data/traffic-cameras.json')).filter(c => c.city === 'dallas');
    check('Dallas has exactly 50 distinct TxDOT cameras', cameras.length === 50 && new Set(cameras.map(c => c.camera_id)).size === 50 && cameras.every(c => /^txdot-dal-\d+$/.test(c.camera_id)));
    // The owner's final corridor plan intentionally extends beyond the service zone.
    // Keep checking the polygon and pin the exceptions so boundary drift is visible.
    const corridorExceptions = new Set(['txdot-dal-823', 'txdot-dal-822', 'txdot-dal-820', 'txdot-dal-614', 'txdot-dal-946', 'txdot-dal-1002', 'txdot-dal-579', 'txdot-dal-755']);
    for (const camera of cameras) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > camera.lat) !== (yj > camera.lat) && camera.lng < (xj - xi) * (camera.lat - yi) / (yj - yi) + xi) inside = !inside;
      }
      check(`${camera.camera_id} (${camera.name}) matches the final plan boundary classification`, inside === !corridorExceptions.has(camera.camera_id));
    }
    const sim = read('simulation.html');
    const dal = sim.slice(sim.indexOf('<div id="dallasContent"'), sim.indexOf('<div id="accountBackdrop"'));
    check('simulation.html: Dallas hours are 24/7 (no old 5:00 AM - 2:00 AM); no "not published" or TxDOT cameras', /data-hours class="whitespace-nowrap">24\/7</.test(dal) && !/5:00 AM - 2:00 AM/.test(dal) && !/11:00 PM/.test(dal) && !/not published|TxDOT cameras|hasn't published/i.test(dal));
  }

  t.finish();
}

run();
