import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForecast, cleanHtml, ratingsFor, forecastUrl } from '../js/forecast.js';
import { parseWeather, dayStats, windowSum, weatherFlags } from '../js/weather.js';
import { evaluateTrip, NOGO, MODS } from '../js/verdict.js';

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
const P = { lat: 49.785, long: -123.07 };
const parse = (n) => parseForecast(load(n), P, '2026-12-22T01:00:00Z');
const now = '2026-12-22T14:00:00Z';
const kit = { transceiver: true, probe: true, shovel: true };
const trip = { name: 'x', ...P, date: '2026-12-22', start: '08:00', ates: { alp: 'none', tln: 'challenging', btl: 'simple' }, distance: 5, gain: 600, paceUp: 4, paceDown: 10, breaks: 30, maxHours: 8, partySize: 3, ast: '1', experience: 2, comms: 'sat', gear: [kit, kit, kit] };

test('reads the saved response, dates in the forecast timezone', () => {
  const f = parse('point');
  assert.deepEqual(f.days.map((d) => d.date), ['2026-12-22', '2026-12-23', '2026-12-24']);
  assert.deepEqual(ratingsFor(f, '2026-12-24'), { alp: 'high', tln: 'high', btl: 'moderate' });
  assert.deepEqual(f.problems.map((p) => p.name), ['Wind Slab', 'Persistent Slab']);
  assert.deepEqual(f.problems[0].size, { min: 1, max: 2.5 });
  assert.deepEqual(f.problems[0].bands.btl, []);
});
test('aspects are per elevation, not the merged list', () => {
  const w = parse('point').problems[0];
  assert.equal(w.bands.alp.length, 8); assert.deepEqual(w.bands.tln, ['e', 's', 'sw', 'w', 'se'].sort((a, b) => ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].indexOf(a) - ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].indexOf(b)));
});
test('unreadable aspect data means every band', () => {
  const j = load('point'); j.report.problems[1].data.aspectElevations = ['n_moon'];
  assert.equal(parseForecast(j, P).problems[1].bands, null);
  j.report.problems = null; assert.equal(parseForecast(j, P).problems, null);
});
test('real forecast through the verdict', () => {
  const f = parse('point');
  const prev = parse('point-2026-12-20');
  f.history['2026-12-21'] = ratingsFor(prev, '2026-12-21');
  const r = evaluateTrip({ trip, forecast: f, now });
  assert.equal(r.verdict, MODS); assert.ok(!r.reasons.some((x) => /rising/.test(x.text)));
  assert.equal(evaluateTrip({ trip: { ...trip, date: '2026-12-24' }, forecast: f, now }).verdict, NOGO);
  assert.ok(evaluateTrip({ trip: { ...trip, date: '2026-12-23' }, forecast: f, now }).reasons.some((x) => /rising on the trip day/.test(x.text)));
});
test('no forecast at the point throws; off-season is NO-GO', () => {
  assert.throws(() => parse('point-nowhere'), /no forecast/);
  assert.throws(() => parseForecast(null, P)); assert.throws(() => parseForecast({ report: {} }, P));
  const f = parse('offseason');
  assert.equal(evaluateTrip({ trip: { ...trip, date: '2026-07-02' }, forecast: f, now: '2026-07-01T18:00:00Z' }).verdict, NOGO);
});
test('url uses long and encodes', () => {
  assert.equal(forecastUrl(P), 'https://api.avalanche.ca/forecasts/en/products/point?lat=49.785&long=-123.07');
  assert.match(forecastUrl(P, '2026-12-20T18:00:00Z'), /&date=2026-12-20T18%3A00%3A00Z$/);
});
test('html is rebuilt from an allow-list', () => {
  assert.equal(cleanHtml('<p onclick="x()">a <b>b</p><script>alert(1)</script>'), '<p>a <b>b</b></p>');
  assert.equal(cleanHtml('<img src=x onerror=alert(1)>hi'), 'hi');
  assert.equal(cleanHtml('<a href="javascript:alert(1)">x</a>'), 'x');
  assert.equal(cleanHtml('<a href ="https://a.ca/x" onmouseover="y">x</a>'), '<a href="https://a.ca/x" target="_blank" rel="noopener noreferrer">x</a>');
  assert.equal(cleanHtml('1 < 2 <svg/onload=alert(1)>'), '1 &lt; 2 ');
  assert.doesNotMatch(cleanHtml('<scr<script></script>ipt>alert(1)</script><img src=x onerror=1'), /<(script|img)/i);
});
test('weather windows never turn gaps into zero', () => {
  const w = parseWeather(load('weather'), P, now);
  const s = dayStats(w, '2026-12-22'); assert.ok(s.temp.max > s.temp.min); assert.equal(typeof s.snow48, 'number');
  w.hours[80].snowfall = null; assert.equal(windowSum(w, w.hours[90].time, 48, 'snowfall'), null);
  assert.equal(windowSum(w, w.hours[10].time, 48, 'snowfall'), null);
  assert.match(weatherFlags(dayStats(w, '2027-01-30'))[0], /No weather data/);
});
