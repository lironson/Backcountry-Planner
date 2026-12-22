// Safety logic. Pure functions only: no DOM, no network, no clock (pass `now` in).
// House rules, not Avalanche Canada's. Anything missing, stale or unrecognised
// must never give a better verdict. See SPEC.md sections 3 and 4.

export const BANDS = ['alp', 'tln', 'btl'];
export const BAND_NAMES = { alp: 'Alpine', tln: 'Treeline', btl: 'Below treeline' };
export const DANGER = ['low', 'moderate', 'considerable', 'high', 'extreme'];
export const ATES = ['simple', 'challenging', 'complex', 'extreme'];
export const NOT_TOUCHED = 'none';

export const NORMAL = 'normal', EXTRA = 'extra', NOT_RECOMMENDED = 'not-recommended';
export const CAUTION_NAMES = { [NORMAL]: 'Normal caution', [EXTRA]: 'Extra caution', [NOT_RECOMMENDED]: 'Not recommended' };

export const GO = 'GO', MODS = 'GO WITH MODIFICATIONS', NOGO = 'NO-GO';
const RANK = { [GO]: 0, [MODS]: 1, [NOGO]: 2 };

// Columns: simple, challenging, complex, extreme terrain.
export const TRIP_TABLE = {
  low:          [NORMAL, NORMAL, EXTRA, EXTRA],
  moderate:     [NORMAL, EXTRA, EXTRA, NOT_RECOMMENDED],
  considerable: [NORMAL, EXTRA, NOT_RECOMMENDED, NOT_RECOMMENDED],
  high:         [EXTRA, NOT_RECOMMENDED, NOT_RECOMMENDED, NOT_RECOMMENDED],
  extreme:      [NOT_RECOMMENDED, NOT_RECOMMENDED, NOT_RECOMMENDED, NOT_RECOMMENDED],
};

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Unknown danger or terrain is always "not recommended". */
export function tripCheck(danger, ates) {
  const row = Object.hasOwn(TRIP_TABLE, danger ?? '') ? TRIP_TABLE[danger] : null;
  const col = ATES.indexOf(ates);
  return row && col >= 0 ? row[col] : NOT_RECOMMENDED;
}

/** Calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function dateInZone(instant, timezone) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(instant));
  const get = (t) => p.find((x) => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftDate(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const samePlace = (a, b) => a && ['lat', 'long'].every((k) => a[k] !== '' && a[k] != null && b[k] !== '' && b[k] != null && Number(a[k]) === Number(b[k]));

/** Is the forecast itself fit to use right now? */
export function forecastStatus(forecast, now, trip = null) {
  if (!forecast) return { usable: false, reason: 'No forecast loaded.' };
  if (forecast.failed) return { usable: false, reason: `Last forecast request failed${typeof forecast.failed === 'string' ? ` (${forecast.failed})` : ''}.` };
  if (trip && !samePlace(forecast.point, trip)) return { usable: false, reason: 'Forecast was loaded for a different location.' };
  const issued = Date.parse(forecast.issued), until = Date.parse(forecast.validUntil), t = new Date(now).getTime();
  if (!Number.isFinite(issued) || !Number.isFinite(until)) return { usable: false, reason: 'Forecast has no readable issue or expiry time.' };
  if (!Number.isFinite(t) || issued > t + 3600e3) return { usable: false, reason: 'Forecast issue time is in the future. Check the clock on this device.' };
  if (until <= t) return { usable: false, reason: 'Forecast has expired.' };
  if (forecast.problems === null) return { usable: false, reason: 'Avalanche problems in this forecast could not be read.' };
  return { usable: true, reason: '' };
}

const ratingOn = (forecast, date, band) => {
  const value = forecast?.days?.find((d) => d.date === date)?.ratings?.[band]?.value;
  return DANGER.includes(value) ? value : null;
};

/**
 * Danger used for one band. The forecast counts only while usable. A rating
 * entered by hand counts only for the date it was entered for, and can raise a
 * usable forecast rating but never lower it.
 */
export function dangerFor({ forecast, manual, date, band, now, trip }) {
  const status = forecastStatus(forecast, now, trip);
  const official = status.usable ? ratingOn(forecast, date, band) : null;
  const byHand = manual?.date === date && DANGER.includes(manual?.[band]) ? manual[band] : null;
  if (official && byHand && DANGER.indexOf(byHand) > DANGER.indexOf(official)) return { value: byHand, source: 'hand' };
  if (official) return { value: official, source: 'forecast' };
  if (byHand) return { value: byHand, source: 'hand' };
  const why = !status.usable ? status.reason
    : forecast.days?.some((d) => d.date === date) ? 'The forecast has no rating this page recognises for this band.'
    : 'The forecast does not cover the trip date.';
  return { value: null, source: 'none', why };
}

