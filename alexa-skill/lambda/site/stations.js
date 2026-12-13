// Weather stations near each city: hourly observations, and the bias of each model at the station.
//
// Two open sources, both readable from the browser without a key:
//  - France: Météo-France hourly climatological data on data.gouv.fr (tabular API). The file is
//    refreshed once a day, so the latest measurement is usually 6 to 30 hours old.
//  - Iceland: Veðurstofa Íslands (IMO) weather API, updated every hour.
//
// A city may pin its stations in cities.json ("stations": [{ "provider": "meteofrance", "id": "94068001" }]);
// otherwise the nearest station is looked up here and cached in the browser for a week.

const MF_DATASET = '6569b4473bedf2e7abad3b72'; // "Données climatologiques de base - horaires"
const DATAGOUV_RESOURCES = `https://www.data.gouv.fr/api/2/datasets/${MF_DATASET}/resources/`;
const TABULAR = 'https://tabular-api.data.gouv.fr/api/resources';
const GEO_API = 'https://geo.api.gouv.fr/communes';
const IMO_API = 'https://api.vedur.is/weather';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const CACHE_PREFIX = 'meteo.station.';
const CACHE_MS = 7 * 24 * 3600 * 1000;
const MAX_DISTANCE_KM = 25;

export const PROVIDERS = {
  meteofrance: { name: 'Météo-France', url: 'https://meteo.data.gouv.fr/' },
  imo: { name: 'Veðurstofa Íslands', url: 'https://www.vedur.is/' },
};

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${new URL(url).host}: HTTP ${res.status}`);
  return res.json();
}

export function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2
    + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

const cache = {
  get(key) {
    try {
      const v = JSON.parse(localStorage.getItem(CACHE_PREFIX + key));
      return v && Date.now() - v.at < CACHE_MS ? v.value : null;
    } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), value })); } catch { /* ignore */ }
  },
};

// ---------- Météo-France ----------

// Station numbers start with the département (2A/2B are numbered 20).
const mfDepartement = (id) => String(id).padStart(8, '0').slice(0, 2);

const resourceMemo = new Map();
async function mfResource(dep) {
  if (resourceMemo.has(dep)) return resourceMemo.get(dep);
  const cached = cache.get(`res-${dep}`);
  if (cached) { resourceMemo.set(dep, cached); return cached; }
  const prefix = `HOR_departement_${dep}_periode_`;
  const j = await getJson(`${DATAGOUV_RESOURCES}?q=${encodeURIComponent(prefix)}&page_size=50`);
  // the most recent period ("2025-2026") is the file refreshed every day
  const latest = (j.data || [])
    .filter((r) => r.title?.startsWith(prefix))
    .sort((a, b) => b.title.localeCompare(a.title))[0];
  if (!latest) throw new Error(`Météo-France : pas de fichier horaire pour le département ${dep}`);
  resourceMemo.set(dep, latest.id);
  cache.set(`res-${dep}`, latest.id);
  return latest.id;
}

async function mfRows(dep, params) {
  const rid = await mfResource(dep);
  const u = new URL(`${TABULAR}/${rid}/data/`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return (await getJson(u.toString())).data || [];
}

async function mfNearest(city) {
  const communes = await getJson(`${GEO_API}?lat=${city.lat}&lon=${city.lon}&fields=codeDepartement&format=json`);
  const dep = communes[0]?.codeDepartement;
  if (!dep) return [];
  // the latest rows hold one line per active station of the département
  const rows = await mfRows(/^2[AB]$/.test(dep) ? '20' : dep, { AAAAMMJJHH__sort: 'desc', page_size: 200 });
  const seen = new Map();
  for (const r of rows) {
    if (seen.has(r.NUM_POSTE) || r.T == null) continue;
    seen.set(r.NUM_POSTE, {
      provider: 'meteofrance', id: String(r.NUM_POSTE), name: r.NOM_USUEL,
      lat: r.LAT, lon: r.LON, elevation: r.ALTI,
    });
  }
  return [...seen.values()];
}

async function mfObservations(station, hours) {
  // the API returns at most 200 rows per page
  const rows = [];
  for (let page = 1; rows.length < hours; page++) {
    const part = await mfRows(mfDepartement(station.id), {
      NUM_POSTE__exact: station.id, AAAAMMJJHH__sort: 'desc', page_size: Math.min(200, hours), page,
    });
    rows.push(...part);
    if (part.length < Math.min(200, hours)) break;
  }
  const first = rows[0];
  if (first && station.lat == null) Object.assign(station, { name: first.NOM_USUEL, lat: first.LAT, lon: first.LON, elevation: first.ALTI });
  return rows.map((r) => {
    const k = String(r.AAAAMMJJHH);
    return {
      time: `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T${k.slice(8, 10)}:00`, // UTC
      t: r.T, rain: r.RR1, wind: r.FF != null ? r.FF * 3.6 : null, gust: r.FXI != null ? r.FXI * 3.6 : null,
      dir: r.DD, rh: r.U,
    };
  }).reverse();
}

// ---------- Veðurstofa Íslands ----------

let imoStations = null;
async function imoStationList() {
  if (imoStations) return imoStations;
  imoStations = cache.get('imo-list') || await getJson(`${IMO_API}/stations?active=true`);
  cache.set('imo-list', imoStations);
  return imoStations;
}

async function imoNearest() {
  return (await imoStationList())
    .filter((s) => s.type === 'sj') // automatic stations report every hour
    .map((s) => ({ provider: 'imo', id: String(s.station), name: s.name, lat: s.lat, lon: s.lon, elevation: s.ele, owner: s.owner }));
}

async function imoObservations(station, hours) {
  if (station.lat == null) {
    const s = (await imoStationList()).find((x) => String(x.station) === station.id);
    if (s) Object.assign(station, { name: s.name, lat: s.lat, lon: s.lon, elevation: s.ele, owner: s.owner });
  }
  const from = new Date(Date.now() - hours * 3600 * 1000).toISOString().slice(0, 13) + ':00:00';
  const rows = await getJson(`${IMO_API}/observations/aws/hour?station_id=${station.id}&parameters=basic&format=json&day_from=${from}`);
  return rows.map((r) => ({
    time: r.time.slice(0, 16), // UTC
    t: r.t, rain: r.r, wind: r.f != null ? r.f * 3.6 : null, gust: r.fg != null ? r.fg * 3.6 : null,
    dir: r.d, rh: r.rh,
  }));
}

// ---------- public API ----------

function providerFor(city) {
  if (city.lat > 41 && city.lat < 51.2 && city.lon > -5.3 && city.lon < 9.7) return 'meteofrance';
  if (city.lat > 63 && city.lat < 67 && city.lon > -25 && city.lon < -13) return 'imo';
  return null;
}

// Stations of a city, nearest first, each with its distance in km.
export async function cityStations(city) {
  let list = city.stations;
  if (!list?.length) {
    list = cache.get(`city-${city.id}-${city.lat}-${city.lon}`);
    if (!list) {
      const provider = providerFor(city);
      const all = provider === 'meteofrance' ? await mfNearest(city) : provider === 'imo' ? await imoNearest() : [];
      list = all
        .map((s) => ({ ...s, distance: distanceKm(city.lat, city.lon, s.lat, s.lon) }))
        .filter((s) => s.distance <= MAX_DISTANCE_KM)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 3);
      cache.set(`city-${city.id}-${city.lat}-${city.lon}`, list);
    }
  }
  return list.map((s) => ({
    ...s,
    distance: s.distance ?? (s.lat != null ? distanceKm(city.lat, city.lon, s.lat, s.lon) : null),
  }));
}

// Hourly observations of the last `hours` hours, oldest first, times in UTC ("YYYY-MM-DDTHH:00").
export async function fetchObservations(station, hours = 96) {
  const obs = station.provider === 'imo' ? await imoObservations(station, hours) : await mfObservations(station, hours);
  return obs.filter((o) => o.t != null || o.rain != null);
}

// Temperature of every model at the station over the last days (UTC), to compare with measurements.
export async function fetchModelsAtStation(station, modelIds, pastDays = 3) {
  const q = new URLSearchParams({
    latitude: station.lat, longitude: station.lon, hourly: 'temperature_2m',
    models: modelIds.join(','), past_days: pastDays, forecast_days: 1, timezone: 'GMT',
  });
  if (station.elevation != null) q.set('elevation', station.elevation);
  const raw = await getJson(`${FORECAST_URL}?${q}`);
  const series = {};
  for (const m of modelIds) {
    const v = raw.hourly[modelIds.length > 1 ? `temperature_2m_${m}` : 'temperature_2m'];
    if (v?.some((x) => x != null)) series[m] = v;
  }
  return { time: raw.hourly.time, series };
}

// Local time of day bands used to refine the correction with a long history.
export const BANDS = [
  { name: 'nuit', from: 0, to: 5 }, { name: 'matin', from: 6, to: 11 },
  { name: 'après-midi', from: 12, to: 17 }, { name: 'soir', from: 18, to: 23 },
];
const bandOf = (hour) => Math.floor(hour / 6);

// Mean error (bias) and mean absolute error of each model against the measurements.
// Only hours with both values count; at least 12 hours are needed for a score.
// With `offsetSec` (UTC offset of the city), the bias is also given per band of local hours.
export function scoreModels(obs, atStation, nowUtc, { offsetSec = null } = {}) {
  const measured = new Map(obs.filter((o) => o.t != null && o.time <= nowUtc).map((o) => [o.time, o.t]));
  const scores = {};
  for (const [m, values] of Object.entries(atStation.series)) {
    let n = 0, sum = 0, abs = 0;
    const bands = BANDS.map(() => ({ n: 0, sum: 0 }));
    atStation.time.forEach((t, i) => {
      const o = measured.get(t);
      if (o == null || values[i] == null) return;
      const e = values[i] - o;
      n++; sum += e; abs += Math.abs(e);
      if (offsetSec != null) {
        const b = bands[bandOf(((+t.slice(11, 13) + Math.round(offsetSec / 3600)) % 24 + 24) % 24)];
        b.n++; b.sum += e;
      }
    });
    if (n >= 12) {
      const bias = sum / n;
      // MAE once the bias is removed: what the correction can achieve
      let absCorr = 0;
      atStation.time.forEach((t, i) => {
        const o = measured.get(t);
        if (o != null && values[i] != null) absCorr += Math.abs(values[i] - bias - o);
      });
      scores[m] = { n, bias, mae: abs / n, maeCorrected: absCorr / n };
      if (offsetSec != null) scores[m].bands = bands.map((b) => ({ n: b.n, bias: b.n ? b.sum / b.n : null }));
    }
  }
  return scores;
}

// Temperature correction to apply to a model forecast at the city: the model's bias at the station,
// capped at ±5 °C. The station's height difference with the city is already handled because the
// models were queried at the station's own elevation. Applied as a constant offset: over a
// few days the error of a model at one place is dominated by local effects (altitude, valley,
// sea, town) that do not change much from one day to the next.
export function correctionFor(scores, model) {
  const s = scores?.[model];
  if (!s) return 0;
  return Math.max(-5, Math.min(5, s.bias));
}

// Correction at a local hour. The recent bias (last 3 days) follows the weather of the moment;
// with a long history (`long`, scores over 30 days with bands), the model's usual error at that
// time of day compared with its daily mean is added, e.g. a model too cold at night and too warm
// in the afternoon. Capped at ±5 °C like the plain correction.
export function correctionAt(scores, long, model, hour) {
  const recent = scores?.[model];
  const l = long?.[model];
  let c = recent ? recent.bias : l ? l.bias : 0;
  const band = l?.bands?.[bandOf(hour)];
  if (l && l.n >= 168 && band?.n >= 30) c += band.bias - l.bias;
  return Math.max(-5, Math.min(5, c));
}
