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

## First deployment (once)

1. On [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask), sign in with the
   Amazon account of your Echo devices and click **Create Skill**: name `Ma météo`, language **French (FR)**,
   type **Other → Custom**, hosting **Alexa-hosted (Node.js)**, region **EU (Ireland)**, template
   **Start from scratch**. Wait for the creation to finish, then copy the **skill ID** (`amzn1.ask.skill.…`,
   shown under the skill name in the console list, *Copy Skill ID*).
2. On a computer with Node.js: `npx ask-cli configure --no-browser`, open the URL it prints, sign in with the same
   Amazon account, paste the code back, and answer **No** to linking an AWS account. Then
   `grep -o '"refresh_token": *"[^"]*"' ~/.ask/cli_config` shows the refresh token (`Atzr|…`).
3. In the GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**:
   `ASK_SKILL_ID` = the skill ID, `ASK_REFRESH_TOKEN` = the refresh token. The token gives access to your Alexa
   developer account: keep it only there.
4. **Actions → Alexa skill → Run workflow** (branch main). The `deploy` job pushes the code, the interaction model
   and the APL interface to the skill; Amazon builds it in a few minutes.
5. In the console, **Test** tab: choose **Development** and type « ouvre ma météo ».

After that, every change merged in main under `alexa-skill/` or `assets/js/` is deployed by the same workflow.
Edits made in the console's Code tab are overwritten by the next deployment.

The skill stays in development: it is not published and only works on the Echo devices of the account that
created it. To show it every morning on an Echo Show, create an Alexa routine whose action is
« Compétences → Ma météo ».

## Maintenance

- After a change in `assets/js/`, run `node alexa-skill/sync-site.mjs` and redeploy the `site/` folder:
  a test fails while the copies differ from the site.
- Tests: `npm install && npm test` in `lambda/`. `node live.mjs [city-id]` (network needed) prints what Alexa would
  say; the GitHub Action `skill.yml` runs both.
