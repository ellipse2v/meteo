// What the skill says and shows, from the site's (corrected) forecast. Pure functions, no network.
// The French bulletin follows the one of the Jeedom plugin meteoville (ellipse2v/jeedom-meteo).

import { codeLabel, cardinal } from './site/weather.js';
import { modelName } from './site/models.js';
import { correctionAt } from './site/stations.js';
import { reliability } from './site/forecast.js';

export const MAX_MEASURE_AGE = 3; // hours: older measurements are not read as "now"

const KIND = {
  0: 'clear', 1: 'partly', 2: 'partly', 3: 'cloud', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle',
  56: 'sleet', 57: 'sleet', 61: 'rain', 63: 'rain', 65: 'rain', 66: 'sleet', 67: 'sleet', 71: 'snow', 73: 'snow',
  75: 'snow', 77: 'snow', 80: 'showers', 81: 'showers', 82: 'showers', 85: 'snow', 86: 'snow', 95: 'storm', 96: 'storm', 99: 'storm',
};
const EMOJI = {
  clear: '☀️', night: '🌙', partly: '⛅', cloud: '☁️', fog: '🌫️', drizzle: '🌦️',
  rain: '🌧️', showers: '🌦️', sleet: '🌨️', snow: '❄️', storm: '⛈️',
};
const PERIODS = [['Matin', 6, 11], ['Midi', 12, 13], ['Après-midi', 14, 18], ['Soirée', 19, 23]];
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
const fmtSigned = (v) => (v >= 0 ? '+' : '−') + fmtNum(Math.abs(v));
const ucfirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayDate = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), 12));
export const nextDay = (date) => new Date(dayDate(date).getTime() + 86400000).toISOString().slice(0, 10);
export function frDate(date, withMonth = true) {
  const t = dayDate(date);
  const s = `${DAYS[t.getUTCDay()]} ${t.getUTCDate() === 1 ? '1er' : t.getUTCDate()}`;
  return withMonth ? `${s} ${MONTHS[t.getUTCMonth()]}` : s;
}
const hhmm = (t) => (t ? t.slice(11, 16).replace(':', 'h') : '');
const hoursBetween = (a, b) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 3600000;
const utcToLocal = (key, offsetSec) => new Date(Date.parse(`${key}:00Z`) + offsetSec * 1000).toISOString().slice(0, 13) + ':00';

// Current local time of the forecast's city as "YYYY-MM-DDTHH:00".
export const localNowKey = (data, now = Date.now()) => new Date(now + data.utcOffset * 1000).toISOString().slice(0, 13) + ':00';

function windText(wind, gust, dir = null) {
  if (wind == null) return '';
  let txt = `vent ${dir != null ? `${cardinal(dir)} ` : ''}${Math.round(wind)} km/h`;
  if (gust != null && gust >= 40 && gust > wind + 10) txt += `, rafales ${Math.round(gust)}`;
  return txt;
}
function rainText(rain, prob) {
  if (rain != null && rain >= 0.1) return `${fmtNum(rain)} mm${prob != null ? ` (${prob} %)` : ''}`;
  if (prob != null && prob >= 30) return `risque de pluie ${prob} %`;
  return 'sec';
}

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

function dewPoint(t, rh) {
  if (t == null || rh == null || rh <= 0) return null;
  const g = Math.log(rh / 100) + (17.62 * t) / (243.12 + t);
  return (243.12 * g) / (17.62 - g);
}

