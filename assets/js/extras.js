// Sections shown only for some cities: snow in the mountains, northern lights in the far north.

import { fmt, dates } from './weather.js';

// ---------- mountain: snow and snow line ----------

export const MOUNTAIN_ELEVATION = 800; // m: the snow section is always shown above this
const SNOW_LINE_BELOW_ZERO = 300;      // m: snow usually reaches about 300 m below the 0 °C level

const round100 = (v) => Math.round(v / 100) * 100;

// Per day: snowfall (cm), 0 °C level range and rain-snow limit. The limit is taken from the
// 0 °C level during the hours with precipitation (the useful one), otherwise its daily minimum.
export function snowDays(data, n = 5) {
  const h = data.hourly, d = data.daily;
  const out = [];
  for (let k = 0; k < n && k < d.time.length; k++) {
    const day = d.time[k];
    const iso = [], wetIso = [];
    let snow = 0;
    h.time.forEach((t, i) => {
      if (!t.startsWith(day)) return;
      const f = h.freezing_level_height?.[i];
      if (f != null) {
        iso.push(f);
        if ((h.precipitation[i] || 0) >= 0.1) wetIso.push(f);
      }
      snow += h.snowfall?.[i] || 0;
    });
    const daySnow = d.snowfall_sum?.[k] ?? snow;
    const ref = wetIso.length ? Math.min(...wetIso) : iso.length ? Math.min(...iso) : null;
    out.push({
      day, snow: daySnow, wet: wetIso.length > 0,
      isoMin: iso.length ? Math.min(...iso) : null, isoMax: iso.length ? Math.max(...iso) : null,
      snowLine: ref == null ? null : Math.max(0, round100(ref - SNOW_LINE_BELOW_ZERO)),
    });
  }
  return out;
}

export function showSnow(city, days) {
  return (city.elevation ?? 0) >= MOUNTAIN_ELEVATION || days.some((x) => x.snow >= 0.5);
}

export function snowHtml(city, days) {
  const elev = city.elevation;
  const cards = days.map((x, k) => {
    const title = k === 0 ? "Aujourd'hui" : k === 1 ? 'Demain' : dates.weekday(x.day);
    const atVillage = elev != null && x.snowLine != null && x.wet && x.snowLine <= elev;
    return `<article class="day snow-day">
      <h3>${title}</h3>
      <span class="muted small">${dates.dayMonth(x.day)}</span>
      <span class="snow-cm num${x.snow >= 0.5 ? '' : ' muted'}">${x.snow >= 0.5 ? `${fmt.num(Math.round(x.snow))} cm` : '0 cm'}</span>
      <span class="small">${x.snowLine != null ? `Pluie-neige ≈ <b class="num">${fmt.num(x.snowLine)} m</b>` : 'Pluie-neige : --'}</span>
      <span class="small muted num">Iso 0 °C ${x.isoMin != null ? `${fmt.num(round100(x.isoMin))}–${fmt.num(round100(x.isoMax))} m` : '--'}</span>
      ${x.wet && elev != null ? `<span class="tag">${atVillage ? `neige à ${fmt.num(elev)} m` : `pluie à ${fmt.num(elev)} m`}</span>` : ''}
    </article>`;
  });
  const total = days.reduce((s, x) => s + (x.snow || 0), 0);
  return `<p class="muted small">Cumul de neige fraîche prévu sur 5 jours : <b class="num">${fmt.num(Math.round(total))} cm</b>${elev != null ? ` à ${fmt.num(elev)} m` : ''}.
    La limite pluie-neige est estimée à ${SNOW_LINE_BELOW_ZERO} m sous l'isotherme 0 °C, pendant les heures de précipitations.</p>
    <div class="days5">${cards.join('')}</div>`;
}

// ---------- northern lights ----------

export const AURORA_MIN_LAT = 60;
const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json';

