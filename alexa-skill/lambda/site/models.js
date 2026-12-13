// Weather models offered in the model selector and in the comparison chart.
// Ids are Open-Meteo model names (https://open-meteo.com/en/docs). Regional models (AROME,
// ICON-D2, ICON-CH1…) only cover part of Europe and a short range: where they have no data,
// the fallback model fills the gaps and the comparison chart simply leaves them out.

export const AUTO = 'auto';

export const MODELS = [
  { id: 'meteofrance_seamless', name: 'Météo-France AROME/ARPEGE', short: 'MF seamless', color: '#1f77d0' },
  { id: 'meteofrance_arome_france_hd', name: 'Météo-France AROME HD (1,5 km)', short: 'AROME HD', color: '#0aa5a5' },
  { id: 'meteofrance_arpege_europe', name: 'Météo-France ARPEGE Europe', short: 'ARPEGE', color: '#6a5acd' },
  { id: 'icon_d2', name: 'DWD ICON-D2 (2 km)', short: 'ICON-D2', color: '#2ca02c' },
  { id: 'icon_eu', name: 'DWD ICON-EU', short: 'ICON-EU', color: '#7fb800' },
  { id: 'meteoswiss_icon_ch1', name: 'MeteoSwiss ICON-CH1 (1 km)', short: 'ICON-CH1', color: '#d62728' },
  { id: 'italia_meteo_arpae_icon_2i', name: 'ItaliaMeteo ICON-2I', short: 'ICON-2I', color: '#e377c2' },
  { id: 'dmi_harmonie_arome_europe', name: 'DMI HARMONIE AROME (2 km, Islande et nord)', short: 'DMI HARMONIE', color: '#17becf' },
  { id: 'ecmwf_ifs025', name: 'ECMWF IFS', short: 'IFS', color: '#ff7f0e' },
  { id: 'ecmwf_aifs025_single', name: 'ECMWF AIFS (IA)', short: 'AIFS', color: '#bcbd22' },
  { id: 'ukmo_seamless', name: 'Met Office UKMO', short: 'UKMO', color: '#8c564b' },
  { id: 'gfs_seamless', name: 'NOAA GFS', short: 'GFS', color: '#7f7f7f' },
];

const BY_ID = new Map(MODELS.map((m) => [m.id, m]));
export const modelInfo = (id) => BY_ID.get(id);

const EXTRA_NAMES = { best_match: 'meilleur modèle Open-Meteo' };
export const modelName = (id) => BY_ID.get(id)?.name || EXTRA_NAMES[id] || id || '';
