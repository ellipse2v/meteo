// Page controller: city selection, data loading and rendering of the three sections.

import { loadConfig } from './config.js';
import { fetchForecast, fetchEnsemble, fetchComparison } from './api.js';
import { MODELS, AUTO, modelInfo, modelName } from './models.js';
import { renderChart } from './charts.js';
import {
  PROVIDERS, BANDS, cityStations, fetchObservations, fetchModelsAtStation, scoreModels, correctionAt,
} from './stations.js';
import { fetchHistory, mergeHistory } from './history.js';
import {
  snowDays, showSnow, snowHtml, AURORA_MIN_LAT, fetchKp, auroraNights, auroraHtml,
} from './extras.js';
import {
  codeLabel, weatherIcon, dominantCode, fmt, cardinal, windArrow, dates, localHourKey,
} from './weather.js';

const REFRESH_MS = 30 * 60 * 1000;
const STORAGE_KEY = 'meteo.city';

// Hours are inclusive. "Soir" is shown too so that the end of the day is not lost.
const PERIODS = [
  { name: 'Matin', from: 6, to: 11 },
  { name: 'Midi', from: 12, to: 13 },
  { name: 'Après-midi', from: 14, to: 18 },
  { name: 'Soir', from: 19, to: 23 },
];

const MODEL_KEY = 'meteo.model';
const CORRECT_KEY = 'meteo.correct';

// raw / rawEns: as received; data / ens: what is shown (corrected with the station when enabled)
const state = {
  config: null, city: null, model: AUTO, raw: null, rawEns: null, data: null, ens: null, cmp: null,
  station: null, kp: null, correct: true, hidden: new Set(), day: 0, loadedAt: null, token: 0,
};
const $ = (id) => document.getElementById(id);

// ---------- storage (best effort: private windows may refuse it) ----------
const store = {
  get(k = STORAGE_KEY) { try { return localStorage.getItem(k); } catch { return null; } },
  set(v, k = STORAGE_KEY) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

// The city as it should be requested: the model chosen by the visitor replaces the
// short-range model of cities.json; the fallback still fills later days.
function requestedCity(city) {
  if (state.model === AUTO) return city;
  return { ...city, models: { ...city.models, shortRange: state.model } };
}

function setUrlParam(key, value) {
  const url = new URL(location.href);
  if (value == null) url.searchParams.delete(key); else url.searchParams.set(key, value);
  history.replaceState(null, '', url);
}

function setStatus(text, kind = 'info') {
  const el = $('status');
  el.hidden = !text;
  el.textContent = text || '';
  el.dataset.kind = kind;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "YYYY-MM-DDTHH:00" in UTC -> same format in the city's local time
function utcToLocal(key, offsetSec) {
  const t = Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), +key.slice(11, 13)) + offsetSec * 1000;
  return new Date(t).toISOString().slice(0, 13) + ':00';
}
const nowUtcKey = () => new Date().toISOString().slice(0, 13) + ':00';

// ---------- station correction ----------
const LONG_MIN_DAYS = 7; // history needed before ranking the models over the long run
// Subtract each model's mean temperature error at the station from the forecast. The model of each
// value is known (`source`), so a day from AROME gets AROME's correction and a later day from the
// fallback gets the fallback's.
// With a 30-day history the correction also depends on the time of day (see correctionAt):
// daily maxima take the afternoon correction, minima the night one.
const MAX_HOUR = 15, MIN_HOUR = 5;
function applyCorrection() {
  const raw = state.raw;
  const scores = state.correct ? state.station?.scores : null;
  const long = state.station?.long;
  if (!raw || !scores) { state.data = raw; state.ens = state.rawEns; return; }
  const fb = state.city.models.fallback;
  const fix = (values, source, hourOf) => values.map((v, i) => (v == null ? v : v - correctionAt(scores, long, source[i] ?? fb, hourOf(i))));
  const h = { ...raw.hourly }, d = { ...raw.daily };
  const hourOf = (i) => +raw.hourly.time[i].slice(11, 13);
  for (const v of ['temperature_2m', 'apparent_temperature']) h[v] = fix(raw.hourly[v], raw.hourly.source, hourOf);
  for (const v of ['temperature_2m_max', 'apparent_temperature_max']) d[v] = fix(raw.daily[v], raw.daily.source, () => MAX_HOUR);
  for (const v of ['temperature_2m_min', 'apparent_temperature_min']) d[v] = fix(raw.daily[v], raw.daily.source, () => MIN_HOUR);
  state.data = { ...raw, hourly: h, daily: d, corrected: true };
  const em = state.city.models.ensemble;
  const cMax = correctionAt(scores, long, em, MAX_HOUR), cMin = correctionAt(scores, long, em, MIN_HOUR);
  const shift = (q, c) => ({ p10: q.p10 - c, p50: q.p50 - c, p90: q.p90 - c });
  state.ens = state.rawEns?.map((e) => ({ ...e, tmax: shift(e.tmax, cMax), tmin: shift(e.tmin, cMin) })) ?? null;
}

