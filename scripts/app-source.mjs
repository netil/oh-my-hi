// Source of the dashboard client script. templates/app/*.js are plain script
// fragments (no modules): the build joins them in filename order into one
// classic script, so they share one top-level scope exactly like the old
// single app.js. Filename prefixes (00-, 10-, ...) set the order.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'app');

/** Absolute paths of the fragments, in load order. */
export function appPartFiles() {
  return fs.readdirSync(APP_DIR).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(APP_DIR, f));
}

/** The whole client script as one string. */
export function readAppSource() {
  return appPartFiles().map((f) => fs.readFileSync(f, 'utf-8')).join('');
}
