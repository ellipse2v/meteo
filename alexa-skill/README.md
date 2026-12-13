# Alexa skill « Ma météo »

A private Alexa skill that reads the forecast of one city of the site aloud and shows a card on Echo Show
(now, the next 8 hours, the next 5 days). The spoken bulletin leaves out the model and the correction, to stay short.

- « Alexa, ouvre ma météo »: the rest of today (tomorrow after 18 h).
- « Alexa, demande à ma météo pour demain »: tomorrow.

The skill computes the forecast exactly like the page: it runs the site's own modules (copied in `lambda/site/`),
merges the two models, corrects the temperatures with the reference station of the city (last 3 days) and refines
the correction with the 30-day history that the site publishes in `data/history/`. Nothing runs at home: the skill
only reads the public site (`cities.json`, `data/history/`) and the public APIs (Open-Meteo, data.gouv.fr, IMO).

Alexa waits 8 seconds at most. If the station is slow to answer, the skill reads the raw forecast that time and keeps the station for the next hour.

## Configuration

`lambda/config.js`: the site URL and the city id of `cities.json`. No secret.

## Create the skill (once)

1. On [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask), sign in with the
   Amazon account of your Echo devices and click **Create Skill**: name `Ma météo`, language **French (FR)**,
   type **Other → Custom**, hosting **Alexa-hosted (Node.js)**, template **Start from scratch**.
2. **Build → Interaction Model → JSON Editor**: paste `skill-package/interactionModels/custom/fr-FR.json`,
   then **Save** and **Build skill**.
3. **Build → Interfaces**: turn on **Alexa Presentation Language** (at least Echo Show), then **Save**.
4. **Code** tab: replace `index.js` and `package.json` with those of `lambda/`, then add `config.js`, `card.mjs`,
   `meteo.mjs`, `fetch-shim.js`, `apl/meteo.json` and the whole `site/` folder (including `site/package.json`).
   Click **Deploy**.
5. **Test** tab: choose **Development** and type « ouvre ma météo ».

The skill stays in development: it is not published and only works on the Echo devices of the account that
created it. To show it every morning on an Echo Show, create an Alexa routine whose action is
« Compétences → Ma météo ».

## Maintenance

- After a change in `assets/js/`, run `node alexa-skill/sync-site.mjs` and redeploy the `site/` folder:
  a test fails while the copies differ from the site.
- Tests: `npm install && npm test` in `lambda/`. `node live.mjs [city-id]` (network needed) prints what Alexa would
  say; the GitHub Action `skill.yml` runs both.