// Stations of the city, measurements and model scores; the first station with enough data wins.
async function loadStation(city) {
  const stations = await cityStations(city);
  const ids = [...new Set([...MODELS.map((m) => m.id), 'best_match', city.models.shortRange, city.models.fallback, city.models.ensemble])];
  for (const station of stations) {
    try {
      const obs = await fetchObservations(station, 96);
      if (obs.filter((o) => o.t != null).length < 12) continue;
      const atStation = await fetchModelsAtStation(station, ids, 3);
      const scores = scoreModels(obs, atStation, nowUtcKey());
      // 30 days kept by the daily GitHub Action, completed with the live data
      const history = await fetchHistory(city.id); // ignored if it is about another station
      const merged = history ? mergeHistory(history, obs, atStation, station) : null;
      return { station, obs, scores, merged, others: stations.filter((s) => s !== station) };
    } catch (err) {
      console.warn('Station unavailable', station, err);
    }
  }
  return { station: null, stations };
}

// A measurement older than this is not shown: Météo-France on data.gouv.fr is 6 to 30 h late,
// which is fine for the model scores but not worth reading as the current temperature.
const MAX_MEASURE_AGE = 3;

function ageHours(utcKey) {
  const ms = Date.now() - Date.UTC(+utcKey.slice(0, 4), +utcKey.slice(5, 7) - 1, +utcKey.slice(8, 10), +utcKey.slice(11, 13));
  return Math.max(0, Math.round(ms / 3600000));
}

function ago(utcKey) {
  const h = ageHours(utcKey);
  return h < 1 ? "il y a moins d'une heure" : `il y a ${h} h`;
}

function renderStation() {
  const el = $('station');
  const st = state.station;
  if (!st?.station) {
    el.innerHTML = `<p class="muted small">Aucune station de mesure disponible à proximité : prévisions brutes des modèles.</p>`;
    return;
  }
  const s = st.station;
  const prov = PROVIDERS[s.provider];
  const last = [...st.obs].reverse().find((o) => o.t != null);
  const local = utcToLocal(last.time, state.raw.utcOffset);
  const main = state.model === AUTO ? state.city.models.shortRange : state.model;
  const sc = st.scores[main] || st.scores.best_match;
  const scName = st.scores[main] ? modelName(main) : modelName('best_match');
  const owner = s.owner && !s.owner.includes(prov.name) ? ` (${esc(s.owner)})` : '';
  const details = [
    last.rain != null ? `pluie ${fmt.mm(last.rain)}` : '',
    last.wind != null ? `vent ${fmt.kmh(last.wind)}` : '',
    last.rh != null ? `humidité ${fmt.pct(last.rh)}` : '',
  ].filter(Boolean).join(' · ');
  el.innerHTML = `
    <div class="station-head">
      <span class="station-label">Station de référence</span>
      <b>${esc(s.name)}</b>
      <span class="muted small">${esc(prov.name)}${owner} · n° ${esc(s.id)} · à ${s.distance != null ? fmt.num(s.distance) : '?'} km · ${s.elevation != null ? Math.round(s.elevation) : '?'} m</span>
    </div>
    ${ageHours(last.time) <= MAX_MEASURE_AGE
      ? `<p class="small">Dernière mesure : <b class="num">${fmt.temp1(last.t)}</b> à ${dates.hour(local)} (${ago(last.time)})${details ? ` · ${details}` : ''}</p>`
      : `<p class="muted small">Mesures publiées avec plusieurs heures de retard : elles servent à corriger les prévisions.</p>`}
    ${sc ? `<label class="toggle small">
      <input type="checkbox" id="correct-toggle" ${state.correct ? 'checked' : ''}>
      <span>Corriger les températures avec cette station.
        Sur les 3 derniers jours (${sc.n} heures mesurées), ${esc(scName)} y était en moyenne
        <b class="num">${sc.bias >= 0 ? '+' : ''}${fmt.num(sc.bias)} °C</b> trop ${sc.bias >= 0 ? 'chaud' : 'froid'}
        (erreur moyenne ${fmt.num(sc.mae)} °C, ${fmt.num(sc.maeCorrected)} °C une fois corrigé).${bandText(main)}</span>
    </label>` : '<p class="muted small">Pas encore assez de mesures pour corriger les modèles.</p>'}`;
  $('correct-toggle')?.addEventListener('change', (e) => {
    state.correct = e.target.checked;
    store.set(state.correct ? '1' : '0', CORRECT_KEY);
    applyCorrection();
    renderAll();
  });
}

