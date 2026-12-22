// SVG charts, drawn at the real pixel width so text stays readable on a phone.
import { escapeHtml as esc, ASPECTS } from './forecast.js';
import { BANDS } from './verdict.js';
import { clock } from './timeline.js';

const nice = (span) => { const p = 10 ** Math.floor(Math.log10(span / 4)); return [1, 2, 5, 10].map((m) => m * p).find((s) => span / s <= 5); };
const f1 = (n) => Math.round(n * 10) / 10;

/** Aspect and elevation rose. Centre is alpine, outer ring is below treeline. */
export function rose(bands) {
  const c = 90, r = [[0, 26], [28, 50], [52, 74]], out = [];
  const pt = (rad, deg) => `${f1(c + rad * Math.sin(deg * Math.PI / 180))} ${f1(c - rad * Math.cos(deg * Math.PI / 180))}`;
  BANDS.forEach((b, i) => ASPECTS.forEach((a, k) => {
    const [r0, r1] = r[i], d0 = k * 45 - 21.8, d1 = k * 45 + 21.8, on = !bands || bands[b].includes(a);
    out.push(`<path class="${on ? 'on' : 'off'}" d="M${pt(r0, d0)}L${pt(r1, d0)}A${r1} ${r1} 0 0 1 ${pt(r1, d1)}L${pt(r0, d1)}${r0 ? `A${r0} ${r0} 0 0 0 ${pt(r0, d0)}` : ''}Z"/>`);
  }));
  const labels = ASPECTS.map((a, k) => { const [x, y] = pt(83, k * 45).split(' '); return `<text x="${x}" y="${Number(y) + 3.5}" text-anchor="middle">${a.toUpperCase()}</text>`; });
  return `<svg class="rose" viewBox="0 0 180 180" width="180" height="180" aria-hidden="true">${out.join('')}${labels.join('')}</svg>`;
}

/** Row of steps with a filled range, for likelihood and size. */
export function steps(names, from, to) {
  return `<ol class="steps">${names.map((n, i) => `<li class="${from !== null && i >= from && i <= to ? 'on' : ''}">${esc(n)}</li>`).join('')}</ol>`;
}

/**
 * One time chart. series: [{ name, unit, values, dash }], kind 'line' or 'bar'.
 * `days` marks midnights, `band` shades the trip day, `ref` draws a named line.
 */
