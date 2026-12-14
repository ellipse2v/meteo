import test from 'node:test';
import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SITE_MODULES, SOURCE_DIR, COPY_DIR } from '../../sync-site.mjs';
import { correctForecast, addLongScores } from '../site/forecast.js';
import { skillData, frDate, codeEmoji, fmtNum, dominantCode, targetDay } from '../card.mjs';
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
});

test('station correction: same computation as the site, used in the speech', async () => {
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
  const corrected = skillData({ city, data, ens: null, station }, '2026-12-13T09:00').views.today.speech;
  const plain = skillData({ city, data: raw, ens: null, station: null }, '2026-12-13T09:00').views.today.speech;
  assert.match(plain, /le matin, couvert, 5 à 7°/);
  assert.match(corrected, /le matin, couvert, 4 à 5°\. le midi, couvert, 6°\./); // 1.5 °C lower
});

test('short speech: only the periods of the day, tomorrow from 18h', async () => {
  const raw = await forecast();
  const ctx = { city, data: raw, ens: null, station: null };
  const morning = skillData(ctx, '2026-12-13T09:00');
  assert.strictEqual(morning.views.auto.speech,
    "Aujourd'hui à Saint-Maur-des-Fossés : le matin, couvert, 5 à 7°. le midi, couvert, 7 à 8°. l'après-midi, couvert, 7 à 8°. le soir, couvert, 3 à 7°.");
  assert.doesNotMatch(morning.views.auto.speech, /vent|Modèle|coucher|Maintenant/);
  const tomorrow = skillData(ctx, '2026-12-13T19:00').views.auto;
  assert.strictEqual(tomorrow.title, 'Demain');
  assert.match(tomorrow.speech, /^Demain à Saint-Maur-des-Fossés : le matin, couvert/);
  assert.match(tomorrow.speech, /l'après-midi, pluie, 7 à 8°, 3,6 millimètres de pluie/);
  assert.deepStrictEqual(targetDay('2026-12-13T17:00'), { which: 'today', date: '2026-12-13', fromHour: 17 });
  assert.strictEqual(skillData(ctx, '2026-12-13T15:00').views.today.periods.map((p) => p.label).join(), 'Après-midi,Soir');
});

test('Echo Show card data: the day by periods, the week only in its view', async () => {
  const raw = await forecast();
  const d = skillData({ city, data: raw, ens: null, station: null }, '2026-12-13T09:00', { now: Date.UTC(2026, 11, 13, 8, 5) });
  assert.strictEqual(d.city, 'Saint-Maur-des-Fossés');
  assert.strictEqual(d.updated, '09h05');
  assert.deepStrictEqual(d.views.today.periods.map((p) => p.label), ['Matin', 'Midi', 'Après-midi', 'Soir']);
  assert.strictEqual(d.views.today.periods[0].t, '5 – 7°');
  assert.strictEqual(d.views.today.days, undefined);
  assert.strictEqual(d.views.tomorrow.periods[2].rain, '3,6 mm');
  assert.deepStrictEqual(d.views.week.days.map((x) => x.label), ["Aujourd'hui", 'Demain', 'Mar 15']);
  assert.match(d.views.week.speech, /^Les prochains jours à Saint-Maur-des-Fossés : aujourd'hui, couvert, 2 à 8°\. demain, pluie/);
});
