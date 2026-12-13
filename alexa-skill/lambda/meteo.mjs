// Loads the weather of the city exactly like the site: same modules (copied in ./site), same
// station correction, and the 30-day history published with the site (data/history/<city>.json).
// Alexa waits 8 s at most: the station part gets a deadline and the forecast is then read raw.

import { parseConfig } from './site/config.js';
import { fetchForecast, fetchEnsemble } from './site/api.js';
import { loadStation, addLongScores, correctForecast } from './site/forecast.js';
import { skillData, localNowKey } from './card.mjs';

const CONFIG_TTL = 3600e3, STATION_TTL = 3600e3, RESULT_TTL = 10 * 60e3;
const memo = new Map(); // kept while the Lambda container stays warm

async function cached(key, ttl, load) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await load();
  if (value != null) memo.set(key, { at: Date.now(), value });
  return value;
}

export const clearCache = () => memo.clear();

export function withDeadline(promise, ms, fallback = null) {
  let timer;
  return Promise.race([
    promise.catch((err) => { console.log(`Ignored: ${err.message}`); return fallback; }),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}

async function loadCity(siteUrl, cityId) {
  const config = await cached(`config:${siteUrl}`, CONFIG_TTL, async () => {
    const res = await fetch(`${siteUrl}cities.json`);
    if (!res.ok) throw new Error(`cities.json : HTTP ${res.status}`);
    return parseConfig(await res.json());
  });
  const city = config.cities.find((c) => c.id === cityId);
  if (!city) throw new Error(`ville inconnue : ${cityId}`);
  return city;
}

/**
 * Card data and spoken texts for the city.
 * opts: { siteUrl: 'https://…/meteo/', city: 'saint-maur-des-fosses', stationMs: 4500 }
 */
export async function weatherFor({ siteUrl, city: cityId, stationMs = 4500 }) {
  const base = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  return cached(`result:${base}${cityId}`, RESULT_TTL, async () => {
    const city = await loadCity(base, cityId);
    // the station part is the slowest (data.gouv.fr): started first, cached longer, with a deadline
    const stationP = cached(`station:${city.id}`, STATION_TTL, () => loadStation(city, { historyBase: base })
      .then((s) => (s?.station ? s : null)));
    const [raw, rawEns, station] = await Promise.all([
      fetchForecast(city),
      withDeadline(fetchEnsemble(city), stationMs),
      withDeadline(stationP, stationMs),
    ]);
    if (station) addLongScores(station, raw.utcOffset);
    const { data, ens } = correctForecast(raw, rawEns, city, station);
    const ctx = { city, data, ens, station };
    return skillData(ctx, localNowKey(data));
  });
}
