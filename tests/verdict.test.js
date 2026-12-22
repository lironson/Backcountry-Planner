import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../js/verdict.js';

const now = '2026-12-20T15:00:00Z';
const kit = { transceiver: true, probe: true, shovel: true };
const day = (date, alp, tln, btl) => ({ date, ratings: { alp: { value: alp }, tln: { value: tln }, btl: { value: btl } } });
const forecast = (o = {}) => ({
  issued: '2026-12-20T00:00:00Z', validUntil: '2026-12-21T00:00:00Z', timezone: 'America/Vancouver', point: { lat: 49.785, long: -123.07 },
  days: [day('2026-12-19', 'considerable', 'moderate', 'low'), day('2026-12-20', 'considerable', 'moderate', 'low')],
  problems: [
    { type: 'wind-slab', name: 'Wind slab', bands: { alp: ['n'], tln: ['n'], btl: [] } },
    { type: 'persistent-slab', name: 'Persistent slab', bands: { alp: ['n'], tln: ['n'], btl: [] } },
  ], ...o,
});
const trip = (o = {}) => ({
  name: 'Test', lat: 49.785, long: -123.07, date: '2026-12-20', start: '08:00',
  ates: { alp: 'none', tln: 'challenging', btl: 'simple' }, distance: 5, gain: 600, paceUp: 4, paceDown: 10,
  breaks: 30, maxHours: 8, partySize: 3, ast: '1', experience: 2, comms: 'sat', gear: [kit, kit, kit], ...o,
});
const run = (t = {}, f = {}, rest = {}) => V.evaluateTrip({ trip: trip(t), forecast: f && forecast(f), now, ...rest });
const says = (r, re) => assert.ok(r.reasons.some((x) => re.test(x.text)), JSON.stringify(r.reasons));
const simple = { ates: { alp: 'none', tln: 'simple', btl: 'simple' } };

