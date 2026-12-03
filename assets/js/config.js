// Loads and validates cities.json. Invalid entries are skipped with a console warning,
// so one typo in the file does not break the whole page.

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const DEFAULT_MODELS = {
  shortRange: 'meteofrance_seamless', // AROME HD + AROME + ARPEGE, about 4 days
  fallback: 'best_match',             // used where the short-range model has no data
  ensemble: 'ecmwf_ifs025',           // 51-member ensemble for the 15-day trend
};

const MODEL_RE = /^[a-z0-9_]{1,64}$/;

function validModels(raw, base) {
  const out = { ...base };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULT_MODELS)) {
      if (typeof raw[key] === 'string' && MODEL_RE.test(raw[key])) out[key] = raw[key];
    }
  }
  return out;
}

function validCity(c, models) {
  if (!c || typeof c !== 'object') return null;
  const lat = Number(c.lat), lon = Number(c.lon);
  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) return null;
  if (typeof c.name !== 'string' || !c.name.trim()) return null;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return null;
  const city = { id: c.id, name: c.name.trim().slice(0, 80), lat, lon, models: validModels(c.models, models) };
  const elev = Number(c.elevation);
  if (c.elevation != null && Number.isFinite(elev) && elev > -500 && elev < 9000) city.elevation = elev;
  if (Array.isArray(c.stations)) {
    city.stations = c.stations.map(validStation).filter(Boolean);
    if (city.stations.length !== c.stations.length) console.warn('cities.json: station ignored in', c.id);
  }
  return city;
}

const STATION_PROVIDERS = ['meteofrance', 'imo'];

// { "provider": "meteofrance" | "imo", "id": "94068001", "name"?, "lat"?, "lon"?, "elevation"? }
function validStation(s) {
  if (!s || !STATION_PROVIDERS.includes(s.provider)) return null;
  const id = String(s.id ?? '');
  if (!/^[0-9]{1,10}$/.test(id)) return null;
  const st = { provider: s.provider, id };
  if (typeof s.name === 'string') st.name = s.name.slice(0, 80);
  const lat = Number(s.lat), lon = Number(s.lon), elev = Number(s.elevation);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) Object.assign(st, { lat, lon });
  if (s.elevation != null && Number.isFinite(elev)) st.elevation = elev;
  return st;
}

// cities.json lists countries, each with its cities:
//   { "countries": [ { "id": "fr", "name": "France", "models": {…}, "cities": [ … ] } ] }
// A flat top-level "cities" list is still accepted (shown under "Autres").
// Model settings cascade: file defaults < country < city.
export async function loadConfig(url = 'cities.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`cities.json: HTTP ${res.status}`);
  return parseConfig(await res.json());
}

// Same as loadConfig, from the parsed file (also used by scripts/update-history.mjs).
export function parseConfig(raw) {
  const models = validModels(raw.models, DEFAULT_MODELS);

  const groups = Array.isArray(raw.countries) ? [...raw.countries] : [];
  if (Array.isArray(raw.cities)) groups.push({ id: 'autres', name: 'Autres', cities: raw.cities });

  const countries = [];
  const cities = [];
  const seen = new Set();
  for (const g of groups) {
    if (!g || typeof g.id !== 'string' || !ID_RE.test(g.id) || typeof g.name !== 'string' || !g.name.trim()) {
      console.warn('cities.json: country ignored (invalid id or name)', g);
      continue;
    }
    if (countries.some((c) => c.id === g.id)) {
      console.warn('cities.json: duplicate country id ignored', g.id);
      continue;
    }
    const countryModels = validModels(g.models, models);
    const country = { id: g.id, name: g.name.trim().slice(0, 60), cities: [] };
    for (const entry of Array.isArray(g.cities) ? g.cities : []) {
      const city = validCity(entry, countryModels);
      if (!city || seen.has(city.id)) {
        console.warn('cities.json: city ignored (invalid or duplicate id)', entry);
        continue;
      }
      seen.add(city.id);
      city.country = country.id;
      country.cities.push(city);
      cities.push(city);
    }
    if (country.cities.length) countries.push(country);
  }
  if (!cities.length) throw new Error('cities.json ne contient aucune ville valide');
  const defaultCity = cities.some((c) => c.id === raw.defaultCity) ? raw.defaultCity : cities[0].id;
  return { countries, cities, defaultCity };
}
