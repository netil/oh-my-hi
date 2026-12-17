import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { appPartFiles } from '../scripts/app-source.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUTPUT = process.env.OMH_OUTPUT_DIR || path.join(ROOT, 'output');

describe('Build', () => {
  // Snapshot output files immediately after the build so concurrent test runs
  // (e.g. cache.test.mjs deleting index.html) cannot cause ENOENT races.
  let buildSnapshot;
  let htmlSnapshot;
  let htmlMtime;
  before(() => {
    // OUTPUT is a fresh temp dir (test/setup.mjs): run the first-run build, then a
    // normal build so the --data-only run below starts from an established cache.
    for (const args of ['', '', '--data-only']) {
      execSync(`node scripts/generate-dashboard.mjs ${args}`, {
        cwd: ROOT,
        encoding: 'utf-8',
        timeout: 120000,
      });
    }
    buildSnapshot = JSON.parse(fs.readFileSync(path.join(OUTPUT, 'data.json'), 'utf-8'));
    const indexPath = path.join(OUTPUT, 'index.html');
    if (fs.existsSync(indexPath)) {
      htmlSnapshot = fs.readFileSync(indexPath, 'utf-8');
      htmlMtime = fs.statSync(indexPath).mtimeMs;
    }
  });

  it('should generate output/index.html', () => {
    assert.ok(htmlSnapshot != null, 'index.html should exist after build');
  });

  it('should generate output/data.json', () => {
    assert.ok(fs.existsSync(path.join(OUTPUT, 'data.json')));
  });

  it('should generate output/task-categories.json', () => {
    assert.ok(fs.existsSync(path.join(OUTPUT, 'task-categories.json')));
  });

  describe('data.json', () => {
    let data;

    before(() => {
      // Use the snapshot captured right after the build, not a fresh read
      // (guards against concurrent cache.test.mjs overwriting data.json)
      data = buildSnapshot;
    });

    it('should have scopes array', () => {
      assert.ok(Array.isArray(data.scopes));
      assert.ok(data.scopes.length > 0, 'at least 1 scope');
    });

    it('should have global scope with required fields', () => {
      const global = data.scopeData?.global;
      assert.ok(global, 'global scope exists');
      for (const key of ['skills', 'agents', 'plugins', 'hooks', 'memory', 'mcpServers', 'rules', 'principles', 'commands', 'teams', 'plans', 'todos']) {
        assert.ok(Array.isArray(global[key]), `global.${key} is array`);
      }
    });

    it('keeps per-item startup context estimates that add up to the totals', () => {
      const cs = data.scopeData?.global?.contextStats;
      assert.ok(Array.isArray(cs.items));
      const sum = (kind) => cs.items.filter(i => i.kind === kind).reduce((s, i) => s + i.tokens, 0);
      assert.equal(sum('skills'), cs.skillsDescTokens);
      assert.equal(sum('mcpServers'), cs.mcpToolsTokens);
      assert.equal(sum('principles'), cs.principlesTokens);
    });

    it('should not include usage arrays in data.json (SQLite is authoritative)', () => {
      // Usage data is stored in SQLite only — data.json is structural/config data.
      const usage = data.scopeData?.global?.usage;
      assert.ok(!usage || Object.keys(usage).length === 0, 'usage arrays must not be in data.json');
    });

    it('should have taskCategories with mapping and meta', () => {
      assert.ok(data.taskCategories, 'taskCategories exists');
      assert.ok(data.taskCategories.mapping, 'mapping exists');
      assert.ok(data.taskCategories.meta, 'meta exists');
    });

    it('should have generatedAt timestamp', () => {
      assert.ok(data.generatedAt);
      assert.ok(!isNaN(new Date(data.generatedAt).getTime()), 'valid ISO date');
    });

    it('should have configDir', () => {
      assert.ok(typeof data.configDir === 'string');
    });

    it('should have _devBuild flag when built from git repo', () => {
      // Test runs from the git repo, so _devBuild should be true
      assert.equal(data._devBuild, true);
    });

    it('should NOT have _firstRun flag in normal --data-only build', () => {
      // _firstRun is only set during the first full run (no cache)
      // After that, subsequent builds must not carry the flag
      assert.equal(data._firstRun, undefined, '_firstRun must be absent in cached builds');
    });

    it('should NOT have _partial flag in normal --data-only build', () => {
      assert.equal(data._partial, undefined, '_partial must be absent in full builds');
    });
  });

  describe('index.html', () => {
    let html;

    before(() => {
      // Use the snapshot captured right after the build (guards against
      // concurrent cache.test.mjs deleting output/index.html mid-suite).
      assert.ok(htmlSnapshot != null, 'index.html snapshot must exist');
      html = htmlSnapshot;
    });

    it('should be a valid HTML document', () => {
      assert.ok(html.startsWith('<!DOCTYPE html>'));
      assert.ok(html.includes('</html>'));
    });

    it('should have all placeholders replaced', () => {
      // __BB_JS__ and __BB_DARK_CSS__ may appear as minified variable names in inlined JS,
      // so we check for the template pattern with surrounding delimiters instead
      assert.ok(!html.includes('>__BB_CSS__<'), 'BB_CSS placeholder');
      assert.ok(!html.includes('>__STYLES__<'), 'STYLES placeholder');
      assert.ok(!html.includes('>__APP_JS__<'), 'APP_JS placeholder');
      assert.ok(!html.includes('__VERSION__'), 'VERSION placeholder');
    });

    it('should NOT have legacy data.js file (API-first architecture)', () => {
      assert.ok(!fs.existsSync(path.join(OUTPUT, 'data.js')), 'data.js should not exist');
      assert.ok(!fs.existsSync(path.join(OUTPUT, 'data-core.js')), 'data-core.js should not exist');
      assert.ok(!fs.existsSync(path.join(OUTPUT, 'data-usage.js')), 'data-usage.js should not exist');
    });

    it('should NOT load data via inline script src tags (API mode)', () => {
      assert.ok(!html.includes('src="data-core.js"'), 'should not have data-core.js script tag');
      assert.ok(!html.includes('src="data-usage.js"'), 'should not have data-usage.js script tag');
    });

    it('should reference static assets', () => {
      assert.ok(html.includes('src="/static/billboard.pkgd.min.js"'), 'billboard JS script tag');
      assert.ok(html.includes('href="/static/billboard.min.css"'), 'billboard CSS link tag');
      assert.ok(html.includes('href="/static/billboard-dark.min.css"'), 'billboard dark CSS link tag');
    });

    it('marks the pre-v4 cleanup done when there are no legacy rows', () => {
      // Otherwise every later build rescans all monthly DBs for legacy rows
      assert.ok(fs.existsSync(path.join(OUTPUT, 'cache', 'legacy-v4-purged')));
    });

    it('should have static directory with versioned files', () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
      const staticDir = path.join(OUTPUT, 'static');
      assert.ok(fs.existsSync(path.join(staticDir, `app-${pkg.version}.js`)), 'app-{version}.js');
      assert.ok(fs.existsSync(path.join(staticDir, `styles-${pkg.version}.css`)), 'styles-{version}.css');
      assert.ok(fs.existsSync(path.join(staticDir, 'billboard.pkgd.min.js')), 'billboard.pkgd.min.js');
      assert.ok(fs.existsSync(path.join(staticDir, '.bb-version')), '.bb-version marker');
      const appJs = fs.readFileSync(path.join(staticDir, `app-${pkg.version}.js`), 'utf-8');
      assert.ok(appJs.includes('renderContent'), 'app.js contains renderContent');
      // Loaded as a classic <script>: leftover module syntax would break the page
      assert.doesNotThrow(() => new Function(appJs), 'app.js parses as a classic script');
      const styles = fs.readFileSync(path.join(staticDir, `styles-${pkg.version}.css`), 'utf-8');
      assert.ok(styles.includes('--accent') || styles.includes('.sidebar'), 'styles.css contains CSS');
    });

    it('should contain version from package.json', () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
      assert.ok(html.includes(pkg.version));
    });
  });

  describe('needsHtmlRebuild — template mtime check', () => {
    const TEMPLATES = path.join(ROOT, 'templates');

    it('index.html should be newer than all template files after build', () => {
      assert.ok(htmlMtime != null, 'index.html mtime snapshot must exist');
      const outMtime = htmlMtime;
      for (const f of [...appPartFiles().map((p) => path.relative(TEMPLATES, p)), 'styles.css', 'dashboard.html']) {
        const tmplMtime = fs.statSync(path.join(TEMPLATES, f)).mtimeMs;
        assert.ok(outMtime >= tmplMtime,
          `index.html (${outMtime}) should be >= ${f} mtime (${tmplMtime})`);
      }
    });

    it('generate-dashboard.mjs should check template mtimes in needsHtmlRebuild', () => {
      const script = fs.readFileSync(path.join(ROOT, 'scripts', 'generate-dashboard.mjs'), 'utf-8');
      assert.ok(script.includes('needsHtmlRebuild'), 'needsHtmlRebuild function defined');
      assert.ok(script.includes('mtimeMs'), 'mtime comparison present');
      assert.ok(script.includes('appPartFiles()'), 'app fragments in template file list');
      assert.ok(script.includes("'styles.css'"), 'styles.css in template file list');
      assert.ok(script.includes("'dashboard.html'"), 'dashboard.html in template file list');
      const appSource = fs.readFileSync(path.join(ROOT, 'scripts', 'app-source.mjs'), 'utf-8');
      assert.ok(appSource.includes("'session-events.mjs'"), 'session-events.mjs in template file list');
      assert.ok(script.includes('INLINED_MODULE_FILES'), 'inlined module list used by the build');
    });
  });

  describe('dev vs plugin build mode', () => {
    const scriptPath = path.join(ROOT, 'scripts', 'generate-dashboard.mjs');
    let script;
    before(() => { script = fs.readFileSync(scriptPath, 'utf-8'); });

    it('detects dev build from .git + package.json name', () => {
      assert.ok(script.includes('IS_DEV_BUILD'), 'dev mode flag defined');
      assert.ok(script.includes("'.git'"), 'checks .git directory');
      assert.ok(script.includes("'oh-my-hi'"), 'checks package.json name');
    });

    it('forces HTML rebuild when IS_DEV_BUILD is true', () => {
      // needsHtmlRebuild must short-circuit to true in dev mode so template
      // edits always reflect in the output without mtime bookkeeping.
      assert.ok(
        /if\s*\(\s*IS_DEV_BUILD\s*\)\s*return\s+true/.test(script),
        'dev mode bypasses mtime shortcut'
      );
    });

    it('prints a [dev] marker in console output when running from source', () => {
      assert.ok(script.includes("[dev]"), 'dev marker string present');
    });
  });
});
