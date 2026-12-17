// Source of the dashboard client script. templates/app/*.js are plain script
// fragments (no modules): the build joins them in filename order into one
// classic script, so they share one top-level scope exactly like the old
// single app.js. Filename prefixes (00-, 10-, ...) set the order.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Pure helper modules (templates/*.mjs) inlined before the fragments, dependencies first.
export const INLINED_MODULE_FILES = [
  'date-key.mjs',
  'pricing.mjs',
  'session-events.mjs',
  'context-example.mjs',
  'cost-projection.mjs',
  'canvas-bars.mjs',
  'regression.mjs',
  'health-score.mjs',
  'context-optimizer.mjs',
  'session-bookmarks.mjs',
  'cache-ttl.mjs',
  'anomaly.mjs',
  'overview-data.mjs',
];

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'app');

/** Absolute paths of the fragments, in load order. */
export function appPartFiles() {
  return fs.readdirSync(APP_DIR).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(APP_DIR, f));
}

/** The whole client script as one string. */
export function readAppSource() {
  return appPartFiles().map((f) => fs.readFileSync(f, 'utf-8')).join('');
}