// "Sur 30 jours, … est plus froid la nuit (−1,2 °C) que l'après-midi (+0,4 °C) : …"
function bandText(model) {
  const l = state.station?.long?.[model];
  if (!l?.bands || l.n < 168) return '';
  const parts = BANDS.map((b, k) => (l.bands[k]?.n >= 30
    ? `${b.name} <b class="num">${l.bands[k].bias >= 0 ? '+' : ''}${fmt.num(l.bands[k].bias)} °C</b>` : null)).filter(Boolean);
  if (parts.length < 2) return '';
  return ` Sur ${state.station.longDays} jours, son écart selon l'heure (${parts.join(', ')}) est aussi corrigé.`;
}

function renderScores() {
  const el = $('model-scores');
  const long = state.station?.long;
  if (long && Object.keys(long).length) { renderLongScores(el, long); return; }
  const scores = state.station?.scores;
  if (!scores || !Object.keys(scores).length) { el.innerHTML = ''; return; }
  const main = state.model === AUTO ? state.city.models.shortRange : state.model;
  const rows = Object.entries(scores)
    .filter(([m]) => modelInfo(m) || m === 'best_match')
    .sort((a, b) => a[1].mae - b[1].mae);
  el.innerHTML = `<table class="scores">
    <caption class="small muted">Erreur de chaque modèle à la station ${esc(state.station.station.name)} sur les dernières 72 h (température)</caption>
    <thead><tr><th>Modèle</th><th>Biais moyen</th><th>Erreur moyenne</th><th>Après correction</th><th>Heures</th></tr></thead>
    <tbody>${rows.map(([m, s], k) => `<tr class="${m === main ? 'is-main' : ''}">
      <th scope="row">${modelInfo(m) ? `<span class="sw" style="background:${modelInfo(m).color}"></span>` : ''}${esc(modelName(m))}${k === 0 ? ' <span class="tag">le plus juste</span>' : ''}</th>
      <td class="num">${s.bias >= 0 ? '+' : ''}${fmt.num(s.bias)} °C</td>
      <td class="num">${fmt.num(s.mae)} °C</td>
      <td class="num">${fmt.num(s.maeCorrected)} °C</td>
      <td class="num">${s.n}</td></tr>`).join('')}</tbody></table>`;
}

// Ranking over the history (about 30 days), with the error of the last 72 h for comparison.
function renderLongScores(el, long) {
  const recent = state.station.scores || {};
  const main = state.model === AUTO ? state.city.models.shortRange : state.model;
  const rows = Object.entries(long)
    .filter(([m, s]) => (modelInfo(m) || m === 'best_match') && s.n >= 72)
    .sort((a, b) => a[1].mae - b[1].mae);
  const medal = ['🥇', '🥈', '🥉'];
  el.innerHTML = `<table class="scores">
    <caption class="small muted">Classement des modèles à la station ${esc(state.station.station.name)} sur ${state.station.longDays} jours (température, erreur moyenne)</caption>
    <thead><tr><th>#</th><th>Modèle</th><th>Erreur ${state.station.longDays} j</th><th>Biais ${state.station.longDays} j</th><th>Erreur 72 h</th><th>Heures</th></tr></thead>
    <tbody>${rows.map(([m, s], k) => `<tr class="${m === main ? 'is-main' : ''}">
      <td class="num">${medal[k] || k + 1}</td>
      <th scope="row">${modelInfo(m) ? `<span class="sw" style="background:${modelInfo(m).color}"></span>` : ''}${esc(modelName(m))}</th>
      <td class="num">${fmt.num(s.mae)} °C</td>
      <td class="num">${s.bias >= 0 ? '+' : ''}${fmt.num(s.bias)} °C</td>
      <td class="num">${recent[m] ? `${fmt.num(recent[m].mae)} °C` : '—'}</td>
      <td class="num">${s.n}</td></tr>`).join('')}</tbody></table>`;
}

// ---------- helpers on the hourly series ----------
function hoursOfDay(h, day) {
  const out = [];
  h.time.forEach((t, i) => { if (t.startsWith(day)) out.push(i); });
  return out;
}
const sum = (a) => a.reduce((s, v) => s + (v || 0), 0);
const maxOf = (a) => { const v = a.filter((x) => x != null); return v.length ? Math.max(...v) : null; };
const minOf = (a) => { const v = a.filter((x) => x != null); return v.length ? Math.min(...v) : null; };

