// The Austin service zone (expanded Dec 2026, reconstructed from a reference
// image: docs/verification/austin-zone-expansion/2026-12/README.md). One boundary,
// in four copies that must never drift apart.
// Run: node tests/austin-zone.test.mjs
import fs from 'node:fs';
import { makeCheck } from './helpers/env.mjs';
import { SERVICE_AREAS, serviceAreaFor, isInServiceArea } from '../worker/service-areas.js';

const t = makeCheck();
const { check } = t;
const ROOT = new URL('..', import.meta.url).pathname;
const read = f => fs.readFileSync(ROOT + f, 'utf8');
const ring = (src, name) => [...src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`))[1].matchAll(/\[(-?\d+\.\d+),\s*(-?\d+\.\d+)\]/g)].map(m => [Number(m[1]), Number(m[2])]);

const shared = ring(read('public/js/austin-map.js'), 'SERVICE_ZONE');
const dallas = ring(read('public/js/austin-map.js'), 'DALLAS_SERVICE_ZONE');
const zones = ring(read('public/infrastructure.html'), 'serviceZoneCoords');
const home = ring(read('public/index.html'), 'serviceZoneCoords');
const ios = JSON.parse(read('ios-native/CybercabHunter/Resources/WebData/zones.json')).cities;
const iosAustin = ios.find(c => c.key === 'austin').zone, iosDallas = ios.find(c => c.key === 'dallas').zone;

// The zone before the Dec 2026 expansion.
const PREVIOUS = [
  [-97.723472, 30.452872], [-97.777366, 30.434371], [-97.757950, 30.423193], [-97.750778, 30.415516],
  [-97.751518, 30.397358], [-97.756722, 30.394592], [-97.761346, 30.389903], [-97.783881, 30.381349],
  [-97.798378, 30.360218], [-97.819809, 30.336435], [-97.829933, 30.325821], [-97.832132, 30.325339],
  [-97.885771, 30.338962], [-97.909771, 30.307901], [-97.897044, 30.288371], [-97.902014, 30.256838],
  [-97.935832, 30.178153], [-97.936279, 30.175427], [-97.806915, 30.105630], [-97.681138, 30.127452],
  [-97.666714, 30.107566], [-97.628565, 30.050949], [-97.562004, 30.070279], [-97.542289, 30.131728],
  [-97.541842, 30.135236], [-97.601792, 30.177340], [-97.603322, 30.178746], [-97.479603, 30.368874],
  [-97.528728, 30.392212], [-97.654048, 30.438097], [-97.694168, 30.450539], [-97.723472, 30.452872]
];

// Spherical-excess-free equal-area ring area on the WGS84 authalic sphere (mi²).
function sqMi(r) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), e = Math.sqrt(e2);
  const q = s => (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e));
  const qp = q(1), R2 = a * a * qp / 2, b = lat => Math.asin(q(Math.sin(lat * Math.PI / 180)) / qp);
  let sum = 0;
  for (let i = 0; i + 1 < r.length; i++) sum += (r[i + 1][0] - r[i][0]) * Math.PI / 180 * (Math.sin(b(r[i][1])) + Math.sin(b(r[i + 1][1])));
  return Math.abs(sum / 2 * R2) / 2589988.110336;
}
const inside = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
function segmentsCross(p1, p2, p3, p4) {
  const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0;
}

console.log('1. One boundary everywhere');
{
  check('the Zones page, homepage and Replay use the same ring', JSON.stringify(shared) === JSON.stringify(zones) && JSON.stringify(shared) === JSON.stringify(home));
  check('the iOS app uses the same ring', JSON.stringify(shared) === JSON.stringify(iosAustin));
  check('closed', JSON.stringify(shared[0]) === JSON.stringify(shared.at(-1)));
  let crossing = 0;
  for (let i = 0; i + 1 < shared.length; i++) for (let j = i + 2; j + 1 < shared.length; j++) if (!(i === 0 && j + 2 === shared.length) && segmentsCross(shared[i], shared[i + 1], shared[j], shared[j + 1])) crossing++;
  check('a simple polygon: no edge crosses another', crossing === 0);
}

console.log('2. Coverage is measured from the polygon');
{
  const measured = sqMi(shared);
  check(`measured area (${measured.toFixed(1)} mi²) is within 0.5% of the reported 689`, Math.abs(measured - 689) / 689 < 0.005);
  check('the server shows the reported 689', serviceAreaFor('austin').zone.square_miles === 689);
  check('up about 56.6% from 440; 837 with Dallas', Math.abs(689 / 440 - 1.566) < 0.001 && SERVICE_AREAS.reduce((n, a) => n + a.zone.square_miles, 0) === 837);
  check('the wait-time model uses it', /areaSqMi: 689,/.test(read('public/js/calc.js')));
  check('the app\'s model uses it', /"austin": 689\.0/.test(read('ios-native/CybercabHunter/Features/Simulation/SimulationCalc.swift')));
  check('the Zones page shows it', /countUp\(document\.getElementById\('coverageOut'\), [^\n]+zone\.square_miles\)/.test(read('public/infrastructure.html')));
  check('the old figures are gone', !/\b(272(\.4)?|440(\.1)?)\b/.test(read('public/js/calc.js') + read('public/js/cities.js') + read('worker/service-areas.js') + read('ios-native/CybercabHunter/Features/Simulation/SimulationCalc.swift')));
}

console.log('3. The expansion, as the reference images show it');
{
  // The southern part is the previous boundary, vertex for vertex.
  const south = PREVIOUS.slice(12, 28).map(p => JSON.stringify(p)), now = shared.map(p => JSON.stringify(p));
  check('the southern boundary is the previous one, unchanged', south.every((p, k) => now[k] === p));
  check('every previous vertex is inside the new zone or on its boundary', PREVIOUS.every(p => now.includes(JSON.stringify(p)) || inside(p, shared)));
  const added = { 'Round Rock (downtown)': [-97.6789, 30.5083], 'Cedar Park (City Hall)': [-97.8203, 30.5052], 'Pflugerville (downtown)': [-97.62, 30.4394], 'Dell Diamond': [-97.6308, 30.5272], 'FM 620 / Anderson Mill camera': [-97.825806, 30.45545] };
  for (const [name, p] of Object.entries(added)) check(`${name}: inside the new zone, outside the previous one`, inside(p, shared) && !inside(p, PREVIOUS));
  for (const [name, p] of Object.entries({ 'Austin (downtown)': [-97.7431, 30.2672], 'the airport': [-97.6699, 30.1945], 'Wells Branch': [-97.68, 30.44], 'St. Elmo hub': [-97.7630241, 30.2149565], 'Ridgepoint site': [-97.6749944, 30.3285815] })) check(`${name}: still inside`, inside(p, shared));
  for (const [name, p] of Object.entries({ 'Georgetown (Square)': [-97.6778, 30.6372], 'Leander (station)': [-97.8494, 30.5869], 'Hutto (downtown)': [-97.5467, 30.5427], 'Taylor': [-97.4095, 30.5708], 'Liberty Hill': [-97.9225, 30.6649], 'Buda': [-97.84, 30.085], 'Lakeway': [-97.979, 30.363], 'Elgin': [-97.37, 30.35], 'Lockhart': [-97.67, 29.885] })) check(`${name}: outside`, !inside(p, shared));
}

console.log('4. Dallas and the service-area boxes');
{
  // Dallas has its own checks (tests/dallas-zone.test.mjs); here, only that both platforms share it.
  check('Dallas is shared by both platforms', JSON.stringify(dallas) === JSON.stringify(iosDallas) && dallas.length === iosDallas.length);
  const austin = serviceAreaFor('austin');
  check('every vertex is inside the Austin box (locations in the new areas can be picked)', shared.every(([lon, lat]) => isInServiceArea(austin, lon, lat)));
  const b = austin.bbox, lons = shared.map(p => p[0]), lats = shared.map(p => p[1]);
  check('the box is wider than the zone on every side (at least 1 km)', lons.every(l => l - b.minLon > 0.01 && b.maxLon - l > 0.01) && lats.every(l => l - b.minLat > 0.01 && b.maxLat - l > 0.01));
  const m = austin.mapBounds;
  check('the Zones map search box covers the whole zone', lons.every(l => l > m.minLon && l < m.maxLon) && lats.every(l => l > m.minLat && l < m.maxLat));
  check('Replay\'s fallback box is the same box', /\[\[-97\.95, 30\.04\], \[-97\.47, 30\.62\]\]/.test(read('public/js/replay.js')));
  const cams = JSON.parse(read('public/data/traffic-cameras.json')).filter(c => c.city === 'austin');
  check('all 70 Austin cameras are inside (69 before)', cams.length === 70 && cams.every(c => inside([c.lng, c.lat], shared)) && cams.filter(c => inside([c.lng, c.lat], PREVIOUS)).length === 69);
  check('only two service areas exist', SERVICE_AREAS.length === 2);
}

t.finish();
