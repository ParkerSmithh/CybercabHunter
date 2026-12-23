// Historical recovery layer (migrations/0064). The original production
// database was deleted on 2026-12-22; what could be recovered from cached
// public API responses lives in its own tables, never in the live ones.
//
// The rules every caller follows:
//   * A carry_forward baseline is a recorded total at its cutoff. The value
//     shown is the baseline plus live activity AFTER the import, never the
//     live total on top of something the baseline already counted
//     (payload.live_at_import is subtracted for exactly that reason).
//   * A snapshot baseline is one captured payload, kept for provenance. It is
//     never presented as a time series.
//   * Only active rows count (active = 0 switches one off, for example if the
//     original database is ever recovered and this layer is replaced).
//   * Combined figures are exact where the parts carry their weights (counts,
//     sums, weighted averages, maxima) and null where they can't be combined
//     exactly (a median over two populations).

const round = (n, places = 2) => { const f = 10 ** places; return Math.round(n * f) / f; };
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// Active baselines whose key starts with `prefix`, as { key: { ...row, payload } }.
// The table holds a handful of rows; the range keeps it to the primary key.
export async function activeBaselines(sql, prefix) {
  // The prefix is an internal constant (never request input), checked here so
  // it can be inlined as a literal range over the primary key ('~' sorts
  // after every key character used).
  if (!/^[a-z_]+:[a-z_:]*$/.test(prefix)) throw new Error('invalid baseline prefix');
  try {
    const { results } = await sql.prepare(`SELECT key, kind, payload, captured_at, cutoff FROM recovery_baselines
      WHERE key >= '${prefix}' AND key < '${prefix}~' AND active = 1`).all();
    const out = {};
    for (const row of results || []) {
      if (typeof row.key !== 'string' || !row.key.startsWith(prefix) || typeof row.payload !== 'string') continue;
      out[row.key] = { ...row, payload: JSON.parse(row.payload) };
    }
    return out;
  } catch (e) {
    // Before migration 0064 (tests on older schemas): no recovery layer.
    if (/no such table/i.test(String(e && e.message))) return {};
    throw e;
  }
}

// Headline counters (worker/site-stats.js): recorded total + live activity
// since the import. live_at_import is what the live ledger already held when
// the baseline was imported (for example a seed detection the recorded total
// already included), so it is never counted twice.
export function applyCounterBaselines(counters, baselines) {
  const out = { ...counters };
  for (const key of Object.keys(out)) {
    const b = baselines[`counter:${key}`];
    if (!b || b.kind !== 'carry_forward') continue;
    const value = Number(b.payload.value), atImport = Number(b.payload.live_at_import) || 0;
    if (!Number.isInteger(value) || value < 0) continue;
    out[key] = value + Math.max(0, out[key] - atImport);
  }
  return out;
}

// The city's recorded ride/fare totals (key rides:<city>), or null.
export async function rideBaseline(sql, cityKey) {
  const b = (await activeBaselines(sql, `rides:${cityKey}`))[`rides:${cityKey}`];
  return b && b.kind === 'carry_forward' ? { ...b.payload, captured_at: b.captured_at, cutoff: b.cutoff } : null;
}

// Fare model (worker/fleet-stats.js computeFareStats) over recovered + live rides.
// live: { fares: number[] (dollars), miles: number (total miles of those rides) }.
export function mergeFareStats(live, base) {
  const n = live.fares.length, bn = base ? Number(base.fare_rides) || 0 : 0;
  const liveSum = live.fares.reduce((s, f) => s + f, 0);
  const total = n + bn;
  if (!total) return { rides: 0, median_fare: null, average_fare: null, per_mile: null };
  const sum = liveSum + (bn ? Number(base.fare_sum) : 0);
  const miles = live.miles + (bn ? Number(base.fare_miles) : 0);
  let median = null;
  if (!bn) median = medianOf(live.fares);
  else if (!n) median = num(base.median_fare);   // the recorded median, unchanged
  return { rides: total, median_fare: median === null ? null : round(median), average_fare: round(sum / total), per_mile: miles > 0 ? round(sum / miles) : null };
}

function medianOf(values) {
  const s = [...values].sort((a, b) => a - b), mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Homepage ride totals (worker/homepage-stats.js rideStats): every field that
// can be combined exactly is; rides_30d stays live (a window, not a total).
export function mergeRideTotals(live, base) {
  if (!base) return live;
  const rides = live.rides + Number(base.rides);
  const withMiles = live.with_miles + Number(base.with_miles);
  const miles = (live.miles || 0) + Number(base.miles);
  const withMinutes = live.with_minutes + Number(base.minutes_rides);
  const minutesSum = (live.minutes || 0) * live.with_minutes + Number(base.average_minutes) * Number(base.minutes_rides);
  const longest = Math.max(live.longest == null ? -Infinity : Number(live.longest), Number(base.longest_miles));
  return { rides, miles, with_miles: withMiles, longest: Number.isFinite(longest) ? longest : null,
    minutes: withMinutes ? minutesSum / withMinutes : null, with_minutes: withMinutes, rides_30d: live.rides_30d };
}

// Weekly fare averages merged week by week (sum = average x rides).
export function mergeWeeklyFares(liveWeeks, base) {
  const weeks = new Map(liveWeeks);
  for (const w of (base && base.weekly_fares) || []) {
    const b = weeks.get(w.week) || { sum: 0, n: 0 };
    b.sum += Number(w.average_fare) * Number(w.rides); b.n += Number(w.rides);
    weeks.set(w.week, b);
  }
  return weeks;
}

// Recovered Daily rows for the given dates, keyed by date.
export async function recoveredDays(sql, dates) {
  try {
    const { results } = await sql.prepare(`SELECT date, registry, dmv, sightings, cameras, cybercab, model_y, complete
      FROM recovered_daily WHERE date IN (${dates.map(() => '?').join(', ')})`).bind(...dates).all();
    return new Map((results || []).map(r => [r.date, r]));
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return new Map();
    throw e;
  }
}

// Recovered TxDMV totals, oldest first.
export async function recoveredDmvPoints(sql) {
  try {
    const { results } = await sql.prepare(`SELECT date, total, cybercab, model_y, approx, baseline, added, polled_at
      FROM recovered_dmv_points ORDER BY date`).all();
    return (results || []).map(r => ({ ...r, approx: !!r.approx, baseline: !!r.baseline, added: r.added ? JSON.parse(r.added) : null }));
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return [];
    throw e;
  }
}

// A vehicle's recorded ride totals merged with its live ones (public detail page).
export function mergeVehicleHistory(live, base) {
  if (!base) return live;
  const minDate = (a, b) => (!a ? b || null : !b ? a : a < b ? a : b);
  const maxDate = (a, b) => (!a ? b || null : !b ? a : a > b ? a : b);
  const areas = [...new Set([live.service_areas, base.service_areas].filter(Boolean).flatMap(s => String(s).split(',')))];
  return {
    ...live,
    trip_count: (Number(live.trip_count) || 0) + Number(base.trip_count),
    first_ride_date: minDate(live.first_ride_date, base.first_ride_date),
    last_ride_date: maxDate(live.last_ride_date, base.last_ride_date),
    total_distance: live.total_distance == null && base.total_distance == null ? null
      : round((Number(live.total_distance) || 0) + (Number(base.total_distance) || 0), 1),
    service_areas: areas.length ? areas.join(',') : null
  };
}
