// What the skill says and shows, from the site's (corrected) forecast. Pure functions, no network.
// Kept short on purpose: morning, noon, afternoon and evening of one day; the next days only when asked.

import { codeLabel } from './site/weather.js';

const KIND = {
  0: 'clear', 1: 'partly', 2: 'partly', 3: 'cloud', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle',
  56: 'sleet', 57: 'sleet', 61: 'rain', 63: 'rain', 65: 'rain', 66: 'sleet', 67: 'sleet', 71: 'snow', 73: 'snow',
  75: 'snow', 77: 'snow', 80: 'showers', 81: 'showers', 82: 'showers', 85: 'snow', 86: 'snow', 95: 'storm', 96: 'storm', 99: 'storm',
};
const EMOJI = {
  clear: '☀️', night: '🌙', partly: '⛅', cloud: '☁️', fog: '🌫️', drizzle: '🌦️',
  rain: '🌧️', showers: '🌦️', sleet: '🌨️', snow: '❄️', storm: '⛈️',
};
// [card label, spoken label, first hour, last hour]
const PERIODS = [['Matin', 'le matin', 6, 11], ['Midi', 'le midi', 12, 13], ['Après-midi', "l'après-midi", 14, 18], ['Soir', 'le soir', 19, 23]];
const EVENING = 18; // from this hour, « ouvre ma météo » gives tomorrow
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const DAYS_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// ---------- formatting ----------
export function codeEmoji(code, isDay = true) {
  let kind = KIND[code] || 'cloud';
  if (kind === 'clear' && !isDay) kind = 'night';
  return EMOJI[kind];
}
export const fmtTemp = (v) => (v == null ? '--' : `${Math.round(v) || 0}°`);
export function fmtNum(v, dec = 1) {
  if (v == null) return '--';
  const s = (Math.round(v * 10 ** dec) / 10 ** dec).toString().replace('.', ',');
  return s === '-0' ? '0' : s;
}
const dayDate = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), 12));
export const nextDay = (date) => new Date(dayDate(date).getTime() + 86400000).toISOString().slice(0, 10);
export function frDate(date, withMonth = true) {
  const t = dayDate(date);
  const s = `${DAYS[t.getUTCDay()]} ${t.getUTCDate() === 1 ? '1er' : t.getUTCDate()}`;
  return withMonth ? `${s} ${MONTHS[t.getUTCMonth()]}` : s;
}

// Current local time of the forecast's city as "YYYY-MM-DDTHH:00".
export const localNowKey = (data, now = Date.now()) => new Date(now + data.utcOffset * 1000).toISOString().slice(0, 13) + ':00';

