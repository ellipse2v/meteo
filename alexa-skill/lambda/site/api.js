// Open-Meteo access. Free, no key, CORS enabled: everything runs in the visitor's browser.
//
// The forecast request asks for two models at once (short-range + fallback). Open-Meteo then
// suffixes every variable with the model name; we merge them value by value, preferring the
// short-range model (Météo-France AROME/ARPEGE) and filling its gaps (later days, variables it
// does not provide such as precipitation probability) from the fallback.

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';

const HOURLY = [
  'temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'precipitation',
  'precipitation_probability', 'weather_code', 'cloud_cover', 'wind_speed_10m',
  'wind_direction_10m', 'wind_gusts_10m', 'is_day', 'snowfall', 'freezing_level_height',
];

const DAILY = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'apparent_temperature_max',
  'apparent_temperature_min', 'precipitation_sum', 'precipitation_probability_max',
  'precipitation_hours', 'wind_speed_10m_max', 'wind_gusts_10m_max',
  'wind_direction_10m_dominant', 'sunrise', 'sunset', 'uv_index_max', 'snowfall_sum',
];

function query(params) {
  return Object.entries(params)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`)
    .join('&');
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    let reason = '';
    try { reason = (await res.json()).reason || ''; } catch { /* not JSON */ }
    throw new Error(`Open-Meteo HTTP ${res.status} ${reason}`.trim());
  }
  return res.json();
}

// Merge `${variable}_${model}` series into one series per variable.
// `source[i]` records which model gave the value of `sourceVar` at index i.
function mergeModels(block, vars, models, sourceVar) {
  const out = { time: block.time };
  const source = [];
  for (const v of vars) {
    const series = models.map((m) => (models.length > 1 ? block[`${v}_${m}`] : block[v]) || []);
    out[v] = block.time.map((_, i) => {
      for (let k = 0; k < series.length; k++) {
        const val = series[k][i];
        if (val != null) {
          if (v === sourceVar) source[i] = models[k];
          return val;
        }
      }
      return null;
    });
  }
  out.source = source;
  return out;
}

export async function fetchForecast(city) {
  const models = [...new Set([city.models.shortRange, city.models.fallback])];
  const url = `${FORECAST_URL}?` + query({
    latitude: city.lat, longitude: city.lon, elevation: city.elevation,
    hourly: HOURLY, daily: DAILY, models,
    timezone: 'auto', forecast_days: 15, wind_speed_unit: 'kmh',
  });
  const raw = await getJson(url);
  return {
    timezone: raw.timezone,
    utcOffset: raw.utc_offset_seconds,
    elevation: raw.elevation,
    hourly: mergeModels(raw.hourly, HOURLY, models, 'temperature_2m'),
    daily: mergeModels(raw.daily, DAILY, models, 'temperature_2m_max'),
  };
}

// Hourly temperature and precipitation of several models side by side, for the comparison chart.
// Models with no data at this location (outside their domain) are dropped.
export async function fetchComparison(city, modelIds, days = 3) {
  const url = `${FORECAST_URL}?` + query({
    latitude: city.lat, longitude: city.lon, elevation: city.elevation,
    hourly: ['temperature_2m', 'precipitation'], models: modelIds,
    timezone: 'auto', forecast_days: days,
  });
  const raw = await getJson(url);
  const h = raw.hourly;
  const series = {};
  for (const m of modelIds) {
    const temp = h[`temperature_2m_${m}`] || [];
    if (temp.some((v) => v != null)) series[m] = { temp, precip: h[`precipitation_${m}`] || [] };
  }
  return { time: h.time, series };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Daily statistics over the ensemble members: percentiles of Tmin / Tmax / rain and the
// share of members with at least 1 mm of rain.
export async function fetchEnsemble(city) {
  const url = `${ENSEMBLE_URL}?` + query({
    latitude: city.lat, longitude: city.lon, elevation: city.elevation,
    hourly: ['temperature_2m', 'precipitation'], models: city.models.ensemble,
    timezone: 'auto', forecast_days: 15,
  });
  const raw = await getJson(url);
  const h = raw.hourly;
  const tempKeys = Object.keys(h).filter((k) => k.startsWith('temperature_2m'));
  const precipKeys = tempKeys.map((k) => k.replace('temperature_2m', 'precipitation'));

  const days = [];
  const index = new Map();
  h.time.forEach((t, i) => {
    const d = t.slice(0, 10);
    if (!index.has(d)) { index.set(d, days.length); days.push({ date: d, hours: [] }); }
    days[index.get(d)].hours.push(i);
  });

  return days
    .filter((d) => d.hours.length === 24)
    .map((d) => {
      const tmax = [], tmin = [], rain = [];
      tempKeys.forEach((tk, m) => {
        const temps = d.hours.map((i) => h[tk][i]).filter((v) => v != null);
        if (temps.length < 20) return;
        tmax.push(Math.max(...temps));
        tmin.push(Math.min(...temps));
        const pk = precipKeys[m];
        if (h[pk]) rain.push(d.hours.reduce((s, i) => s + (h[pk][i] || 0), 0));
      });
      const num = (a, b) => a - b;
      tmax.sort(num); tmin.sort(num); rain.sort(num);
      return {
        date: d.date,
        members: tmax.length,
        tmax: { p10: quantile(tmax, 0.1), p50: quantile(tmax, 0.5), p90: quantile(tmax, 0.9) },
        tmin: { p10: quantile(tmin, 0.1), p50: quantile(tmin, 0.5), p90: quantile(tmin, 0.9) },
        rain: { p50: quantile(rain, 0.5), p90: quantile(rain, 0.9) },
        rainProb: rain.length ? Math.round((100 * rain.filter((r) => r >= 1).length) / rain.length) : null,
      };
    });
}