// NOAA SWPC 3-hour Kp index (observed, estimated and forecast for about 3 days), times UTC.
// The file is a table whose first row holds the column names; objects are accepted too.
export async function fetchKp() {
  const res = await fetch(KP_URL);
  if (!res.ok) throw new Error(`NOAA SWPC HTTP ${res.status}`);
  const raw = await res.json();
  let rows = raw;
  if (Array.isArray(raw[0])) {
    const head = raw[0];
    rows = raw.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
  }
  return rows
    .map((r) => ({ time: String(r.time_tag).replace(' ', 'T').slice(0, 13) + ':00', kp: Number(r.kp ?? r.Kp) }))
    .filter((r) => /^\d{4}-\d\d-\d\dT\d\d:00$/.test(r.time) && Number.isFinite(r.kp));
}

// Under the auroral oval (Iceland, northern Scandinavia) a Kp of 2 to 3 is often enough.
function activity(kp) {
  if (kp >= 5) return 1;
  if (kp >= 3) return 0.85;
  if (kp >= 2) return 0.6;
  if (kp >= 1) return 0.3;
  return 0.1;
}

const LEVELS = [[0.55, 'Bonne', 'good'], [0.35, 'Possible', 'mid'], [0.15, 'Faible', 'low'], [-1, 'Très faible', 'none']];

// Next nights (evening 18h to 6h the next morning, dark hours only): best hour, Kp at that hour,
// cloud cover and a chance from Kp activity × clear sky.
const keyMs = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10), +k.slice(11, 13));

export function auroraNights(data, kpRows, offsetSec, nowKey, nights = 3) {
  const h = data.hourly;
  const toLocal = (k) => new Date(keyMs(k) + offsetSec * 1000).toISOString().slice(0, 13) + ':00';
  const kpLocal = kpRows.map((r) => ({ ...r, local: toLocal(r.time) })).sort((a, b) => (a.local < b.local ? -1 : 1));
  const kpAt = (t) => {
    let v = null;
    for (const r of kpLocal) { if (r.local <= t) v = r.kp; else break; }
    return v;
  };
  const lastKp = kpLocal.length ? kpLocal[kpLocal.length - 1].local : null;
  const out = [];
  const today = nowKey.slice(0, 10);
  for (let k = 0; k < nights; k++) {
    const evening = data.daily.time[k];
    if (!evening) break;
    const next = data.daily.time[k + 1];
    let best = null;
    h.time.forEach((t, i) => {
      const hr = +t.slice(11, 13);
      const inNight = (t.startsWith(evening) && hr >= 18) || (next && t.startsWith(next) && hr <= 5);
      if (!inNight || h.is_day[i] === 1 || t < nowKey || !lastKp || keyMs(t) >= keyMs(lastKp) + 3 * 3600000) return;
      const kp = kpAt(t);
      if (kp == null) return;
      const clear = 1 - (h.cloud_cover[i] ?? 100) / 100;
      const score = activity(kp) * clear;
      if (!best || score > best.score) best = { time: t, kp, cloud: h.cloud_cover[i], score };
    });
    if (best) out.push({ evening, isTonight: evening === today, ...best, level: LEVELS.find((l) => best.score > l[0]) });
  }
  return out;
}

export function auroraHtml(nights) {
  if (!nights.length) return '<p class="muted small">Prévision d\'activité aurorale indisponible pour les prochaines nuits.</p>';
  const cards = nights.map((n) => `<article class="day aurora-night">
      <h3>${n.isTonight ? 'Cette nuit' : `Nuit de ${dates.weekday(n.evening).toLowerCase()}`}</h3>
      <span class="muted small">${dates.dayMonth(n.evening)}</span>
      <span class="aurora-level aurora-${n.level[2]}">${n.level[1]}</span>
      <span class="small num">Meilleure heure ${dates.hour(n.time)}</span>
      <span class="small muted num">Kp ${fmt.num(n.kp)} · nuages ${fmt.pct(n.cloud)}</span>
    </article>`);
  return `<p class="muted small">Chance de voir des aurores : activité géomagnétique prévue (indice Kp, NOAA SWPC) croisée avec la couverture nuageuse, pendant les heures de nuit.
    Indicatif : loin des lumières, regardez vers le nord.</p>
    <div class="days5 aurora-grid">${cards.join('')}</div>`;
}