test('spec: Dec 20 example is GO WITH MODIFICATIONS', () => {
  const r = run({ partySize: 2 });
  assert.equal(r.verdict, V.MODS);
  says(r, /Moderate danger in Challenging/); says(r, /Persistent slab in treeline/); says(r, /Party of two/);
});
test('spec: High at treeline is NO-GO', () => {
  assert.equal(run({ partySize: 2 }, { days: [day('2026-12-19', 'high', 'high', 'low'), day('2026-12-20', 'high', 'high', 'low')] }).verdict, V.NOGO);
});
test('spec: expired, API down, unknown rating, blank ATES, missing probe', () => {
  assert.equal(run({}, { validUntil: '2026-12-20T14:00:00Z' }).verdict, V.NOGO);
  assert.equal(run({}, null).verdict, V.NOGO);
  for (const bad of ['norating', undefined, null, 'constructor', 'LOW', '']) {
    assert.equal(run({}, { problems: [], days: [day('2026-12-19', 'low', 'low', 'low'), day('2026-12-20', 'low', bad, 'low')] }).verdict, V.NOGO, String(bad));
  }
  assert.equal(run({ ates: { alp: 'none', tln: '', btl: 'simple' } }).verdict, V.NOGO);
  assert.equal(run({ gear: [kit, { ...kit, probe: false }, kit] }).verdict, V.NOGO);
  assert.equal(run({ gear: [kit, kit] }).verdict, V.NOGO);
});
test('GO only when nothing is flagged', () => {
  const r = run(simple, { problems: [] });
  assert.deepEqual(r.reasons, []); assert.equal(r.verdict, V.GO);
});
test('table matches the spec', () => {
  const [n, x, r] = [V.NORMAL, V.EXTRA, V.NOT_RECOMMENDED];
  const want = { low: [n, n, x, x], moderate: [n, x, x, r], considerable: [n, x, r, r], high: [x, r, r, r], extreme: [r, r, r, r] };
  for (const d of V.DANGER) V.ATES.forEach((a, i) => assert.equal(V.tripCheck(d, a), want[d][i], `${d} ${a}`));
  assert.equal(V.tripCheck('toString', 'simple'), r); assert.equal(V.tripCheck('low', 'nope'), r); assert.equal(V.tripCheck(), r);
});
test('every blank required input is NO-GO', () => {
  for (const k of ['name', 'lat', 'long', 'date', 'start', 'ates', 'distance', 'gain', 'paceUp', 'paceDown', 'breaks', 'maxHours', 'partySize', 'ast', 'experience', 'gear', 'comms']) {
    for (const v of ['', undefined, null]) assert.equal(run({ ...simple, [k]: v }, { problems: [] }).verdict, V.NOGO, `${k}=${v}`);
  }
  assert.equal(run({ ates: { alp: 'none', tln: 'none', btl: 'none' } }).verdict, V.NOGO);
  assert.equal(run({ date: '2026-12-19' }).verdict, V.NOGO, 'past date');
  assert.equal(run({ date: '2026-12-25' }).verdict, V.NOGO, 'uncovered date');
});
test('worst band wins', () => {
  assert.equal(run({ ates: { alp: 'complex', tln: 'simple', btl: 'simple' } }).verdict, V.NOGO);
});
test('hand ratings: capped, dated, and can only raise a live forecast', () => {
  const manual = { date: '2026-12-20', tln: 'low', btl: 'low' };
  assert.equal(run(simple, null, { manual }).verdict, V.MODS);
  assert.equal(run(simple, null, { manual: { ...manual, date: '2026-12-19' } }).verdict, V.NOGO);
  assert.equal(V.dangerFor({ forecast: forecast(), manual, date: '2026-12-20', band: 'tln', now }).value, 'moderate');
  assert.equal(V.dangerFor({ forecast: forecast(), manual: { ...manual, tln: 'high' }, date: '2026-12-20', band: 'tln', now }).value, 'high');
});
test('rising or unknown trend is at least GO WITH MODIFICATIONS', () => {
  const up = [day('2026-12-19', 'low', 'low', 'low'), day('2026-12-20', 'low', 'moderate', 'low')];
  says(run(simple, { problems: [], days: up }), /rising on the trip day/);
  const only = [day('2026-12-20', 'low', 'low', 'low')];
  assert.equal(run(simple, { problems: [], days: only }).verdict, V.MODS);
  const history = { '2026-12-19': { alp: 'low', tln: 'low', btl: 'low' } };
  assert.equal(run(simple, { problems: [], days: only, history }).verdict, V.GO);
});
test('persistent problems: touched bands only, unknown elevations count everywhere, unread problems are unusable', () => {
  const p = (bands) => [{ type: 'deep-persistent-slab', name: 'Deep persistent slab', bands }];
  assert.equal(run(simple, { problems: p({ alp: ['n'], tln: [], btl: [] }) }).verdict, V.GO);
  assert.equal(run(simple, { problems: p({ alp: [], tln: ['n'], btl: [] }) }).verdict, V.MODS);
  assert.equal(run(simple, { problems: p(null) }).verdict, V.MODS);
  assert.equal(run(simple, { problems: null }).verdict, V.NOGO);
});
test('party rules', () => {
  assert.equal(run({ ...simple, partySize: 1 }, { problems: [] }).verdict, V.NOGO);
  assert.equal(run({ ...simple, ast: '0' }, { problems: [] }).verdict, V.MODS);
  assert.equal(run({ ast: '0' }).verdict, V.NOGO);
});
test('any field sign is NO-GO', () => {
  for (const k of V.FIELD_SIGNS) assert.equal(run(simple, { problems: [] }, { field: { [k]: true } }).verdict, V.NOGO, k);
});
test('forecast that expires before the trip day is flagged', () => {
  const r = run({ ...simple, date: '2026-12-21' }, { problems: [], days: [day('2026-12-20', 'low', 'low', 'low'), day('2026-12-21', 'low', 'low', 'low')] });
  assert.ok(r.warnings.some((w) => /expires before/.test(w)));
});
test('failed request or a forecast for somewhere else is NO-GO', () => {
  assert.equal(run(simple, { problems: [], failed: true }).verdict, V.NOGO);
  assert.equal(run(simple, { problems: [], point: { lat: 50, long: -123.07 } }).verdict, V.NOGO);
  assert.equal(run(simple, { problems: [], point: undefined }).verdict, V.NOGO);
});
test('slope check follows the v3.0 card and scores blanks as yes', () => {
  const no = Object.fromEntries([...Object.keys(V.FIELD_CONDITIONS), ...Object.keys(V.FIELD_TERRAIN)].map((k) => [k, false]));
  const at = (c, t) => {
    const f = { ...no, steep: Math.min(2, t) };
    Object.keys(V.FIELD_CONDITIONS).slice(0, c).forEach((k) => { f[k] = true; });
    Object.keys(V.FIELD_TERRAIN).slice(0, t - Math.min(2, t)).forEach((k) => { f[k] = true; });
    const r = V.slopeCheck(f); assert.deepEqual([r.conditions, r.terrain, r.unanswered], [c, t, 0]);
    return { normal: 'N', extra: 'X', 'not-recommended': 'R' }[r.result];
  };
  const card = ['NNNNX', 'NNXXX', 'NXXXR', 'NXXRR', 'XXRRR', 'XRRRR', 'RRRRR'];
  card.forEach((row, c) => assert.equal([1, 2, 3, 4, 5].map((t) => at(c, t)).join(''), row));
  assert.equal(at(6, 0), 'R');
  const blank = V.slopeCheck({}); assert.deepEqual([blank.result, blank.unanswered], [V.NOT_RECOMMENDED, 10]);
});
