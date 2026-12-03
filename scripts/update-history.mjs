// Daily job (GitHub Action "history"): keeps 35 days of hourly temperatures at the reference
// station of every city, measured and as forecast by each model, in data/history/<city>.json.
// The site uses them to rank the models over 30 days and to refine the station correction.
// Run: node scripts/update-history.mjs [days]   (Node 20+, no dependency)
// `days` (default 4) is how far back to fetch; 31 fills a new history at once.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseConfig } from '../assets/js/config.js';
import { MODELS } from '../assets/js/models.js';
import { fetchObservations, fetchModelsAtStation } from '../assets/js/stations.js';
import { HISTORY_DAYS, toHistoryMaps, fromHistoryMaps } from '../assets/js/history.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'data', 'history');
const days = Math.max(1, Math.min(HISTORY_DAYS, Number(process.argv[2]) || 4));

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

async function updateCity(city) {
  const station = city.stations?.[0];
  if (!station || station.lat == null) return `${city.id}: pas de station fixée dans cities.json, ignorée`;
  const ids = [...new Set([...MODELS.map((m) => m.id), 'best_match', city.models.shortRange, city.models.fallback, city.models.ensemble])];
  const [obs, atStation] = await Promise.all([
    fetchObservations({ ...station }, days * 24),
    fetchModelsAtStation(station, ids, days),
  ]);
  const path = join(outDir, `${city.id}.json`);
  const old = await readJson(path);
  // a new reference station starts a new history
  const same = old?.station?.provider === station.provider && old?.station?.id === station.id;
  const maps = toHistoryMaps(same ? old : null);
  for (const o of obs) if (o.t != null) maps.obs.set(o.time, o.t);
  for (const [m, values] of Object.entries(atStation.series)) {
    const mm = maps.models.get(m) || new Map();
    atStation.time.forEach((t, i) => { if (values[i] != null) mm.set(t, values[i]); });
    maps.models.set(m, mm);
  }
  // keep whole days up to the current hour
  const now = new Date().toISOString().slice(0, 13) + ':00';
  const from = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10) + 'T00:00';
  const file = fromHistoryMaps(maps, from, now);
  file.station = { provider: station.provider, id: station.id, name: station.name };
  file.updated = new Date().toISOString().slice(0, 16) + 'Z';
  await writeFile(path, JSON.stringify(file) + '\n');
  return `${city.id}: ${file.obs.filter((v) => v != null).length} h mesurées, ${Object.keys(file.models).length} modèles`;
}

const config = parseConfig(JSON.parse(await readFile(join(root, 'cities.json'), 'utf8')));
await mkdir(outDir, { recursive: true });
let failed = 0;
for (const city of config.cities) {
  try {
    console.log(await updateCity(city));
  } catch (err) {
    failed++;
    console.error(`${city.id}: ${err.message}`);
  }
}
// one city failing (a source down for a day) must not lose the others
if (failed === config.cities.length) process.exit(1);
