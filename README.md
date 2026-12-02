# Météo

A small static weather site for several cities, published on GitHub Pages. The interface is in French.

- **Today and tomorrow, hour by hour**, grouped into morning (6–11 h), noon (12–13 h), afternoon (14–18 h) and evening (19–23 h): sky, temperature and feels-like, rain and its probability, wind and gusts.
- **5 days**: one card per day and an hourly temperature and rain chart.
- **15 days**: daily min / max with the spread of the 51 ECMWF ensemble members (10th–90th percentile), rain, and a reliability hint from that spread.
- **Model choice and comparison**: pick the model used for the first days (Météo-France AROME/ARPEGE by default, or AROME HD, ICON-D2, ICON-CH1, ECMWF IFS / AIFS, UKMO, GFS…) and compare all of them on a 48-hour chart.
- **Local weather station**: each city shows its reference station (name, owner, distance, elevation, latest measurement). The models' temperature error at that station over the last 3 days is measured and, if the visitor leaves the option on, removed from the forecast. A table ranks the models at the station.
- **Country and city selectors** fed by `cities.json`; the chosen city and model are kept in the URL (`?ville=lyon&modele=icon_d2`) and in the browser.

Everything is fetched by the visitor's browser from [Open-Meteo](https://open-meteo.com/): no key, no server, no build step. The page refreshes itself every 30 minutes.

## Add a city

Cities are grouped by country in `cities.json`; the page shows a country selector, then a city selector (the country selector is hidden when there is only one country). Add an entry to a country's `cities`:

```json
{ "id": "annecy", "name": "Annecy", "lat": 45.8992, "lon": 6.1294 }
```

or a new country:

```json
{ "id": "islande", "name": "Islande", "models": { "shortRange": "dmi_harmonie_arome_europe" }, "cities": [ … ] }
```

- `id`: lowercase letters, digits and dashes, unique across the whole file (used in the URL).
- `lat`, `lon`: decimal degrees (right-click a place in most map apps to copy them).
- `elevation` (optional, metres): set it for mountain places, so the models' temperatures are corrected to the real altitude instead of the average height of the model cell.
- `models` (optional, on a country or a city): override the global `models` block. Météo-France AROME/ARPEGE does not cover Iceland, so the Iceland entry uses DMI HARMONIE AROME (2.5 km).

`defaultCity` is the city shown on a first visit. Invalid entries are skipped and logged in the browser console.

- `stations` (optional): reference stations, nearest first. `provider` is `meteofrance` (station number of the Météo-France network) or `imo` (Veðurstofa Íslands station id). Without it, the page looks for the nearest station within 25 km in France or Iceland and remembers it for a week.

### Stations and correction

- France: hourly data of Météo-France on data.gouv.fr (tabular API). The file is refreshed once a day, so the latest measurement is usually 6 to 30 hours old; that is enough to measure the models' error.
- Iceland: Veðurstofa Íslands API, refreshed every hour.

For each model, the page asks Open-Meteo for its temperature at the station's position and elevation over the last 3 days, compares it hour by hour with the measurements and computes the mean error (bias) and the mean absolute error. The forecast temperatures (hourly, daily min/max, ensemble) are then shifted by the bias of the model they come from, capped at ±5 °C. It is a simple, local correction: it fixes systematic errors (altitude, valley, inversion, sea, town), not the day-to-day ones.

### How the models are combined

For each value, the page uses `models.shortRange` (default `meteofrance_seamless`: AROME HD, AROME and ARPEGE, about 4 days) and fills what it lacks from `models.fallback` (default `best_match`): later days, and variables such as the rain probability that Météo-France does not provide. Each day card says which model it comes from. The 15-day spread uses `models.ensemble` (default `ecmwf_ifs025`).

## Run locally

The page loads `cities.json` with `fetch`, so it needs a web server (opening `index.html` from disk does not work):

```bash
python -m http.server 8000   # then open http://localhost:8000
```

## Publish on GitHub Pages

1. Create an empty repository on GitHub (public, or private with a paid plan for Pages) and push this folder to it.
2. **Settings → Pages**: *Source* = *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The site appears at `https://<user>.github.io/<repository>/`.

## Credits

- Inspired by [corbier-meteo](https://github.com/hlantuit/corbier-meteo) by hlantuit, a far more complete snow and weather observatory for Le Corbier. This project only keeps the weather forecast part, for any list of cities, and is written from scratch.
- Measurements: Météo-France via data.gouv.fr (Licence Ouverte 2.0) and Veðurstofa Íslands.
- Weather data: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), carrying models from Météo-France, DWD, MeteoSwiss, ItaliaMeteo, ECMWF, Met Office and NOAA.

## License

[GNU AGPL v3](LICENSE). Credits above keep their own licenses for the data.
