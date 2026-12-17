  // ── Data state ──
  // Populated by tryApiInit() via /api/meta. No embedded data files.
  let DATA = { scopes: [], scopeData: {}, _usageReady: false };

  // ── API-based data loading ──
  async function tryApiInit() {
    const overlay = document.getElementById('loading-overlay');
    try {
      const res = await fetch('/api/meta', { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`/api/meta returned ${res.status}`);
      const meta = await res.json();
      Object.assign(DATA, meta);
      DATA._apiMode = true;
      DATA._usageReady = false;

      // Fetch usage for the initial period/scope.
      const range = computeCurrentPeriodRange();
      if (range) {
        const scope = currentScope || 'global';
        await fetchUsageForPeriod(scope, range.from, range.to);
      }
    } catch (e) {
      console.error('[oh-my-hi] Failed to load data from server:', e.message);
      throw e;
    } finally {
      if (overlay) overlay.remove();
    }
  }

  // ── i18n ──
  // All locales (en + system locale) injected at build time.
  const I18N = {};
  if (typeof __LOCALE__ !== 'undefined' && __LOCALE__._lang) {
    I18N[__LOCALE__._lang] = __LOCALE__;
  }
  I18N.en = (typeof __EN__ !== 'undefined') ? __EN__ : {};

  let systemLocale = (DATA.systemLocale || 'en').substring(0, 2);
  let currentLang = localStorage.getItem('harness-lang') || (I18N[systemLocale] ? systemLocale : 'en');

  // ── Dark mode ──
  function setBbDarkTheme(enabled) {
    const el = document.getElementById('bb-dark-theme');
    if (el) el.disabled = !enabled;
  }

  (function initTheme() {
    const stored = localStorage.getItem('harness-theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    let theme = stored || (prefersDark ? 'dark' : 'light');
    if (theme === 'dark') {
      document.body.classList.add('dark');
      setBbDarkTheme(true);
    }
    // Follow OS preference changes while the user has not made an explicit choice
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (localStorage.getItem('harness-theme')) return; // explicit user choice wins
      const isDark = e.matches;
      document.body.classList.toggle('dark', isDark);
      setBbDarkTheme(isDark);
      const themeBtn = document.getElementById('theme-toggle');
      if (themeBtn) themeBtn.textContent = isDark ? '☀️' : '🌙';
    });
  })();

  function t(key) {
    const args = Array.from(arguments).slice(1);
    // `in` check so an intentionally empty translation ('') is honored instead of
    // falling back to the raw key name.
    const dict = I18N[currentLang] && key in I18N[currentLang] ? I18N[currentLang] : I18N.en;
    let str = key in dict ? dict[key] : key;
    args.forEach((a, i) => { str = str.replace('{' + i + '}', a); });
    if (str.indexOf('{{') !== -1) {
      str = str.replace(/\{\{configDir\}\}/g, DATA.configDir || '');
    }
    return str;
  }

  // Provider-aware translate: under a Codex scope, prefer a `{key}Codex` variant
  // when one exists, else fall back to the base key. Lets tool-specific wording
  // (AGENTS.md vs CLAUDE.md, OpenAI vs Anthropic, …) reuse the same call sites.
  function tp(key) {
    const args = Array.from(arguments).slice(1);
    if (scopeProvider(currentScope) === 'codex') {
      const ck = key + 'Codex';
      if ((I18N[currentLang] && I18N[currentLang][ck]) || I18N.en[ck]) {
        return t.apply(null, [ck].concat(args));
      }
    }
    return t.apply(null, [key].concat(args));
  }

  // ── Constants ──
  const CATEGORIES = [
    { key: 'configFiles', i18nKey: 'catConfigFiles', icon: '📄', color: '#059669' },
    { key: 'skills', i18nKey: 'catSkills', icon: '🧠', color: 'var(--color-skills)' },
    { key: 'agents', i18nKey: 'catAgents', icon: '🤖', color: 'var(--color-agents)' },
    { key: 'plugins', i18nKey: 'catPlugins', icon: '📦', color: 'var(--color-plugins)' },
    { key: 'hooks', i18nKey: 'catHooks', icon: '🪝', color: 'var(--color-hooks)' },
    { key: 'memory', i18nKey: 'catMemory', icon: '💾', color: 'var(--color-memory)' },
    { key: 'mcpServers', i18nKey: 'catMcpServers', icon: '🔌', color: 'var(--color-mcp)' },
    { key: 'rules', i18nKey: 'catRules', icon: '📏', color: 'var(--color-rules)' },
    { key: 'principles', i18nKey: 'catPrinciples', icon: '📐', color: 'var(--color-principles)' },
    { key: 'commands', i18nKey: 'catCommands', icon: '⌨️', color: '#6366f1' },
    { key: 'teams', i18nKey: 'catTeams', icon: '👥', color: '#ea580c' },
    { key: 'plans', i18nKey: 'catPlans', icon: '📋', color: '#0891b2' },
    { key: 'todos', i18nKey: 'catTodos', icon: '✅', color: '#16a34a' },
  ];
  // Dynamic label getter
  function getCatLabel(cat) { return t(cat.i18nKey) || cat.key; }

  const CATEGORY_COLOR_MAP = {};
  CATEGORIES.forEach((c) => { CATEGORY_COLOR_MAP[c.key] = c.color; });

  const CATEGORY_ICON_MAP = {};
  CATEGORIES.forEach((c) => { CATEGORY_ICON_MAP[c.key] = c.icon; });

  // ── State ──
  let currentScope = localStorage.getItem('harness-scope') || 'global';
  // Active tool filter: a concrete provider ('claude' | 'codex'). Controls which
  // scopes appear in the selector (C). Resolved to a valid value in init().
  let currentProvider = localStorage.getItem('harness-provider') || 'claude';
  let currentView = 'overview';
  let currentDetail = null;
  let currentPeriod = parseInt(localStorage.getItem('harness-period') || '30');
  // -1 means a custom date range was active, but customDateRange is not
  // persisted across page loads. Reset to 30d to avoid invalid calculations.
  if (currentPeriod < 0) { currentPeriod = 30; localStorage.setItem('harness-period', '30'); }
  let customDateRange = null; // { start: Date, end: Date }
  const expandedCategories = {};
  // Sidebar progressive rendering: categories with more children than
  // SIDEBAR_ITEM_LIMIT are truncated to the first N entries on first expand,
  // with a "show all" footer. Large skill/agent lists (500+) used to dump
  // hundreds of DOM nodes at once on expand — this caps the initial cost and
  // lets users opt-in via click (or use search, which always shows all hits).
  const SIDEBAR_ITEM_LIMIT = 50;
  const sidebarShowAll = new Set();
  let searchQuery = '';
  let activeInsightSource = 'all';
  let tokenBudget = null;
  try { tokenBudget = JSON.parse(localStorage.getItem('harness-budget') || 'null'); } catch (e) { /* ignore corrupt value */ }
  let currentSessionId = null;
  let pendingContextSid = null;
  // Sub-path for the context explorer page ('' | 'session' | '<sessionId>').
  // Lifted to module scope so getHash() / pushState() see it and don't overwrite
  // the URL on the initial render.
  let contextSubPath = '';
  let compareMode = localStorage.getItem('harness-compare') === 'true';
  const breakdownExpandedTypes = new Set();
  let sidebarCollapsed = localStorage.getItem('harness-sidebar-collapsed') === '1';
  let sidebarAutoCollapsed = false;

  // ── DOM refs ──
  const scopeSelect = document.getElementById('scope-select');
  const providerFilter = document.getElementById('provider-filter');
  const searchInput = document.getElementById('search');
  const sidebarNav = document.getElementById('sidebar-nav');
  const content = document.getElementById('content');

