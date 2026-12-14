// Live run against the real site and APIs (needs network): prints what Alexa would say.
// node live.mjs [city-id]
import config from './config.js';
import { weatherFor } from './meteo.mjs';

const t0 = Date.now();
const d = await weatherFor({ siteUrl: config.siteUrl, city: process.argv[2] || config.city, stationMs: 6000 });
for (const [name, v] of Object.entries(d.views)) console.log(`\n${name} (${v.title}) : ${v.speech}`);
console.log(`\n${JSON.stringify({ ...d, views: undefined, today: d.views.today.periods })}\n${Date.now() - t0} ms`);
