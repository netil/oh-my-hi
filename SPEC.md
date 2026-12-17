# oh-my-hi — Specification

## Overview

Claude Code & Codex harness dashboard generator. Invoked as the `/omh` skill in
Claude Code, or as a standalone CLI (`npx oh-my-hi`). Each tool is discovered by
its config directory (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`); a tool whose directory
is absent is skipped, and present tools appear side by side via the scope
selector. Usage is tagged by provider so tokens, cost, sessions, and structure
are shown per tool with tool-correct pricing and wording.
Parses harness configuration and usage data, stores results in SQLite, and serves an interactive dashboard via a local HTTP server.

## Directory Structure

```
oh-my-hi/
├── SKILL.md                     # Skill definition (invoked as /omh)
├── spec.md                      # This file
├── scripts/
│   ├── generate-dashboard.mjs   # Main entry point
│   ├── db.mjs                   # SQLite helper (openDb, upsertUsage, schema migrations)
│   ├── serve.mjs                # Local HTTP server (port 8282, /api/meta, /api/usage)
│   ├── paths.mjs                # Output directory resolver + migration from older versions
│   ├── auto-update.mjs          # Self-update decision, Stop hook repoint, install lookup
│   └── parsers/
│       ├── agents.mjs           # agents/*.md (frontmatter)
│       ├── commands.mjs         # commands/*.md (frontmatter)
│       ├── config-files.mjs     # CLAUDE.md, AGENTS.md, settings.json
│       ├── frontmatter.mjs      # Shared YAML frontmatter parser
│       ├── hooks.mjs            # settings.json hooks section
│       ├── mcp-servers.mjs      # .claude.json, mcp.json (env values masked)
│       ├── memory.mjs           # projects/*/memory/*.md (excludes MEMORY.md)
│       ├── plans.mjs            # plans/*.md (plain markdown)
│       ├── plugins.mjs          # installed_plugins.json + settings.json
│       ├── rules.mjs            # rules/*.md, principles/*.md (no frontmatter)
│       ├── scopes.mjs           # Global + project scope detection
│       ├── skills.mjs           # skills/*/SKILL.md + plugin cache
│       ├── teams.mjs            # teams/*/config.json
│       ├── todos.mjs            # todos/*.json
│       └── usage.mjs            # history.jsonl + transcripts
├── templates/
│   ├── dashboard.html           # HTML shell with placeholders
│   ├── styles.css               # All CSS
│   ├── app/*.js                 # Frontend JS fragments, joined in filename order (scripts/app-source.mjs)
│   ├── session-events.mjs       # Pure Context Explorer session helpers (testable)
│   ├── context-example.mjs      # EXAMPLE_EVENTS, EXAMPLE_GATES, KIND_META constants
│   ├── cost-projection.mjs      # Month-end cost projection (projectMonthEnd, testable)
│   ├── canvas-bars.mjs          # Stacked/session bar layout + log-scale helpers (testable)
│   ├── regression.mjs           # Week-over-week regression detection (testable)
│   ├── date-key.mjs             # Local calendar-day keys (dateKey, tsDateKey)
│   ├── overview-data.mjs        # Overview series: daily calls, 7x24 activity, harness item rows
│   ├── pricing.mjs              # Model pricing table + cost formula (browser and Node)
│   ├── work-types.json          # Task category schema (25 types)
│   └── locales/
│       ├── en.json              # English locale (base)
│       └── ko.json              # Korean locale
└── output/                      # Generated artifacts. Dev checkout: <repo>/output.
                                 # Marketplace install: plugins/data/oh-my-hi-<marketplace>/ (survives updates)
    ├── data.json                # Raw data (API source of truth + /api/meta base)
    ├── db/
    │   └── {year}/
    │       └── {year}-MM.sqlite  # Monthly-partitioned SQLite DBs (token_entries, prompt_entries, skill_usage, agent_usage, mcp_calls, latency_entries)
    ├── index.html               # Dashboard shell (CSS+JS+locales, fetches data via HTTP API)
    ├── cache/
    │   ├── mtime-index.json     # File path → mtime mapping (relative paths)
    │   ├── base-*.json.gz       # Compacted cache (after 50 segments)
    │   ├── seg-*.json.gz        # Incremental cache segments
    │   ├── .serve.json          # Lock file: running server PID + URL
    │   ├── .update-check        # Latest-version check cache (12h TTL)
    │   ├── .auto-update.json    # Self-update state: disabled flag, last attempt, last update
    │   └── legacy-v4-purged     # Marker: pre-v4 usage rows already replaced
    └── pending/
        └── *.json               # Lightweight mode deltas (plain JSON)
```

## CLI Parameters

| Parameter | Description |
|-----------|-------------|
| `/omh` | Full build: parse data → build web-ui → open/refresh browser |
| `--data-only` | Lightweight data collection — parse changed files, update data.json + SQLite (skip full build) |
| `--enable-auto` | Register Stop hook for auto-rebuild on session end |
| `--disable-auto` | Remove Stop hook |
| `--update` | Check for the latest version (GitHub tags, npm fallback) and install it now |
| `--status` | Show auto-refresh hook and auto-update status |
| `--enable-auto-update` | Install new releases automatically (default) |
| `--disable-auto-update` | Stop installing new releases automatically |
| `<path> [path...]` | Include only specified project paths |
| `--help` | Show help |

## Build Pipeline

```
Full mode (/omh):
  1. Detect scopes (global + projects)
  2. Open monthly SQLite DBs (`output/db/{year}/{year-MM}.sqlite`) — degrades gracefully if unavailable
  3. Load cache segments + merge pending files
  3b. Startup integrity check: `recoverIfCorrupt` verifies mtime-index against monthly DB files; `scanTranscriptMonths` detects transcript months not covered by any DB
  4. Parse changed transcript files (incremental via mtime/size cache)
  5. Save cache segment (gzipped, append-only) + mtime index
  6. Build task categories (description-based classification → task-categories.json)
  7. Generate data.json + sync to SQLite (upsertUsage per scope)
  8. Generate index.html (only on version change or first run):
     - dashboard.html template + __STYLES__ + __APP_JS__ + __LOCALE_DATA__ + billboard.js
     - __APP_JS__ = inlined .mjs modules (session-events, context-example) + app/*.js
     - No embedded data; app.js calls /api/meta + /api/usage at runtime
  9. Spawn/reuse local HTTP server (serve.mjs, lock file: cache/.serve.json)
 10. Async update check (24h cache)

Lightweight mode (--data-only, Stop hook):
  1. Load mtime-index.json (~34KB) for change detection
  2. Parse only changed transcript files
  3. Save pending file (plain JSON, no gzip)
  4. Merge into data.json + sync changes to SQLite
  5. Rebuild index.html only if missing or version changed
  6. Run deferred data.json → SQLite migration if needed
```

### Dev vs Plugin Build Mode

`scripts/generate-dashboard.mjs` detects whether it's running from a source
checkout or from the plugin cache:

- **Dev build** — script's ROOT has `.git` and `package.json.name === 'oh-my-hi'`.
  `needsHtmlRebuild()` always returns true (template edits reflect immediately),
  and `[dev]` is printed to the console.
- **Plugin build** — default for `/omh` runs from `~/.claude/plugins/cache/...`.
  Uses the optimized mtime shortcut for HTML reuse.

Tests force plugin mode with `OMH_BUILD_MODE=plugin` in the subprocess env
where they need to exercise the optimized path.

## Data Sources (13 parsers)

| Parser | Source | Key Fields |
|--------|--------|------------|
| config-files | CLAUDE.md, AGENTS.md, settings.json | name, body, jsonContent, jsonStats |
| skills | skills/*/SKILL.md + plugins/cache | name, description, version, argument-hint, allowed-tools, plugin |
| agents | agents/*.md | name, description, model |
| plugins | installed_plugins.json + settings.json | name, marketplace, version, enabled, author |
| hooks | settings.json hooks | event, matcher, commands |
| memory | projects/*/memory/*.md | name, description, type, scope |
| mcpServers | .claude.json, mcp.json | name, command, args, envKeys (values masked) |
| rules | rules/*.md | name, body (no frontmatter) |
| principles | principles/*.md | name, body (no frontmatter) |
| commands | commands/*.md | name, description, allowed-tools |
| teams | teams/*/config.json | name, description, memberList (name, agentType, model, prompt, color, cwd) |
| plans | plans/*.md | name, body |
| todos | todos/*.json | name, total, pending, completed |

### Usage Parser (usage.mjs)

Parses `history.jsonl` and transcript files under `projects/`. Supports two layouts: flat (`{project}/{uuid}.jsonl`) and session-subdir (`{project}/{sessionId}/subagents/*.jsonl`) introduced in newer Claude Code versions.

| Output | Source | Notes |
|--------|--------|-------|
| commands | history.jsonl | Filters built-in commands (20 types), file paths |
| skills | transcript tool_use (name=Skill) | Extracted from input.skill |
| agents | transcript tool_use (name=Agent) | From input.subagent_type or input.description |
| mcpCalls | transcript tool_use (name=mcp__*) | Server name from between `__` delimiters |
| tokenEntries | transcript assistant.usage | input/output/cache tokens, model, context attribution |
| promptStats | transcript human messages | charLen (text character count) |
| latencyEntries | human→assistant timestamp diff | 0–600,000ms range, per session |

**Token context attribution**: Tracks most recently active context per session (`skill` / `agent` / `mcp` / `tool` / `general`) and attaches it to each token entry.

## Task Categories

Built at build time in `generate-dashboard.mjs`. Persisted in `task-categories.json`.

**Classification priority**:
1. `task-categories.json` existing entry → preserved (user edits survive)
2. Built-in tool name → structural mapping (Edit→code-edit, Bash→execution, etc.)
3. Skill/agent description + name → keyword matching against category seeds
4. Fallback → `other`

**Categories** (25): code-edit, code-search, execution, review, planning, docs, browser, workflow, team, config, general, refactor, test, git, frontend, backend, database, devops, security, data, research, i18n, comms, pm, other

## i18n

- **Base language**: English (`locales/en.json`, externalized)
- **Korean**: `locales/ko.json` (shipped with project)
- **Other locales**: Auto-generated English template on first build if locale file missing
- **Build injection**: System locale detected → `locales/{locale}.json` loaded → injected as `__LOCALE_DATA__` with `_lang` field
- **Runtime**: `t()` function checks `I18N[currentLang]` → falls back to `I18N.en`
- **Template variables**: `{{configDir}}` → `DATA.configDir` (replaced at runtime by `t()`)

## Browser Open/Refresh

| OS | Tab Reuse | Open |
|----|-----------|------|
| macOS + Chromium | AppleScript: scan all tabs for URL starting with dashboard base → focus tab + bring window to front; if not found → `open location <url>` in the running browser | `/open` route fallback |
| macOS + other browsers | — | `/open` route: sets `window.name = 'oh-my-hi'`, navigates launcher tab to dashboard via `window.location.replace` |
| Windows | — | `start ""` → `/open` route |
| Linux | — | `xdg-open` → `/open` route |

## Dashboard Pages

| Page | Hash | Content |
|------|------|---------|
| Harness Overview | `#overview` | Control panel: KPI strip (calls for the period; tokens, sessions, cost for 7 days; health score; context budget) with sparklines, daily calls (agents + skills, spike days shaded), "to check" list (spikes, regressions, weak health factors, lint), health score factors, context budget, 7x24 activity with tooltips, harness items table (kind chips, unused / context filters, hover summary, click to detail) |
| Token Overview | `#tokens` | Token stats, model distribution donut, trend chart, activity heatmap, task category bar, tool context bar, model table, insights |
| Token: Cost | `#tokens-cost` | Cost cards, budget config + progress bars, cost trend charts (daily/weekly/monthly with budget grid lines), cost formula |
| Token Breakdown | `#breakdown` | Startup context cost (CLAUDE.md + skills + principles + MCP × session count, period comparison), type bar chart (skill/agent/MCP/tool/conversation), Top 5 per type, expandable accordion per type |
| Prompt | `#tokens-prompt` | Prompt stats, response latency, hourly distribution, cache efficiency + tips |
| Session | `#tokens-session` | Session stats, top sessions table (clickable) |
| Session Detail | `#session/{id}` | Session stat cards, models/skills/agents/MCP badges, activity timeline table |
| Context Explorer | `#context` | Interactive simulator of what fills the context window during a session. Defaults to Real session mode. Two modes: `Real session` (`#context/{sessionId}` or `#context/session`) — replays actual session token usage with per-turn delta/cumulative, auto-scaling 200K↔1M budget, 3-state terminal visibility eye icons; `Example` — scripted 36-step scenario using real startup measurements. Canvas bar + virtual scroll timeline for performance. |
| Structure | `#structure` | Component flow SVG, file tree |
| Help | `#help` | Context Explorer guide, token/usage reference, parameters table, data parsing reference |
| Category Overview | `#{categoryKey}` | Total count, usage stats, all items list |
| Detail View | `#{categoryKey}/{name}` | Per-item detail (varies by category) |

## Sidebar Categories (13)

Dynamically shown — hidden when item count is 0.

configFiles, skills, agents, plugins, hooks, memory, mcpServers, rules, principles, commands, teams, plans, todos

## Key Architectural Decisions

1. **HTTP server + API**: `serve.mjs` runs a local HTTP server (port 8282) reused across builds via a lock file (`cache/.serve.json`). Serves `index.html` statically and exposes `/api/meta` (data.json minus usage arrays) and `/api/usage` (SQLite query by scope + time range). No `file://` protocol.
2. **API-based data loading**: `app.js` calls `tryApiInit()` → `GET /api/meta` at startup to load scopes and metadata. Usage data is fetched on demand via `fetchUsageForPeriod(scope, from, to)` when the user switches scope or period. No embedded DATA variable.
3. **SQLite backend**: `db.mjs` uses monthly-partitioned files (`output/db/{year}/{year-MM}.sqlite`). Tables: `token_entries`, `prompt_entries`, `skill_usage`, `agent_usage`, `mcp_calls`, `latency_entries`. Each entry is routed to the DB for the month its timestamp falls in. Written by `appendUsageMonthly()` on every build/data-only run. Queried by `serve.mjs` for `/api/usage` across the relevant month DBs. SQLite is additive — failures degrade gracefully to JSON-only mode.
4. **Incremental cache**: Transcript parse results cached as gzipped segments (append-only). Only changed files are re-parsed. Compaction merges segments when count exceeds 50.
5. **Lightweight mode**: `--data-only` (Stop hook) uses a mtime-index for change detection without loading full cache. Writes plain JSON pending files, merges into `data.json`, and syncs changes to SQLite.
6. **Persistent category mapping**: `task-categories.json` auto-generated at every build from `work-types.json` schema.
7. **Self-update**: `/omh` and the Stop-hook refresh spawn a detached check (GitHub tags, npm fallback; at most every 12h). A marketplace install with a newer release runs `claude plugin marketplace update` + `claude plugin update`, confirms the new version in `installed_plugins.json`, repoints the Stop hook, and records the result in `cache/.auto-update.json`; the next `/omh` announces it once. Skipped in CI, for dev / npm installs, when the user opted out, and when `DISABLE_UPDATES` / `DISABLE_AUTOUPDATER` / `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is set (unless `FORCE_AUTOUPDATE_PLUGINS`). A failed version is retried after 24h.
7a. **Persistent output for installs**: Claude Code replaces a plugin's version directory on update and deletes it 14 days later, so `paths.mjs` puts a marketplace install's output in `plugins/data/<id>/` (`${CLAUDE_PLUGIN_DATA}`). The first run copies the newest older version's `db/` and `cache/` (WAL included, source left in place). A server whose lock file names another install directory is replaced on the next build, without opening a new tab.
8. **Server lock file reuse**: `cache/.serve.json` stores the running server's PID and URL. On subsequent builds, the generator checks if the process is still alive before spawning a new one. On macOS + Chromium, AppleScript focuses an existing tab by URL match or opens a new one; other platforms use the `/open` launcher route.
9. **`version.json`**: written alongside every `writeDataJs` call (`{ generatedAt }`). Served with `no-store`. The dashboard polls it every 30 s to detect data updates and show a refresh banner without requiring a manual reload.
9. **Pure modules prepended to `app.js`**: `session-events.mjs`, `context-example.mjs`, `cost-projection.mjs`, `canvas-bars.mjs`, and `regression.mjs` are authored as ESM for unit-testability. The generator strips `export` keywords and prepends them to `app.js` so symbols land in the same script scope. Source of truth lives in the `.mjs` files — never edit the inlined copies.
10. **Week-over-week regression anchored to today**: regression detection (F5) always uses `Date.now()` as the anchor, independent of the sidebar period filter. The card shows explicit dates (`직전 7일 03.28~04.04 / 최근 7일 04.04~04.11`) to avoid confusion with the filter.
10. **Auto log-scale for wide-range data**: `computeBarScale()` switches bar widths from linear to logarithmic when `max/min > 100` so small rows stay visible (applies to `#tokens` where cache dwarfs input/output). The `%` column always shows the real linear share.