// Fog or white frost in the coming night (18h to 9h): air close to saturation, little wind.
function nightRisk(data, nowKey) {
  const h = data.hourly;
  const today = nowKey.slice(0, 10);
  const morning = nowKey.slice(11, 13) < '09';
  const start = morning ? `${today}T00:00` : `${today}T18:00`;
  const end = morning ? `${today}T09:00` : `${nextDay(today)}T09:00`;
  let fog = null, frost = null;
  h.time.forEach((t, i) => {
    if (t < nowKey || t < start || t > end) return;
    const temp = h.temperature_2m[i];
    const td = dewPoint(temp, h.relative_humidity_2m[i]);
    const wind = h.wind_speed_10m[i];
    if (td == null || wind == null || wind > 12 || (h.precipitation[i] || 0) > 0) return;
    if (temp <= 1 && temp - td <= 2) {
      if (!frost) frost = ['gelée blanche', t, temp];
      frost[2] = Math.min(frost[2], temp);
    } else if (temp - td <= 1 && !fog) {
      fog = ['brouillard', t, temp];
    }
  });
  const risk = frost || fog;
  if (!risk) return '';
  return `${ucfirst(risk[0])} possible vers ${+risk[1].slice(11, 13)}h${risk[0] === 'gelée blanche' ? ` (${fmtTemp(risk[2])})` : ''}${morning ? ' ce matin.' : ' cette nuit.'}`;
}

function periodLine(label, p) {
  const temps = Math.round(p.tmin) === Math.round(p.tmax) ? fmtTemp(p.tmax) : `${fmtTemp(p.tmin)} à ${fmtTemp(p.tmax)}`;
  const parts = [codeLabel(p.code), temps, rainText(p.rain, p.prob)];
  const w = windText(p.wind, p.gust);
  if (w) parts.push(w);
  return `${label} : ${parts.join(', ')}`;
}

function dayLine(label, d) {
  const parts = [codeLabel(d.code), `${fmtTemp(d.tmin)} / ${fmtTemp(d.tmax)}`, rainText(d.rain, d.prob)];
  const w = windText(d.wind, d.gust, d.windDir);
  if (w) parts.push(w);
  return `${label} : ${parts.join(', ')}`;
}

/**
 * French bulletin, one line per item (spoken with speechText).
 * ctx: { city, data (corrected forecast), ens (ensemble, corrected), station (loadStation result or null) }
 * which: 'today' (the rest of today) or 'tomorrow'.
 */
export function bulletin(ctx, which, nowKey) {
  const { data, ens, station } = ctx;
  const today = nowKey.slice(0, 10), tomorrow = nextDay(today);
  const hour = +nowKey.slice(11, 13);
  const lines = [];
  let days;
  if (which === 'tomorrow') {
    lines.push(`Météo ${ctx.city.name}, demain ${frDate(tomorrow)}`);
    days = [[tomorrow, 'Demain', 0]];
  } else {
    lines.push(`Météo ${ctx.city.name}, ${frDate(today)} à ${hour}h`);
    const h = data.hourly, i = h.time.indexOf(nowKey);
    if (i >= 0) {
      let now = `Maintenant : ${fmtTemp(h.temperature_2m[i])}`;
      if (h.apparent_temperature[i] != null && Math.abs(h.apparent_temperature[i] - h.temperature_2m[i]) >= 2) {
        now += ` (ressenti ${fmtTemp(h.apparent_temperature[i])})`;
      }
      now += `, ${codeLabel(h.weather_code[i]).toLowerCase()}`;
      const w = windText(h.wind_speed_10m[i], h.wind_gusts_10m[i], h.wind_direction_10m[i]);
      lines.push(w ? `${now}, ${w}` : now);
    }
    const last = station?.obs ? [...station.obs].reverse().find((o) => o.t != null) : null;
    if (last) {
      const local = utcToLocal(last.time, data.utcOffset);
      if (hoursBetween(local, nowKey) <= MAX_MEASURE_AGE) {
        lines.push(`Mesuré à ${station.station.name} : ${fmtNum(last.t)}° à ${+local.slice(11, 13)}h`);
      }
    }
    const risk = nightRisk(data, nowKey);
    if (risk) lines.push(risk);
    // after 18h the day is over: tomorrow is more useful
    days = hour < 18 ? [[today, "Aujourd'hui", hour]] : [[tomorrow, 'Demain', 0]];
  }

  const ensByDate = new Map((ens || []).map((e) => [e.date, e]));
  for (const [date, label, fromHour] of days) {
    const d = dayStats(data, date);
    if (!d) continue;
    let line = dayLine(label, d);
    const rel = date !== today ? reliability(ensByDate.get(date)) : null;
    if (rel) line += `, fiabilité ${rel[0].toLowerCase()}`;
    lines.push(line);
    for (const [name, from, to] of PERIODS) {
      if (to < fromHour) continue; // period already over
      const p = periodStats(data, date, Math.max(from, fromHour), to);
      if (p) lines.push(periodLine(name, p));
    }
    const extra = [];
    if (which === 'tomorrow' && d.sunrise) extra.push(`lever ${hhmm(d.sunrise)}, coucher ${hhmm(d.sunset)}`);
    else if (date === today && d.sunset) extra.push(`coucher du soleil ${hhmm(d.sunset)}`);
    if (d.uv != null && d.uv >= 3) extra.push(`UV ${fmtNum(d.uv, 0)}`);
    if (extra.length) lines.push(ucfirst(extra.join(', ')));
  }

  const model = dayStats(data, days[0][0])?.model;
  let foot = `Modèle : ${modelName(model || ctx.city.models.shortRange)}`;
  if (data.corrected && station?.scores && model && station.scores[model]) {
    const c = correctionAt(station.scores, station.long, model, 15);
    foot += Math.abs(c) < 0.05
      ? `, sans écart à corriger à la station ${station.station.name}`
      : `, corrigé de ${fmtSigned(-c)} °C avec la station ${station.station.name}`;
    if (station.longDays) foot += ` (${station.longDays} jours d'historique)`;
  }
  lines.push(`${foot}.`);
  return lines.join('\n');
}

