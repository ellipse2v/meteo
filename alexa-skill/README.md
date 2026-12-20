# Alexa skill « Ma météo »

A private Alexa skill that reads the forecast of one city of the site and shows it on Echo Show.

- « Alexa, ouvre ma météo »: morning, noon, afternoon and evening of the rest of today (of tomorrow from 18 h),
  on screen as four tiles under the current weather.
- « Alexa, demande à ma météo pour demain »: the same for tomorrow.
- « Alexa, demande à ma météo pour la semaine »: the next 5 days (only when asked).

The spoken text stays short: sky and temperatures per period, rain only from 0.5 mm or a 50 % chance, gusts only from
50 km/h.

The skill computes the forecast exactly like the page: it runs the site's own modules (copied in `lambda/site/`),
merges the two models, corrects the temperatures with the reference station of the city (last 3 days) and refines
the correction with the 30-day history that the site publishes in `data/history/`. Nothing runs at home: the skill
only reads the public site (`cities.json`, `data/history/`) and the public APIs (Open-Meteo, data.gouv.fr, IMO).

Alexa waits 8 seconds at most. If the station is slow to answer, the skill reads the raw forecast that time and keeps the station for the next hour.

## Configuration

`lambda/config.js`: the site URL and the city id of `cities.json`. No secret.

## First deployment (once)

Amazon no longer creates Alexa-hosted skills (since 2026-12-08): the code runs in an AWS Lambda function of your
own AWS account (the free tier covers this use).

1. **Skill**: on [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask), sign in
   with the Amazon account of your Echo devices, **Create Skill**: name `Ma météo`, language **French (FR)**, type
   **Custom**, hosting **Provision your own**, template **Start from scratch**. Copy its **skill ID**
   (`amzn1.ask.skill.…`).
2. **Lambda function**: in the [AWS console](https://console.aws.amazon.com/lambda), region **eu-west-1 (Ireland)**
   (the region Alexa calls for Europe), **Create function**: name `ma-meteo`, runtime **Node.js 24.x**, default
   execution role. Then:
   - **Configuration → General configuration**: timeout **10 s**, memory **256 MB**.
   - **Add trigger → Alexa** (Alexa Skills Kit), skill ID verification on, paste the skill ID.
   - Copy the function **ARN** (`arn:aws:lambda:eu-west-1:…:function:ma-meteo`).
3. **AWS access key for GitHub**: in IAM, create a user `github-ma-meteo` with no console access and this inline
   policy (your ARN in `Resource`), then **Security credentials → Create access key** (use case: *Third-party service*):

   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow",
     "Action": ["lambda:UpdateFunctionCode", "lambda:UpdateFunctionConfiguration",
       "lambda:GetFunctionConfiguration", "lambda:GetFunction"],
     "Resource": "arn:aws:lambda:eu-west-1:ACCOUNT:function:ma-meteo" }] }
   ```
4. **Amazon developer token**: on a computer with Node.js, `npx ask-cli configure --no-browser`, open the URL it
   prints, sign in with the account of step 1, paste the code back, answer **No** to linking an AWS account. Then
   `grep -o '"refresh_token": *"[^"]*"' ~/.ask/cli_config` shows the refresh token (`Atzr|…`).
5. **GitHub secrets** (Settings → Secrets and variables → Actions → *Repository secrets*): `ASK_SKILL_ID`,
   `ASK_REFRESH_TOKEN`, `AWS_LAMBDA_ARN`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. Keep these values only there.
6. **Actions → Alexa skill → Run workflow** (branch main). The `deploy` job uploads the code to the function, then
   sends the manifest (endpoint = the function, APL interface) and the interaction model to the skill.
7. In the Alexa console, wait for the build to finish, then **Test** tab: **Development**, type « ouvre ma météo ».

After that, every change merged in main under `alexa-skill/` or `assets/js/` is deployed by the same workflow.

The skill stays in development: it is not published and only works on the Echo devices of the account that
created it. To show it every morning on an Echo Show, create an Alexa routine whose action is
« Compétences → Ma météo ».

## Maintenance

- Runtime: Node.js 24 (`nodejs24.x`; Node.js 24 is maintained until April 2028). The workflow switches the function to it
  when it runs on another runtime; with an IAM policy created before `lambda:UpdateFunctionConfiguration` was
  added, it only warns: add that action to the policy, or set the runtime by hand (Lambda → the function →
  **Code → Runtime settings → Edit** → Node.js 24.x).

- After a change in `assets/js/`, run `node alexa-skill/sync-site.mjs` and redeploy the `site/` folder:
  a test fails while the copies differ from the site.
- Tests: `npm install && npm test` in `lambda/`. `node live.mjs [city-id]` (network needed) prints what Alexa would
  say; the GitHub Action `skill.yml` runs both.