// ---------- hero: current conditions ----------
function renderNow() {
  const { data, city } = state;
  const h = data.hourly, d = data.daily;
  const key = localHourKey(data.timezone);
  let i = h.time.indexOf(key);
  if (i < 0) i = 0;

  $('city-name').textContent = city.name;
  const elev = Math.round(city.elevation ?? data.elevation);
  $('city-meta').textContent = `${dates.full(d.time[0])} · altitude ${elev} m`;
  $('now-icon').innerHTML = weatherIcon(h.weather_code[i], h.is_day[i] === 1, 96);
  $('now-temp').textContent = fmt.temp(h.temperature_2m[i]);
  $('now-label').textContent = codeLabel(h.weather_code[i]) + (data.corrected ? ' · corrigé avec la station' : '');

  const rows = [
    ['Ressenti', fmt.temp(h.apparent_temperature[i])],
    ['Min / max', `${fmt.temp(d.temperature_2m_min[0])} / ${fmt.temp(d.temperature_2m_max[0])}`],
    ['Vent', `${windArrow(h.wind_direction_10m[i])} ${cardinal(h.wind_direction_10m[i])} ${fmt.kmh(h.wind_speed_10m[i])}`],
    ['Rafales', fmt.kmh(h.wind_gusts_10m[i])],
    ['Humidité', fmt.pct(h.relative_humidity_2m[i])],
    ['Pluie du jour', `${fmt.mm(d.precipitation_sum[0])} · ${fmt.pct(d.precipitation_probability_max[0])}`],
    ['Soleil', `${dates.hhmm(d.sunrise[0])} – ${dates.hhmm(d.sunset[0])}`],
    ['Indice UV', fmt.num(d.uv_index_max[0])],
  ];
  $('now-details').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');
}

// ---------- day by hour, grouped by period ----------
function hourRow(h, i, nowKey) {
  const t = h.time[i];
  const cls = ['hour'];
  if (t < nowKey) cls.push('past');
  if (t === nowKey) cls.push('now');
  const prob = h.precipitation_probability[i];
  const rain = h.precipitation[i];
  return `<li class="${cls.join(' ')}">
    <span class="h-time">${dates.hour(t)}</span>
    <span class="h-icon">${weatherIcon(h.weather_code[i], h.is_day[i] === 1, 30)}</span>
    <span class="h-temp num">${fmt.temp(h.temperature_2m[i])}<small>ress. ${fmt.temp(h.apparent_temperature[i])}</small></span>
    <span class="h-rain num${rain >= 0.1 ? ' wet' : ''}">${rain >= 0.1 ? fmt.mm(rain) : '–'}<small>${prob != null ? fmt.pct(prob) : ''}</small></span>
    <span class="h-wind num">${windArrow(h.wind_direction_10m[i])} ${Math.round(h.wind_speed_10m[i] ?? 0)}<small>raf. ${Math.round(h.wind_gusts_10m[i] ?? 0)}</small></span>
  </li>`;
}

function renderPeriods() {
  const h = state.data.hourly;
  const day = state.data.daily.time[state.day];
  const nowKey = localHourKey(state.data.timezone);
  const idx = hoursOfDay(h, day);

  const html = PERIODS.map((p) => {
    const ii = idx.filter((i) => { const hr = Number(h.time[i].slice(11, 13)); return hr >= p.from && hr <= p.to; });
    if (!ii.length) return '';
    const temps = ii.map((i) => h.temperature_2m[i]);
    const code = dominantCode(ii.map((i) => h.weather_code[i]));
    const mid = ii[Math.floor(ii.length / 2)];
    const rain = sum(ii.map((i) => h.precipitation[i]));
    const prob = maxOf(ii.map((i) => h.precipitation_probability[i]));
    const past = h.time[ii[ii.length - 1]] < nowKey;
    return `<article class="period${past ? ' is-past' : ''}">
      <header class="period-head">
        <div>
          <h3>${p.name}</h3>
          <span class="muted small">${p.from}h – ${p.to}h</span>
        </div>
        ${weatherIcon(code, h.is_day[mid] === 1, 46)}
        <div class="period-sum">
          <span class="num t-range"><b>${fmt.temp(minOf(temps))}</b> / <b>${fmt.temp(maxOf(temps))}</b></span>
          <span class="muted small">${codeLabel(code)}</span>
          <span class="small num${rain >= 0.1 ? ' wet' : ' muted'}">${rain >= 0.1 ? fmt.mm(rain) : 'sec'}${prob != null ? ` · ${fmt.pct(prob)}` : ''}</span>
        </div>
      </header>
      <ol class="hours">${ii.map((i) => hourRow(h, i, nowKey)).join('')}</ol>
    </article>`;
  }).join('');
  $('periods').innerHTML = html;

  document.querySelectorAll('#day-tabs button').forEach((b) => {
    b.setAttribute('aria-selected', String(Number(b.dataset.day) === state.day));
  });
}

// ---------- 5 days ----------
function sourceTag(m) {
  return m ? `<span class="tag" title="Modèle utilisé">${modelName(m)}</span>` : '';
}

