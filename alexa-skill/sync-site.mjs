// Copies the site modules used by the skill into lambda/site/: the Alexa-hosted skill only deploys
// the lambda folder. Run after changing assets/js: node alexa-skill/sync-site.mjs
// (a test of the skill fails while the copies differ from the site).
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const SITE_MODULES = ['api.js', 'config.js', 'forecast.js', 'history.js', 'models.js', 'stations.js', 'weather.js'];

const here = dirname(fileURLToPath(import.meta.url));
export const SOURCE_DIR = join(here, '..', 'assets', 'js');
export const COPY_DIR = join(here, 'lambda', 'site');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(COPY_DIR, { recursive: true });
  for (const f of SITE_MODULES) await copyFile(join(SOURCE_DIR, f), join(COPY_DIR, f));
  await writeFile(join(COPY_DIR, 'package.json'), '{ "type": "module" }\n');
  console.log(`${SITE_MODULES.length} modules copied to ${COPY_DIR}`);
}
