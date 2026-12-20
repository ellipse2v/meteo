import test from 'node:test';
import assert from 'node:assert';
import { weatherFor, withDeadline, clearCache } from '../meteo.mjs';
import { rawForecast, fixtureToday, CITIES, reply } from './fixture.mjs';

const SITE = 'https://example.test/meteo/';

// Mocked network: the site, Open-Meteo, and a station source that never answers (or fails).
function mockFetch(station = 'hang') {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (url === `${SITE}cities.json`) return reply(CITIES);
    if (String(url).startsWith('https://api.open-meteo.com/v1/forecast') && String(url).includes('daily=')) return reply(rawForecast(undefined, fixtureToday())); // weatherFor reads the real clock
    if (String(url).startsWith('https://ensemble-api.open-meteo.com')) return reply({ reason: 'down' }, 503);
    if (station === 'hang') return new Promise(() => {});
    throw new Error('offline');
  };
  return calls;
}

test('withDeadline gives the fallback on timeout or error', async () => {
  assert.strictEqual(await withDeadline(new Promise(() => {}), 20, 'x'), 'x');
  assert.strictEqual(await withDeadline(Promise.reject(new Error('no')), 20, 'y'), 'y');
  assert.strictEqual(await withDeadline(Promise.resolve(1), 20), 1);
});

test('a slow station does not block the answer: raw forecast, then cached', async () => {
  clearCache();
  const calls = mockFetch('hang');
  const t0 = Date.now();
  const d = await weatherFor({ siteUrl: SITE, city: 'saint-maur-des-fosses', stationMs: 100 });
  assert.ok(Date.now() - t0 < 2000);
  assert.strictEqual(d.city, 'Saint-Maur-des-Fossés');
  assert.match(d.views.auto.speech, /Saint-Maur-des-Fossés : /);
  const n = calls.length;
  await weatherFor({ siteUrl: SITE, city: 'saint-maur-des-fosses', stationMs: 100 });
  assert.strictEqual(calls.length, n); // served from the cache
});

test('an unknown city is an error', async () => {
  clearCache();
  mockFetch('fail');
  await assert.rejects(weatherFor({ siteUrl: SITE, city: 'nowhere', stationMs: 50 }), /ville inconnue/);
});