function renderDays5() {
  const d = state.data.daily;
  const cards = [];
  for (let k = 0; k < 5 && k < d.time.length; k++) {
    const title = k === 0 ? "Aujourd'hui" : k === 1 ? 'Demain' : dates.weekday(d.time[k]);
    cards.push(`<article class="day">
      <h3>${title}</h3>
      <span class="muted small">${dates.dayMonth(d.time[k])}</span>
      ${weatherIcon(d.weather_code[k], true, 52)}
      <span class="small">${codeLabel(d.weather_code[k])}</span>
      <span class="num t-range"><b class="t-max">${fmt.temp(d.temperature_2m_max[k])}</b> <b class="t-min">${fmt.temp(d.temperature_2m_min[k])}</b></span>
      <span class="small num${d.precipitation_sum[k] >= 0.1 ? ' wet' : ' muted'}">${fmt.mm(d.precipitation_sum[k])} · ${fmt.pct(d.precipitation_probability_max[k])}</span>
      <span class="small muted num">${windArrow(d.wind_direction_10m_dominant[k])} raf. ${fmt.kmh(d.wind_gusts_10m_max[k])}</span>
      ${sourceTag(d.source[k])}
    </article>`);
  }
  $('days5').innerHTML = cards.join('');
}

// Snow section (mountain cities, or snow in the forecast) and northern lights (far north)
function renderExtras() {
  const snow = snowDays(state.data);
  const showS = showSnow(state.city, snow);
  $('neige').hidden = !showS;
  $('snow').innerHTML = showS ? snowHtml(state.city, snow) : '';
  const showA = state.city.lat >= AURORA_MIN_LAT && state.kp != null;
  $('aurores').hidden = !showA;
  $('aurora').innerHTML = showA
    ? auroraHtml(auroraNights(state.data, state.kp, state.data.utcOffset, localHourKey(state.data.timezone)))
    : '';
}

function nightShades(isDay) {
  const out = [];
  let start = null;
  isDay.forEach((v, i) => {
    if (v === 0 && start == null) start = i;
    if (v !== 0 && start != null) { out.push({ from: start, to: i }); start = null; }
  });
  if (start != null) out.push({ from: start, to: isDay.length });
  return out;
}

function renderChart5() {
  const h = state.data.hourly, d = state.data.daily;
  const first = h.time.indexOf(`${d.time[0]}T00:00`);
  const from = first < 0 ? 0 : first;
  const ii = h.time.slice(from, from + 5 * 24).map((_, k) => from + k);
  const pick = (v) => ii.map((i) => h[v][i]);
  const nowKey = localHourKey(state.data.timezone);
  const el = $('chart5');
  const wide = el.clientWidth >= 700;

  const xLabels = [];
  ii.forEach((i, k) => {
    const hr = Number(h.time[i].slice(11, 13));
    if (hr === 12) xLabels.push({ i: k, text: `${dates.weekdayShort(h.time[i])} ${Number(h.time[i].slice(8, 10))}` });
    else if (wide && (hr === 6 || hr === 18)) xLabels.push({ i: k, text: `${hr}h` });
  });

  renderChart(el, {
    n: ii.length,
    xLabels,
    separators: [1, 2, 3, 4].map((k) => k * 24),
    shades: nightShades(pick('is_day')),
    lines: [
      { values: pick('apparent_temperature'), cls: 'c-feel' },
      { values: pick('temperature_2m'), cls: 'c-temp' },
    ],
    bars: { values: pick('precipitation'), cls: 'c-bar', floor: 2 },
    probs: pick('precipitation_probability'),
    nowIndex: ii.findIndex((i) => h.time[i] === nowKey),
    tooltip: (k) => {
      const i = ii[k];
      return `<b>${dates.weekday(h.time[i])} ${dates.hour(h.time[i])}</b><br>
        ${codeLabel(h.weather_code[i])}<br>
        ${fmt.temp1(h.temperature_2m[i])} (ress. ${fmt.temp(h.apparent_temperature[i])})<br>
        Pluie ${fmt.mm(h.precipitation[i])} · ${fmt.pct(h.precipitation_probability[i])}<br>
        Vent ${cardinal(h.wind_direction_10m[i])} ${fmt.kmh(h.wind_speed_10m[i])}, raf. ${fmt.kmh(h.wind_gusts_10m[i])}`;
    },
  });
}

// ---------- 15 days ----------
function reliability(e) {
  if (!e) return null;
  const spread = e.tmax.p90 - e.tmax.p10;
  if (spread < 3) return ['Bonne', 'good'];
  if (spread < 6) return ['Moyenne', 'mid'];
  return ['Faible', 'low'];
}