// Text read by Alexa: no emoji, one sentence per line.
export function speechText(text) {
  return String(text || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
    .trim()
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Data of the Echo Show card (same shape as the plugin's skillData) and the spoken texts. */
export function skillData(ctx, nowKey, { nHours = 8, nDays = 5, now = Date.now() } = {}) {
  const { data } = ctx;
  const h = data.hourly;
  let start = h.time.indexOf(nowKey);
  if (start < 0) start = 0;
  const hours = [];
  for (let i = start + 1; i < h.time.length && hours.length < nHours; i++) {
    if (h.temperature_2m[i] == null) continue;
    const p = h.precipitation_probability[i];
    hours.push({ h: `${+h.time[i].slice(11, 13)}h`, t: fmtTemp(h.temperature_2m[i]), emoji: codeEmoji(h.weather_code[i], !!h.is_day[i]), rain: p != null && p >= 20 ? `${p} %` : '' });
  }
  const days = [];
  let date = nowKey.slice(0, 10);
  for (let k = 0; k < nDays + 2 && days.length < nDays; k++, date = nextDay(date)) {
    const d = dayStats(data, date);
    if (!d || d.tmax == null) continue;
    const label = k === 0 ? "Aujourd'hui" : k === 1 ? 'Demain' : `${DAYS_SHORT[dayDate(date).getUTCDay()]} ${dayDate(date).getUTCDate()}`;
    days.push({ label, emoji: codeEmoji(d.code), cond: codeLabel(d.code), tmax: fmtTemp(d.tmax), tmin: fmtTemp(d.tmin), rain: d.rain != null && d.rain >= 0.5 ? `${fmtNum(d.rain)} mm` : '' });
  }
  const i = start;
  const d0 = dayStats(data, nowKey.slice(0, 10));
  const wind = h.wind_speed_10m[i];
  return {
    city: ctx.city.name,
    updated: new Date(now + data.utcOffset * 1000).toISOString().slice(11, 16).replace(':', 'h'),
    now: {
      t: fmtTemp(h.temperature_2m[i]), emoji: codeEmoji(h.weather_code[i], !!h.is_day[i]), label: codeLabel(h.weather_code[i]),
      wind: wind != null ? `${Math.round(wind)} km/h ${cardinal(h.wind_direction_10m[i])}`.trim() : '',
      range: d0 ? `${fmtTemp(d0.tmin)} / ${fmtTemp(d0.tmax)}` : '',
    },
    hours,
    days,
    speech: { today: speechText(bulletin(ctx, 'today', nowKey)), tomorrow: speechText(bulletin(ctx, 'tomorrow', nowKey)) },
  };
}
