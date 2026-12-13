// Station correction of the forecast, without DOM access: used by the page (app.js) and by the
// Alexa skill « Ma météo » (alexa-skill/), so both compute exactly the same temperatures.

import { MODELS } from './models.js';
import { cityStations, fetchObservations, fetchModelsAtStation, scoreModels, correctionAt } from './stations.js';
import { fetchHistory, mergeHistory } from './history.js';

export const LONG_MIN_DAYS = 7; // history needed before ranking the models over the long run
// Daily maxima take the afternoon correction, minima the night one.
export const MAX_HOUR = 15, MIN_HOUR = 5;

export const nowUtcKey = () => new Date().toISOString().slice(0, 13) + ':00';

// Stations of the city, measurements and model scores; the first station with enough data wins.
// `historyBase` is where data/history/ lives ('' on the page, the site URL elsewhere).
export async function loadStation(city, { historyBase = '' } = {}) {
  const stations = await cityStations(city);
  const ids = [...new Set([...MODELS.map((m) => m.id), 'best_match', city.models.shortRange, city.models.fallback, city.models.ensemble])];
  for (const station of stations) {
    try {
      const obs = await fetchObservations(station, 96);
      if (obs.filter((o) => o.t != null).length < 12) continue;
      const atStation = await fetchModelsAtStation(station, ids, 3);
      const scores = scoreModels(obs, atStation, nowUtcKey());
      // 30 days kept by the daily GitHub Action, completed with the live data
      const history = await fetchHistory(city.id, historyBase); // ignored if it is about another station
      const merged = history ? mergeHistory(history, obs, atStation, station) : null;
      return { station, obs, scores, merged, others: stations.filter((s) => s !== station) };
    } catch (err) {
      console.warn('Station unavailable', station, err);
    }
  }
  return { station: null, stations };
}

// Long-term scores (30 days, per band of local hours) once the forecast gives the city's UTC offset.
export function addLongScores(station, utcOffset) {
  if (station?.merged?.days >= LONG_MIN_DAYS) {
    station.long = scoreModels(station.merged.obs, station.merged.atStation, nowUtcKey(), { offsetSec: utcOffset });
    station.longDays = station.merged.days;
  }
  return station;
}

// Subtract each model's mean temperature error at the station from the forecast. The model of each
// value is known (`source`), so a day from AROME gets AROME's correction and a later day from the
// fallback gets the fallback's.
// With a 30-day history the correction also depends on the time of day (see correctionAt).
// Returns { data, ens }: the inputs unchanged when there is nothing to correct with.
export function correctForecast(raw, rawEns, city, station) {
  const scores = station?.scores;
  const long = station?.long;
  if (!raw || !scores) return { data: raw, ens: rawEns };
  const fb = city.models.fallback;
  const fix = (values, source, hourOf) => values.map((v, i) => (v == null ? v : v - correctionAt(scores, long, source[i] ?? fb, hourOf(i))));
  const h = { ...raw.hourly }, d = { ...raw.daily };
  const hourOf = (i) => +raw.hourly.time[i].slice(11, 13);
  for (const v of ['temperature_2m', 'apparent_temperature']) h[v] = fix(raw.hourly[v], raw.hourly.source, hourOf);
  for (const v of ['temperature_2m_max', 'apparent_temperature_max']) d[v] = fix(raw.daily[v], raw.daily.source, () => MAX_HOUR);
  for (const v of ['temperature_2m_min', 'apparent_temperature_min']) d[v] = fix(raw.daily[v], raw.daily.source, () => MIN_HOUR);
  const em = city.models.ensemble;
  const cMax = correctionAt(scores, long, em, MAX_HOUR), cMin = correctionAt(scores, long, em, MIN_HOUR);
  const shift = (q, c) => ({ p10: q.p10 - c, p50: q.p50 - c, p90: q.p90 - c });
  return {
    data: { ...raw, hourly: h, daily: d, corrected: true },
    ens: rawEns?.map((e) => ({ ...e, tmax: shift(e.tmax, cMax), tmin: shift(e.tmin, cMin) })) ?? null,
  };
}

// Reliability of a day from the spread of the ensemble maxima.
export function reliability(e) {
  if (!e) return null;
  const spread = e.tmax.p90 - e.tmax.p10;
  if (spread < 3) return ['Bonne', 'good'];
  if (spread < 6) return ['Moyenne', 'mid'];
  return ['Faible', 'low'];
}