function renderChart15() {
  const d = state.data.daily;
  const ensByDate = new Map((state.ens || []).map((e) => [e.date, e]));
  const ens = d.time.map((t) => ensByDate.get(t));
  const el = $('chart15');
  const n = d.time.length;
  const slot = (el.clientWidth - 38) / n;
  const every = slot >= 34 ? 1 : 2;

  renderChart(el, {
    n,
    xLabels: d.time.map((t, i) => ({ i, text: slot >= 44 ? `${dates.weekdayShort(t)} ${Number(t.slice(8, 10))}` : `${Number(t.slice(8, 10))}` }))
      .filter((_, i) => i % every === 0),
    separators: d.time.map((t, i) => (i > 0 && dates.weekdayShort(t).startsWith('Lun') ? i : null)).filter((v) => v != null),
    bands: [
      { lo: ens.map((e) => e?.tmax.p10 ?? null), hi: ens.map((e) => e?.tmax.p90 ?? null), cls: 'c-band-max' },
      { lo: ens.map((e) => e?.tmin.p10 ?? null), hi: ens.map((e) => e?.tmin.p90 ?? null), cls: 'c-band-min' },
    ],
    lines: [
      { values: d.temperature_2m_max, cls: 'c-max', labels: 'above' },
      { values: d.temperature_2m_min, cls: 'c-min', labels: 'below' },
    ],
    bars: { values: d.precipitation_sum, cls: 'c-bar', floor: 8, labels: true },
    probs: d.precipitation_probability_max.map((p, i) => p ?? ens[i]?.rainProb ?? null),
    nowIndex: null,
    height: el.clientWidth < 560 ? 260 : 300,
    tooltip: (i) => {
      const e = ens[i];
      return `<b>${dates.weekday(d.time[i])} ${dates.dayMonth(d.time[i])}</b><br>
        ${codeLabel(d.weather_code[i])}<br>
        Max ${fmt.temp(d.temperature_2m_max[i])} · min ${fmt.temp(d.temperature_2m_min[i])}<br>
        ${e ? `Ensemble : max ${fmt.temp(e.tmax.p10)} à ${fmt.temp(e.tmax.p90)}<br>` : ''}
        Pluie ${fmt.mm(d.precipitation_sum[i])} · ${fmt.pct(d.precipitation_probability_max[i] ?? e?.rainProb)}<br>
        <span class="muted">${modelName(d.source[i])}</span>`;
    },
  });
}

function renderTable15() {
  const d = state.data.daily;
  const ensByDate = new Map((state.ens || []).map((e) => [e.date, e]));
  const head = `<thead><tr><th>Jour</th><th>Ciel</th><th>Min</th><th>Max</th><th>Pluie</th><th>Prob.</th><th>Rafales</th><th>Fiabilité</th></tr></thead>`;
  const rows = d.time.map((t, i) => {
    const e = ensByDate.get(t);
    const rel = reliability(e);
    const prob = d.precipitation_probability_max[i] ?? e?.rainProb ?? null;
    return `<tr>
      <th scope="row">${dates.weekdayShort(t)} <span class="muted">${dates.dayMonth(t)}</span></th>
      <td class="sky">${weatherIcon(d.weather_code[i], true, 28)}<span class="sky-label">${codeLabel(d.weather_code[i])}</span></td>
      <td class="num t-min">${fmt.temp(d.temperature_2m_min[i])}</td>
      <td class="num t-max">${fmt.temp(d.temperature_2m_max[i])}</td>
      <td class="num${d.precipitation_sum[i] >= 0.1 ? ' wet' : ' muted'}">${fmt.mm(d.precipitation_sum[i])}</td>
      <td class="num">${fmt.pct(prob)}</td>
      <td class="num">${fmt.kmh(d.wind_gusts_10m_max[i])}</td>
      <td>${rel ? `<span class="rel rel-${rel[1]}">${rel[0]}</span>` : '<span class="muted">–</span>'}</td>
    </tr>`;
  }).join('');
  $('table15').innerHTML = head + `<tbody>${rows}</tbody>`;
}

// ---------- model comparison ----------
function renderLegend() {
  const cmp = state.cmp;
  const el = $('model-legend');
  if (!cmp) { el.innerHTML = ''; return; }
  const main = state.model === AUTO ? state.city.models.shortRange : state.model;
  el.innerHTML = MODELS.filter((m) => cmp.series[m.id]).map((m) =>
    `<button type="button" data-model="${m.id}" aria-pressed="${!state.hidden.has(m.id)}" class="${m.id === main ? 'is-main' : ''}" style="--c:${m.color}" title="${m.name}"><i></i>${m.short}</button>`).join('');
}

