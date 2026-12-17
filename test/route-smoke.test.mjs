// route-smoke.test.mjs — load the real dashboard.html + app.js in jsdom with an
// empty-but-valid /api/meta, visit each hash route, and fail on any uncaught
// error or console.error. Catches render-time exceptions that the string-based
// tests in web-ui.test.mjs cannot see.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { readAppSource, INLINED_MODULE_FILES } from '../scripts/app-source.mjs';

// jsdom needs a recent Node (see its engines). On an older Node, skip this
// file instead of failing the whole run.
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('jsdom')); } catch { /* skipped below */ }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = (f) => fs.readFileSync(path.join(ROOT, 'templates', f), 'utf-8');

// Mirror writeHtml(): inline the pure .mjs helpers (same shared list as the
// build) in front of the app fragments, with exports/imports stripped.
const strip = (src) => src.replace(/^import\s.*from\s+'\.\/[^']+';\n/gm, '').replace(/^export\s+/gm, '');
const APP_JS = INLINED_MODULE_FILES.map((f) => strip(T(f))).join('\n') + '\n' + readAppSource().replace(/__VERSION__/g, '"test"');

const ROUTES = [
  'overview', 'tokens', 'tokens-cost', 'tokens-prompt', 'tokens-session',
  'structure', 'insights', 'context', 'help',
  // Detail routes for ids that do not exist: the not-found path must still render.
  'session/none', 'skills', 'skills/none',
];

// Billboard needs canvas/SVG layout that jsdom lacks; charts are not under test.
const BB_STUB = `window.bb = { generate: () => ({ destroy() {}, resize() {}, load() {}, unload() {}, flush() {}, data: () => [], config() {} }) };
window.bb.version = 'stub';`;

function boot() {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.detail?.message || e.message)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

  const en = JSON.parse(T('locales/en.json'));
  const html = T('dashboard.html')
    .replace(/<script src="\/static\/[^"]*"><\/script>/g, '')
    .replace('__EN_DATA__', JSON.stringify(en))
    .replace('__LOCALE_DATA__', 'null')
    .replace(/__VERSION__/g, 'test');

  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://127.0.0.1:8282/', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  const json = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  w.fetch = (url) => {
    if (String(url).startsWith('/api/meta')) {
      return json({ scopes: [{ id: 'global', name: 'global' }], scopeData: {}, configDir: '/tmp/x', generatedAt: new Date().toISOString(), version: 'test' });
    }
    return json({});
  };
  w.scrollTo = () => {};
  w.Element.prototype.scrollTo = () => {};
  // jsdom has no canvas: hand out a no-op 2D context so canvas charts can draw.
  const ctx = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 0 }) : ctx), apply: () => ctx, set: () => true });
  w.HTMLCanvasElement.prototype.getContext = () => ctx;
  w.eval(BB_STUB);
  // `let` would be scoped to this eval only; window properties reach app.js.
  w.__EN__ = en;
  w.__LOCALE__ = {};
  w.eval(APP_JS);
  return { dom, errors };
}

const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));

describe('route smoke (jsdom)', { skip: !JSDOM && 'jsdom is not available on this Node' }, () => {
  let dom, errors;
  // Async render failures surface as Node-level unhandled rejections, not jsdomError.
  const onRejection = (e) => errors.push('unhandledRejection: ' + (e?.message || e));
  before(async () => {
    process.on('unhandledRejection', onRejection);
    try { ({ dom, errors } = boot()); } catch (e) { console.log(e.stack); throw e; }
    await tick(300);
  });
  after(() => { process.off('unhandledRejection', onRejection); dom.window.close(); });

  it('boots and renders the sidebar and content', () => {
    assert.deepEqual(errors, []);
    assert.ok(dom.window.document.getElementById('sidebar-nav').children.length > 0, 'sidebar populated');
  });

  for (const r of ROUTES) {
    it(`renders #${r} without errors`, async () => {
      errors.length = 0;
      dom.window.location.hash = '#' + r;
      await tick();
      assert.deepEqual(errors, []);
      assert.ok(dom.window.document.getElementById('content').innerHTML.length > 0, `#${r} produced content`);
    });
  }
});