/** true / false / null when it can't be told. `forecast.history` maps date -> band ratings from earlier forecasts for the same point. */
export function dangerRising({ forecast, date, band, danger, trip }) {
  if (!forecast || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || (trip && !samePlace(forecast.point, trip))) return null;
  const prev = shiftDate(date, -1);
  const saved = forecast.history?.[prev]?.[band];
  const before = ratingOn(forecast, prev, band) ?? (DANGER.includes(saved) ? saved : null);
  if (!before || !DANGER.includes(danger)) return null;
  return DANGER.indexOf(danger) > DANGER.indexOf(before);
}

export const isPersistent = (problem) => /persistent/i.test(`${problem?.type ?? ''} ${problem?.name ?? ''}`);

// Slope check. Scoring follows Avalanche Canada's Slope Evaluator card v3.0 (2025),
// read Dec 21, 2026 from avysavvy.avalanche.ca/en-ca/slope-evaluation.
export const FIELD_CONDITIONS = {
  considerable: 'Danger rating is Considerable or higher',
  persistent: 'Persistent or deep persistent slab problem',
  avalanches: 'Slab avalanches in the area today or yesterday',
  instability: 'Whumpfing, shooting cracks or drum-like sounds',
  loading: 'Loading in the past 48 hours: about 30 cm of new snow, wind transport, or rain',
  warming: 'Critical warming: rapid rise to near 0 °C, or wet upper snowpack',
};
// Seen in the field, any one of these calls off the route (house rule).
export const FIELD_SIGNS = ['avalanches', 'instability', 'loading', 'warming'];
export const FIELD_TERRAIN = {
  size: 'Slope could produce a size 2 or larger avalanche',
  open: 'Open terrain or widely spaced glades',
  traps: 'Terrain traps: gullies, trees, cliffs',
};
export const STEEPNESS = { 0: 'Under 30°', 1: '30° to 35°', 2: 'Over 35°' };

const [N, X, R] = [NORMAL, EXTRA, NOT_RECOMMENDED];
// Row: conditions score 0-6. Column: terrain score 1-5.
export const SLOPE_TABLE = [
  [N, N, N, N, X],
  [N, N, X, X, X],
  [N, X, X, X, R],
  [N, X, X, R, R],
  [X, X, R, R, R],
  [X, R, R, R, R],
  [R, R, R, R, R],
];

/** Anything unanswered scores as a yes. Terrain 0 is off the card, so it reads as 1. */
export function slopeCheck(field = {}) {
  const worst = (k) => field?.[k] !== false;
  const conditions = Object.keys(FIELD_CONDITIONS).filter(worst).length;
  const steep = [0, 1, 2].includes(field?.steep) ? field.steep : 2;
  const terrain = steep + Object.keys(FIELD_TERRAIN).filter(worst).length;
  const unanswered = [...Object.keys(FIELD_CONDITIONS), ...Object.keys(FIELD_TERRAIN)].filter((k) => typeof field?.[k] !== 'boolean').length
    + ([0, 1, 2].includes(field?.steep) ? 0 : 1);
  return { conditions, terrain, unanswered, result: SLOPE_TABLE[conditions][Math.max(1, terrain) - 1] };
}

const blank = (v) => v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v));
const outside = (v, min, max) => blank(v) || !Number.isFinite(Number(v)) || Number(v) < min || Number(v) > max;

/** Every required input that is blank or makes no sense. */
export function missingInputs(trip, now, timezone = 'America/Vancouver') {
  const m = [];
  if (blank(trip.name)) m.push('trip name');
  if (outside(trip.lat, -90, 90)) m.push('latitude');
  if (outside(trip.long, -180, 180)) m.push('longitude');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip.date ?? '')) m.push('trip date');
  else if (trip.date < dateInZone(now, timezone)) m.push('a trip date that is not in the past');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trip.start ?? '')) m.push('start time');
  for (const b of BANDS) {
    const v = trip.ates?.[b];
    if (v !== NOT_TOUCHED && !ATES.includes(v)) m.push(`ATES class for ${BAND_NAMES[b].toLowerCase()} (or "not touched")`);
  }
  if (BANDS.every((b) => trip.ates?.[b] === NOT_TOUCHED)) m.push('at least one elevation band');
  if (outside(trip.distance, 0.1, 100)) m.push('distance');
  if (outside(trip.gain, 0, 6000)) m.push('elevation gain');
  if (outside(trip.paceUp, 0.5, 20)) m.push('uphill pace');
  if (outside(trip.paceDown, 0.5, 40)) m.push('downhill pace');
  if (outside(trip.breaks, 0, 1000)) m.push('break time');
  if (outside(trip.maxHours, 0.5, 48)) m.push('maximum hours');
  if (outside(trip.partySize, 1, 30) || !Number.isInteger(Number(trip.partySize))) m.push('party size');
  if (!['0', '1', '2'].includes(String(trip.ast ?? ''))) m.push('lowest AST level');
  if (outside(trip.experience, 0, 80)) m.push('least experience');
  if (blank(trip.comms)) m.push('comms');
  return m;
}

