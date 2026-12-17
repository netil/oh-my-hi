#!/usr/bin/env node
// @ts-check
// serve.mjs — local HTTP server for oh-my-hi dashboard.
//
// Serves output/ as static files and exposes two API endpoints backed by
// the SQLite snapshot written by generate-dashboard.mjs:
//   GET /api/meta         — data.json with usage arrays stripped + segment index
//   GET /api/usage?...    — queried usage payload from SQLite
//   GET /api/usage?format=csv|json&from=&to=&scope=
//                         — token-usage export download (see handleUsageExport)
//   GET /api/search?q=... — FTS5 full-text search over user prompts

import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { resolveOutputDir } from './paths.mjs';
import {
  buildExportRows, toCsv, parseDateParam, exportFilename, PRICING_FALLBACK,
} from './export.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
// Same resolver as generate-dashboard.mjs (OMH_OUTPUT_DIR override for tests).
const OUTPUT_DIR = resolveOutputDir(ROOT);
const LEGACY_DB_PATH = path.join(OUTPUT_DIR, 'oh-my-hi.sqlite');
const DATA_JSON = path.join(OUTPUT_DIR, 'data.json');
const CACHE_DIR = path.join(OUTPUT_DIR, 'cache');
const LOCK_FILE = path.join(CACHE_DIR, '.serve.json');

// Load the db module lazily — static file serving works even without SQLite.
let dbModule = null;
try {
  dbModule = await import('./db.mjs');
} catch (e) {
  console.warn('serve: SQLite unavailable —', e.message);
}

// Lazily opened monthly DB instances — keyed by '${year}-${month}'.
// Each entry is { db, ino }: the file's inode is captured at open time so that
// a recovery which unlinks+recreates the file at the same path (new inode)
// invalidates the stale handle instead of serving from the deleted inode.
const _monthlyDbs = new Map();
let _legacyDb = null;

/**
 * Return open DB instances that cover the given [fromMs, toMs] range.
 * Falls back to the legacy oh-my-hi.sqlite if no monthly DBs exist yet.
 */
function getDbsForRange(fromMs, toMs) {
  if (!dbModule) return [];
  let monthly;
  try { monthly = dbModule.listMonthlyDbs(OUTPUT_DIR); } catch { return []; }

  if (monthly.length === 0) {
    // Legacy fallback for pre-partitioned installs
    if (!fs.existsSync(LEGACY_DB_PATH)) return [];
    if (!_legacyDb) {
      try { _legacyDb = dbModule.openDb(LEGACY_DB_PATH); } catch (e) {
        console.warn('serve: could not open legacy DB —', e.message);
        return [];
      }
    }
    return [_legacyDb];
  }

  const dbs = [];
  for (const { year, month, path: p } of monthly) {
    const monthStart = Date.UTC(year, month - 1, 1);
    const monthEnd = Date.UTC(year, month, 1); // first ms of next month (exclusive)
    if (monthStart < toMs && monthEnd > fromMs) {
      const key = `${year}-${month}`;
      let ino = null;
      try { ino = fs.statSync(p).ino; } catch { /* file vanished since listing */ }
      const cached = _monthlyDbs.get(key);
      if (cached && (ino === null || cached.ino !== ino)) {
        // File was deleted/recreated underneath us (e.g. recoverIfCorrupt) — drop the handle.
        try { cached.db.close(); } catch { /* ignore */ }
        _monthlyDbs.delete(key);
      }
      if (ino === null) continue;
      if (!_monthlyDbs.has(key)) {
        try { _monthlyDbs.set(key, { db: dbModule.openDb(p), ino }); } catch { continue; }
      }
      dbs.push(_monthlyDbs.get(key).db);
    }
  }
  return dbs;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.mjs':  'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.ico':  'image/x-icon',
  '.gz':   'application/gzip',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function handleMeta(req, res) {
  if (!fs.existsSync(DATA_JSON)) {
    return sendJson(res, 503, { error: 'data_not_ready' });
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(DATA_JSON, 'utf-8'));
  } catch (e) {
    return sendJson(res, 500, { error: 'data_parse_failed', detail: e.message });
  }

  // Strip usage arrays — keep contextStats/dateRange metadata.
  const scopeData = {};
  for (const [scope, sdata] of Object.entries(data.scopeData || {})) {
    const { usage, ...rest } = sdata || {};
    scopeData[scope] = { ...rest, usage: {} };
  }

  // Scan cache/ for seg-*.json.gz segments.
  const segments = [];
  if (fs.existsSync(CACHE_DIR)) {
    try {
      for (const file of fs.readdirSync(CACHE_DIR)) {
        if (!/^seg-\d+\.json\.gz$/.test(file)) continue;
        const id = path.basename(file, '.json.gz');
        const from = parseInt(id.replace('seg-', ''), 10);
        if (!Number.isFinite(from)) continue;
        segments.push({ id, from, to: from + 86400000 });
      }
      segments.sort((a, b) => a.from - b.from);
    } catch { /* ignore */ }
  }

  sendJson(res, 200, { ...data, scopeData, _apiMode: true, segments });
}

