// Open-Meteo point weather. Context for the planner only: it never changes the verdict.
const VARS = 'temperature_2m,precipitation,snowfall,freezing_level_height,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_850hPa,wind_direction_850hPa,cloud_cover,visibility';

export const weatherUrl = ({ lat, long, elevation }) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(long)}&hourly=${VARS}&past_days=3&forecast_days=7&timezone=auto${elevation ? `&elevation=${encodeURIComponent(elevation)}` : ''}`;

export function parseWeather(json, point, fetchedAt) {
  const h = json?.hourly, n = h?.time?.length;
  if (!n) throw new Error('no weather for this location');
  const hours = h.time.map((time, i) => Object.fromEntries([['time', time], ...VARS.split(',').map((k) => [k, Number.isFinite(h[k]?.[i]) ? h[k][i] : null])]));
  return { point: { lat: Number(point.lat), long: Number(point.long) }, askedElevation: point.elevation ? Number(point.elevation) : null, fetchedAt, elevation: json.elevation, timezone: json.timezone, offset: json.utc_offset_seconds, hours };
}

const vals = (hours, k) => hours.map((h) => h[k]).filter((v) => v !== null);
/** Sum over a full window; null if any hour is missing, so a gap never reads as "no snow". */
export function windowSum(weather, endTime, count, key) {
  const end = weather.hours.findIndex((h) => h.time === endTime);
  if (end < count) return null;
  const v = vals(weather.hours.slice(end - count, end), key);
  return v.length === count ? v.reduce((a, b) => a + b, 0) : null;
}

export function dayStats(weather, date) {
  const hours = weather.hours.filter((h) => h.time.startsWith(date));
  const range = (k) => { const v = vals(hours, k); return v.length === 24 ? { min: Math.min(...v), max: Math.max(...v) } : null; };
  if (!hours.length) return null;
  const at = `${date}T06:00`;
  return {
    temp: range('temperature_2m'), freezing: range('freezing_level_height'), wind850: range('wind_speed_850hPa'), gust: range('wind_gusts_10m'),
    snow24: windowSum(weather, at, 24, 'snowfall'), snow48: windowSum(weather, at, 48, 'snowfall'), snow72: windowSum(weather, at, 72, 'snowfall'),
    snowDay: windowSum(weather, `${date}T23:00`, 23, 'snowfall'), precip48: windowSum(weather, at, 48, 'precipitation'), precipDay: windowSum(weather, `${date}T23:00`, 23, 'precipitation'),
  };
}

/** Things to check on the day. Not a hazard assessment. */
export function weatherFlags(s) {
  if (!s) return ['No weather data for the trip day.'];
  const f = [];
  if (s.snow48 === null) f.push('48-hour snowfall is not available. Do not read that as no snow.');
  else if (s.snow48 >= 30) f.push(`${Math.round(s.snow48)} cm of new snow in the 48 h before 06:00: recent loading.`);
  if (s.precip48 !== null && s.precip48 >= 20 && !(s.snow48 >= 30)) f.push(`${Math.round(s.precip48)} mm of water fell in the 48 h before 06:00. Part may be rain, and it can be snow higher up. Both are loading.`);
  if (s.precipDay === null) f.push('Precipitation for the trip day is not available.');
  else if (s.precipDay >= 10) f.push(`${Math.round(s.precipDay)} mm of water falls on the trip day${s.temp && s.temp.max > 0 ? ', some of it possibly as rain' : ''}: loading while you are out.`);
  if (s.wind850 && s.wind850.max >= 25) f.push(`Wind near 1500 m reaches ${Math.round(s.wind850.max)} km/h: enough to move loose snow into slabs.`);
  if (s.temp && s.temp.max >= -1) f.push(`Temperature reaches ${s.temp.max.toFixed(0)} °C: watch for warming.`);
  if (s.freezing && s.freezing.max - s.freezing.min >= 500) f.push(`Freezing level swings between ${Math.round(s.freezing.min)} m and ${Math.round(s.freezing.max)} m.`);
  return f;
}