function renderModelChart() {
  const cmp = state.cmp;
  const el = $('chart-models');
  if (!cmp) {
    el.innerHTML = '<p class="muted small">Comparaison indisponible pour le moment.</p>';
    $('model-spread').textContent = '';
    return;
  }
  const from = Math.max(0, cmp.time.indexOf(`${state.data.daily.time[0]}T00:00`));
  const ii = cmp.time.slice(from, from + 48).map((_, k) => from + k);
  const main = state.model === AUTO ? state.city.models.shortRange : state.model;
  const shown = MODELS.filter((m) => cmp.series[m.id] && !state.hidden.has(m.id));
  // the highlighted model is drawn last, on top
  shown.sort((a, b) => (a.id === main) - (b.id === main));
  const nowKey = localHourKey(state.data.timezone);
  const h = state.data.hourly;
  const isDay = ii.map((i) => h.is_day[h.time.indexOf(cmp.time[i])] ?? 1);
  const obsLocal = state.station?.obs
    ? new Map(state.station.obs.filter((o) => o.t != null).map((o) => [utcToLocal(o.time, state.raw.utcOffset), o.t]))
    : null;

  const xLabels = [];
  ii.forEach((i, k) => {
    const hr = Number(cmp.time[i].slice(11, 13));
    if (hr === 12) xLabels.push({ i: k, text: `${dates.weekdayShort(cmp.time[i])} ${Number(cmp.time[i].slice(8, 10))}` });
    else if (hr % 6 === 0 && el.clientWidth >= 600) xLabels.push({ i: k, text: `${hr}h` });
  });

  renderChart(el, {
    n: ii.length,
    xLabels,
    separators: [24],
    shades: nightShades(isDay),
    lines: shown.map((m) => ({
      values: ii.map((i) => cmp.series[m.id].temp[i]),
      cls: m.id === main ? 'c-model-main' : 'c-model',
      color: m.color,
    })),
    bars: state.cmp.series[main]
      ? { values: ii.map((i) => cmp.series[main].precip[i]), cls: 'c-bar', floor: 2 }
      : null,
    points: obsLocal ? [{ values: ii.map((i) => obsLocal.get(cmp.time[i]) ?? null), cls: 'c-obs', r: 3.2 }] : [],
    nowIndex: ii.findIndex((i) => cmp.time[i] === nowKey),
    tooltip: (k) => {
      const i = ii[k];
      const measured = obsLocal?.get(cmp.time[i]);
      const rows = shown
        .map((m) => [m, cmp.series[m.id].temp[i], cmp.series[m.id].precip[i]])
        .filter(([, t]) => t != null)
        .sort((a, b) => b[1] - a[1])
        .map(([m, t, p]) => `<span class="sw" style="background:${m.color}"></span>${m.short} ${fmt.temp1(t)}${p >= 0.1 ? ` · ${fmt.mm(p)}` : ''}`);
      if (measured != null) rows.unshift(`<span class="sw sw-obs"></span><b>Mesuré ${fmt.temp1(measured)}</b>`);
      return rows.length ? `<b>${dates.weekday(cmp.time[i])} ${dates.hour(cmp.time[i])}</b><br>${rows.join('<br>')}` : '';
    },
  });

  // spread between models over the next 24 hours: a quick read of the uncertainty
  const start = Math.max(0, ii.findIndex((i) => cmp.time[i] >= nowKey));
  let maxSpread = 0;
  ii.slice(start, start + 24).forEach((i) => {
    const t = shown.map((m) => cmp.series[m.id].temp[i]).filter((v) => v != null);
    if (t.length > 1) maxSpread = Math.max(maxSpread, Math.max(...t) - Math.min(...t));
  });
  $('model-spread').textContent = shown.length > 1
    ? `Écart maximal entre les modèles affichés sur les 24 prochaines heures : ${fmt.num(maxSpread)} °C. Les modèles régionaux (AROME, ICON-D2, ICON-CH1) ne couvrent qu'une partie de l'Europe et environ 2 jours.`
    : '';
}

// ---------- orchestration ----------
function renderAll() {
  if (!state.data) return;
  renderNow();
  renderPeriods();
  renderDays5();
  renderExtras();
  renderCharts();
  renderTable15();
  renderLegend();
  renderStation();
  renderScores();
  const at = state.loadedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('updated').textContent = `Mis à jour à ${at} · actualisation automatique toutes les 30 min.`;
}

function renderCharts() {
  if (!state.data) return;
  renderChart5();
  renderChart15();
  renderModelChart();
}