/** Fallback: serve usage directly from data.json when SQLite is not yet ready. */
function handleUsageFallback(res, scope) {
  if (!fs.existsSync(DATA_JSON)) {
    return sendJson(res, 503, { error: 'data_not_ready' });
  }
  try {
    const data = JSON.parse(fs.readFileSync(DATA_JSON, 'utf-8'));
    const usage = data.scopeData?.[scope]?.usage;
    if (!usage) {
      return sendJson(res, 200, { tokenEntries: [], promptStats: [], skills: [], agents: [], mcpCalls: [], latencyEntries: [] });
    }
    sendJson(res, 200, usage);
  } catch (e) {
    sendJson(res, 500, { error: 'fallback_failed', detail: e.message });
  }
}

/** Pricing table for export cost estimates: build-time fetch (data.json) or fallback.
 *  Merges the fetched (Claude) feed over the fallback so OpenAI/Codex entries,
 *  which the Claude feed omits, are retained. */
function loadPricing() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_JSON, 'utf-8'));
    if (data.modelPricing) return { ...PRICING_FALLBACK, ...data.modelPricing };
  } catch { /* fall back */ }
  return PRICING_FALLBACK;
}

/**
 * GET /api/usage?format=csv|json — download token usage entries.
 * Filters:
 *   from / to — 'YYYY-MM-DD' (UTC day, inclusive) or epoch ms
 *   scope     — scope id (alias: project), default 'global'
 * Always responds 200 with a header row / empty array when no data matches.
 */