/**
 * The verdict. Starts at GO and can only get worse.
 * Returns { verdict, reasons: [{level, text, change}], segments, warnings }.
 */
export function evaluateTrip({ trip, forecast, manual, field, now }) {
  const reasons = [], warnings = [];
  const add = (level, text, change) => reasons.push({ level, text, change });
  const missing = missingInputs(trip, now, forecast?.timezone || undefined);
  if (missing.length) add(NOGO, `Missing: ${missing.join(', ')}.`, 'Fill in every required input.');

  const touched = BANDS.filter((b) => trip.ates?.[b] !== NOT_TOUCHED);
  const segments = touched.map((band) => {
    const danger = dangerFor({ forecast, manual, date: trip.date, band, now, trip });
    const ates = ATES.includes(trip.ates?.[band]) ? trip.ates[band] : null;
    return { band, danger, ates, caution: tripCheck(danger.value, ates) };
  });

  for (const s of segments) {
    const name = BAND_NAMES[s.band];
    if (!s.danger.value) {
      add(NOGO, `${name}: no usable danger rating. ${s.danger.why}`, 'Get a current forecast, or enter the published rating by hand.');
    } else if (s.ates && s.caution === NOT_RECOMMENDED) {
      add(NOGO, `${name}: ${cap(s.danger.value)} danger in ${cap(s.ates)} terrain is not recommended.`, 'Pick lower-class terrain in this band, stay out of it, or wait for the danger to drop.');
    } else if (s.ates && s.caution === EXTRA) {
      add(MODS, `${name}: ${cap(s.danger.value)} danger in ${cap(s.ates)} terrain calls for extra caution.`, 'Pick lower-class terrain in this band, or wait for the danger to drop.');
    }
    if (s.danger.source === 'hand') {
      add(MODS, `${name}: danger rating was entered by hand, not read from the forecast.`, 'Load a current forecast that covers the trip date.');
    }
    if (s.danger.value) {
      const rising = dangerRising({ forecast, date: trip.date, band: s.band, danger: s.danger.value, trip });
      if (rising === true) add(MODS, `${name}: danger is rising on the trip day.`, 'Pick a day when the danger is steady or falling.');
      if (rising === null) add(MODS, `${name}: no rating for the day before, so danger is treated as rising.`, "Reload the forecast so the day-before rating can be read.");
    }
  }

  const status = forecastStatus(forecast, now, trip);
  if (status.usable) {
    for (const p of forecast.problems) {
      const bands = isPersistent(p) ? touched.filter((b) => !p.bands || p.bands[b]?.length) : [];
      if (bands.length) add(MODS, `${p.name} in ${bands.map((b) => BAND_NAMES[b].toLowerCase()).join(', ')}.`, 'Avoid the aspects and elevations shown for this problem, or wait until it is off the forecast.');
    }
    if (trip.date && dateInZone(forecast.validUntil, forecast.timezone) < trip.date) {
      warnings.push('This forecast expires before the trip day. Reload it on the morning and read the verdict again.');
    }
  } else {
    warnings.push('Avalanche problems are unknown without a current forecast. Assume a persistent slab until you know otherwise.');
  }

  const size = Number(trip.partySize);
  if (size === 1) add(NOGO, 'Party of one: nobody is there to dig you out.', 'Go with a partner who has gear and training.');
  if (size === 2) add(MODS, 'Party of two: one burial leaves one rescuer.', 'Add a third person.');
  const gear = Array.isArray(trip.gear) ? trip.gear : [];
  for (let i = 0; i < (Number.isInteger(size) && size > 0 ? Math.min(size, 30) : 0); i++) {
    const lacks = ['transceiver', 'probe', 'shovel'].filter((g) => gear[i]?.[g] !== true);
    if (lacks.length) add(NOGO, `Person ${i + 1} has no ${lacks.join(', ')}.`, 'Everyone carries a transceiver, probe and shovel.');
  }
  if (String(trip.ast) === '0') {
    if (segments.every((s) => s.ates === 'simple')) add(MODS, 'Someone has no AST training. Simple terrain only.', 'Everyone takes AST 1.');
    else add(NOGO, 'Someone has no AST training and the route goes above Simple terrain.', 'Stay in Simple terrain, or everyone takes AST 1.');
  }

  for (const key of FIELD_SIGNS) {
    const label = FIELD_CONDITIONS[key];
    if (field?.[key] === true) add(NOGO, `Field sign: ${label.toLowerCase()}.`, 'Retreat to the simpler plan. This route is off for the day.');
  }

  if (trip.comms === 'none') warnings.push('No way to call for help. Carry a satellite messenger, radio or phone with known coverage.');
  if (trip.comms === 'phone') warnings.push('Phone only: check there is coverage at the objective, not just the trailhead.');

  const verdict = reasons.reduce((v, r) => (RANK[r.level] > RANK[v] ? r.level : v), GO);
  reasons.sort((a, b) => RANK[b.level] - RANK[a.level]);
  return { verdict, reasons, segments, warnings };
}
