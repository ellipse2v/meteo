// 30-day history of temperatures at the reference station of each city (data/history/<city>.json,
// written once a day by scripts/update-history.mjs). Times are UTC "YYYY-MM-DDTHH:00".
//
// File format, hourly arrays starting at `start`:
//   { "station": {…}, "updated": "…", "start": "2026-11-01T00:00",
//     "obs": [5.2, 5.0, null, …], "models": { "meteofrance_seamless": [5.4, …], … } }

export const HISTORY_DAYS = 35;

const keyToMs = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10), +k.slice(11, 13));
const msToKey = (ms) => new Date(ms).toISOString().slice(0, 13) + ':00';
const round1 = (v) => Math.round(v * 10) / 10;

// { obs: Map(time -> t), models: Map(model -> Map(time -> t)) }
export function toHistoryMaps(file) {
  const maps = { obs: new Map(), models: new Map() };
  if (!file?.start || !Array.isArray(file.obs)) return maps;
  const t0 = keyToMs(file.start);
  file.obs.forEach((v, i) => { if (v != null) maps.obs.set(msToKey(t0 + i * 3600000), v); });
  for (const [m, values] of Object.entries(file.models || {})) {
    const mm = new Map();
    values.forEach((v, i) => { if (v != null) mm.set(msToKey(t0 + i * 3600000), v); });
    maps.models.set(m, mm);
  }
  return maps;
}

export function fromHistoryMaps(maps, from, to) {
  const t0 = keyToMs(from), t1 = keyToMs(to);
  const n = Math.max(0, Math.round((t1 - t0) / 3600000) + 1);
  const series = (map) => Array.from({ length: n }, (_, i) => {
    const v = map.get(msToKey(t0 + i * 3600000));
    return v == null ? null : round1(v);
  });
  const models = {};
  for (const [m, map] of maps.models) {
    const s = series(map);
    if (s.some((v) => v != null)) models[m] = s;
  }
  return { start: from, obs: series(maps.obs), models };
}

// `base`: '' on the page (relative URL), the site URL elsewhere (e.g. 'https://…/meteo/').
export async function fetchHistory(cityId, base = '') {
  try {
    const res = await fetch(`${base}data/history/${encodeURIComponent(cityId)}.json`, { cache: 'no-cache' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// History merged with the live data of the last days (live values win), in the shapes used by
// scoreModels: observations [{ time, t }] and { time: [...], series: { model: [...] } }.
export function mergeHistory(file, obs, atStation, station) {
  const same = file?.station?.provider === station.provider && file?.station?.id === station.id;
  const maps = toHistoryMaps(same ? file : null);
  for (const o of obs) if (o.t != null) maps.obs.set(o.time, o.t);
  for (const [m, values] of Object.entries(atStation.series)) {
    const mm = maps.models.get(m) || new Map();
    atStation.time.forEach((t, i) => { if (values[i] != null) mm.set(t, values[i]); });
    maps.models.set(m, mm);
  }
  const times = [...new Set([...maps.obs.keys(), ...[...maps.models.values()].flatMap((m) => [...m.keys()])])].sort();
  const series = {};
  for (const [m, map] of maps.models) series[m] = times.map((t) => map.get(t) ?? null);
  const measured = times.filter((t) => maps.obs.has(t)).map((t) => ({ time: t, t: maps.obs.get(t) }));
  return {
    obs: measured,
    atStation: { time: times, series },
    days: same ? Math.round(measured.length / 24) : 0, // days of measurements, gaps excluded
  };
}
