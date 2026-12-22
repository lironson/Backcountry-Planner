// Trip timing and daylight. Pure functions. Times are minutes after local midnight
// on the trip date, so 1500 means 01:00 the next day.

const rad = Math.PI / 180;

/** Sunrise and sunset (UTC ms) by the NOAA equations. null in polar day or night. */
export function sunTimes(date, lat, long) {
  const [y, m, d] = date.split('-').map(Number);
  const noonUtc = Date.UTC(y, m - 1, d) - (long / 360) * 864e5 + 432e5;
  const T = (noonUtc / 864e5 + 2440587.5 - 2451545) / 36525;
  const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * 0.000042037;
  const C = Math.sin(M * rad) * (1.914602 - T * 0.004817) + Math.sin(2 * M * rad) * 0.019993 + Math.sin(3 * M * rad) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps = 23.439291 - T * 0.0130042 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const v = Math.tan((eps / 2) * rad) ** 2;
  const eqTime = (4 / rad) * (v * Math.sin(2 * L * rad) - 2 * e * Math.sin(M * rad) + 4 * e * v * Math.sin(M * rad) * Math.cos(2 * L * rad)
    - 0.5 * v * v * Math.sin(4 * L * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
  const cosH = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  if (!(Math.abs(cosH) <= 1)) return null;
  const half = (Math.acos(cosH) / rad) * 4 * 6e4;
  const noon = noonUtc - eqTime * 6e4;
  return { sunrise: noon - half, sunset: noon + half };
}

export function minutesInZone(ms, timezone) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
}

export const parseClock = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
export function clock(min) {
  if (!Number.isFinite(min)) return '--:--';
  const r = Math.round(min), t = ((r % 1440) + 1440) % 1440, day = Math.floor(r / 1440);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}${day > 0 ? ` +${day}d` : day < 0 ? ` ${day}d` : ''}`;
}
export const duration = (min) => `${Math.floor(Math.round(min) / 60)} h ${String(Math.round(min) % 60).padStart(2, '0')} min`;

/** Munter effort units: 1 km, or 100 m of vertical, is one unit. */
export const effort = (km, m) => km + m / 100;

/**
 * Up-and-back plan. `distance` is one way to the high point. Breaks are spread
 * over the climb. Returns null while an input is unusable.
 */
export function planTimeline(trip, sunset = null, sunrise = null) {
  const n = Object.fromEntries(['distance', 'gain', 'paceUp', 'paceDown', 'breaks', 'maxHours'].map((k) => [k, trip[k] === '' || trip[k] == null ? NaN : Number(trip[k])]));
  const start = /^\d{2}:\d{2}$/.test(trip.start ?? '') ? parseClock(trip.start) : NaN;
  if (![start, ...Object.values(n)].every(Number.isFinite) || n.distance <= 0 || n.gain < 0 || n.paceUp <= 0 || n.paceDown <= 0 || n.breaks < 0 || n.maxHours <= 0) return null;
  const total = effort(n.distance, n.gain);
  const up = (total / n.paceUp) * 60 + n.breaks, down = (total / n.paceDown) * 60;
  const top = start + up, back = top + down, limit = start + n.maxHours * 60;
  const darkLimit = sunset == null ? Infinity : sunset - 120;
  const latestBack = Math.min(limit, darkLimit), turnaround = latestBack - down;
  const margin = trip.callMargin === '' || trip.callMargin == null || !Number.isFinite(Number(trip.callMargin)) ? 120 : Math.max(0, Number(trip.callMargin) * 60);
  const points = (trip.points ?? []).filter((p) => p.name || p.distance || p.gain).map((p) => {
    const km = Number(p.distance), m = Number(p.gain);
    const ok = p.distance !== '' && p.gain !== '' && km >= 0 && m >= 0 && km <= n.distance && m <= n.gain;
    return { ...p, arrive: ok ? start + (effort(km, m) / total) * up : NaN };
  });
  const warnings = [];
  if (back > limit) warnings.push(`Plan takes ${duration(back - start)}, over the ${n.maxHours} h limit.`);
  if (sunset != null && back > sunset - 120) warnings.push(back > sunset ? 'Plan returns after sunset.' : 'Plan returns within 2 hours of dark.');
  if (top > turnaround) warnings.push('Plan reaches the high point after the hard turnaround. Shorten it or start earlier.');
  if (sunrise != null && start < sunrise) warnings.push('Start is before sunrise. You will be travelling in the dark.');
  if (points.some((p) => !Number.isFinite(p.arrive))) warnings.push('A decision point is incomplete or beyond the high point.');
  return { start, top, back, up, down, limit, turnaround, limitedBy: darkLimit < limit ? 'daylight' : 'maximum hours', callOut: Math.max(back, latestBack) + margin, points, warnings, sunset, sunrise };
}
