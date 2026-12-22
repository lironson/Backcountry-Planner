import test from 'node:test';
import assert from 'node:assert/strict';
import { sunTimes, minutesInZone, planTimeline, clock } from '../js/timeline.js';

const near = (a, b, tol = 3) => assert.ok(Math.abs(a - b) <= tol, `${clock(a)} vs ${clock(b)}`);
const sun = (d, la, lo, tz) => { const s = sunTimes(d, la, lo); return [minutesInZone(s.sunrise, tz), minutesInZone(s.sunset, tz)]; };

test('sun times match published values', () => {
  // UTC-8. Not America/Vancouver: BC stayed on UTC-7 from 2026 and older timezone data does not know that.
  const [r, s] = sun('2026-12-21', 49.28, -123.12, 'Etc/GMT+8'); near(r, 8 * 60 + 5); near(s, 16 * 60 + 16);
  const [r2, s2] = sun('2026-06-21', 51.48, 0, 'Europe/London'); near(r2, 4 * 60 + 43); near(s2, 21 * 60 + 21);
  assert.equal(sunTimes('2026-12-21', 80, 0), null);
});
const trip = { distance: 5, gain: 500, paceUp: 4, paceDown: 10, breaks: 30, maxHours: 8, start: '08:00' };
test('timeline arithmetic', () => {
  const t = planTimeline({ ...trip, points: [{ name: 'hut', distance: 2.5, gain: 250 }] }, 976);
  assert.equal(clock(t.top), '11:00'); assert.equal(clock(t.back), '12:00');
  assert.equal(clock(t.points[0].arrive), '09:30');
  assert.equal(clock(t.turnaround), '13:16'); assert.equal(t.limitedBy, 'daylight');
  assert.equal(clock(t.callOut), '16:16'); assert.deepEqual(t.warnings, []);
});
test('warnings and bad input', () => {
  assert.ok(planTimeline({ ...trip, maxHours: 3 }).warnings.some((w) => /over the 3 h/.test(w)));
  assert.ok(planTimeline({ ...trip, start: '12:00' }, 976).warnings.some((w) => /within 2 hours/.test(w)));
  assert.equal(planTimeline({ ...trip, paceUp: '' }), null); assert.equal(planTimeline({ ...trip, paceUp: 0 }), null);
  assert.equal(clock(1500), '01:00 +1d');
});
