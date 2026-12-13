import test from 'node:test';
import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SITE_MODULES, SOURCE_DIR, COPY_DIR } from '../../sync-site.mjs';
import { correctForecast, addLongScores } from '../site/forecast.js';
import { bulletin, skillData, speechText, frDate, codeEmoji, fmtNum, dominantCode } from '../card.mjs';
import { rawForecast, CITIES, reply } from './fixture.mjs';

test('the copies in lambda/site are those of the site (run node alexa-skill/sync-site.mjs)', async () => {
  for (const f of SITE_MODULES) {
    assert.strictEqual(await readFile(join(COPY_DIR, f), 'utf8'), await readFile(join(SOURCE_DIR, f), 'utf8'), f);
  }
});

const city = { id: 'saint-maur-des-fosses', name: 'Saint-Maur-des-Fossés', models: { shortRange: 'meteofrance_seamless', fallback: 'best_match', ensemble: 'ecmwf_ifs025' } };

async function forecast() {
  const { fetchForecast } = await import('../site/api.js');
  const saved = globalThis.fetch;
  globalThis.fetch = async () => reply(rawForecast());
  try { return await fetchForecast({ ...city, lat: 48.8, lon: 2.5 }); } finally { globalThis.fetch = saved; }
}

test('formatting helpers', () => {
  assert.strictEqual(frDate('2026-12-13'), 'dimanche 13 décembre');
  assert.strictEqual(frDate('2027-01-01', false), 'vendredi 1er');
  assert.strictEqual(codeEmoji(0, false), '🌙');
  assert.strictEqual(fmtNum(3.6), '3,6');
  assert.strictEqual(dominantCode([3, 3, 1, 61]), 61);
  assert.strictEqual(speechText('☀️ Météo\n\nDemain : sec.\n'), 'Météo. Demain : sec.');
});

test('station correction: same computation as the site, read in the bulletin', async () => {
  const raw = await forecast();
  const station = {
    station: { name: 'Saint-Maur', provider: 'meteofrance', id: '94068001' },
    obs: [{ time: '2026-12-13T08:00', t: 4.1 }],
    scores: { meteofrance_seamless: { n: 60, bias: 1.5, mae: 1.8, maeCorrected: 0.9 }, best_match: { n: 60, bias: -1, mae: 1.5, maeCorrected: 1 } },
  };
  addLongScores(station, raw.utcOffset); // no history: nothing added
  const { data } = correctForecast(raw, null, city, station);
  assert.ok(data.corrected);
  // AROME value (day 1) lowered by its 1.5 °C bias, fallback value (day 3) raised by 1 °C
  assert.strictEqual(+(raw.hourly.temperature_2m[10] - data.hourly.temperature_2m[10]).toFixed(2), 1.5);
  assert.strictEqual(+(raw.hourly.temperature_2m[60] - data.hourly.temperature_2m[60]).toFixed(2), -1);
  const ctx = { city, data, ens: null, station };
  const text = bulletin(ctx, 'today', '2026-12-13T09:00');
  assert.match(text, /^Météo Saint-Maur-des-Fossés, dimanche 13 décembre à 9h/);
  assert.match(text, /Mesuré à Saint-Maur : 4,1° à 9h/);
  assert.match(text, /Aujourd'hui : Couvert, 1° \/ 7°/); // 2 - 1.5 and 8 - 1.5 rounded
  assert.match(text, /corrigé de −1,5 °C avec la station Saint-Maur\.$/);
  assert.match(text, /\nMatin : Couvert, 4° à 5°, sec, vent 15 km\/h\n/); // only what is left of the morning: 9h to 11h
  const none = { ...station, scores: { meteofrance_seamless: { n: 60, bias: 0.02, mae: 1, maeCorrected: 1 } } };
  assert.match(bulletin({ city, data: correctForecast(raw, null, city, none).data, ens: null, station: none }, 'today', '2026-12-13T09:00'),
    /sans écart à corriger à la station Saint-Maur\.$/);
  const tomorrow = bulletin(ctx, 'tomorrow', '2026-12-13T09:00');
  assert.match(tomorrow, /Demain : Pluie, 1° \/ 7°, 3,6 mm \(70 %\), vent SO 15 km\/h/);
  assert.match(tomorrow, /Après-midi : Pluie/);
  assert.match(tomorrow, /Lever 08h40, coucher 16h54/);
});

test('Echo Show card data', async () => {
  const raw = await forecast();
  const d = skillData({ city, data: raw, ens: null, station: null }, '2026-12-13T09:00', { now: Date.UTC(2026, 11, 13, 8, 5) });
  assert.strictEqual(d.city, 'Saint-Maur-des-Fossés');
  assert.strictEqual(d.updated, '09h05');
  assert.strictEqual(d.hours.length, 8);
  assert.strictEqual(d.hours[0].h, '10h');
  assert.deepStrictEqual(d.days.map((x) => x.label), ["Aujourd'hui", 'Demain', 'Mar 15']);
  assert.strictEqual(d.days[1].rain, '3,6 mm');
  assert.strictEqual(d.now.wind, '15 km/h SO');
  assert.match(d.speech.today, /Modèle : Météo-France AROME\/ARPEGE\.$/);
  assert.doesNotMatch(d.speech.today, /\n/);
});