export function timeChart(el, { series, kind = 'line', times, band, now, ref, floor, ceil, arrows, format = (v) => String(Math.round(v)) }) {
  const W = Math.max(280, el.clientWidth), H = arrows ? 176 : 156, L = 44, R = 8, T = 10, B = arrows ? 46 : 26, n = times.length;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!all.length) { el.innerHTML = '<p class="quiet">no data</p>'; return; }
  let lo = Math.min(...all, floor ?? Infinity, ref?.value ?? Infinity), hi = Math.max(...all, ceil ?? -Infinity, ref?.value ?? -Infinity);
  if (hi - lo < 1e-9) hi = lo + 1;
  const step = nice(hi - lo); lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const x = (i) => L + ((kind === 'bar' ? i + 0.5 : i) / (kind === 'bar' ? n : n - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const g = [];
  const span = (t0) => times.findIndex((t) => t >= t0);
  if (band) {
    const a = span(`${band}T00:00`), hits = times.filter((t) => t.startsWith(band)).length;
    if (a >= 0 && hits) { const half = kind === 'bar' ? (W - L - R) / n / 2 : 0; g.push(`<rect class="tripday" x="${f1(x(a) - half)}" y="${T}" width="${f1(x(Math.min(n - 1, a + hits - (kind === 'bar' ? 1 : 0))) - x(a) + 2 * half)}" height="${H - T - B}"/>`); }
  }
  for (let v = lo; v <= hi + step / 1e6; v += step) g.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${f1(y(v))}" y2="${f1(y(v))}"/><text x="${L - 6}" y="${f1(y(v) + 3.5)}" text-anchor="end">${f1(v).toLocaleString('en-CA')}</text>`);
  const everyDay = (W - L - R) / (n / (kind === 'bar' ? 4 : 24));
  times.forEach((t, i) => {
    if (!t.endsWith('T00:00')) return;
    const d = new Date(`${t.slice(0, 10)}T12:00:00Z`), half = kind === 'bar' ? (W - L - R) / n / 2 : 0;
    g.push(`<line class="grid" x1="${f1(x(i) - half)}" x2="${f1(x(i) - half)}" y1="${T}" y2="${H - B + 4}"/>`);
    if (x(i) + everyDay * 0.9 <= W) g.push(`<text x="${f1(x(i) - half + everyDay / 2)}" y="${H - B + 16}" text-anchor="middle">${d.toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' }).slice(0, everyDay < 34 ? 2 : 3).toLowerCase()}${everyDay > 48 ? ` ${d.getUTCDate()}` : ''}</text>`);
  });
  if (ref) g.push(`<line class="ref" x1="${L}" x2="${W - R}" y1="${f1(y(ref.value))}" y2="${f1(y(ref.value))}"/><text class="reflabel" x="${W - R - 2}" y="${f1(y(ref.value) - 5)}" text-anchor="end">${esc(ref.name)}</text>`);
  if (kind === 'bar') {
    const w = Math.min(24, Math.max(2, (W - L - R) / n - 2));
    series[0].values.forEach((v, i) => { if (v) { const h = y(lo) - y(v), q = Math.min(4, w / 2, h); g.push(`<path class="bar" d="M${f1(x(i) - w / 2)} ${f1(y(lo))}v${f1(-(h - q))}q0 ${-q} ${q} ${-q}h${f1(w - 2 * q)}q${q} 0 ${q} ${q}v${f1(h - q)}z"/>`); } });
  } else for (const s of series) {
    let d = '', pen = false;
    s.values.forEach((v, i) => { if (v === null) pen = false; else { d += `${pen ? 'L' : 'M'}${f1(x(i))} ${f1(y(v))}`; pen = true; } });
    g.push(`<path class="line${s.dash ? ' second' : ''}" d="${d}"/>`);
  }
  if (arrows) arrows.forEach((deg, i) => { const px = x(i); if (deg !== null && i % Math.max(6, Math.ceil(n / 24 / ((W - L - R) / 26)) * 24 / 2) === 0 && px > L + 4 && px < W - R - 4) g.push(`<path class="arrow" transform="translate(${f1(px)} ${H - 10}) rotate(${deg + 180})" d="M0 6V-6M-3 -2.5L0 -6L3 -2.5"/>`); });
  if (now && now > times[0] && now < times[n - 1]) { const i = span(now); g.push(`<line class="now" x1="${f1(x(i))}" x2="${f1(x(i))}" y1="${T}" y2="${H - B}"/><text x="${f1(x(i) + 4)}" y="${T + 9}">now</text>`); }
  g.push(`<line class="cross" y1="${T}" y2="${H - B}" visibility="hidden"/>`);
  el.innerHTML = `<p class="readout r-note" aria-live="off">&nbsp;</p><svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="img" aria-label="${esc(`${series.map((s) => s.name).join(', ')}. Arrow keys read values. Table below has every number.`)}">${g.join('')}</svg>`;
  const svg = el.querySelector('svg'), cross = el.querySelector('.cross'), out = el.querySelector('.readout');
  let at = Math.max(0, span(now ?? times[0]));
  const show = (i) => {
    at = Math.max(0, Math.min(n - 1, i)); cross.setAttribute('x1', x(at)); cross.setAttribute('x2', x(at)); cross.setAttribute('visibility', 'visible');
    const d = new Date(`${times[at].slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).toLowerCase();
    out.textContent = `${d} ${times[at].slice(11)}  ${series.map((s) => `${s.values[at] === null ? 'no data' : `${format(s.values[at])} ${s.unit}`}${series.length > 1 ? ` ${s.short}` : ''}`).join(' · ')}${arrows?.[at] != null ? ` · from ${compass(arrows[at])}` : ''}`;
  };
  const move = (e) => { const b = svg.getBoundingClientRect(), p = (e.clientX - b.left - L) / (W - L - R); show(kind === 'bar' ? Math.floor(p * n) : Math.round(p * (n - 1))); };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('focus', () => show(at));
  svg.addEventListener('keydown', (e) => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(at + k); } });
  const hide = () => { cross.setAttribute('visibility', 'hidden'); out.textContent = '\u00a0'; };
  svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
}

export const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

/** The day on one axis: daylight, climb, descent, turnaround, call-out. */
export function dayChart(el, t) {
  const W = Math.max(280, el.clientWidth), L = 10, R = 10;
  const lo = Math.floor(Math.min(t.start, t.sunrise ?? t.start) / 60) * 60, hi = Math.ceil(Math.max(t.callOut, t.back, t.sunset ?? 0, t.limit) / 60) * 60;
  const x = (m) => L + ((m - lo) / (hi - lo)) * (W - L - R), g = [];
  if (t.sunrise != null) g.push(`<rect class="tripday" x="${f1(x(t.sunrise))}" y="22" width="${f1(x(t.sunset) - x(t.sunrise))}" height="84"/><text x="${f1(x(t.sunrise) + 4)}" y="34">daylight</text>`);
  const tick = [60, 120, 180, 240, 360].find((s) => ((W - L - R) * s) / (hi - lo) > 44) ?? 480;
  for (let m = Math.ceil(lo / tick) * tick; m <= hi; m += tick) g.push(`<line class="grid" x1="${f1(x(m))}" x2="${f1(x(m))}" y1="22" y2="110"/><text x="${f1(Math.min(W - 20, Math.max(20, x(m))))}" y="124" text-anchor="middle">${clock(m).slice(0, 5)}</text>`);
  g.push(`<rect class="bar" x="${f1(x(t.start))}" y="52" width="${f1(Math.max(2, x(t.top) - x(t.start) - 1))}" height="14"/><rect class="bar soft" x="${f1(x(t.top) + 1)}" y="52" width="${f1(Math.max(2, x(t.back) - x(t.top) - 1))}" height="14"/>`);
  for (const p of t.points) if (Number.isFinite(p.arrive)) g.push(`<circle class="dot" cx="${f1(x(p.arrive))}" cy="59" r="5"/>`);
  const mark = (m, label, y) => { const right = x(m) > W * 0.6; g.push(`<line class="ref" x1="${f1(x(m))}" x2="${f1(x(m))}" y1="44" y2="${y + 3}"/><text class="reflabel" x="${f1(x(m) + (right ? -5 : 5))}" y="${y}" text-anchor="${right ? 'end' : 'start'}">${label}</text>`); };
  if (t.turnaround >= lo) mark(t.turnaround, `hard turnaround ${clock(t.turnaround)}`, 82);
  mark(t.callOut, `call-out ${clock(t.callOut)}`, 98);
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} 130" width="${W}" height="130" role="img" aria-label="Day timeline. The table below has the same times.">${g.join('')}</svg>`;
}
