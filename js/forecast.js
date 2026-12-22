// Avalanche Canada forecast: request URLs, parser and HTML clean-up. No DOM.
// Tested against saved responses in tests/fixtures.
import { BANDS, dateInZone } from './verdict.js';

const API = 'https://api.avalanche.ca/forecasts/en/products/point';
export const ASPECTS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** `instant` (ISO time) asks for the forecast that was live then. */
export const forecastUrl = ({ lat, long }, instant) =>
  `${API}?lat=${encodeURIComponent(lat)}&long=${encodeURIComponent(long)}${instant ? `&date=${encodeURIComponent(instant)}` : ''}`;

const text = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);

function parseProblem(p) {
  const data = p?.data ?? {};
  const pairs = list(data.aspectElevations).map((s) => text(s).toLowerCase().split('_'));
  const known = pairs.length > 0 && pairs.every(([a, b]) => ASPECTS.includes(a) && BANDS.includes(b));
  const bands = Object.fromEntries(BANDS.map((b) => [b, ASPECTS.filter((a) => pairs.some((x) => x[0] === a && x[1] === b))]));
  // A band listed for the problem but with no aspects means we can't trust the breakdown.
  const complete = known && list(data.elevations).every((e) => bands[text(e?.value).toLowerCase()]?.length);
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    type: text(p?.type?.value), name: text(p?.type?.display) || text(p?.type?.value) || 'Unnamed avalanche problem',
    bands: complete ? bands : null, // null = unknown, treated as every band
    likelihood: text(data.likelihood?.value),
    size: { min: num(data.expectedSize?.min), max: num(data.expectedSize?.max) },
    comment: text(p?.comment),
  };
}

/** Throws when the response is not a usable forecast. */
export function parseForecast(json, point, fetchedAt) {
  const r = json?.report;
  if (!r?.id || !r.dateIssued || !Array.isArray(r.dangerRatings)) throw new Error('no forecast for this location');
  let timezone = text(r.timezone);
  try { dateInZone(0, timezone || 'bad'); } catch { throw new Error('forecast timezone not recognised'); }
  const days = r.dangerRatings.filter((d) => Number.isFinite(Date.parse(d?.date?.value))).map((d) => ({
    date: dateInZone(d.date.value, timezone), name: text(d.date.display),
    ratings: Object.fromEntries(BANDS.map((b) => {
      const x = d.ratings?.[b]?.rating;
      return [b, { value: text(x?.value).toLowerCase(), label: text(x?.display) || 'No rating' }];
    })),
  }));
  return {
    point: { lat: Number(point.lat), long: Number(point.long) }, fetchedAt,
    title: text(r.title), forecaster: text(r.forecaster), issued: r.dateIssued, validUntil: r.validUntil, timezone,
    highlights: text(r.highlights), message: text(r.message), comment: text(r.comment),
    confidence: { label: text(r.confidence?.rating?.display), statements: list(r.confidence?.statements).map(text) },
    days, problems: Array.isArray(r.problems) ? r.problems.map(parseProblem) : null,
    summaries: list(r.summaries).map((s) => ({ name: text(s?.type?.display), html: text(s?.content) })),
    advice: list(r.terrainAndTravelAdvice).map(text),
    notices: list(json.notifications).map((n) => text(n?.content)).filter(Boolean),
    images: list(json.media?.images).map((i) => ({ url: text(i?.url).replace(/^http:/, 'https:'), alt: text(i?.altText), caption: text(i?.caption), credit: text(i?.credit), taken: text(i?.dateTaken) })),
    url: text(json.url), owner: { name: text(json.owner?.display), url: text(json.owner?.url), id: text(json.owner?.value) },
    history: {},
  };
}

/** Band ratings a forecast gives for one date, as { alp, tln, btl }, or null. */
export function ratingsFor(forecast, date) {
  const d = forecast.days.find((x) => x.date === date);
  return d ? Object.fromEntries(BANDS.map((b) => [b, d.ratings[b].value])) : null;
}

const KEEP = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'a', 'h3', 'h4']);
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const safeUrl = (u) => (/^https:\/\/[^\s"'<>`\\]+$/.test(u ?? '') ? u : '');

/** Rebuilds HTML from an allow-list. Attributes are dropped, except https links. */
export function cleanHtml(html) {
  const src = String(html ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|iframe|svg|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, '');
  const open = [];
  let out = '';
  for (const t of src.match(/<\/?[a-z][^>]*>|[^<]+|</gi) ?? []) {
    const tag = /^<(\/?)([a-z][a-z0-9]*)/i.exec(t);
    if (!tag || !t.endsWith('>')) { out += t.replace(/</g, '&lt;').replace(/>/g, '&gt;'); continue; }
    const name = tag[2].toLowerCase();
    if (!KEEP.has(name)) continue;
    if (tag[1]) {
      if (!open.includes(name)) continue;
      while (open.length) { const n = open.pop(); out += `</${n}>`; if (n === name) break; }
    } else if (name === 'br') out += '<br>';
    else if (name === 'a') {
      const href = safeUrl((/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(t) ?? []).slice(1).find(Boolean));
      if (href) { out += `<a href="${href}" target="_blank" rel="noopener noreferrer">`; open.push('a'); }
    } else { out += `<${name}>`; open.push(name); }
  }
  while (open.length) out += `</${open.pop()}>`;
  return out;
}
