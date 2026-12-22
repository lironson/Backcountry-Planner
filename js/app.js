// Page wiring. Everything that decides safety lives in verdict.js and timeline.js.
import * as V from './verdict.js';
import { planTimeline, sunTimes, minutesInZone, clock, duration } from './timeline.js';
import { forecastUrl, parseForecast, ratingsFor, cleanHtml, escapeHtml as esc, safeUrl } from './forecast.js';
import { weatherUrl, parseWeather, dayStats, weatherFlags } from './weather.js';
import { rose, steps, timeChart, dayChart, compass } from './charts.js';

// Skips the write when nothing changed, so open tables and scroll positions survive a refresh.
const drawn = new WeakMap();
const put = (el, html) => { if (drawn.get(el) !== html) { drawn.set(el, html); el.innerHTML = html; } };
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(`bp.${k}`)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(`bp.${k}`, JSON.stringify(v)); return true; } catch { return false; } };

const PRESETS = [{ name: 'Red Heather', lat: 49.785, long: -123.07 }];
const DEFAULT_TZ = 'America/Vancouver';
const emptyTrip = () => ({ ates: {}, gear: [], points: [] });
const S = {
  trip: { ...emptyTrip(), ...read('trip', {}) }, forecast: read('forecast', null), weather: read('weather', null), manual: read('manual', {}),
  field: read('field', {}), contact: read('contact', {}), zones: read('zones', []), log: read('log', []), card: read('card', null), loading: false, loadError: '',
};
const tz = () => S.forecast?.timezone || DEFAULT_TZ;
const today = () => V.dateInZone(Date.now(), tz());
const lower = (s) => String(s).toLowerCase();
const VCLASS = { [V.GO]: 'v-go', [V.MODS]: 'v-mods', [V.NOGO]: 'v-nogo' };
const stamp = (ms, zone = tz()) => { const d = new Date(ms); return Number.isNaN(d.getTime()) ? 'unknown' : lower(d.toLocaleString('en-CA', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })); };
const age = (ms) => { const m = Math.max(0, Math.round((Date.now() - new Date(ms)) / 6e4)); return !Number.isFinite(m) ? 'unknown age' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`; };
const hasPoint = () => S.trip.lat !== '' && S.trip.lat != null && S.trip.long !== '' && S.trip.long != null && Math.abs(S.trip.lat) <= 90 && Math.abs(S.trip.long) <= 180;
const sameSpot = (o) => o?.point && hasPoint() && o.point.lat === Number(S.trip.lat) && o.point.long === Number(S.trip.long);
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '');

const assess = () => V.evaluateTrip({ trip: S.trip, forecast: S.forecast, manual: S.manual, field: S.field, now: Date.now() });
function timeline() {
  let sun = null;
  if (hasPoint() && validDate(S.trip.date)) sun = sunTimes(S.trip.date, Number(S.trip.lat), Number(S.trip.long));
  return planTimeline(S.trip, sun ? minutesInZone(sun.sunset, tz()) : null, sun ? minutesInZone(sun.sunrise, tz()) : null);
}

/* ---------- loading ---------- */
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!r.ok) throw new Error(`status ${r.status}`);
  return r.json();
}
const whyFailed = (e) => (e.name === 'TimeoutError' ? 'timed out' : e instanceof TypeError ? 'no connection' : e.message);

async function loadHistory() {
  const f = S.forecast, date = S.trip.date;
  if (!f || f.failed || !sameSpot(f) || !validDate(date)) return;
  const prev = V.shiftDate(date, -1), at = `${prev}T18:00:00Z`;
  if (f.history[prev] || f.days.some((d) => d.date === prev) || Date.parse(at) > Date.now()) return;
  try {
    const ratings = ratingsFor(parseForecast(await getJson(forecastUrl(f.point, at)), f.point), prev);
    if (ratings && S.forecast === f) { f.history[prev] = ratings; write('forecast', f); }
  } catch { /* unknown day-before rating is treated as rising */ }
}

async function load() {
  if (S.loading) return;
  if (!hasPoint()) { S.loadError = 'enter a latitude and longitude first.'; return render(); }
  S.loading = true; S.loadError = ''; render();
  const point = { lat: Number(S.trip.lat), long: Number(S.trip.long), elevation: S.trip.elevation };
  const errors = [];
  await Promise.all([
    getJson(forecastUrl(point)).then((j) => {
      const old = S.forecast, next = parseForecast(j, point, Date.now());
      if (old?.point?.lat === point.lat && old.point.long === point.long) next.history = old.history ?? {};
      S.forecast = next; write('forecast', next);
    }).catch((e) => {
      errors.push(`avalanche forecast: ${whyFailed(e)}.`);
      if (S.forecast) { S.forecast.failed = whyFailed(e); write('forecast', S.forecast); }
    }),
    getJson(weatherUrl(point)).then((j) => { S.weather = parseWeather(j, point, Date.now()); write('weather', S.weather); })
      .catch((e) => errors.push(`weather: ${whyFailed(e)}.`)),
  ]);
  await loadHistory();
  S.loading = false; S.loadError = errors.join(' '); render();
}

/* ---------- output ---------- */
const reasonList = (r) => `<ul class="reasons">${r.reasons.map((x) => `<li><span class="r-note">${lower(x.level)}</span><p>${esc(x.text)}</p><p class="quiet">to change it: ${esc(x.change)}</p></li>`).join('')}</ul>`;
const warns = (list) => list.map((w) => `<p class="warn">${esc(w)}</p>`).join('');

function matrix(r) {
  const at = (d, a) => r.segments.filter((s) => s.danger.value === d && s.ates === a).map((s) => V.BAND_NAMES[s.band]);
  return `<div class="block"><h3>danger and terrain</h3><p class="quiet">your bands are outlined. the worst one sets the result. read from the Avaluator Trip Planner v3.0 card with every boundary rounded to the cautious side. <a href="https://avysavvy.avalanche.ca/en-ca/the-avaluator-trip-planner" target="_blank" rel="noopener">see the card</a>.</p>
  <div class="scroll"><table class="matrix"><thead><tr><th scope="col">danger</th>${V.ATES.map((a) => `<th scope="col">${a}</th>`).join('')}</tr></thead><tbody>${[...V.DANGER].reverse().map((d) => `<tr><th scope="row">${d}</th>${V.ATES.map((a) => { const c = V.tripCheck(d, a), b = at(d, a); return `<td class="c-${c}${b.length ? ' here' : ''}">${lower(V.CAUTION_NAMES[c]).replace("recommended", "recom&shy;mended")}${b.length ? `<br>${esc(b.join(', '))}` : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

function renderVerdict(r) {
  const f = S.forecast;
  put($('#verdict-out'), `<div class="block"><div class="verdict ${VCLASS[r.verdict]}"><div><strong>${lower(r.verdict)}</strong><p class="quiet">planning aid, not a safety guarantee.</p></div></div>
    <p class="r-note">${f && sameSpot(f) ? `forecast issued ${stamp(f.issued)} · expires ${stamp(f.validUntil)} · loaded ${age(f.fetchedAt)}` : 'no forecast for this location'}</p>
    ${warns(r.warnings)}${r.reasons.length ? reasonList(r) : '<p>no house rule was triggered. keep checking conditions all day.</p>'}${matrix(r)}</div>`);
  const bar = $('#bar'); bar.className = VCLASS[r.verdict];
  put(bar, `${lower(r.verdict)}<span>${r.reasons.length} reason${r.reasons.length === 1 ? '' : 's'} · planning aid only</span>`);
}

const LIKELY = ['unlikely', 'possible', 'likely', 'veryLikely', 'almostCertain'];
const LIKELY_NAMES = ['unlikely', 'possible', 'likely', 'very likely', 'almost certain'];
const SIZES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const ASPECT_TEXT = (a) => (a.length === 8 ? 'all aspects' : a.length ? a.join(', ').toUpperCase() : 'not listed');

function problemHtml(p) {
  const l = p.likelihood.split('_').map((x) => LIKELY.indexOf(x)), okL = l.length && l.every((i) => i >= 0);
  const okS = p.size.min !== null && p.size.max !== null;
  return `<article class="problem"><div>${rose(p.bands)}<p class="r-note">centre alpine, middle treeline, outside below treeline</p></div><div class="block"><h4>${esc(p.name)}</h4>
    ${p.bands ? '' : '<p class="warn">aspects and elevations could not be read. treat every slope as affected.</p>'}
    <table><tbody>${V.BANDS.map((b) => `<tr><th scope="row">${lower(V.BAND_NAMES[b])}</th><td>${p.bands ? ASPECT_TEXT(p.bands[b]) : 'unknown'}</td></tr>`).join('')}</tbody></table>
    <div><p>chance of avalanches</p>${okL ? steps(LIKELY_NAMES, Math.min(...l), Math.max(...l)) : `<p>${esc(p.likelihood || 'not given')}</p>`}</div>
    <div><p>expected size${okS ? `: ${p.size.min} to ${p.size.max}` : ''}</p>${okS ? steps(SIZES, SIZES.findIndex((s) => s >= p.size.min), SIZES.findLastIndex((s) => s <= p.size.max)) : '<p>not given</p>'}</div>
    <div class="prose">${cleanHtml(p.comment)}</div></div></article>`;
}

function renderForecast() {
  $('#load').disabled = S.loading;
  $('#load').textContent = S.loading ? 'loading' : S.forecast && sameSpot(S.forecast) ? 'reload forecast and weather' : 'load forecast and weather';
  $('#load-note').textContent = S.loadError;
  const f = S.forecast, out = $('#forecast-out');
  if (!f) { put(out, '<p class="quiet">no forecast loaded yet.</p>'); return; }
  const st = V.forecastStatus(f, Date.now(), S.trip), date = S.trip.date;
  const prev = validDate(date) ? V.shiftDate(date, -1) : null, before = f.history?.[prev] && !f.days.some((d) => d.date === prev);
  const cols = [...(before ? [{ date: prev, name: 'day before', ratings: Object.fromEntries(V.BANDS.map((b) => [b, { value: f.history[prev][b] }])) }] : []), ...f.days].sort((a, b) => (a.date < b.date ? -1 : 1));
  const cell = (x) => { // number and name, never colour alone
    const i = V.DANGER.indexOf(x.value); return `<td class="d-${i < 0 ? 'unknown' : x.value}">${i < 0 ? esc(lower(x.label || 'no rating')) : `<b>${i + 1}</b> ${x.value}`}</td>`; };
  const partner = f.owner.id !== 'avalanche-canada' && f.owner.name;
  put(out, `<div class="block">
    ${st.usable ? '' : `<p class="warn">${esc(st.reason)} the verdict ignores it.</p>`}${date && !f.days.some((d) => d.date === date) ? '<p class="warn">this forecast does not cover your trip date.</p>' : ''}
    <h3>${esc(f.title)}</h3>
    <p class="quiet">issued ${stamp(f.issued)} by ${esc(f.forecaster || f.owner.name)}. expires ${stamp(f.validUntil)}. loaded ${age(f.fetchedAt)}. times are ${esc(f.timezone)}.</p>
    <p>source: <a href="${safeUrl(f.url) || 'https://avalanche.ca'}" target="_blank" rel="noopener">Avalanche Canada, avalanche.ca</a>${partner ? `, issued by ${safeUrl(f.owner.url) ? `<a href="${safeUrl(f.owner.url)}" target="_blank" rel="noopener">${esc(partner)}</a>` : esc(partner)}` : ''}</p>
    ${[f.message, ...f.notices, f.comment].filter(Boolean).map((m) => `<div class="warn prose">${cleanHtml(m)}</div>`).join('')}
    <div class="prose">${cleanHtml(f.highlights)}</div>
    <h3>danger ratings</h3>
    <div class="scroll"><table class="danger"><thead><tr><th scope="col">band</th>${cols.map((d) => `<th scope="col" class="${d.date === date ? 'tripcol' : ''}">${esc(lower(d.name))}<br>${d.date.slice(5)}${d.date === date ? ' trip' : ''}</th>`).join('')}</tr></thead>
    <tbody>${V.BANDS.map((b) => `<tr><th scope="row">${lower(V.BAND_NAMES[b])}</th>${cols.map((d) => cell(d.ratings[b])).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="quiet">confidence: ${esc(lower(f.confidence.label || 'not given'))}. ${f.confidence.statements.map(esc).join(' ')}</p>
    <h3>avalanche problems</h3>${f.problems === null ? '<p class="warn">could not be read.</p>' : f.problems.length ? f.problems.map(problemHtml).join('') : '<p>none listed.</p>'}
    ${f.advice.length ? `<h3>terrain and travel advice</h3><ul>${f.advice.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
    ${f.summaries.map((s) => `<h3>${esc(lower(s.name))}</h3><div class="prose">${cleanHtml(s.html)}</div>`).join('')}
    ${f.images.filter((i) => safeUrl(i.url)).map((i) => `<figure><img src="${safeUrl(i.url)}" alt="${esc(i.alt)}" loading="lazy"><figcaption class="prose quiet">${cleanHtml(i.caption)}${i.credit ? `<p>photo: ${esc(i.credit)}${i.taken ? `, ${stamp(i.taken)}` : ''}</p>` : ''}</figcaption></figure>`).join('')}</div>`);
}

const bin6 = (hours, k) => { const out = []; for (let i = 0; i < hours.length; i += 6) { const v = hours.slice(i, i + 6).map((h) => h[k]); out.push(v.includes(null) ? null : v.reduce((a, b) => a + b, 0)); } return out; };
const num = (v, u, d = 0) => (v === null || v === undefined ? 'no data' : `${v.toFixed(d)} ${u}`);
const rng = (r, u, d = 0) => (r ? `${r.min.toFixed(d)} to ${r.max.toFixed(d)} ${u}` : 'no data');

function deviceOffsetWrong(w) {
  try {
    const now = new Date(), p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: w.timezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
    return Math.abs(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - now.getTime() - w.offset * 1000) > 12e4;
  } catch { return true; }
}

let weatherKey = '';
function renderWeather() {
  const w = S.weather, out = $('#weather-out');
  if (!w || !sameSpot(w)) { weatherKey = ''; out.innerHTML = '<p class="quiet">loads with the forecast, for the same point.</p>'; return; }
  const date = S.trip.date, s = validDate(date) ? dayStats(w, date) : null, H = w.hours, T = H.map((h) => h.time), T6 = T.filter((_, i) => i % 6 === 0);
  const now = `${V.dateInZone(Date.now(), w.timezone)}T${clock(Math.floor(minutesInZone(Date.now(), w.timezone) / 60) * 60)}`;
  const key = [w.fetchedAt, date, S.trip.elevation, innerWidth, now, document.fonts?.status].join();
  if (key === weatherKey) return;
  weatherKey = key;
  const old = Date.now() - w.fetchedAt > 12 * 36e5;
  const tableHours = H.filter((h, i) => i % 3 === 0);
  out.innerHTML = `<div class="block">
    <p class="quiet">Open-Meteo model forecast for ${w.point.lat}, ${w.point.long} at ${Math.round(w.elevation)} m, loaded ${stamp(w.fetchedAt)}. ${w.askedElevation ? '' : 'that is the ground elevation at the point. add a high point elevation above and reload to get it for your objective. '}models miss local wind and snow. it never changes the verdict. compare with the weather summary above and Avalanche Canada's <a href="https://avalanche.ca/weather/forecast" target="_blank" rel="noopener">mountain weather forecast</a>.</p>
    ${old ? '<p class="warn">this weather is more than 12 hours old. reload it.</p>' : ''}
    ${S.trip.elevation && Number(S.trip.elevation) !== w.askedElevation ? '<p class="warn">high point elevation has changed since this was loaded. reload to match it.</p>' : ''}
    ${deviceOffsetWrong(w) ? '<p class="warn">this device has old time zone data, so clock times on this page may be off by an hour. update its software.</p>' : ''}
    ${validDate(date) ? `<h3>trip day, ${date}</h3>${weatherFlags(s).map((x) => `<p class="warn">${esc(x)}</p>`).join('')}` : ''}
    ${s ? `<dl class="tiles"><div><dt>new snow, 24 h to 06:00</dt><dd>${num(s.snow24, 'cm')}</dd></div><div><dt>new snow, 48 h to 06:00</dt><dd>${num(s.snow48, 'cm')}</dd></div><div><dt>new snow, 72 h to 06:00</dt><dd>${num(s.snow72, 'cm')}</dd></div><div><dt>snow on the day</dt><dd>${num(s.snowDay, 'cm')}</dd></div><div><dt>water, 48 h to 06:00</dt><dd>${num(s.precip48, 'mm')}</dd></div><div><dt>water on the day</dt><dd>${num(s.precipDay, 'mm')}</dd></div><div><dt>temperature</dt><dd>${rng(s.temp, '°C')}</dd></div><div><dt>freezing level</dt><dd>${rng(s.freezing, 'm')}</dd></div><div><dt>wind near 1500 m</dt><dd>${rng(s.wind850, 'km/h')}</dd></div><div><dt>gusts at the point</dt><dd>${rng(s.gust, 'km/h')}</dd></div></dl>` : ''}
    <p class="quiet">charts run from 3 days back to 6 days ahead. the shaded day is your trip. slide across a chart to read values.</p>
    <div class="plot"><h3>temperature, °C</h3><div id="c-temp"></div></div>
    <div class="plot"><h3>freezing level, m</h3><div id="c-frz"></div></div>
    <div class="plot"><h3>new snow, cm per 6 h</h3><div id="c-snow"></div></div>
    <div class="plot"><h3>precipitation as water, mm per 6 h</h3><div id="c-rain"></div></div>
    <div class="plot"><h3>wind, km/h</h3><p class="key"><span><i class="k"></i>near 1500 m (850 hPa)</span><span><i class="k k2"></i>gusts at the point</span></p><div id="c-wind"></div><p class="quiet">arrows show where the 1500 m wind blows to. slab builds on the slopes they point at.</p></div>
    <div class="plot"><h3>cloud cover, %</h3><div id="c-cloud"></div></div>
    <div class="plot"><h3>visibility, km</h3><div id="c-vis"></div></div>
    <details><summary>every 3 hours as a table</summary><div class="scroll"><table><thead><tr>${['time', 'temp °C', 'freezing m', 'snow cm 3h', 'water mm 3h', '1500 m wind', 'point wind', 'gust', 'cloud %', 'vis km'].map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${tableHours.map((h, i) => { const three = (k) => { const v = H.slice(i * 3, i * 3 + 3).map((x) => x[k]); return v.includes(null) ? '-' : (Math.round(v.reduce((a, b) => a + b, 0) * 10) / 10); }; const n = (v, d = 0) => (v === null ? '-' : v.toFixed(d)); return `<tr><th scope="row">${h.time.slice(5).replace('T', ' ')}</th><td>${n(h.temperature_2m)}</td><td>${n(h.freezing_level_height)}</td><td>${three('snowfall')}</td><td>${three('precipitation')}</td><td>${n(h.wind_speed_850hPa)} ${h.wind_direction_850hPa === null ? '' : compass(h.wind_direction_850hPa)}</td><td>${n(h.wind_speed_10m)} ${h.wind_direction_10m === null ? '' : compass(h.wind_direction_10m)}</td><td>${n(h.wind_gusts_10m)}</td><td>${n(h.cloud_cover)}</td><td>${h.visibility === null ? '-' : (h.visibility / 1000).toFixed(0)}</td></tr>`; }).join('')}</tbody></table></div></details></div>`;
  const col = (k) => H.map((h) => h[k]), base = { times: T, band: date, now };
  timeChart($('#c-temp'), { ...base, series: [{ name: 'temperature', unit: '°C', values: col('temperature_2m') }], ref: { value: 0, name: '0 °C' }, format: (v) => v.toFixed(1) });
  timeChart($('#c-frz'), { ...base, floor: 0, series: [{ name: 'freezing level', unit: 'm', values: col('freezing_level_height') }], ref: { value: w.elevation, name: `this point ${Math.round(w.elevation)} m` } });
  const bars = { times: T6, band: date, now, kind: 'bar', floor: 0, format: (v) => v.toFixed(1) };
  timeChart($('#c-snow'), { ...bars, ceil: 5, series: [{ name: 'new snow', unit: 'cm', values: bin6(H, 'snowfall') }] });
  timeChart($('#c-rain'), { ...bars, ceil: 5, series: [{ name: 'precipitation', unit: 'mm', values: bin6(H, 'precipitation') }] });
  timeChart($('#c-wind'), { ...base, floor: 0, series: [{ name: 'wind near 1500 m', short: '1500 m', unit: 'km/h', values: col('wind_speed_850hPa') }, { name: 'gusts at the point', short: 'gust', unit: 'km/h', values: col('wind_gusts_10m'), dash: true }], arrows: col('wind_direction_850hPa') });
  timeChart($('#c-cloud'), { ...base, floor: 0, ceil: 100, series: [{ name: 'cloud cover', unit: '%', values: col('cloud_cover') }] });
  timeChart($('#c-vis'), { ...base, floor: 0, series: [{ name: 'visibility', unit: 'km', values: col('visibility').map((v) => (v === null ? null : v / 1000)) }] });
}

function renderTimeline(t) {
  const out = $('#timeline-out');
  if (!t) { out.innerHTML = '<p class="quiet">fill in start time, distance, gain, pace, breaks and maximum hours.</p>'; return; }
  const rows = [['start', clock(t.start)], ...t.points.filter((p) => Number.isFinite(p.arrive)).sort((a, b) => a.arrive - b.arrive).map((p) => [p.name || 'decision point', clock(p.arrive), p.rule]), ['high point', clock(t.top), `${duration(t.up)} up`],
    ['hard turnaround', clock(t.turnaround), `leave the high point by now. set by ${t.limitedBy}. if you turn sooner, you have more room`], ['back', clock(t.back), `${duration(t.down)} down`],
    ...(t.sunset == null ? [] : [['sunrise and sunset', `${clock(t.sunrise)}, ${clock(t.sunset)}`]]), ['call-out', clock(t.callOut), 'your contact calls for help if they have not heard from you']];
  out.innerHTML = `<div class="block">${t.sunset == null ? '<p class="warn">no sunset time yet. add date and coordinates, or daylight is not checked.</p>' : ''}${warns(t.warnings)}<div id="c-day"></div><table><tbody>${rows.map(([a, b, c]) => `<tr><th scope="row">${esc(a)}</th><td>${b}</td><td class="quiet">${esc(c ?? '')}</td></tr>`).join('')}</tbody></table><p class="quiet">up-and-back trip, breaks spread over the climb. trail breaking, transitions and slow groups all make this optimistic.</p></div>`;
  dayChart($('#c-day'), t);
}

function renderField() {
  const r = V.slopeCheck(S.field), signs = V.FIELD_SIGNS.filter((k) => S.field[k] === true);
  const cls = { normal: 'v-go', extra: 'v-mods', 'not-recommended': 'v-nogo' }[r.result];
  $('#field-out').innerHTML = `<div class="block">${signs.length ? '<p class="warn"><b>retreat to the simpler plan.</b> you have seen a sign of instability, so this route is off for the day whatever the score.</p>' : ''}
    <div class="verdict ${cls}"><div><strong>${lower(V.CAUTION_NAMES[r.result])}</strong><p>conditions ${r.conditions} of 6, terrain ${r.terrain} of 5${r.unanswered ? `. ${r.unanswered} unanswered, counted as yes` : ''}</p><p class="quiet">planning aid, not a safety guarantee.</p></div></div>
    <div class="scroll"><table class="matrix"><caption>conditions score down, terrain score across</caption><thead><tr><th></th>${[1, 2, 3, 4, 5].map((n) => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>${[6, 5, 4, 3, 2, 1, 0].map((c) => `<tr><th scope="row">${c}</th>${V.SLOPE_TABLE[c].map((x, i) => `<td class="c-${x}${c === r.conditions && i === Math.max(1, r.terrain) - 1 ? ' here' : ''}">${x === 'not-recommended' ? 'not rec.' : x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

/* ---------- sheets ---------- */
const sheetHtml = (rows) => `<dl>${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
const sheetText = (rows) => rows.map(([a, b]) => `${a}: ${b}`).join('\n');
const COMMS = { sat: 'satellite messenger', radio: 'radio', phone: 'phone only', none: 'none' };

function cardRows(r, t) {
  const f = S.forecast, T = S.trip, live = f && sameSpot(f);
  const rows = [['verdict', `${r.verdict}. planning aid, not a safety guarantee`], ['trip', `${T.name || 'unnamed'}, ${T.date || 'no date'}`]];
  rows.push(['forecast', live ? `issued ${stamp(f.issued)}, expires ${stamp(f.validUntil)}${V.forecastStatus(f, Date.now(), T).usable ? '' : ' (NOT USABLE)'}` : 'none']);
  for (const s of r.segments) rows.push([lower(V.BAND_NAMES[s.band]), `${s.danger.value ?? 'no rating'}${s.danger.source === 'hand' ? ' (by hand)' : ''}, ${s.ates ?? 'no ATES'} terrain: ${lower(V.CAUTION_NAMES[s.caution])}`]);
  if (live) for (const p of f.problems ?? []) rows.push([lower(p.name), (p.bands ? V.BANDS.filter((b) => p.bands[b].length).map((b) => `${lower(V.BAND_NAMES[b])}: ${ASPECT_TEXT(p.bands[b])}`).join('\n') : 'all slopes, aspects not readable') + (p.size.max === null ? '' : `\nsize ${p.size.min} to ${p.size.max}`)]);
  if (r.reasons.length) rows.push(['why', r.reasons.map((x) => `- ${x.text}`).join('\n')]);
  if (t) {
    rows.push(['times', `start ${clock(t.start)}, top ${clock(t.top)}, back ${clock(t.back)}\nHARD TURNAROUND ${clock(t.turnaround)}\ncall-out ${clock(t.callOut)}${t.sunset == null ? '' : `, sunset ${clock(t.sunset)}`}`]);
    for (const p of t.points) rows.push(['decide', `${p.name || 'point'}${Number.isFinite(p.arrive) ? ` ${clock(p.arrive)}` : ''}${p.rule ? `: go on only if ${p.rule}` : ''}`]);
  }
  if (T.avoid) rows.push(['avoid', T.avoid]);
  rows.push(['plan B', T.planB || 'not set'], ...(T.planC ? [['plan C', T.planC]] : []));
  rows.push(['turn back if', 'fresh avalanches, whumpfs or cracks, 30 cm of new snow or wind loading in 48 h, rapid warming, poor visibility, anyone unsure'], ['groups', 'one at a time on suspect slopes, watch from safe spots, regroup out of runouts'],
    ['emergency', `someone buried: search right away. call 911 or SOS as soon as a person is free\n${T.lat ?? '?'}, ${T.long ?? '?'}\ncomms: ${COMMS[T.comms] ?? 'not set'}`], ['source', 'Avalanche Canada, avalanche.ca']);
  return rows;
}

function contactRows(t) {
  const T = S.trip, C = S.contact, blank = 'not filled in';
  return [['trip', `${T.name || blank}, ${T.date || blank}`], ['party', `${C.people || blank}\n${T.partySize || '?'} people`], ['where', `${T.lat ?? '?'}, ${T.long ?? '?'}\nhttps://www.openstreetmap.org/?mlat=${T.lat ?? ''}&mlon=${T.long ?? ''}`],
    ['parked', `${C.parked || blank}\n${C.vehicle || 'vehicle not filled in'}`], ['times', t ? `start ${clock(t.start)}\nexpected back ${clock(t.back)}` : blank], ['call for help', t ? `if you have not heard from us by ${clock(t.callOut)} on ${T.date || 'the trip date'}` : blank],
    ['how', 'try our phones first, then call 911, ask for police and say search and rescue is needed. give them this plan'], ['our comms', `${COMMS[T.comms] ?? blank}${C.phone ? `, ${C.phone}` : ''}`], ['plan B', T.planB || blank], ['contact', C.contact || blank], ...(C.notes ? [['notes', C.notes]] : [])];
}

function renderSaved() {
  const c = S.card, el = $('#saved-card');
  if (!c) { el.innerHTML = ''; return; }
  const dead = !(Date.parse(c.expires) > Date.now());
  el.innerHTML = `<h3>saved card</h3><p class="${dead ? 'warn' : 'quiet'}">${dead ? 'EXPIRED: its forecast is out of date or missing. do not use this verdict.' : 'frozen when you saved it. it does not update.'} saved ${stamp(c.saved)}, ${age(c.saved)}.</p><div class="sheet" style="margin-top:8px">${sheetHtml(c.rows)}</div>`;
}

function renderLog() {
  $('#log-out').innerHTML = S.log.length ? S.log.map((e) => `<div class="entry" data-id="${esc(e.id)}"><p><b>${esc(e.trip?.name || 'unnamed')}</b> <span class="r-note">${esc(e.trip?.date ?? '')} · ${esc(lower(e.verdict))}</span></p><p class="quiet">${esc(e.danger)}</p><details><summary>reasons</summary><ul>${e.reasons.map((x) => `<li>${esc(x)}</li>`).join('') || '<li>none</li>'}</ul></details><label>what happened, what you saw<textarea rows="2" data-outcome>${esc(e.outcome)}</textarea></label><button type="button" data-delete>delete</button></div>`).join('') : '<p class="quiet">no trips logged.</p>';
}

let model;
function render() {
  const r = assess(), t = timeline(); model = { r, t };
  renderVerdict(r); renderForecast(); renderWeather(); renderTimeline(t); renderField(); renderSheets();
}
function renderSheets() {
  const { r, t } = model;
  $('#card-out').innerHTML = sheetHtml(cardRows(r, t)); $('#contact-out').innerHTML = sheetHtml(contactRows(t)); renderSaved();
}

/* ---------- inputs ---------- */
function renderZones() {
  const all = [...PRESETS, ...S.zones];
  $('#zone').innerHTML = `<option value="">choose, or type coordinates</option>${all.map((z, i) => `<option value="${i}">${esc(z.name)}</option>`).join('')}`;
  const i = all.findIndex((z) => z.lat === Number(S.trip.lat) && z.long === Number(S.trip.long)); $('#zone').value = i < 0 || !hasPoint() ? '' : String(i);
}
function renderGear() {
  const n = Math.min(30, Math.max(0, Math.floor(Number(S.trip.partySize) || 0)));
  $('#gear').innerHTML = n ? `<div class="scroll"><table><thead><tr><th scope="col">person</th><th scope="col">transceiver</th><th scope="col">probe</th><th scope="col">shovel</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) => `<tr><th scope="row">${i + 1}</th>${['transceiver', 'probe', 'shovel'].map((g) => `<td><label><input type="checkbox" data-gear="${i}" data-item="${g}" aria-label="person ${i + 1} ${g}"${S.trip.gear[i]?.[g] === true ? ' checked' : ''}></label></td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
}
function renderPoints() {
  $('#points').innerHTML = S.trip.points.map((p, i) => `<div class="point" data-point="${i}"><label>place<input data-p="name" value="${esc(p.name)}"></label><label>km from start<input data-p="distance" type="number" step="any" min="0" inputmode="decimal" value="${esc(p.distance)}"></label><label>gain so far, m<input data-p="gain" type="number" step="any" min="0" inputmode="numeric" value="${esc(p.gain)}"></label><button type="button" data-remove>remove</button><label class="rule">go on only if<input data-p="rule" value="${esc(p.rule)}"></label></div>`).join('');
}
function renderInputs() {
  $$('[data-k]').forEach((el) => { el.value = S.trip[el.dataset.k] ?? ''; });
  $$('[data-c]').forEach((el) => { el.value = S.contact[el.dataset.c] ?? ''; });
  $('#ates').innerHTML = V.BANDS.map((b) => `<label>${lower(V.BAND_NAMES[b])}<select data-ates="${b}"><option value="">choose</option><option value="none">not touched</option>${V.ATES.map((a) => `<option value="${a}">${a}</option>`).join('')}</select></label>`).join('');
  $$('[data-ates]').forEach((el) => { el.value = S.trip.ates[el.dataset.ates] ?? ''; });
  $('#manual-in').innerHTML = V.BANDS.map((b) => `<label>${lower(V.BAND_NAMES[b])}<select data-manual="${b}"><option value="">not entered</option>${V.DANGER.map((d, i) => `<option value="${d}">${i + 1} ${d}</option>`).join('')}</select></label>`).join('');
  $$('[data-manual]').forEach((el) => { el.value = S.manual.date === S.trip.date ? S.manual[el.dataset.manual] ?? '' : ''; });
  const yn = (k, label) => `<div class="q" role="radiogroup" aria-label="${esc(label)}"><span>${esc(label)}</span><span class="opts">${[['yes', true], ['no', false]].map(([n, v]) => `<label><input type="radio" name="f-${k}" data-f="${k}" value="${n}"${S.field[k] === v ? ' checked' : ''}>${n}</label>`).join('')}</span></div>`;
  $('#field-in').innerHTML = `<h3>conditions</h3>${Object.entries(V.FIELD_CONDITIONS).map(([k, l]) => yn(k, l)).join('')}<h3>terrain</h3><div class="q" role="radiogroup" aria-label="steepness"><span>Slope steepness</span><span class="opts">${Object.entries(V.STEEPNESS).map(([n, l]) => `<label><input type="radio" name="f-steep" data-f="steep" value="${n}"${S.field.steep === Number(n) ? ' checked' : ''}>${l}</label>`).join('')}</span></div>${Object.entries(V.FIELD_TERRAIN).map(([k, l]) => yn(k, l)).join('')}<p class="quiet">also look for a convex roll or an unsupported slope below you. the card does not score it, but it makes a release more likely.</p><p><button type="button" id="clear-field">new slope, clear terrain answers</button></p>`;
  renderZones(); renderGear(); renderPoints();
}

const saveTrip = () => write('trip', S.trip);
document.addEventListener('input', (e) => {
  const el = e.target, d = el.dataset;
  if (d.k) {
    S.trip[d.k] = el.value; saveTrip();
    if (d.k === 'partySize') renderGear();
    if (d.k === 'lat' || d.k === 'long') renderZones();
    if (d.k === 'date') { $('#manual-in').querySelectorAll('select').forEach((s) => { s.value = S.manual.date === S.trip.date ? S.manual[s.dataset.manual] ?? '' : ''; }); loadHistory().then(render); }
  } else if (d.ates) { S.trip.ates[d.ates] = el.value; saveTrip();
  } else if (d.gear) { const i = Number(d.gear); S.trip.gear[i] = { ...S.trip.gear[i], [d.item]: el.checked }; saveTrip();
  } else if (d.p) { S.trip.points[el.closest('[data-point]').dataset.point][d.p] = el.value; saveTrip();
  } else if (d.manual) { if (S.manual.date !== S.trip.date) S.manual = { date: S.trip.date }; S.manual[d.manual] = el.value; write('manual', S.manual);
  } else if (d.f) { S.field[d.f] = d.f === 'steep' ? Number(el.value) : el.value === 'yes'; write('field', S.field);
  } else if (d.c) { S.contact[d.c] = el.value; write('contact', S.contact); return renderSheets();
  } else if (d.outcome !== undefined) { const x = S.log.find((l) => l.id === el.closest('.entry').dataset.id); if (x) { x.outcome = el.value; write('log', S.log); } return;
  } else return;
  render();
});
$('form').addEventListener('submit', (e) => e.preventDefault());
$('#zone').addEventListener('change', (e) => {
  const z = [...PRESETS, ...S.zones][e.target.value]; if (!z) return;
  Object.assign(S.trip, { lat: z.lat, long: z.long }); if (!S.trip.name) S.trip.name = z.name;
  saveTrip(); renderInputs(); load();
});

const on = (sel, fn) => $(sel).addEventListener('click', fn);
on('#load', load);
on('#save-zone', () => {
  if (!hasPoint()) return alert('enter a latitude and longitude first.');
  const name = prompt('name for this zone', S.trip.name || ''); if (!name) return;
  S.zones = [...S.zones.filter((z) => z.name !== name), { name, lat: Number(S.trip.lat), long: Number(S.trip.long) }]; write('zones', S.zones); renderZones();
});
on('#new-trip', () => { if (!confirm('clear the trip, slope check and hand-entered ratings?')) return; S.trip = emptyTrip(); S.field = {}; S.manual = {}; saveTrip(); write('field', S.field); write('manual', S.manual); renderInputs(); render(); });
on('#add-point', () => { S.trip.points.push({ name: '', distance: '', gain: '', rule: '' }); saveTrip(); renderPoints(); render(); });
on('#save-card', () => { S.card = { saved: Date.now(), expires: S.forecast && sameSpot(S.forecast) ? S.forecast.validUntil : null, rows: cardRows(model.r, model.t) }; if (!write('card', S.card)) alert('could not save. storage is full or blocked.'); renderSaved(); });
on('#clear-contact', () => { if (confirm('clear everything typed in this section?')) { S.contact = {}; write('contact', {}); renderInputs(); renderSheets(); } });
on('#share', async () => { const text = sheetText(contactRows(model.t)); try { if (navigator.share) await navigator.share({ title: 'trip plan', text }); else await navigator.clipboard.writeText(text); } catch { /* cancelled */ } });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.copy) {
    const text = sheetText(b.dataset.copy === 'card-out' ? cardRows(model.r, model.t) : contactRows(model.t)), was = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = 'copied'; } catch { b.textContent = 'copy failed'; }
    setTimeout(() => { b.textContent = was; }, 1500);
  } else if (b.dataset.print) { document.body.dataset.print = b.dataset.print; print(); delete document.body.dataset.print;
  } else if (b.dataset.remove !== undefined) { S.trip.points.splice(Number(b.closest('[data-point]').dataset.point), 1); saveTrip(); renderPoints(); render();
  } else if (b.dataset.delete !== undefined) { if (confirm('delete this log entry?')) { S.log = S.log.filter((l) => l.id !== b.closest('.entry').dataset.id); write('log', S.log); renderLog(); }
  } else if (b.id === 'clear-field') { for (const k of ['steep', ...Object.keys(V.FIELD_TERRAIN)]) delete S.field[k]; write('field', S.field); renderInputs(); render(); }
});

const note = (s) => { $('#log-note').textContent = s; };
on('#log-add', () => {
  const { r } = model;
  S.log.unshift({ id: crypto.randomUUID(), saved: new Date().toISOString(), trip: structuredClone(S.trip), verdict: r.verdict, danger: r.segments.map((s) => `${lower(V.BAND_NAMES[s.band])} ${s.danger.value ?? 'no rating'}`).join(', '), reasons: r.reasons.map((x) => x.text), forecastIssued: S.forecast?.issued ?? null, outcome: '' });
  note(write('log', S.log) ? 'logged. add what happened when you are back.' : 'could not save. storage is full or blocked.'); renderLog();
});
on('#log-export', () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'backcountry-planner', version: 1, log: S.log, zones: S.zones }, null, 2)], { type: 'application/json' }));
  a.download = `trip-log-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
});
on('#log-import', () => $('#log-file').click());
$('#log-file').addEventListener('change', async (e) => {
  try {
    const j = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(j.log)) throw new Error();
    const str = (v) => (typeof v === 'string' ? v : ''), good = j.log.filter((x) => x && typeof x.id === 'string' && Object.values(V).includes(x.verdict));
    const fresh = good.filter((x) => !S.log.some((l) => l.id === x.id)).map((x) => ({ ...x, danger: str(x.danger), outcome: str(x.outcome), reasons: (Array.isArray(x.reasons) ? x.reasons : []).map(str) }));
    S.log = [...S.log, ...fresh].sort((a, b) => (str(b.saved) > str(a.saved) ? 1 : -1)); write('log', S.log);
    const zones = (Array.isArray(j.zones) ? j.zones : []).filter((z) => str(z?.name) && Number.isFinite(z.lat) && Number.isFinite(z.long) && !S.zones.some((y) => y.name === z.name)); S.zones.push(...zones); write('zones', S.zones);
    renderLog(); renderZones(); note(`imported ${fresh.length} trips. ${j.log.length - fresh.length} skipped as duplicates or unreadable.`);
  } catch { note('that file is not a trip log export.'); }
  e.target.value = '';
});

/* ---------- start ---------- */
renderInputs(); render(); renderLog(); loadHistory().then(render);
// Expiry depends on the clock, so re-check while the page stays open.
setInterval(() => { if (!document.hidden) render(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
let width = innerWidth; addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; render(); } });
document.fonts?.ready.then(() => render());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
