# CLAUDE.md — meteo

Static weather site (GitHub Pages). No build, no dependencies: plain HTML, CSS and ES modules.

- UI text is French; code, comments and docs are English.
- `cities.json` is the only configuration; it is validated in `assets/js/config.js`.
- Data: Open-Meteo forecast API (two models merged value by value in `api.js`), ensemble API for the
  15-day spread, and a multi-model request for the comparison chart. All fetched in the browser.
- `assets/js/app.js` renders the page; `charts.js` is a small SVG chart helper; `weather.js` holds
  WMO codes, icons and French formatting; `models.js` lists the selectable models.
- Dates from Open-Meteo are already in the city's local time (`timezone=auto`): never parse them
  with `new Date(string)`; format them as UTC (see `weather.js`).
- `stations.js`: station lookup, observations (Météo-France via data.gouv.fr tabular API, IMO api.vedur.is),
  model scores at the station and the temperature correction applied in `app.js` (`applyCorrection`).
  Observation times are UTC; forecast times are local.
- Run locally with `python -m http.server 8000`.
