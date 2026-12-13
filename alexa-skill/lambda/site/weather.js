// WMO weather codes, inline SVG icons and French formatting helpers.

const CODES = {
  0: ['Ciel dégagé', 'clear'],
  1: ['Peu nuageux', 'partly'],
  2: ['Partiellement nuageux', 'partly'],
  3: ['Couvert', 'cloud'],
  45: ['Brouillard', 'fog'],
  48: ['Brouillard givrant', 'fog'],
  51: ['Bruine faible', 'drizzle'],
  53: ['Bruine', 'drizzle'],
  55: ['Bruine forte', 'drizzle'],
  56: ['Bruine verglaçante', 'sleet'],
  57: ['Bruine verglaçante forte', 'sleet'],
  61: ['Pluie faible', 'rain'],
  63: ['Pluie', 'rain'],
  65: ['Pluie forte', 'rain'],
  66: ['Pluie verglaçante', 'sleet'],
  67: ['Pluie verglaçante forte', 'sleet'],
  71: ['Neige faible', 'snow'],
  73: ['Neige', 'snow'],
  75: ['Neige forte', 'snow'],
  77: ['Grains de neige', 'snow'],
  80: ['Averses faibles', 'showers'],
  81: ['Averses', 'showers'],
  82: ['Averses violentes', 'showers'],
  85: ['Averses de neige', 'snow'],
  86: ['Fortes averses de neige', 'snow'],
  95: ['Orage', 'storm'],
  96: ['Orage avec grêle', 'storm'],
  99: ['Orage avec forte grêle', 'storm'],
};

export function codeLabel(code) {
  return CODES[code]?.[0] ?? '—';
}

// ---------- Icons (viewBox 0 0 64 64, colours from CSS custom properties) ----------

const SUN_RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
  .map((a) => `<line x1="0" y1="-17" x2="0" y2="-22" transform="rotate(${a})"/>`).join('');
const sun = (x, y, s = 1) =>
  `<g class="i-sun" transform="translate(${x} ${y}) scale(${s})"><circle r="11"/><g class="i-rays">${SUN_RAYS}</g></g>`;
const moon = (x, y, s = 1) =>
  `<g class="i-moon" transform="translate(${x} ${y}) scale(${s})"><path d="M6 -13a14 14 0 1 0 8 19a11 11 0 0 1 -8 -19z"/></g>`;
const CLOUD = 'M18 46h28a9 9 0 0 0 1.4-17.9A13 13 0 0 0 23 24.5a10.8 10.8 0 0 0-5 21.5z';
const cloud = (cls = 'i-cloud', dy = 0) => `<path class="${cls}" transform="translate(0 ${dy})" d="${CLOUD}"/>`;
const drops = (n) => [[24, 50], [33, 52], [42, 50]].slice(0, n)
  .map(([x, y]) => `<line class="i-drop" x1="${x}" y1="${y}" x2="${x - 3}" y2="${y + 8}"/>`).join('');
const flakes = () => [[24, 54], [33, 57], [42, 54]]
  .map(([x, y]) => `<circle class="i-flake" cx="${x}" cy="${y}" r="2.6"/>`).join('');

function iconBody(kind, night) {
  const star = night ? moon(24, 22, 0.75) : sun(24, 22, 0.75);
  switch (kind) {
    case 'clear': return night ? moon(30, 32, 1.25) : sun(32, 32, 1.1);
    case 'partly': return star + cloud('i-cloud', 4);
    case 'cloud': return cloud('i-cloud-dark', -2);
    case 'fog': return cloud('i-cloud', -8) + '<g class="i-fog"><line x1="12" y1="46" x2="52" y2="46"/><line x1="16" y1="53" x2="48" y2="53"/></g>';
    case 'drizzle': return cloud('i-cloud', -6) + drops(2);
    case 'rain': return cloud('i-cloud-dark', -6) + drops(3);
    case 'showers': return star + cloud('i-cloud', -2) + drops(2);
    case 'sleet': return cloud('i-cloud-dark', -6) + drops(1) + '<circle class="i-flake" cx="38" cy="55" r="2.6"/>';
    case 'snow': return cloud('i-cloud', -6) + flakes();
    case 'storm': return cloud('i-cloud-dark', -6) + '<path class="i-bolt" d="M34 42l-8 11h7l-4 9 11-13h-7l4-7z"/>';
    default: return cloud('i-cloud', 0);
  }
}

export function weatherIcon(code, isDay = true, size = 40) {
  const kind = CODES[code]?.[1] ?? 'cloud';
  const label = codeLabel(code);
  return `<svg class="wx" viewBox="0 0 64 64" width="${size}" height="${size}" role="img" aria-label="${label}"><title>${label}</title>${iconBody(kind, !isDay)}</svg>`;
}

// Representative code of a set of hours: the most severe precipitation code if there is any,
// otherwise the most frequent sky code.
export function dominantCode(codes) {
  const valid = codes.filter((c) => c != null);
  if (!valid.length) return null;
  const wet = valid.filter((c) => c >= 51);
  if (wet.length) return Math.max(...wet);
  const counts = new Map();
  valid.forEach((c) => counts.set(c, (counts.get(c) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

// ---------- Formatting ----------

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export const fmt = {
  temp: (v) => (v == null ? '--' : `${nf0.format(Math.round(v) || 0)}°`), // `|| 0` avoids "-0°"
  temp1: (v) => (v == null ? '--' : `${nf1.format(v)}°`),
  mm: (v) => (v == null ? '--' : `${nf1.format(v)} mm`),
  pct: (v) => (v == null ? '--' : `${nf0.format(v)} %`),
  kmh: (v) => (v == null ? '--' : `${nf0.format(v)} km/h`),
  num: (v) => (v == null ? '--' : nf1.format(v)),
};

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
export function cardinal(deg) {
  if (deg == null) return '';
  return DIRS[Math.round(deg / 45) % 8];
}

// Arrow pointing where the wind blows to (meteorological direction is where it comes from).
export function windArrow(deg, size = 14) {
  if (deg == null) return '';
  return `<svg class="wind-arrow" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true"><path transform="rotate(${(deg + 180) % 360} 8 8)" d="M8 1.5l4 6h-3v7H7v-7H4z"/></svg>`;
}

// Dates come from Open-Meteo already in the city's local time ("2026-12-02" / "2026-12-02T09:00"),
// so they are formatted as UTC to avoid any shift by the visitor's own time zone.
function utcDate(isoDay) {
  const [y, m, d] = isoDay.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
const weekdayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' });
const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const dates = {
  weekday: (d) => cap(weekdayLong.format(utcDate(d))),
  weekdayShort: (d) => cap(weekdayShort.format(utcDate(d)).replace('.', '')),
  dayMonth: (d) => dayMonth.format(utcDate(d)).replace('.', ''),
  full: (d) => cap(fullDate.format(utcDate(d))),
  hour: (t) => `${t.slice(11, 13)}h`,
  hhmm: (t) => (t ? t.slice(11, 16).replace(':', 'h') : '--'),
};

// Current local time of the city as "YYYY-MM-DDTHH:00", comparable with Open-Meteo hourly keys.
export function localHourKey(timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
}