async function load(city, { quiet = false } = {}) {
  const token = ++state.token;
  if (!quiet) setStatus(`Chargement de la météo de ${city.name}…`);
  try {
    const req = requestedCity(city);
    const [data, ens, cmp, station, kp] = await Promise.all([
      fetchForecast(req),
      fetchEnsemble(req).catch((err) => { console.warn('Ensemble unavailable', err); return null; }),
      fetchComparison(req, MODELS.map((m) => m.id)).catch((err) => { console.warn('Comparison unavailable', err); return null; }),
      loadStation(req).catch((err) => { console.warn('Station unavailable', err); return null; }),
      city.lat >= AURORA_MIN_LAT ? fetchKp().catch((err) => { console.warn('Kp unavailable', err); return []; }) : null,
    ]);
    if (token !== state.token) return; // a newer request won
    // long-term scores need the city's UTC offset for the time-of-day bands
    if (station?.merged?.days >= LONG_MIN_DAYS) {
      station.long = scoreModels(station.merged.obs, station.merged.atStation, nowUtcKey(), { offsetSec: data.utcOffset });
      station.longDays = station.merged.days;
    }
    Object.assign(state, { city, raw: data, rawEns: ens, cmp, station, kp, loadedAt: new Date() });
    applyCorrection();
    setStatus(ens ? '' : 'Tendance d\'ensemble indisponible pour le moment : la zone d\'incertitude à 15 jours est masquée.', ens ? 'info' : 'warn');
    renderAll();
  } catch (err) {
    if (token !== state.token) return;
    console.error(err);
    setStatus(`Impossible de charger la météo (${err.message}). Nouvel essai dans quelques minutes.`, 'error');
    setTimeout(() => { if (state.city?.id === city.id) load(city, { quiet: true }); }, 3 * 60 * 1000);
  }
}

function selectCity(id) {
  const city = state.config.cities.find((c) => c.id === id) || state.config.cities[0];
  state.city = city;
  state.day = 0;
  fillCitySelect(city.country);
  $('country-select').value = city.country;
  $('city-select').value = city.id;
  document.title = `Météo · ${city.name}`;
  store.set(city.id);
  setUrlParam('ville', city.id);
  fillModelSelect();
  load(city);
}

function fillCitySelect(countryId) {
  const country = state.config.countries.find((c) => c.id === countryId) || state.config.countries[0];
  const select = $('city-select');
  select.replaceChildren(...country.cities.map((c) => new Option(c.name, c.id)));
}

function fillModelSelect() {
  const select = $('model-select');
  const auto = modelName(state.city.models.shortRange);
  select.replaceChildren(new Option(`Modèle auto (${modelInfo(state.city.models.shortRange)?.short || auto})`, AUTO));
  for (const m of MODELS) select.append(new Option(m.name, m.id));
  select.value = state.model;
}

function selectModel(id) {
  state.model = id === AUTO || modelInfo(id) ? id : AUTO;
  store.set(state.model, MODEL_KEY);
  setUrlParam('modele', state.model === AUTO ? null : state.model);
  $('model-select').value = state.model;
  if (state.city) load(state.city);
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

async function init() {
  try {
    state.config = await loadConfig();
  } catch (err) {
    console.error(err);
    setStatus(`Configuration illisible : ${err.message}`, 'error');
    return;
  }
  const countrySelect = $('country-select');
  for (const c of state.config.countries) countrySelect.append(new Option(c.name, c.id));
  // one country only: the second level is enough
  countrySelect.closest('label').hidden = state.config.countries.length < 2;
  countrySelect.addEventListener('change', () => {
    const country = state.config.countries.find((c) => c.id === countrySelect.value);
    if (country) selectCity(country.cities[0].id);
  });
  const select = $('city-select');
  select.addEventListener('change', () => selectCity(select.value));
  $('model-select').addEventListener('change', (e) => selectModel(e.target.value));
  $('model-legend').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-model]');
    if (!b) return;
    const id = b.dataset.model;
    if (state.hidden.has(id)) state.hidden.delete(id); else state.hidden.add(id);
    renderLegend();
    renderModelChart();
  });

  const params = new URLSearchParams(location.search);
  state.correct = store.get(CORRECT_KEY) !== '0';
  const wantedModel = params.get('modele') || store.get(MODEL_KEY) || AUTO;
  state.model = wantedModel === AUTO || modelInfo(wantedModel) ? wantedModel : AUTO;

  document.querySelectorAll('#day-tabs button').forEach((b) => b.addEventListener('click', () => {
    state.day = Number(b.dataset.day);
    if (state.data) renderPeriods();
  }));

  let lastWidth = window.innerWidth;
  window.addEventListener('resize', debounce(() => {
    if (window.innerWidth === lastWidth) return; // mobile URL bar show/hide
    lastWidth = window.innerWidth;
    renderCharts();
  }, 150));

  const refreshIfStale = () => {
    if (state.city && state.loadedAt && Date.now() - state.loadedAt > REFRESH_MS) load(state.city, { quiet: true });
  };
  setInterval(refreshIfStale, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshIfStale(); });

  const wanted = params.get('ville') || store.get() || state.config.defaultCity;
  selectCity(state.config.cities.some((c) => c.id === wanted) ? wanted : state.config.defaultCity);
}

init();