function handleUsageExport(req, res, url, format) {
  if (format !== 'csv' && format !== 'json') {
    return sendJson(res, 400, { error: 'bad_format', detail: 'format must be csv or json' });
  }
  const scope = url.searchParams.get('scope') || url.searchParams.get('project') || 'global';
  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  const from = parseDateParam(fromRaw, false);
  const to = parseDateParam(toRaw, true);
  if (fromRaw && from == null) return sendJson(res, 400, { error: 'bad_from', detail: 'use YYYY-MM-DD or epoch ms' });
  if (toRaw && to == null) return sendJson(res, 400, { error: 'bad_to', detail: 'use YYYY-MM-DD or epoch ms' });
  const fromMs = from ?? 0;
  const toMs = to ?? Number.MAX_SAFE_INTEGER;

  let entries = [];
  const dbs = dbModule ? getDbsForRange(fromMs, toMs) : [];
  if (dbs.length > 0) {
    try {
      entries = dbModule.queryTokenEntriesMultiDb(dbs, scope, fromMs, toMs);
    } catch (e) {
      return sendJson(res, 500, { error: 'query_failed', detail: e.message });
    }
  } else {
    // SQLite unavailable — fall back to data.json usage when present.
    try {
      const data = JSON.parse(fs.readFileSync(DATA_JSON, 'utf-8'));
      entries = (data.scopeData?.[scope]?.usage?.tokenEntries || [])
        .filter((e) => { const ts = Number(e.timestamp); return ts >= fromMs && ts <= toMs; });
    } catch { entries = []; }
  }

  const rows = buildExportRows(entries, scope, loadPricing());
  const filename = exportFilename(format);
  const body = format === 'csv' ? toCsv(rows) : JSON.stringify(rows);
  res.writeHead(200, {
    'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function handleUsage(req, res, url) {
  const format = url.searchParams.get('format');
  if (format != null) return handleUsageExport(req, res, url, format.toLowerCase());
  const scope = url.searchParams.get('scope') || 'global';
  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  // from/to are epoch ms; reject anything else rather than letting parseInt
  // turn junk into NaN (which silently matches no DB / no rows).
  if (fromRaw != null && !/^\d+$/.test(fromRaw)) return sendJson(res, 400, { error: 'bad_from', detail: 'from must be epoch ms' });
  if (toRaw != null && !/^\d+$/.test(toRaw)) return sendJson(res, 400, { error: 'bad_to', detail: 'to must be epoch ms' });
  const from = fromRaw != null ? parseInt(fromRaw, 10) : 0;
  const to = toRaw != null ? parseInt(toRaw, 10) : Number.MAX_SAFE_INTEGER;

  if (!dbModule) return handleUsageFallback(res, scope);

  const dbs = getDbsForRange(from, to);
  if (dbs.length === 0) return handleUsageFallback(res, scope);

  try {
    const payload = dbModule.queryUsageMultiDb(dbs, scope, from, to);
    sendJson(res, 200, payload);
  } catch (e) {
    sendJson(res, 500, { error: 'query_failed', detail: e.message });
  }
}

/**
 * GET /api/search?q=...&limit=N — full-text search over user prompts (FTS5).
 * Returns sessions grouped best-match-first; snippet highlights use the
 * \u0001/\u0002 sentinels the frontend converts to <mark> after HTML-escaping.
 */
function handleSearch(req, res, url) {
  if (!dbModule) return sendJson(res, 503, { error: 'search_unavailable' });
  const q = url.searchParams.get('q') || '';
  const limitRaw = parseInt(url.searchParams.get('limit') || '', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;
  try {
    const results = dbModule.searchPrompts(OUTPUT_DIR, q, { limit });
    sendJson(res, 200, { query: q, results });
  } catch (e) {
    sendJson(res, 500, { error: 'search_failed', detail: e.message });
  }
}

// Only the files the dashboard page actually loads are served. Everything else
// under output/ (db/*.sqlite, cache/, rescue/, data.json, …) holds raw usage and
// prompt data and is reachable only through the /api/* endpoints.
const STATIC_FILES = new Set(['/index.html', '/version.json']);
function isAllowedStatic(rel) {
  if (STATIC_FILES.has(rel)) return true;
  // /static/<file>: one level only, no nested paths
  return /^\/static\/[^/\\]+$/.test(rel);
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = pathname === '/' ? '/index.html' : decodeURIComponent(pathname); } catch { rel = null; } // malformed %-escape
  if (rel == null || !isAllowedStatic(rel)) {
    res.writeHead(404); res.end('not found'); return;
  }
  const filePath = path.normalize(path.join(OUTPUT_DIR, rel));
  // Path traversal guard
  if (!filePath.startsWith(OUTPUT_DIR + path.sep) && filePath !== OUTPUT_DIR) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  let stat;
  try { stat = fs.statSync(filePath); } catch { /* file not found */ }
  if (!stat || !stat.isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  // Use ETag + no-cache revalidation for all static assets so that local patches
  // (same version, changed content) are always picked up without a hard-refresh.
  // Browsers will send If-None-Match; we return 304 when the file hasn't changed.
  const etag = `"${stat.mtimeMs.toString(36)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache, must-revalidate' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache, must-revalidate',
    ETag: etag,
  });
  fs.createReadStream(filePath).pipe(res);
}

function handleOpen(req, res) {
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>oh-my-hi</title></head><body>
<script>
(function () {
  var base = location.protocol + '//' + location.host + '/';
  // Make this launcher tab become the named dashboard tab.
  // This avoids the duplicate-tab problem caused by window.open() creating a second tab
  // and window.close() being blocked (tabs opened by the OS cannot close themselves).
  window.name = 'oh-my-hi';
  window.location.replace(base);
}());
<\/script>
</body></html>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

/**
 * DNS-rebinding / cross-origin guard. The server binds to 127.0.0.1, but a
 * hostile page can still point its own hostname at 127.0.0.1 and read responses
 * as same-origin. Require a loopback Host for the port we are listening on, and
 * when the browser sends Origin, require it to match that Host.
 */
function isAllowedRequest(req) {
  const port = req.socket && req.socket.localPort;
  const host = req.headers.host || '';
  const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!allowedHosts.includes(host.toLowerCase())) return false;
  const origin = req.headers.origin;
  if (origin != null && origin.toLowerCase() !== `http://${host.toLowerCase()}`) return false;
  return true;
}

function requestHandler(req, res) {
  try {
    if (!isAllowedRequest(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    if (pathname === '/api/meta') return handleMeta(req, res);
    if (pathname === '/api/usage') return handleUsage(req, res, url);
    if (pathname === '/api/search') return handleSearch(req, res, url);
    if (pathname === '/open') return handleOpen(req, res);
    serveStatic(req, res, pathname);
  } catch (e) {
    // A malformed request (e.g. invalid percent-encoding → URIError) must not
    // crash the server — respond and keep serving.
    const badInput = e instanceof URIError || e instanceof TypeError;
    console.warn(`serve: ${badInput ? 'bad request' : 'request error'} ${req.url} —`, e.message);
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(badInput ? 400 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(badInput ? 'bad request' : 'internal server error');
  }
}

function writeLockFile(port) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    // root: the install this server runs from, so a newer build can tell it is stale
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ port, pid: process.pid, root: ROOT }));
  } catch { /* ignore */ }
}

function deleteLockFile() {
  try { fs.unlinkSync(LOCK_FILE); } catch { /* ignore */ }
}

// Chromium-based browsers that support AppleScript tab control on macOS.
const CHROMIUM_APPS = [
  'Google Chrome', 'Brave Browser', 'Microsoft Edge', 'Chromium',
  'Google Chrome Canary', 'Google Chrome Beta', 'Arc',
];

/**
 * On macOS, use AppleScript to focus an existing dashboard tab or open a new one.
 * Returns true on success, false if no supported browser is running or AppleScript fails.
 * Approach: same as Create React App / better-opn / Vite.
 */
function tryAppleScriptOpen(url) {
  if (process.platform !== 'darwin') return false;

  // Find the first Chromium browser that is currently running
  let browser = null;
  for (const app of CHROMIUM_APPS) {
    try {
      const r = spawnSync('osascript', ['-e', `tell application "System Events" to (name of processes) contains "${app}"`], { encoding: 'utf8', timeout: 2000 });
      if (r.stdout.trim() === 'true') { browser = app; break; }
    } catch { /* skip */ }
  }
  if (!browser) return false;

  // AppleScript: focus existing tab whose URL starts with `url`, else open a new tab.
  // Use loop counter for tab index — Chrome AppleScript doesn't expose `index of tab` directly.
  const script = `
tell application "${browser}"
  set theURL to "${url.replace(/"/g, '\\"')}"
  set found to false
  if (count of windows) > 0 then
    repeat with w in windows
      set tabCount to count of tabs of w
      repeat with i from 1 to tabCount
        set t to tab i of w
        if (URL of t) starts with theURL then
          set active tab index of w to i
          set index of w to 1
          activate
          set found to true
          exit repeat
        end if
      end repeat
      if found then exit repeat
    end repeat
  end if
  if not found then
    activate
    open location theURL
  end if
end tell`;

  const r = spawnSync('osascript', [], { input: script, encoding: 'utf8', timeout: 5000 });
  return r.status === 0;
}

function openBrowser(url) {
  // macOS + Chromium: AppleScript for reliable tab reuse (same approach as CRA/Vite/better-opn)
  if (tryAppleScriptOpen(url)) return;

  // Fallback: /open route uses window.name so the launcher tab navigates in-place
  const launchUrl = new URL('/open', url).href;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [launchUrl]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', launchUrl]]
    : ['xdg-open', [launchUrl]];
  // spawnSync reports a missing binary via r.error and a failed launch via status
  const r = spawnSync(cmd, args);
  if (r.error || r.status !== 0) console.log(`  → Open manually: ${url}`);
}

/**
 * Returns true when an oh-my-hi server is already listening on the given port.
 * Probes GET /api/meta and checks for application/json response — a fingerprint
 * specific to oh-my-hi's serve.mjs (generic servers won't match this path).
 */
function checkOmhRunning(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { hostname: '127.0.0.1', port, path: '/api/meta', timeout: 600 },
      (res) => {
        res.resume();
        resolve((res.headers['content-type'] || '').startsWith('application/json'));
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

const PREFERRED_PORT = 8282;
// All ports follow the XX-repeated pattern (XY+XY) to stay memorable.
// 8080/8888 omitted — too commonly used by other tools.
const FALLBACK_PORTS = [7979, 8181, 8383, 9191, 9292];

function listen(startPort = PREFERRED_PORT, { open = false } = {}) {
  const server = http.createServer(requestHandler);
  const portQueue = [startPort, ...FALLBACK_PORTS.filter(p => p !== startPort)];
  let portIndex = 0;

  const onListening = () => {
    const port = portQueue[portIndex];
    const url = `http://127.0.0.1:${port}`;
    writeLockFile(port);
    if (port !== PREFERRED_PORT) {
      console.log(`oh-my-hi: port ${PREFERRED_PORT} in use — serving → ${url}  (Ctrl+C to stop)`);
    } else {
      console.log(`oh-my-hi: serving → ${url}  (Ctrl+C to stop)`);
    }
    if (open) openBrowser(url);
  };

  const tryListen = () => {
    const port = portQueue[portIndex];
    server.once('error', async (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE') {
        const omhRunning = await checkOmhRunning(port);
        if (omhRunning) {
          // oh-my-hi is already serving on this port — reuse it instead of
          // switching to a fallback. No new process or browser tab needed.
          const url = `http://127.0.0.1:${port}`;
          console.log(`oh-my-hi: already running → ${url}`);
          process.exit(0);
        }
        if (portIndex < portQueue.length - 1) {
          portIndex++;
          tryListen();
        } else {
          console.error('serve: failed to bind —', err.message);
          process.exit(1);
        }
      } else {
        console.error('serve: failed to bind —', err.message);
        process.exit(1);
      }
    });
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  };
  tryListen();

  process.on('SIGINT', () => { deleteLockFile(); server.close(); process.exit(0); });
  process.on('SIGTERM', () => { deleteLockFile(); server.close(); process.exit(0); });

  return server;
}

// Invoked directly: node scripts/serve.mjs [--open]
// Compare via __filename (fileURLToPath) — import.meta.url percent-encodes spaces
// (e.g. "Mobile%20Documents") while process.argv[1] keeps the raw path.
if (__filename === path.resolve(process.argv[1])) {
  listen(PREFERRED_PORT, { open: process.argv.includes('--open') });
}

export { requestHandler, listen };