// ---------- statistics ----------
export function dominantCode(codes) {
  const valid = codes.filter((c) => c != null);
  if (!valid.length) return null;
  const wet = valid.filter((c) => c >= 51);
  if (wet.length) return Math.max(...wet);
  const counts = new Map();
  for (const c of valid) counts.set(c, (counts.get(c) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

function periodStats(data, date, from, to) {
  const h = data.hourly;
  const codes = [], temps = [], prob = [], wind = [], gust = [];
  let rain = 0, isDay = 0;
  for (let hour = from; hour <= to; hour++) {
    const i = h.time.indexOf(`${date}T${String(hour).padStart(2, '0')}:00`);
    if (i < 0) continue;
    codes.push(h.weather_code[i]);
    if (h.temperature_2m[i] != null) temps.push(h.temperature_2m[i]);
    rain += h.precipitation[i] || 0;
    if (h.precipitation_probability[i] != null) prob.push(h.precipitation_probability[i]);
    if (h.wind_speed_10m[i] != null) wind.push(h.wind_speed_10m[i]);
    if (h.wind_gusts_10m[i] != null) gust.push(h.wind_gusts_10m[i]);
    isDay += h.is_day[i] ? 1 : 0;
  }
  if (!temps.length) return null;
  return {
    code: dominantCode(codes), tmin: Math.min(...temps), tmax: Math.max(...temps), rain,
    prob: prob.length ? Math.max(...prob) : null, wind: wind.length ? Math.max(...wind) : null,
    gust: gust.length ? Math.max(...gust) : null, isDay: isDay * 2 >= temps.length,
  };
}

function dayStats(data, date) {
  const d = data.daily;
  const i = d.time.indexOf(date);
  if (i < 0) return null;
  return {
    date, code: d.weather_code[i], tmin: d.temperature_2m_min[i], tmax: d.temperature_2m_max[i],
    rain: d.precipitation_sum[i], prob: d.precipitation_probability_max[i], wind: d.wind_speed_10m_max[i],
    gust: d.wind_gusts_10m_max[i], windDir: d.wind_direction_10m_dominant[i], sunrise: d.sunrise[i],
    sunset: d.sunset[i], uv: d.uv_index_max[i], model: d.source?.[i] ?? null,
  };
}


// ---------- what is said and shown ----------

// Short spoken part of a period: sky, temperatures, rain only when it matters, strong gusts only.
function periodSpeech(p) {
  const temps = Math.round(p.tmin) === Math.round(p.tmax) ? fmtTemp(p.tmax) : `${Math.round(p.tmin) || 0} à ${fmtTemp(p.tmax)}`;
  const parts = [codeLabel(p.code).toLowerCase(), temps];
  if (p.rain >= 0.5) parts.push(`${fmtNum(p.rain)} millimètres de pluie`);
  else if (p.prob != null && p.prob >= 50) parts.push(`risque de pluie ${p.prob} %`);
  if (p.gust != null && p.gust >= 50) parts.push(`rafales à ${Math.round(p.gust)} km/h`);
  return parts.join(', ');
}

// Periods of a day still to come from `fromHour` (all of them when 0).
export function dayPeriods(data, date, fromHour = 0) {
  return PERIODS.filter(([, , , to]) => to >= fromHour)
    .map(([label, spoken, from, to]) => ({ label, spoken, stats: periodStats(data, date, Math.max(from, fromHour), to) }))
    .filter((p) => p.stats);
}

// The day « ouvre ma météo » is about: what is left of today, or tomorrow from the evening on.
export function targetDay(nowKey) {
  const today = nowKey.slice(0, 10), hour = +nowKey.slice(11, 13);
  return hour < EVENING ? { which: 'today', date: today, fromHour: hour } : { which: 'tomorrow', date: nextDay(today), fromHour: 0 };
}

const periodCard = (p) => ({
  label: p.label, emoji: codeEmoji(p.stats.code, p.stats.isDay),
  t: Math.round(p.stats.tmin) === Math.round(p.stats.tmax) ? fmtTemp(p.stats.tmax) : `${Math.round(p.stats.tmin) || 0} – ${fmtTemp(p.stats.tmax)}`,
  rain: p.stats.rain >= 0.5 ? `${fmtNum(p.stats.rain)} mm` : p.stats.prob != null && p.stats.prob >= 30 ? `${p.stats.prob} %` : '',
});

function dayView(ctx, date, fromHour, title) {
  const periods = dayPeriods(ctx.data, date, fromHour);
  const d = dayStats(ctx.data, date);
  const intro = title === 'Demain' ? `Demain à ${ctx.city.name}` : `Aujourd'hui à ${ctx.city.name}`;
  return {
    title,
    periods: periods.map(periodCard),
    day: d ? { emoji: codeEmoji(d.code), label: codeLabel(d.code), range: `${fmtTemp(d.tmin)} / ${fmtTemp(d.tmax)}`, tmax: fmtTemp(d.tmax) } : null,
    speech: periods.length
      ? `${intro} : ${periods.map((p) => `${p.spoken}, ${periodSpeech(p.stats)}`).join('. ')}.`
      : `Je n'ai pas la météo pour ${title === 'Demain' ? 'demain' : "aujourd'hui"}.`,
  };
}

function weekView(ctx, today, nDays) {
  const days = [];
  let date = today;
  for (let k = 0; k < nDays + 2 && days.length < nDays; k++, date = nextDay(date)) {
    const d = dayStats(ctx.data, date);
    if (!d || d.tmax == null) continue;
    const name = k === 0 ? "aujourd'hui" : k === 1 ? 'demain' : DAYS[dayDate(date).getUTCDay()];
    days.push({
      label: k === 0 ? "Aujourd'hui" : k === 1 ? 'Demain' : `${DAYS_SHORT[dayDate(date).getUTCDay()]} ${dayDate(date).getUTCDate()}`,
      emoji: codeEmoji(d.code), cond: codeLabel(d.code), tmax: fmtTemp(d.tmax), tmin: fmtTemp(d.tmin),
      rain: d.rain != null && d.rain >= 0.5 ? `${fmtNum(d.rain)} mm` : '',
      spoken: `${name}, ${codeLabel(d.code).toLowerCase()}, ${Math.round(d.tmin) || 0} à ${fmtTemp(d.tmax)}`,
    });
  }
  return { title: `${days.length} jours`, days, speech: `Les prochains jours à ${ctx.city.name} : ${days.map((d) => d.spoken).join('. ')}.` };
}

/**
 * Card data and spoken texts. views.auto is what « ouvre ma météo » gives (rest of today, or tomorrow
 * from 18h), views.today / views.tomorrow the whole day, views.week the next days (only when asked).
 */
export function skillData(ctx, nowKey, { nDays = 5, now = Date.now() } = {}) {
  const { data } = ctx;
  const h = data.hourly;
  let i = h.time.indexOf(nowKey);
  if (i < 0) i = 0;
  const today = nowKey.slice(0, 10);
  const target = targetDay(nowKey);
  return {
    city: ctx.city.name,
    updated: new Date(now + data.utcOffset * 1000).toISOString().slice(11, 16).replace(':', 'h'),
    now: { t: fmtTemp(h.temperature_2m[i]), emoji: codeEmoji(h.weather_code[i], !!h.is_day[i]), label: codeLabel(h.weather_code[i]) },
    views: {
      auto: dayView(ctx, target.date, target.fromHour, target.which === 'today' ? "Aujourd'hui" : 'Demain'),
      today: dayView(ctx, today, +nowKey.slice(11, 13), "Aujourd'hui"),
      tomorrow: dayView(ctx, nextDay(today), 0, 'Demain'),
      week: weekView(ctx, today, nDays),
    },
  };
}
