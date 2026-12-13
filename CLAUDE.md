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
- `history.js` + `scripts/update-history.mjs` (GitHub Action `history.yml`, daily): 35 days of measured and
  model temperatures at each pinned station in `data/history/` (UTC arrays), committed to the branch `history`
  (main is protected) and merged into the site by `pages.yml`. Used for the 30-day model ranking
  and the time-of-day correction (`correctionAt` in `stations.js`). The script imports the site modules: keep
  them free of DOM access at import time.
- `extras.js`: snow section (elevation ≥ 800 m or snow forecast) and northern lights (lat ≥ 60°, NOAA SWPC Kp).
- Run locally with `python -m http.server 8000`.
- `forecast.js`: station loading and temperature correction (`loadStation`, `addLongScores`, `correctForecast`),
  shared by `app.js` and the Alexa skill.
- `alexa-skill/`: Alexa skill « Ma météo » (Node, ask-sdk-core, APL card). It runs copies of the site modules in
  `alexa-skill/lambda/site/`: after changing `assets/js/`, run `node alexa-skill/sync-site.mjs` (a test checks the
  copies). Tests: `npm test` in `alexa-skill/lambda`.
