// Live run against the real site and APIs (needs network): prints what Alexa would say.
// node live.mjs [city-id]
import config from './config.js';
import { weatherFor } from './meteo.mjs';

const t0 = Date.now();
const d = await weatherFor({ siteUrl: config.siteUrl, city: process.argv[2] || config.city, stationMs: 6000 });
console.log(JSON.stringify({ ...d, speech: undefined }, null, 2));
console.log(`\nAujourd'hui : ${d.speech.today}\n\nDemain : ${d.speech.tomorrow}\n\n${Date.now() - t0} ms`);
if (!/corrigé/.test(d.speech.today)) console.log('Attention : pas de correction par station.');
