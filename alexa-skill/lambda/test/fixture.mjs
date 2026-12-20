// Synthetic Open-Meteo answers (shape of the raw API) for the tests: 3 days from 2026-12-13 (or `start`), Paris time.
export const HOURLY = [
  'temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'precipitation',
  'precipitation_probability', 'weather_code', 'cloud_cover', 'wind_speed_10m',
  'wind_direction_10m', 'wind_gusts_10m', 'is_day', 'snowfall', 'freezing_level_height',
];
export const DAILY = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'apparent_temperature_max',
  'apparent_temperature_min', 'precipitation_sum', 'precipitation_probability_max',
  'precipitation_hours', 'wind_speed_10m_max', 'wind_gusts_10m_max',
  'wind_direction_10m_dominant', 'sunrise', 'sunset', 'uv_index_max', 'snowfall_sum',
];
const threeDays = (start) => [0, 1, 2].map((k) => new Date(Date.parse(`${start}T00:00Z`) + k * 864e5).toISOString().slice(0, 10));

// Today in the fixture's time (UTC+1): for tests that go through the real clock.
export const fixtureToday = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);

function hourValue(v, k) {
  const hour = k % 24;
  switch (v) {
    case 'temperature_2m': return 5 + 3 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);
    case 'apparent_temperature': return 3 + 3 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);
    case 'relative_humidity_2m': return 80;
    case 'precipitation': return k >= 24 && hour >= 14 && hour <= 16 ? 1.2 : 0;
    case 'precipitation_probability': return k >= 24 && hour >= 13 && hour <= 17 ? 70 : 10;
    case 'weather_code': return k >= 24 && hour >= 14 && hour <= 16 ? 63 : 3;
    case 'wind_speed_10m': return 15;
    case 'wind_direction_10m': return 225;
    case 'wind_gusts_10m': return 30;
    case 'is_day': return hour >= 8 && hour <= 16 ? 1 : 0;
    default: return 0;
  }
}

function dayValue(v, k, date) {
  switch (v) {
    case 'weather_code': return k === 1 ? 63 : 3;
    case 'temperature_2m_max': return 8;
    case 'temperature_2m_min': return 2;
    case 'apparent_temperature_max': return 6;
    case 'apparent_temperature_min': return 0;
    case 'precipitation_sum': return k === 1 ? 3.6 : 0;
    case 'precipitation_probability_max': return k === 1 ? 70 : 10;
    case 'wind_speed_10m_max': return 15;
    case 'wind_gusts_10m_max': return 30;
    case 'wind_direction_10m_dominant': return 225;
    case 'sunrise': return `${date}T08:40`;
    case 'sunset': return `${date}T16:54`;
    case 'uv_index_max': return 1;
    default: return 0;
  }
}

// Raw /v1/forecast answer for two models: the first one has no data after day 1 (filled by the second).
export function rawForecast(models = ['meteofrance_seamless', 'best_match'], start = '2026-12-13') {
  const DATES = threeDays(start);
  const time = DATES.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
  const hourly = { time }, daily = { time: DATES };
  models.forEach((m, mi) => {
    for (const v of HOURLY) hourly[`${v}_${m}`] = time.map((_, k) => (mi === 0 && k >= 48 ? null : hourValue(v, k)));
    for (const v of DAILY) daily[`${v}_${m}`] = DATES.map((d, k) => (mi === 0 && k >= 2 ? null : dayValue(v, k, d)));
  });
  return { timezone: 'Europe/Paris', utc_offset_seconds: 3600, elevation: 40, hourly, daily };
}

export const CITIES = {
  defaultCity: 'saint-maur-des-fosses',
  countries: [{ id: 'fr', name: 'France', cities: [{
    id: 'saint-maur-des-fosses', name: 'Saint-Maur-des-Fossés', lat: 48.7994, lon: 2.4997,
    stations: [{ provider: 'meteofrance', id: '94068001', name: 'Saint-Maur', lat: 48.8, lon: 2.49, elevation: 50 }],
  }] }],
};

// Response object for a mocked fetch.
export const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
