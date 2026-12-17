  // ── Context Window Explorer ──
  // Ported from https://code.claude.com/docs/en/context-window (interactive simulation).
  // Single source of truth for events/gates/meta; renders via innerHTML and updates via closure state.
  function renderContextExplorer() {
    const MAX = 200000;        // standard Claude Code context window
    const BIG_MAX = 1000000;   // 1M-context models (Opus/Sonnet 4.6 [1m])
    const STARTUP_END = 0.2;

    // Pull real environment stats (from computeContextStats in the build script).
    // For any event marked with `statKey`, we override the illustrative default
    // with the measured value. Zero-valued stats still get shown (they are informative).
    const stats = getScopeData().contextStats || {};

    // Each event has an `id` used to look up `cwe_ev{id}_label`, `_desc`, and optionally `_tip`.
    // `statKey` points to a field in `stats` that overrides `tokens` (or `subTokens` for sub events).
    // EXAMPLE_EVENTS / EXAMPLE_GATES / KIND_META are defined in
    // templates/context-example.mjs and prepended to this file at build time.
    // They're treated as read-only constants here; update the .mjs source
    // when adding new events or kinds.

    const VIS_META = {
      hidden: { labelKey: 'cwe_visHidden', subKey: 'cwe_visHiddenSub' },
      brief:  { labelKey: 'cwe_visBrief',  subKey: 'cwe_visBriefSub' },
      full:   { labelKey: 'cwe_visFull',   subKey: 'cwe_visFullSub' }
    };

    // Provider-aware legend label: Codex's config file is AGENTS.md and its
    // assistant is Codex, not CLAUDE.md / Claude.
    const cweLabel = (key) => {
      if (scopeProvider(currentScope) === 'codex') {
        if (key === 'cwe_legClaudeMd') return t('cwe_legAgentsMd');
        if (key === 'cwe_legClaude') return t('cwe_legCodex');
      }
      return t(key);
    };

    const LEGEND = [
      { c: '#6B6964', labelKey: 'cwe_legSystem' },   { c: '#6A9BCC', labelKey: 'cwe_legClaudeMd' },
      { c: '#E8A45C', labelKey: 'cwe_legMemory' },   { c: '#D4A843', labelKey: 'cwe_legSkills' },
      { c: '#9B7BC4', labelKey: 'cwe_legMcp' },      { c: '#4A9B8E', labelKey: 'cwe_legRules' },
      { c: '#558A42', labelKey: 'cwe_legYou' },      { c: '#8A8880', labelKey: 'cwe_legFiles' },
      { c: '#A09E96', labelKey: 'cwe_legOutput' },   { c: '#D97757', labelKey: 'cwe_legClaude' },
      { c: '#B8860B', labelKey: 'cwe_legHooks' }
    ];

    // Helpers: fetch localized label/desc/tip for example events.
    function shortModel(m) {
      if (!m) return '';
      return m.replace(/^claude-/, '').replace(/-\d{8,}$/, '');
    }
    function fmtClock(ts) {
      if (!ts) return '';
      const d = new Date(ts);
      const pad = (n) => (n < 10 ? '0' + n : '' + n);
      return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }
    const evtLabel = (e) => {
      if (e.isSession) {
        if (e.kind === 'compact') return t('cwe_compactionDetected');
        if (e.kind === 'user') return t('cwe_sessionUserTurn');
        return e.contextName || 'turn';
      }
      return t('cwe_ev' + e.id + '_label');
    };
    const evtDesc  = (e) => {
      if (e.isSession) {
        if (e.kind === 'compact') return t('cwe_compactionDesc');
        return t('cwe_sessionEvtDesc', shortModel(e.model), fmtClock(e.timestamp), fmt(e.cumulative));
      }
      return t('cwe_ev' + e.id + '_desc');
    };
    const evtTip   = (e) => (!e.isSession && e.hasTip) ? t('cwe_ev' + e.id + '_tip') : null;
    function resolveStat(statKey) {
      if (!statKey) return null;
      if (statKey === 'mcpPlusSkills') {
        const a = stats.mcpToolsTokens, b = stats.skillsDescTokens;
        if (a == null && b == null) return null;
        return (a || 0) + (b || 0);
      }
      return stats[statKey] != null ? stats[statKey] : null;
    }
    // Returns final tokens used for an event (stat → real, else default).
    function evtTokens(e) {
      if (e.isSession) return e.tokens || 0;
      if (e.subStat) return e.tokens; // sub events override subTokens instead
      const real = resolveStat(e.statKey);
      return real != null ? real : e.tokens;
    }
    function evtSubTokens(e) {
      if (!e.subStat) return e.subTokens || 0;
      const real = resolveStat(e.statKey);
      return real != null ? real : (e.subTokens || 0);
    }

    // Build the list of "sessions that can be replayed" — sessions with at least 2 token
    // entries so there is a meaningful timeline. Each entry carries a short preview
    // of the first user prompt so the dropdown is recognizable, not just a hash.
    // Thin closure wrappers around the pure helpers defined in
    // templates/session-events.mjs (inlined by the build). These shadow the
    // module-level names so the rest of renderContextExplorer can call them
    // with the existing zero-arg / single-arg signatures. The logic itself
    // lives in the testable module — don't put business rules here.
    const _listReplayableSessionsPure = listReplayableSessions;
    const _mapSessionCtxPure = mapSessionCtx;
    const _buildSessionEventsPure = buildSessionEvents;
    function listReplayableSessionsScoped() {
      return _listReplayableSessionsPure(getUsage());
    }
    function buildSessionEventsScoped(sessionId) {
      const contextStats = (getScopeData() || {}).contextStats || {};
      const labels = {
        ev1: t('cwe_ev1_label'),
        ev2: t('cwe_ev2_label'),
        ev3: t('cwe_ev3_label'),
        ev4: t('cwe_ev4_label'),
        ev5: t('cwe_ev5_label'),
        ev6: tp('cwe_ev6_label'),
        ev7: tp('cwe_ev7_label'),
        principles: t('catPrinciples'),
      };
      const events = _buildSessionEventsPure(sessionId, getUsage(), contextStats, labels);
      // Assistant turns default to the 'claude' kind — relabel them 'codex'
      // under a Codex scope so the badge/color reflect the actual tool.
      if (scopeProvider(currentScope) === 'codex') {
        events.forEach((e) => { if (e.kind === 'claude') e.kind = 'codex'; });
      }
      return events;
    }

    // Build a timeline of events from a real session's tokenEntries.
    // Each API turn in the conversation becomes one event — see the extracted
    // buildSessionEvents in templates/session-events.mjs for the details.

    // Delegate to the canonical fmtCompact so Context Explorer numbers follow
    // the same Intl.NumberFormat + SI rules as the rest of the dashboard.
    // Kept as a local alias to minimize churn at the call sites.
    const fmt = fmtCompact;
    const renderCode = (s) => {
      if (!s) return '';
      return escapeHtml(s).split('`').map((p, i) => i % 2 === 1
        ? '<code class="cw-code">' + p + '</code>' : p).join('');
    };

    // ── State ──
    const state = {
      time: 0, playing: false, hovIdx: null, selIdx: null, hovCat: null,
      gatesPassed: 0, hasInteracted: false, isFullscreen: false, rafId: null, lastTs: null,
      // 'example' = fixed scripted scenario · 'session' = real session replay.
      mode: 'example',
      sessionId: null,
      sessionEvents: [],
      // Effective context budget — 200K for standard sessions, 1M when the
      // selected session's peak inputTokens goes beyond 200K (1m-context model).
      budget: MAX
    };

    // Accessors that return the events/gates for the current mode.
    // Session mode has no gates (pure replay) and its events are built on demand.
    function activeEvents() { return state.mode === 'session' ? state.sessionEvents : EXAMPLE_EVENTS; }
    function activeGates()  { return state.mode === 'session' ? [] : EXAMPLE_GATES; }

    // Cancel any previous animation / global handlers on re-entry
    // (renderContent() already runs this, but keep the explicit call so
    // direct re-entry paths stay safe).
    teardownContextExplorer();

    // ── Render shell (static structure + styles) ──
    // The <style> block below defines only the --cw-* CSS custom properties that
    // drive the component's light/dark theme. All layout and utility styles live
    // in templates/styles.css (the cw-* section) and are shipped in the build.
    content.innerHTML = ''
      + '<style>'
      + '.cw-root {'
      + '  --cw-bg: #FAFAF8; --cw-text: #1A1918; --cw-text-2: #3D3C38; --cw-text-3: #5E5D59;'
      + '  --cw-text-dim: #6E6C64; --cw-text-faint: #8A8880;'
      + '  --cw-surface: rgba(0,0,0,0.025); --cw-surface-2: rgba(0,0,0,0.04);'
      + '  --cw-border: rgba(0,0,0,0.08); --cw-track: rgba(0,0,0,0.04);'
      + '  --cw-hover: rgba(0,0,0,0.04); --cw-rail: rgba(0,0,0,0.08);'
      + '  --cw-scrollbar: rgba(0,0,0,0.22);'
      + '  --cw-font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;'
      + '  background: var(--cw-bg); border-radius: 12px; overflow: hidden;'
      + '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;'
      + '  color: var(--cw-text); border: 1px solid var(--cw-border);'
      + '  display: flex; flex-direction: column;'
      + '  height: calc(100vh - 64px); min-height: 850px;'
      + '}'
      + 'body.dark .cw-root {'
      + '  --cw-bg: #111110; --cw-text: #E8E6DC; --cw-text-2: #B8B6AE; --cw-text-3: #9C9A92;'
      + '  --cw-text-dim: #8A8880; --cw-text-faint: #6E6C64;'
      + '  --cw-surface: rgba(255,255,255,0.02); --cw-surface-2: rgba(255,255,255,0.015);'
      + '  --cw-border: rgba(255,255,255,0.06); --cw-track: rgba(255,255,255,0.03);'
      + '  --cw-hover: rgba(255,255,255,0.04); --cw-rail: rgba(255,255,255,0.04);'
      + '  --cw-scrollbar: rgba(255,255,255,0.18);'
      + '}'
      + '.cw-root:fullscreen { height: 100vh; border-radius: 0; }'
      + '.cw-scroll::-webkit-scrollbar { width: 6px; }'
      + '.cw-scroll::-webkit-scrollbar-track { background: transparent; }'
      + '.cw-scroll::-webkit-scrollbar-thumb { background: var(--cw-scrollbar); border-radius: 3px; }'
      + '@keyframes cw-blink { 50% { opacity: 0; } }'
      + '@keyframes cw-fadein { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }'
      + '.cw-compacted-row { animation: cw-fadein 0.3s ease-out backwards; }'
      + '.cw-code { font-family: var(--cw-font-mono); font-size: 0.92em; background: var(--cw-track); padding: 1px 4px; border-radius: 3px; }'
      + '.cw-mobile-fallback { display: none; padding: 14px 16px; border-radius: 8px; font-size: 14px; border: 1px solid var(--cw-border); background: var(--cw-surface); color: var(--text); }'
      + '@media (max-width: 700px) { .cw-root { display: none !important; } .cw-mobile-fallback { display: block; } }'
      + '.cw-root a { color: var(--cw-accent); }'
      + '.cw-tip { position: relative; }'
      + '.cw-tip::after {'
      + '  content: attr(data-tip); position: absolute; top: calc(100% + 6px); left: 50%;'
      + '  transform: translateX(-50%); width: max-content; max-width: 320px;'
      + '  padding: 8px 11px; border-radius: 6px;'
      + '  background: rgba(30,28,24,0.95); color: #F5F3EC;'
      + '  font-size: 11px; font-weight: 400; line-height: 1.5;'
      + '  white-space: pre-wrap; text-align: left;'
      + '  pointer-events: none; opacity: 0; transform-origin: top center;'
      + '  transition: opacity 0.15s ease 0.25s; z-index: 50;'
      + '  box-shadow: 0 6px 18px rgba(0,0,0,0.18);'
      + '}'
      + '.cw-tip-right::after { left: auto; right: 0; transform: none; }'
      + '.cw-tip:hover::after, .cw-tip:focus-visible::after { opacity: 1; }'
      + 'body.dark .cw-tip::after { background: rgba(240,238,230,0.95); color: #1A1918; }'
      + '</style>'
      + '<div class="cw-mobile-fallback">' + escapeHtml(t('cwe_mobileFallback')) + '</div>'
      + '<div class="cw-root" id="cw-root" tabindex="-1">'
      +   '<div class="cw-header">'
      +     '<div class="cw-header-left">'
      +       '<div class="cw-header-title">' + escapeHtml(t('cwe_title')) + '</div>'
      +       '<div class="cw-header-sub">' + escapeHtml(t('cwe_subtitle')) + '</div>'
      +     '</div>'
      +     '<div class="cw-header-right">'
      +       '<div id="cw-tokens-display" class="cw-tokens-display"></div>'
      +       '<div class="cw-tokens-sub-row">'
      +         '<span id="cw-tokens-sub">/ ' + fmt(MAX) + ' · ' + escapeHtml(t('cwe_illustrative')) + '</span>'
      +         '<span id="cw-budget-help" class="cw-tip cw-tip-right cw-budget-help" data-tip="">?</span>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="cw-toolbar">'
      +     '<div role="tablist" class="cw-tab-group">'
      +       '<button data-cw-mode="session" class="cw-mode-btn">' + escapeHtml(t('cwe_modeSession')) + '</button>'
      +       '<button data-cw-mode="example" class="cw-mode-btn">' + escapeHtml(t('cwe_modeExample')) + '</button>'
      +     '</div>'
      +     '<div id="cw-session-tools" class="cw-session-tools">'
      +       '<div style="position:relative">'
      +         '<input id="cw-session-input" type="text" autocomplete="off" spellcheck="false" placeholder="' + escapeHtml(t('cwe_searchHint')) + '" class="cw-session-input" />'
      +         '<div id="cw-session-list" class="cw-session-dropdown cw-scroll">'
      +           '<div id="cw-session-items"></div>'
      +           '<div id="cw-session-nav" class="cw-list-nav">'
      +             '<button id="cw-list-top" class="cw-icon-btn cw-icon-btn--fade" title="' + escapeHtml(t('navScrollTop')) + '"><svg width="9" height="6" viewBox="0 0 9 6" fill="currentColor"><path d="M4.5 0L9 6H0z"/></svg></button>'
      +             '<button id="cw-list-bottom" class="cw-icon-btn cw-icon-btn--fade" title="' + escapeHtml(t('navScrollBottom')) + '"><svg width="9" height="6" viewBox="0 0 9 6" fill="currentColor"><path d="M4.5 6L0 0H9z"/></svg></button>'
      +           '</div>'
      +         '</div>'
      +       '</div>'
      +       '<div role="group" class="cw-tab-group cw-tab-group--sm">'
      +         '<button data-cw-sort="recent" class="cw-sort-btn">' + escapeHtml(t('cwe_sortRecent')) + '</button>'
      +         '<button data-cw-sort="turns" class="cw-sort-btn cw-tip" data-tip="' + escapeHtml(t('cwe_turnsHelp')) + '">' + escapeHtml(t('cwe_sortTurns')) + '</button>'
      +         '<button data-cw-sort="tokens" class="cw-sort-btn">' + escapeHtml(t('cwe_sortTokens')) + '</button>'
      +       '</div>'
      +     '</div>'
      +     '<span id="cw-session-empty" class="cw-no-sessions">' + escapeHtml(t('cwe_noSessions')) + '</span>'
      +   '</div>'
      +   '<div class="cw-bar-area">'
      +     '<div class="cw-progress-track">'
      +       '<div id="cw-progress-top" style="width:0%;height:100%;transition:width 0.6s cubic-bezier(0.4,0,0.2,1), background 0.3s"></div>'
      +     '</div>'
      +     '<div class="cw-canvas-track"><canvas id="cw-bar"></canvas></div>'
      +     '<div class="cw-legend-row">'
      +       '<div id="cw-legend" class="cw-legend-items"></div>'
      +       '<div class="cw-vis-key">'
      +         '<div class="cw-vis-key-item">'
      +           '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="cw-faint" style="opacity:0.35"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
      +           '<span class="cw-faint">' + escapeHtml(t('cwe_visHidden')) + '</span>'
      +         '</div>'
      +         '<div class="cw-vis-key-item">'
      +           '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" class="cw-faint-half"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><line x1="9" y1="12" x2="15" y2="12"/></svg>'
      +           '<span>' + escapeHtml(t('cwe_visBrief')) + '</span>'
      +         '</div>'
      +         '<div class="cw-vis-key-item">'
      +           '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--cw-you)" stroke-width="3"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
      +           '<span>' + escapeHtml(t('cwe_visFull')) + '</span>'
      +         '</div>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      +   '<div id="cw-main" class="cw-main">'
      +     '<div class="cw-tl-wrap">'
      +       '<div id="cw-timeline" class="cw-timeline cw-scroll"></div>'
      +       '<div id="cw-tl-nav" class="cw-nav-overlay">'
      +         '<button id="cw-tl-top" class="cw-icon-btn" title="' + escapeHtml(t('navScrollTop')) + '"><svg width="9" height="6" viewBox="0 0 9 6" fill="currentColor"><path d="M4.5 0L9 6H0z"/></svg></button>'
      +         '<button id="cw-tl-bottom" class="cw-icon-btn" title="' + escapeHtml(t('navScrollBottom')) + '"><svg width="9" height="6" viewBox="0 0 9 6" fill="currentColor"><path d="M4.5 6L0 0H9z"/></svg></button>'
      +       '</div>'
      +     '</div>'
      +     '<div class="cw-detail-wrap">'
      +       '<div id="cw-detail" class="cw-detail cw-scroll"></div>'
      +     '</div>'
      +   '</div>'
      +   '<div id="cw-session-info" class="cw-session-info"></div>'
      +   '<div id="cw-playback-bar" class="cw-playback">'
      +     '<button id="cw-play" aria-label="Play" class="cw-play-btn">▶</button>'
      +     '<button id="cw-skip" title="' + escapeHtml(t('cwe_skipToEnd')) + '" class="cw-ctrl-btn">⏭</button>'
      +     '<div class="cw-scrubber-track">'
      +       '<div id="cw-progress-bottom" style="width:0%;height:100%;background:var(--cw-accent);transition:width 0.1s linear"></div>'
      +     '</div>'
      +     '<span id="cw-percent" class="cw-percent">0%</span>'
      +     '<span class="cw-kbd-hint">' + escapeHtml(t('cwe_kbdHint')) + '</span>'
      +     '<button id="cw-fs" aria-label="Fullscreen" title="Fullscreen" class="cw-ctrl-btn cw-ctrl-btn--lg">⛶</button>'
      +   '</div>'
      + '</div>';

    const root = document.getElementById('cw-root');
    const tokensDisplay = document.getElementById('cw-tokens-display');
    const tokensSub = document.getElementById('cw-tokens-sub');
    const budgetHelp = document.getElementById('cw-budget-help');
    const progressTop = document.getElementById('cw-progress-top');
    const barEl = document.getElementById('cw-bar');
    const legendEl = document.getElementById('cw-legend');
    const timelineEl = document.getElementById('cw-timeline');
    const detailEl = document.getElementById('cw-detail');
    const playBtn = document.getElementById('cw-play');
    const progressBottom = document.getElementById('cw-progress-bottom');
    const percentEl = document.getElementById('cw-percent');
    const fsBtn = document.getElementById('cw-fs');
    const mainEl = document.getElementById('cw-main');
    const sessionInfo = document.getElementById('cw-session-info');
    const sessionTools = document.getElementById('cw-session-tools');
    const sessionInput = document.getElementById('cw-session-input');
    const sessionList = document.getElementById('cw-session-list');
    const sessionItems = document.getElementById('cw-session-items');
    const sessionNav = document.getElementById('cw-session-nav');
    const sessionEmpty = document.getElementById('cw-session-empty');
    const modeBtns = Array.from(root.querySelectorAll('[data-cw-mode]'));
    const sortBtns = Array.from(root.querySelectorAll('[data-cw-sort]'));
    const bottomBar = document.getElementById('cw-playback-bar'); // the playback control row

    // Render legend once
    legendEl.innerHTML = LEGEND.map((x) => {
      const label = cweLabel(x.labelKey);
      return '<div class="cw-legend-item" data-cw-legend="' + x.c + '" data-cw-pct="' + x.c + '" data-cw-label="' + escapeHtml(label) + '" data-tip="">'
        + '<div class="cw-legend-dot" style="background:' + x.c + '"></div>'
        + '<span class="cw-legend-label">' + escapeHtml(label) + '</span>'
        + '</div>';
    }).join('');

    // Floating tooltip for the legend — attached to body so it escapes the
    // .cw-root overflow:hidden clipping. Position is computed on hover and
    // clamped to the viewport so leftmost/rightmost items never get cut off.
    if (window._cwFloatTip && window._cwFloatTip.parentNode) {
      window._cwFloatTip.parentNode.removeChild(window._cwFloatTip);
    }
    const floatTip = document.createElement('div');
    floatTip.style.cssText = 'position:fixed; pointer-events:none; opacity:0;'
      + ' z-index:10000; padding:7px 10px; border-radius:6px;'
      + ' font-size:11px; font-weight:400; line-height:1.45;'
      + ' max-width:300px; white-space:normal; text-align:left;'
      + ' box-shadow:0 6px 18px rgba(0,0,0,0.18);'
      + ' transition:opacity 0.15s ease;';
    document.body.appendChild(floatTip);
    window._cwFloatTip = floatTip;

    function showFloatTipFor(el) {
      const txt = el.getAttribute('data-tip') || '';
      if (!txt) return;
      // Apply theme colours at show time so the tip stays correct after a
      // theme toggle without requiring a full re-render.
      const isDark = document.body.classList.contains('dark');
      floatTip.style.background = isDark ? 'rgba(240,238,230,0.95)' : 'rgba(30,28,24,0.95)';
      floatTip.style.color = isDark ? '#1A1918' : '#F5F3EC';
      floatTip.textContent = txt;
      // First set approximate position so we can measure, then clamp.
      const rect = el.getBoundingClientRect();
      floatTip.style.left = '0px';
      floatTip.style.top = (rect.bottom + 6) + 'px';
      floatTip.style.opacity = '1';
      const tipRect = floatTip.getBoundingClientRect();
      let left = rect.left + rect.width / 2 - tipRect.width / 2;
      const margin = 8;
      if (left < margin) left = margin;
      if (left + tipRect.width > window.innerWidth - margin) {
        left = window.innerWidth - margin - tipRect.width;
      }
      floatTip.style.left = left + 'px';
    }
    function hideFloatTip() { floatTip.style.opacity = '0'; }

    // ── Helpers ──
    function computeView() {
      const events = activeEvents();
      const gates = activeGates();
      const visibleCount = events.filter((e) => e.t <= state.time).length;
      const preCompactVisible = events.slice(0, visibleCount);
      const compactGateIdx = gates.length - 1;
      // Session mode replays real history — there is no scripted compact gate,
      // compactions manifest as naturally shrinking `cumulative` values.
      const isCompacted = state.mode !== 'session'
        && state.gatesPassed > compactGateIdx
        && preCompactVisible.some((e) => e.kind === 'compact');

      let visible, preCompactTotal = 0;
      if (!isCompacted) {
        visible = preCompactVisible;
      } else {
        const nonCompact = preCompactVisible.filter((e) => e.kind !== 'compact');
        const autoLoads = nonCompact.filter((e) => e.kind === 'auto' && e.t < STARTUP_END && !e.noSurviveCompact);
        const summarized = nonCompact.filter((e) => e.t >= STARTUP_END && e.kind !== 'sub');
        const sumTokens = summarized.reduce((s, e) => s + evtTokens(e), 0);
        // Synthetic block shown after /compact. `id: 0` → i18n keys cwe_ev0_label / cwe_ev0_desc.
        const summaryBlock = {
          id: 0, t: STARTUP_END, kind: 'compact', isSummary: true,
          tokens: Math.round(sumTokens * 0.12), color: '#A09E96', vis: 'hidden',
          link: 'https://code.claude.com/docs/en/how-claude-code-works#the-context-window'
        };
        visible = autoLoads.concat([summaryBlock]);
        preCompactTotal = nonCompact.reduce((s, e) => s + evtTokens(e), 0);
      }

      const blocks = visible.map((e, visIdx) => {
        return Object.assign({}, e, { _tokens: evtTokens(e), visIdx: visIdx });
      }).filter((e) => e._tokens > 0 || e.isSummary);
      let totalTokens = blocks.reduce((s, b) => s + b._tokens, 0);
      // Session mode: show the peak context size reached so far (max cumulative
      // across all visible entries). Using "last entry" would under-report after a
      // mid-session compaction; peak is what actually sized the model's buffer.
      if (state.mode === 'session' && visible.length > 0) {
        let peak = 0;
        for (let i = 0; i < visible.length; i++) {
          const c = visible[i].cumulative || 0;
          if (c > peak) peak = c;
        }
        totalTokens = peak;
      }
      const subTotal = visible.filter((e) => e.kind === 'sub').reduce((s, e) => s + evtSubTokens(e), 0);

      return { visible: visible, blocks: blocks, totalTokens: totalTokens, subTotal: subTotal, isCompacted: isCompacted, preCompactTotal: preCompactTotal };
    }

    function activeGateNow() {
      return activeGates().find((g, i) => i >= state.gatesPassed && state.time >= g.at && state.time < g.resumeTo) || null;
    }

    function getTakeaway(focusT, isCompacted) {
      if (isCompacted) return t('cwe_take_compacted');
      if (focusT < STARTUP_END) return t('cwe_take_start');
      if (focusT < 0.28) return t('cwe_take_userPrompt');
      if (focusT < 0.50) return t('cwe_take_fileRead');
      if (focusT < 0.71) return t('cwe_take_hooks');
      if (focusT < 0.79) return t('cwe_take_followup');
      if (focusT < 0.87) return t('cwe_take_subagent');
      if (focusT < 0.88) return t('cwe_take_bang');
      if (focusT < 0.90) return t('cwe_take_slash');
      return t('cwe_take_compact');
    }

    function getTerminalView(focusT, isCompacted) {
      if (isCompacted) return t('cwe_term_compacted');
      if (focusT < STARTUP_END) return t('cwe_term_start');
      if (focusT < 0.28) return t('cwe_term_userPrompt');
      if (focusT < 0.52) return t('cwe_term_fileRead');
      if (focusT < 0.72) return t('cwe_term_claudeWork');
      if (focusT < 0.79) return t('cwe_term_followup');
      if (focusT < 0.86) return t('cwe_term_subagent');
      if (focusT < 0.90) return t('cwe_term_commitPush');
      return t('cwe_term_full');
    }

    // ── Render sub-regions ──
    function renderBarSegments(view) {
      const ctx = barEl.getContext('2d');
      const dpr = window.devicePixelRatio || 1;
      const W = barEl.clientWidth || barEl.parentElement?.clientWidth || 600;
      const H = barEl.clientHeight || 28;
      // Resize only when dimensions actually changed (avoids unnecessary resets)
      if (barEl.width !== Math.round(W * dpr) || barEl.height !== Math.round(H * dpr)) {
        barEl.width = Math.round(W * dpr);
        barEl.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const activeIdx = state.selIdx !== null ? state.selIdx : state.hovIdx;
      const segments = []; // { visIdx, x, w } for hit-testing

      if (state.mode === 'session') {
        // Geometry lives in layoutSessionBar() (canvas-bars.mjs, unit-tested).
        // Hover/alpha colouring stays here because it depends on live UI state.
        const laid = layoutSessionBar(view.blocks, view.totalTokens, state.budget, W);
        const blockByVis = new Map();
        view.blocks.forEach((b) => blockByVis.set(b.visIdx, b));
        laid.forEach((seg) => {
          const b = blockByVis.get(seg.visIdx);
          if (!b) return;
          const isHov = b.visIdx === activeIdx;
          const catMatch = state.hovCat && b.color === state.hovCat;
          const dimmed = state.hovCat ? !catMatch : (activeIdx !== null && !isHov);
          const opacity = (isHov || catMatch) ? 1 : (dimmed ? 0.25 : 0.65);
          ctx.globalAlpha = opacity;
          ctx.fillStyle = b.color;
          ctx.fillRect(seg.x, 0, seg.w, H);
          segments.push({ visIdx: b.visIdx, x: seg.x, w: seg.w });
        });
      } else {
        // Example mode (~36 blocks)
        let cumX = 0;
        view.blocks.forEach((b) => {
          const segW = Math.max(b._tokens / state.budget * 100, 0.15) / 100 * W;
          const isHov = b.visIdx === activeIdx;
          const catMatch = state.hovCat && b.color === state.hovCat;
          const dimmed = state.hovCat ? !catMatch : (activeIdx !== null && !isHov);
          const opacity = (isHov || catMatch) ? 1 : (dimmed ? 0.25 : 0.65);
          ctx.globalAlpha = opacity;
          ctx.fillStyle = b.color;
          ctx.fillRect(cumX, 0, segW, H);
          segments.push({ visIdx: b.visIdx, x: cumX, w: segW });
          cumX += segW;
        });
      }

      ctx.globalAlpha = 1;
      barEl._segments = segments;
    }

    function barSegmentAt(clientX) {
      const segs = barEl._segments;
      if (!segs || segs.length === 0) return null;
      const rect = barEl.getBoundingClientRect();
      const x = clientX - rect.left;
      // Binary search — segments are left-to-right ordered
      let lo = 0, hi = segs.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (x < segs[mid].x) hi = mid - 1;
        else if (x >= segs[mid].x + segs[mid].w) lo = mid + 1;
        else return segs[mid];
      }
      return null;
    }

    // ── Virtual timeline ──────────────────────────────────────────────────────
    // Render only visible rows; use position:absolute within a fixed-height
    // container so sub-pixel rounding and 1000+ DOM nodes never accumulate.
    const TL_ROW_H = 38;    // base row height (px) — padding(10) + font(15) + line
    const TL_PHASE_H = 36;  // section-label height incl. margins (margin-top:14 + content + margin-bottom:6 + gap)
    const TL_ENTER_H = 26;  // "entering subagent" label height
    const TL_LEAVE_H = 28;  // "left subagent" label height
    const TL_BUFFER = 4;    // extra rows to render above/below viewport

    let _tlLayout = null;   // { slotTops[], slotHeights[], totalH }
    let _tlVisible = null;
    let _tlView = null;

    function computeTlLayout(visible) {
      const slotTops = [], slotHeights = [];
      let y = 0;
      visible.forEach((evt, i) => {
        const prevKind = i > 0 ? visible[i - 1].kind : null;
        const isSub = evt.kind === 'sub';
        let extraH = 0;
        if (state.mode !== 'session') {
          if ((evt.kind === 'user' && prevKind !== 'user')
            || (evt.kind === 'claude' && prevKind === 'user')
            || evt.isSummary) extraH += TL_PHASE_H;
        }
        if (prevKind === 'sub' && !isSub) extraH += TL_LEAVE_H;
        if (isSub && prevKind !== 'sub') extraH += TL_ENTER_H;
        slotTops.push(y);
        const h = extraH + TL_ROW_H;
        slotHeights.push(h);
        y += h;
      });
      return { slotTops, slotHeights, totalH: y };
    }

    function renderTimelineSlot(visible, i, view) {
      const evt = visible[i];
      const meta = KIND_META[evt.kind];
      const isHov = state.hovIdx === i;
      const isSel = state.selIdx === i;
      const prevKind = i > 0 ? visible[i - 1].kind : null;
      const isSub = evt.kind === 'sub';
      const enteringSub = isSub && prevKind !== 'sub';
      const leavingSub = prevKind === 'sub' && !isSub;
      const { subTotal, isCompacted } = view;

      let showPhase = null;
      if (state.mode !== 'session') {
        if (evt.kind === 'user' && prevKind !== 'user') showPhase = t('cwe_phaseYou');
        else if (evt.kind === 'claude' && prevKind === 'user') showPhase = t('cwe_phaseClaudeWorks');
        else if (evt.isSummary) showPhase = t('cwe_phaseSummarized');
      }
      const isNewRow = isCompacted && !(evt.kind === 'auto' && evt.t < STARTUP_END);
      const rowOpen = '<div' + (isNewRow ? ' class="cw-compacted-row" style="animation-delay:' + (i * 60) + 'ms"' : '') + '>';

      let html = '';
      if (showPhase) {
        html += rowOpen + '<div class="cw-phase-label">' + escapeHtml(showPhase) + '</div>';
      } else {
        html += rowOpen;
      }
      if (enteringSub) {
        html += '<div class="cw-subagent-enter">' + escapeHtml(t('cwe_subagentCtxLabel')) + '</div>';
      }
      if (leavingSub) {
        html += '<div class="cw-subagent-leave">↓ ' + escapeHtml(t('cwe_subagentReturned', fmt(subTotal))) + '</div>';
      }

      const dimmed = state.hovCat && evt.color !== state.hovCat;
      const rowBg = (isSel || isHov) ? 'var(--cw-hover)' : 'transparent';
      const outline = isSel ? '1px solid var(--cw-sel-ring)' : 'none';
      const rowStyle = 'display:flex;align-items:flex-start;border-radius:6px;cursor:pointer;'
        + 'background:' + rowBg + ';outline:' + outline + ';opacity:' + (dimmed ? 0.35 : 1) + ';'
        + 'transition:background 0.1s,opacity 0.15s;'
        + (isSub ? 'margin-left:28px;padding-left:10px;' : '');

      html += '<div data-cw-item="' + i + '" style="' + rowStyle + '">';
      const dotSz = (evt.kind === 'user' || evt.kind === 'compact') ? 10 : 7;
      html += '<div class="cw-row-dot-col">'
        + '<div style="width:' + dotSz + 'px;height:' + dotSz + 'px;border-radius:50%;background:' + evt.color + ';opacity:' + (isHov ? 1 : 0.6) + ';transition:opacity 0.15s;' + (isHov ? 'box-shadow:0 0 8px ' + evt.color + '40' : '') + '"></div>';
      if (i < visible.length - 1) {
        html += '<div class="cw-row-connector"></div>';
      }
      html += '</div>';

      const labelColor = isHov ? 'var(--cw-text)'
        : evt.kind === 'user' ? 'var(--cw-you)'
        : evt.kind === 'auto' ? 'var(--cw-text-dim)' : 'var(--cw-text-2)';
      const tok = evtTokens(evt);
      const subTok = evtSubTokens(evt);
      html += '<div class="cw-row-label-col">'
        + '<span class="cw-badge" style="background:' + meta.badgeBg + ';color:' + meta.badgeColor + '">' + escapeHtml(t(meta.badgeKey)) + '</span>'
        + '<span class="cw-row-name" style="color:' + labelColor + ';font-weight:' + (evt.kind === 'user' ? 550 : 400) + '">' + escapeHtml(evtLabel(evt)) + '</span>';
      if (tok > 0) {
        html += '<span class="cw-row-tok">+' + fmt(tok) + '</span>';
      }
      if (subTok > 0) {
        html += '<span class="cw-row-subtok">+' + fmt(subTok) + '</span>';
      }
      if (tok > 0) {
        const mw = Math.min(tok / 5000 * 100, 100);
        html += '<div class="cw-mini-bar-track">'
          + '<div style="width:' + mw + '%;height:100%;background:' + evt.color + ';opacity:' + (isHov ? 0.8 : 0.4) + ';transition:opacity 0.15s"></div>'
          + '</div>';
      }
      html += '<span class="cw-vis-icon" title="' + escapeHtml(t(VIS_META[evt.vis].labelKey)) + '">';
      if (evt.vis === 'hidden') {
        // Closed eye — same muted style, slash across the eye path
        html += '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="cw-faint" style="opacity:0.35"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
      } else if (evt.vis === 'brief') {
        // Eye outline + dash inside: visible but abbreviated
        html += '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" class="cw-faint-half"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><line x1="9" y1="12" x2="15" y2="12"/></svg>';
      } else {
        // full — open eye, green (uses CSS var for theme)
        html += '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--cw-you)" stroke-width="3.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      }
      html += '</span>';
      html += '</div>'; // label container
      html += '</div>'; // row
      html += '</div>'; // rowOpen wrapper
      return html;
    }

    function updateVirtualRows() {
      if (!timelineEl) return;
      const virtEl = timelineEl.querySelector('#cw-tl-virt');
      if (!virtEl || !_tlLayout || !_tlVisible || _tlVisible.length === 0) return;

      const hdrEl = timelineEl.querySelector('#cw-tl-hdr');
      const hdrH = hdrEl ? hdrEl.offsetHeight : 0;
      const scrollTop = timelineEl.scrollTop;
      const relScroll = Math.max(0, scrollTop - hdrH);
      const viewH = timelineEl.clientHeight || 500;
      const { slotTops, slotHeights, totalH } = _tlLayout;
      const n = _tlVisible.length;

      // Binary search: first slot whose bottom edge is below the viewport top
      let start = n;
      let lo = 0, hi = n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (slotTops[mid] + slotHeights[mid] <= relScroll) { start = mid + 1; lo = mid + 1; }
        else { start = mid; hi = mid - 1; }
      }
      start = Math.max(0, start - TL_BUFFER);

      // Linear scan for last visible slot
      let end = start;
      while (end < n - 1 && slotTops[end + 1] < relScroll + viewH) end++;
      end = Math.min(n - 1, end + TL_BUFFER);

      let html = '';
      for (let i = start; i <= end; i++) {
        html += '<div style="position:absolute;top:' + slotTops[i] + 'px;left:0;right:0">'
          + renderTimelineSlot(_tlVisible, i, _tlView)
          + '</div>';
      }
      virtEl.innerHTML = html;
    }

    function renderTimeline(view) {
      const activeGate = activeGateNow();
      const { visible, subTotal, isCompacted, preCompactTotal, totalTokens } = view;

      _tlVisible = visible;
      _tlView = view;

      // Save scroll position — innerHTML resets it to 0
      const savedScrollTop = timelineEl.scrollTop;

      // ── Empty states ──
      if (state.mode === 'session' && state.sessionEvents.length === 0) {
        timelineEl.innerHTML = '<div id="cw-tl-hdr" class="cw-empty-state">'
          + '<div class="cw-empty-icon">⌕</div>'
          + '<div class="cw-empty-title">' + escapeHtml(t('cwe_pickSessionTitle')) + '</div>'
          + '<div class="cw-empty-desc">' + escapeHtml(t('cwe_pickSessionHint')) + '</div>'
          + '</div>';
        return;
      }
      if (visible.length === 0 && !state.playing && state.mode !== 'session') {
        timelineEl.innerHTML = '<div id="cw-tl-hdr" class="cw-start-state">'
          + '<div class="cw-start-cursor">'
          +   '<span class="cw-faint">$</span><span>claude</span>'
          +   '<span class="cw-start-cursor-blink"></span>'
          + '</div>'
          + '<button data-cw-start="1" class="cw-start-btn"><span>▶</span><span>' + escapeHtml(t('cwe_startSession')) + '</span></button>'
          + '<div class="cw-start-hint">'
          +   renderCode(t('cwe_startHint'))
          + '</div>'
          + '</div>';
        return;
      }

      // ── Header (non-virtual) ──
      let hdrHtml = '<div id="cw-tl-hdr">';
      if (isCompacted) {
        hdrHtml += '<div class="cw-compact-header">'
          + '<div class="cw-compact-title">' + escapeHtml(t('cwe_afterCompactTitle')) + '</div>'
          + '<div class="cw-compact-stats">'
          +   escapeHtml(t('cwe_afterCompactStats', fmt(preCompactTotal), fmt(totalTokens), fmt(preCompactTotal - totalTokens)))
          + '</div>'
          + '<div class="cw-compact-desc">'
          +   escapeHtml(t('cwe_afterCompactDesc'))
          + '</div>'
          + '</div>';
      }
      if (state.mode !== 'session' && state.time > 0 && visible.length > 0) {
        hdrHtml += '<div class="cw-section-label">'
          + escapeHtml(isCompacted ? t('cwe_reloadedAfterCompact') : t('cwe_beforeYouType'))
          + '</div>';
      }
      if (state.mode === 'session' && visible.length > 0) {
        hdrHtml += '<div class="cw-section-label">'
          + escapeHtml(t('cwe_sessionReplay'))
          + '</div>';
      }
      hdrHtml += '</div>';

      // ── Virtual list container ──
      const showRows = state.time > 0 || state.mode === 'session';
      _tlLayout = (showRows && visible.length > 0) ? computeTlLayout(visible) : null;
      const virtH = _tlLayout ? _tlLayout.totalH : 0;
      const virtHtml = (showRows && visible.length > 0)
        ? '<div id="cw-tl-virt" style="position:relative;height:' + virtH + 'px"></div>'
        : '';

      // ── Gate card (non-virtual footer) ──
      let ftrHtml = '';
      // Gate card — displays the fixed scripted prompt for this scenario step.
      if (activeGate) {
        const gateText = t(activeGate.gateKey);
        const isCompact = activeGate.kind === 'compact';
        const textSpan = '<span class="cw-gate-prompt-text">' + escapeHtml(gateText) + '</span>';
        if (!isCompact) {
          ftrHtml += '<div class="cw-gate-wrap">'
            + '<div class="cw-gate-you-label">' + escapeHtml(t('cwe_youTypeHeader')) + '</div>'
            + '<div class="cw-gate-input-row">'
            +   '<span class="cw-gate-prompt-icon">❯</span>'
            +   textSpan
            +   '<button data-cw-gate="1" class="cw-gate-btn cw-gate-btn--you">'
            +     escapeHtml(activeGate.kind === 'prompt' ? t('cwe_sendBtn') : t('cwe_runBtn'))
            +   '</button>'
            + '</div>'
            + '</div>';
        } else {
          const pct = totalTokens / state.budget * 100;
          const barColorVar = pct > 75 ? 'var(--cw-accent)' : pct > 50 ? 'var(--cw-gold)' : 'var(--cw-you)';
          ftrHtml += '<div class="cw-gate-wrap">'
            + '<div class="cw-gate-compact-box">'
            +   '<div class="cw-gate-compact-desc">'
            +     escapeHtml(t('cwe_compactPromptPre')) + ' <span style="font-family:var(--cw-font-mono);font-weight:600;color:' + barColorVar + '">' + fmt(totalTokens) + ' ' + escapeHtml(t('cwe_tokensWord')) + '</span>. '
            +     renderCode(t('cwe_compactPromptPost'))
            +   '</div>'
            +   '<div class="cw-gate-compact-row">'
            +     '<span class="cw-gate-compact-icon">❯</span>'
            +     textSpan
            +     '<button data-cw-gate="1" class="cw-gate-btn cw-gate-btn--accent">' + escapeHtml(t('cwe_runBtn')) + '</button>'
            +   '</div>'
            + '</div>'
            + '</div>';
        }
      }

      timelineEl.innerHTML = hdrHtml + virtHtml + ftrHtml;
      timelineEl.scrollTop = savedScrollTop;
      updateVirtualRows();
    }

    function renderDetail(view) {
      const activeIdx = state.selIdx !== null ? state.selIdx : state.hovIdx;
      const hovEvent = activeIdx !== null ? view.visible[activeIdx] : null;
      const focusT = hovEvent ? hovEvent.t : state.time;
      const takeaway = getTakeaway(focusT, view.isCompacted);
      const terminalView = getTerminalView(focusT, view.isCompacted);

      let html = '';
      if (hovEvent && hovEvent.isSession && hovEvent.isSynthetic) {
        const meta = KIND_META[hovEvent.kind];
        html += '<div>'
          + '<div class="cw-detail-title-row">'
          +   '<div class="cw-detail-dot" style="background:' + hovEvent.color + '"></div>'
          +   '<span class="cw-detail-title">' + escapeHtml(evtLabel(hovEvent)) + '</span>'
          + '</div>'
          + '<div class="cw-detail-badge-row">'
          +   '<div class="cw-detail-badge-inline" style="background:' + meta.badgeBg + '">'
          +     '<span class="cw-badge" style="color:' + meta.badgeColor + '">' + escapeHtml(t(meta.detailKey)) + '</span>'
          +   '</div>'
          +   '<div class="cw-detail-badge-inline cw-detail-badge--neutral">'
          +     '<span class="cw-badge" style="color:var(--cw-text-faint)">' + escapeHtml(t('cwe_estimatedTag')) + '</span>'
          +   '</div>'
          + '</div>'
          + '<div class="cw-detail-token-row">'
          +   '<span class="cw-detail-token">~' + fmt(hovEvent.tokens) + ' ' + escapeHtml(t('cwe_tokensWord')) + '</span>'
          + '</div>'
          + '<p class="cw-detail-desc--dim">' + escapeHtml(t('cwe_sessionStartupDesc')) + '</p>'
          + '</div>';
        detailEl.innerHTML = html;
        detailEl.scrollTop = 0;
        return;
      }
      if (hovEvent && hovEvent.isSession) {
        const meta = KIND_META[hovEvent.kind];
        const pctCache = hovEvent.cumulative > 0
          ? Math.round((hovEvent.cacheRead / hovEvent.cumulative) * 100)
          : 0;
        html += '<div>'
          + '<div class="cw-detail-title-row">'
          +   '<div class="cw-detail-dot" style="background:' + hovEvent.color + '"></div>'
          +   '<span class="cw-detail-title">' + escapeHtml(evtLabel(hovEvent)) + '</span>'
          + '</div>'
          + '<div class="cw-detail-badge" style="background:' + meta.badgeBg + '">'
          +   '<span class="cw-badge" style="color:' + meta.badgeColor + '">' + escapeHtml(t(meta.detailKey)) + '</span>'
          + '</div>'
          + '<div class="cw-detail-meta">'
          +   escapeHtml(shortModel(hovEvent.model)) + ' · ' + escapeHtml(fmtClock(hovEvent.timestamp))
          + '</div>'
          + '<div class="cw-detail-cumul">'
          +   escapeHtml(t('cwe_sessionCumulative')) + ': <strong>' + fmt(hovEvent.cumulative) + '</strong> ' + escapeHtml(t('cwe_tokensWord'))
          + '</div>'
          + '<div class="cw-detail-delta">'
          +   escapeHtml(t('cwe_sessionDelta')) + ': ' + (hovEvent.delta >= 0 ? '+' : '') + fmt(hovEvent.delta)
          + '</div>'
          + '<div class="cw-detail-cache-box">'
          +   escapeHtml(t('cwe_sessionCache')) + ': ' + pctCache + '%<br>'
          +   'raw: ' + fmt(hovEvent.rawInput) + ' · cache R/W: ' + fmt(hovEvent.cacheRead) + ' / ' + fmt(hovEvent.cacheCreation) + '<br>'
          +   'out: ' + fmt(hovEvent.outputTokens)
          + '</div>'
          + '</div>';
        detailEl.innerHTML = html;
        detailEl.scrollTop = 0;
        return;
      }
      if (hovEvent) {
        const meta = KIND_META[hovEvent.kind];
        const tok = evtTokens(hovEvent);
        const subTok = evtSubTokens(hovEvent);
        html += '<div>'
          + '<div class="cw-detail-title-row">'
          +   '<div class="cw-detail-dot" style="background:' + hovEvent.color + '"></div>'
          +   '<span class="cw-detail-title">' + escapeHtml(evtLabel(hovEvent)) + '</span>'
          + '</div>'
          + '<div class="cw-detail-badge" style="background:' + meta.badgeBg + '">'
          +   '<span class="cw-badge" style="color:' + meta.badgeColor + '">' + escapeHtml(t(meta.detailKey)) + '</span>'
          + '</div>';
        {
          const isMeasured = hovEvent.statKey && resolveStat(hovEvent.statKey) != null;
          if (tok > 0) {
            const badgeLabel = isMeasured ? t('cwe_measured') : t('cwe_illustrativeTag');
            const badgeTitle = isMeasured ? t('cwe_measuredDesc') : t('cwe_illustrativeTagDesc');
            html += '<div class="cw-detail-token-row">'
              + '<span class="cw-detail-token">' + fmt(tok) + ' ' + escapeHtml(t('cwe_tokensWord')) + '</span>'
              + '<span title="' + escapeHtml(badgeTitle) + '" class="cw-detail-tag ' + (isMeasured ? 'cw-detail-tag--measured' : 'cw-detail-tag--illus') + '">' + escapeHtml(badgeLabel) + '</span>'
              + '</div>';
          } else if (isMeasured && tok === 0) {
            html += '<div class="cw-detail-token-row">'
              + '<span class="cw-detail-token cw-faint">0 ' + escapeHtml(t('cwe_tokensWord')) + '</span>'
              + '<span class="cw-detail-tag cw-detail-tag--measured">' + escapeHtml(t('cwe_measured')) + '</span>'
              + '</div>'
              + '<div class="cw-detail-zero-note">' + escapeHtml(t('cwe_zeroTokens')) + '</div>';
          }
        }
        if (subTok > 0) {
          html += '<div class="cw-detail-subtok">' + escapeHtml(t('cwe_tokensInSubagent', fmt(subTok))) + '</div>';
        }
        html += '<p class="cw-detail-desc">' + renderCode(evtDesc(hovEvent)) + '</p>';

        const visBg = hovEvent.vis === 'full' ? 'var(--cw-you-bg2)' : 'var(--cw-surface-2)';
        const visBorder = hovEvent.vis === 'full' ? 'var(--cw-you-ring)' : 'var(--cw-border)';
        const dot = hovEvent.vis === 'full' ? '●' : hovEvent.vis === 'brief' ? '◐' : '○';
        const dotCol = hovEvent.vis === 'full' ? 'var(--cw-you)' : 'var(--cw-text-dim)';
        html += '<div class="cw-vis-box" style="background:' + visBg + ';border:1px solid ' + visBorder + '">'
          + '<div class="cw-vis-box-inner">'
          +   '<span style="font-size:13px;color:' + dotCol + '">' + dot + '</span>'
          +   '<span class="cw-vis-box-label">' + escapeHtml(t(VIS_META[hovEvent.vis].labelKey)) + '</span>'
          + '</div>'
          + '<div class="cw-vis-box-desc">' + escapeHtml(t(VIS_META[hovEvent.vis].subKey)) + '</div>'
          + '</div>';

        const tip = evtTip(hovEvent);
        if (tip) {
          html += '<div class="cw-tip-box">'
            + '<div class="cw-tip-box-title"><span>💡</span> ' + escapeHtml(t('cwe_saveContext')) + '</div>'
            + '<div class="cw-tip-box-body">' + renderCode(tip) + '</div>'
            + '</div>';
        }
        if (hovEvent.link) {
          html += '<a href="' + escapeHtml(localizeDocsUrl(hovEvent.link)) + '" target="_blank" class="cw-learn-more">' + escapeHtml(t('cwe_learnMore')) + '</a>';
        }
        html += '</div>';
      } else {
        html += '<div class="cw-hover-hint">'
          + '<div class="cw-hover-hint-icon">👁</div>'
          + '<div class="cw-hover-hint-title">' + escapeHtml(t('cwe_hoverHintTitle')) + '</div>'
          + '<div class="cw-hover-hint-desc">' + escapeHtml(t('cwe_hoverHintDesc')) + '</div>'
          + '</div>';
      }

      if (state.mode !== 'session') {
        html += '<div class="cw-takeaway-box">'
          + '<div class="cw-takeaway-label">' + escapeHtml(t('cwe_keyTakeaway')) + '</div>'
          + '<div class="cw-takeaway-body">' + escapeHtml(takeaway) + '</div>'
          + '</div>';

        html += '<div class="cw-terminal-box">'
          + '<div class="cw-terminal-label">' + escapeHtml(t('cwe_terminalView')) + '</div>'
          + '<div class="cw-detail-desc--sm">' + escapeHtml(terminalView) + '</div>'
          + '</div>';
      }

      // Mixed data note — shown when we have at least one measured stat
      const hasMeasured = stats && Object.values(stats).some((v) => v != null && v > 0);
      if (hasMeasured && state.time > 0) {
        html += '<div class="cw-mixed-note">'
          + '<span class="cw-mixed-note-icon">ℹ</span>'
          + '<span>' + escapeHtml(t('cwe_mixedDataNote')) + '</span>'
          + '</div>';
      }

      detailEl.innerHTML = html;
      detailEl.scrollTop = 0;
    }

    function update() {
      const view = computeView();
      const pct = view.totalTokens / state.budget * 100;
      // barColor: dynamic threshold colour — must stay JS-side since it drives
      // canvas ctx.fillStyle and inline element colour simultaneously.
      // Uses CSS vars so the values follow the theme palette.
      const _cwStyle = getComputedStyle(root);
      const barColor = pct > 75
        ? (_cwStyle.getPropertyValue('--cw-accent').trim() || '#D97757')
        : pct > 50
          ? (_cwStyle.getPropertyValue('--cw-gold').trim() || '#B8860B')
          : (_cwStyle.getPropertyValue('--cw-you').trim() || '#558A42');

      // Header tokens
      tokensDisplay.style.color = barColor;
      const prefix = state.mode === 'session' ? '' : '~';
      tokensDisplay.innerHTML = prefix + fmt(view.totalTokens) + '<span class="cw-tokens-word">' + escapeHtml(t('cwe_tokensWord')) + '</span>';
      // Collect unique real model names for the current session (if any).
      let modelsStr = '';
      if (state.mode === 'session' && state.sessionEvents.length > 0) {
        const seen = {};
        state.sessionEvents.forEach((e) => {
          if (!e.model) return;
          // Skip synthetic markers Claude Code writes for tool-result pseudo-messages.
          if (e.model.indexOf('<') >= 0 || e.model === 'unknown') return;
          seen[shortModel(e.model)] = true;
        });
        modelsStr = Object.keys(seen).join(', ');
      }
      if (tokensSub) {
        const tag = state.mode === 'session' ? t('cwe_measured') : t('cwe_illustrative');
        const pctStr = fmtPct(pct);
        let text = '/ ' + fmt(state.budget) + ' (' + pctStr + ')';
        if (modelsStr) text += ' · ' + modelsStr;
        text += ' · ' + tag;
        tokensSub.textContent = text;
      }
      // Budget help tooltip — general explanation only (size + model now inline).
      if (budgetHelp) {
        budgetHelp.setAttribute('data-tip', t('cwe_budgetHelp'));
      }

      // Top progress line
      progressTop.style.width = pct + '%';
      progressTop.style.background = barColor;

      // Stacked bar
      renderBarSegments(view);

      // Legend percentages — shown as a CSS hover tooltip (data-tip attribute).
      // Denominator is the sum over all visible blocks so percentages sum to ~100%.
      const catTotals = {};
      view.blocks.forEach((b) => { catTotals[b.color] = (catTotals[b.color] || 0) + b._tokens; });
      const catSum = Object.values(catTotals).reduce((s, v) => s + v, 0) || 1;
      legendEl.querySelectorAll('[data-cw-pct]').forEach((el) => {
        const c = el.getAttribute('data-cw-pct');
        const label = el.getAttribute('data-cw-label') || '';
        const pct = ((catTotals[c] || 0) / catSum) * 100;
        const pctStr = fmtPct(pct);
        const tokStr = fmt(catTotals[c] || 0);
        el.setAttribute('data-tip', label + ': ' + pctStr + ' · ' + tokStr + ' ' + t('cwe_tokensWord'));
      });

      // Timeline + detail
      renderTimeline(view);
      renderDetail(view);

      const gate = activeGateNow();
      // Auto-scroll timeline
      if (view.isCompacted) {
        timelineEl.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (state.playing || gate) {
        timelineEl.scrollTop = timelineEl.scrollHeight;
      }
      // Re-render virtual rows after scroll position may have changed
      updateVirtualRows();

      // Bottom progress (scrubber = playback position; label = context usage in session mode
      // so it matches the top bar and header — avoids showing "100%" vs "18.7%" confusion).
      progressBottom.style.width = (state.time * 100) + '%';
      if (state.mode === 'session') {
        percentEl.textContent = fmtPct(pct);
      } else {
        percentEl.textContent = Math.round(state.time * 100) + '%';
      }

      // Play button icon (reuses `gate` computed earlier for focus restore)
      playBtn.textContent = state.time >= 1 ? '↺' : state.playing ? '⏸' : '▶';
      playBtn.setAttribute('aria-label', state.time >= 1 ? 'Restart' : gate ? 'Continue' : state.playing ? 'Pause' : 'Play');
    }

    // ── Animation loop ──
    function startAnim() {
      if (state.rafId) cancelAnimationFrame(state.rafId);
      state.lastTs = null;
      state.playing = true;
      const tick = (ts) => {
        if (!root.isConnected) { state.playing = false; return; }
        if (!state.playing) return;
        if (state.lastTs === null) state.lastTs = ts;
        const dt = (ts - state.lastTs) / 1000;
        state.lastTs = ts;
        // Session mode: slow down for long timelines so each entry is legible
        // (aim for ~1 entry per second regardless of session length).
        const speed = state.mode === 'session'
          ? 0.032 / Math.max(1, Math.min(6, (state.sessionEvents.length || 1) / 36))
          : 0.032;
        const next = state.time + dt * speed;
        const prev = state.time;
        const gates = activeGates();
        const gate = gates.find((g, i) => i >= state.gatesPassed && next >= g.at && prev < g.resumeTo);
        if (gate) {
          state.time = gate.at;
          state.playing = false;
          update();
          return;
        }
        if (next >= 1) {
          state.time = 1;
          state.playing = false;
          update();
          return;
        }
        state.time = next;
        update();
        state.rafId = requestAnimationFrame(tick);
        window._cwRafId = state.rafId;
      };
      state.rafId = requestAnimationFrame(tick);
      window._cwRafId = state.rafId;
      update();
    }

    function sendGate() {
      const gate = activeGateNow();
      if (!gate) return;
      const isCompact = gate.kind === 'compact';
      state.gatesPassed += 1;
      state.time = gate.resumeTo;
      state.selIdx = null;
      state.hovIdx = null;
      if (!isCompact) startAnim(); else { state.playing = false; update(); }
    }

    function togglePlay() {
      if (state.time >= 1) {
        state.time = 0;
        state.gatesPassed = 0;
        state.selIdx = null;
        state.hovIdx = null;
        startAnim();
        return;
      }
      if (activeGateNow()) { sendGate(); return; }
      if (state.playing) { state.playing = false; update(); } else { startAnim(); }
    }

    // ── Event wiring ──
    root.addEventListener('click', (e) => {
      state.hasInteracted = true;
      const startBtn = e.target.closest('[data-cw-start]');
      if (startBtn) { startAnim(); return; }
      const gateBtn = e.target.closest('[data-cw-gate]');
      if (gateBtn) { sendGate(); return; }
      const item = e.target.closest('[data-cw-item]');
      if (item) {
        const i = parseInt(item.getAttribute('data-cw-item'), 10);
        state.selIdx = state.selIdx === i ? null : i;
        update();
        return;
      }
    });

    root.addEventListener('mouseover', (e) => {
      const item = e.target.closest('[data-cw-item]');
      if (item) { state.hovIdx = parseInt(item.getAttribute('data-cw-item'), 10); update(); return; }
      const leg = e.target.closest('[data-cw-legend]');
      if (leg) {
        state.hovCat = leg.getAttribute('data-cw-legend');
        update();
        showFloatTipFor(leg);
        return;
      }
    });

    root.addEventListener('mouseout', (e) => {
      const leaving = e.relatedTarget;
      if (e.target.closest('[data-cw-item]')) {
        if (!leaving || !leaving.closest || !leaving.closest('[data-cw-item]')) {
          state.hovIdx = null; update();
        }
      }
      if (e.target.closest('[data-cw-legend]')) {
        if (!leaving || !leaving.closest || !leaving.closest('[data-cw-legend]')) {
          state.hovCat = null; update();
          hideFloatTip();
        }
      }
    });

    // Canvas bar interactions (replaces data-cw-block delegation)
    barEl.addEventListener('mousemove', (e) => {
      const seg = barSegmentAt(e.clientX);
      const newIdx = seg ? seg.visIdx : null;
      if (newIdx !== state.hovIdx) {
        state.hovIdx = newIdx;
        state.hovCat = null;
        update();
      }
    });
    barEl.addEventListener('mouseleave', () => {
      if (state.hovIdx !== null) { state.hovIdx = null; update(); }
    });
    barEl.addEventListener('click', (e) => {
      state.hasInteracted = true;
      const seg = barSegmentAt(e.clientX);
      if (seg) {
        state.selIdx = state.selIdx === seg.visIdx ? null : seg.visIdx;
        update();
      }
    });

    // ── Mode + session combobox wiring ──
    const replayableSessions = listReplayableSessionsScoped();

    // Combobox state
    const ui = {
      search: '',       // current filter query
      sort: 'recent',   // 'recent' | 'turns' | 'tokens'
      // Set to true whenever the sort criterion actually changes. The next
      // renderSessionList() consumes it, resets sessionList.scrollTop, and
      // clears it back to false. Opening the list with the SAME sort leaves
      // the scroll offset untouched so users can scroll, pick an item, and
      // later re-open the list back at the same position.
      _pendingScrollReset: false
    };

    function cleanSessionSnippet(raw) {
      if (!raw) return null;
      // Codex composes a "You are working in {cwd}. {task}" system prefix for
      // parallel/batch runs, making those sessions look identical in the list —
      // strip it so the real task shows. Harmless for Claude (won't match).
      raw = raw.replace(/^You are working in .+?\.\s+/, '');
      if (!raw) return null;
      // <command-name> can appear anywhere (e.g. after <command-message>)
      const cmd = raw.match(/<command-name>([\s\S]*?)(?:<\/command-name>|$)/i);
      if (cmd) {
        const name = cmd[1].replace(/<.*$/, '').trim();
        if (!name) return null;
        const cmdStr = name.startsWith('/') ? name : '/' + name;
        const args = raw.match(/<command-args>([\s\S]*?)(?:<\/command-args>|$)/i);
        const argsStr = args ? args[1].replace(/<.*$/, '').trim() : '';
        return argsStr ? cmdStr + ' ' + argsStr : cmdStr;
      }
      // Strip leading XML-like wrapper tags (hooks, system-reminder, etc.) iteratively
      const leadingTag = /^<([a-z][a-z0-9-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*|^<[a-z][a-z0-9-]*(?:\s[^>]*)?\/>\s*/i;
      let s = raw;
      let prev;
      do { prev = s; s = s.replace(leadingTag, ''); } while (s !== prev);
      // Drop unclosed/truncated leading tag (e.g. "<command-nam" or "<user-prompt-submit-hook>truncated...")
      s = s.replace(/^<[a-z][a-z0-9-]*[\s\S]*$/, '').trim();
      return s || null;
    }

    function formatSessionOption(s) {
      const d = new Date(s.maxTs);
      const pad = (n) => (n < 10 ? '0' + n : '' + n);
      const dayNames = (t('dayNames') || 'Sun,Mon,Tue,Wed,Thu,Fri,Sat').split(',');
      const dateStr = (d.getMonth() + 1) + '/' + d.getDate() + ' ' + (dayNames[d.getDay()] || '')
        + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      const raw = (s.firstPrompt && s.firstPrompt.text) ? s.firstPrompt.text : null;
      const cleaned = cleanSessionSnippet(raw);
      const hasSnippet = !!cleaned;
      const snippet = cleaned || '(no preview)';
      const modelStr = s.model ? shortModel(s.model) : '';
      const peakStr = s.peakTokens > 0 ? fmt(s.peakTokens) : '';
      return { snippet: snippet, hasSnippet: hasSnippet, dateStr: dateStr, turns: s.count, modelStr: modelStr, peakStr: peakStr };
    }

    // Apply search / sort / global period to produce the visible session list.
    // The date range comes from the left-panel period filter (currentPeriod /
    // customDateRange) — same knob that drives the rest of the dashboard.
    function sessionInGlobalPeriod(s) {
      if (customDateRange) {
        return s.maxTs >= customDateRange.start.getTime() && s.maxTs <= customDateRange.end.getTime();
      }
      if (currentPeriod === 0) return true;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - (currentPeriod - 1));
      cutoff.setHours(0, 0, 0, 0);
      return s.maxTs >= cutoff.getTime();
    }
    function filteredSessions() {
      const q = ui.search.trim().toLowerCase();
      let list = replayableSessions.filter((s) => {
        if (!sessionInGlobalPeriod(s)) return false;
        if (!q) return true;
        const txt = ((s.firstPrompt && s.firstPrompt.text) || '').toLowerCase();
        return txt.indexOf(q) >= 0 || s.id.toLowerCase().indexOf(q) >= 0;
      });
      if (ui.sort === 'turns') {
        list = list.slice().sort((a, b) => b.count - a.count);
      } else if (ui.sort === 'tokens') {
        list = list.slice().sort((a, b) => b.peakTokens - a.peakTokens);
      } else {
        list = list.slice().sort((a, b) => b.maxTs - a.maxTs);
      }
      return list;
    }

    function renderSessionList() {
      const list = filteredSessions();
      if (list.length === 0) {
        sessionItems.innerHTML = '<div class="cw-session-no-match">' + escapeHtml(t('cwe_noMatch')) + '</div>';
        sessionNav.style.display = 'none';
        return;
      }
      const html = list.map((s) => {
        const f = formatSessionOption(s);
        const active = s.id === state.sessionId;
        const rowBg = active ? 'background:var(--cw-accent-bg)' : '';
        const metaParts = [f.dateStr, fmtCompact(f.turns) + ' ' + t('cwe_sessionTurns')];
        const tagParts = [];
        if (f.modelStr) tagParts.push('<span class="cw-pick-tag--accent">' + escapeHtml(f.modelStr) + '</span>');
        if (f.peakStr)  tagParts.push('<span class="cw-pick-tag--neutral">' + escapeHtml(f.peakStr) + ' ctx</span>');
        const snippetCls = f.hasSnippet ? 'cw-pick-snippet--plain' : 'cw-pick-snippet--faint';
        return '<div data-cw-pick="' + escapeHtml(s.id) + '" class="cw-pick-row" style="' + rowBg + '">'
          +   '<div data-cw-tip="' + escapeHtml(f.snippet) + '" class="' + snippetCls + '">' + escapeHtml(f.snippet) + '</div>'
          +   '<div class="cw-pick-meta-row">'
          +     '<span class="cw-pick-meta-text">' + escapeHtml(metaParts.join(' · ')) + '</span>'
          +     tagParts.join('')
          +   '</div>'
          + '</div>';
      }).join('');
      sessionItems.innerHTML = html;
      sessionNav.style.display = list.length > 3 ? 'flex' : 'none';
      bindSnippetTooltips();
    }

    function bindSnippetTooltips() {
      let tipEl = null;
      const removeTip = () => { if (tipEl) { tipEl.remove(); tipEl = null; } };
      sessionItems.querySelectorAll('[data-cw-tip]').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          const tip = el.dataset.cwTip;
          if (!tip || el.scrollWidth <= el.offsetWidth) return;
          removeTip();
          tipEl = document.createElement('div');
          tipEl.className = 'period-tooltip';
          tipEl.style.maxWidth = '480px';
          tipEl.style.whiteSpace = 'normal';
          tipEl.style.wordBreak = 'break-all';
          tipEl.textContent = tip;
          document.body.appendChild(tipEl);
          const r = el.getBoundingClientRect();
          const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
          let left = r.left;
          if (left + tw > window.innerWidth - 8) left = window.innerWidth - tw - 8;
          if (left < 8) left = 8;
          const topAbove = r.top - th - 4;
          tipEl.style.left = left + 'px';
          tipEl.style.top = (topAbove > 8 ? topAbove : r.bottom + 4) + 'px';
        });
        el.addEventListener('mouseleave', removeTip);
      });
    }

    function openSessionList() {
      if (replayableSessions.length === 0) return;
      renderSessionList();
      sessionList.style.display = 'block';
      // Only reset scroll if the sort was changed since the last render.
      // Otherwise preserve the user's scroll position so picking an item
      // from the middle of the list doesn't lose their place.
      if (ui._pendingScrollReset) {
        sessionList.scrollTop = 0;
        ui._pendingScrollReset = false;
      }
    }
    function closeSessionList() { sessionList.style.display = 'none'; }

    function applySessionInputLabel() {
      const cur = replayableSessions.find((s) => s.id === state.sessionId);
      if (cur) {
        const f = formatSessionOption(cur);
        sessionInput.value = f.snippet + '  —  ' + f.dateStr;
      } else {
        sessionInput.value = '';
      }
    }

    // Renders the metadata panel shown in place of the playback bar when a
    // real session is loaded. Kept separate from the input label so the full
    // prompt snippet stays visible even when the input clips it.
    function renderSessionInfo() {
      if (!sessionInfo) return;
      if (state.mode !== 'session') { sessionInfo.style.display = 'none'; return; }
      const cur = replayableSessions.find((s) => s.id === state.sessionId);
      if (!cur) { sessionInfo.style.display = 'none'; sessionInfo.innerHTML = ''; return; }
      const f = formatSessionOption(cur);
      const chip = (label, value, mono) => {
        if (!value) return '';
        return '<div class="cw-info-chip">'
          +   '<span class="cw-info-label">' + escapeHtml(label) + '</span>'
          +   '<span class="cw-info-value' + (mono ? ' cw-info-value--mono' : '') + '">' + escapeHtml(value) + '</span>'
          + '</div>';
      };
      const parts = [];
      // Prompt snippet takes the remaining width — clipped with ellipsis so
      // long first-prompts do not push the meta chips off the row.
      parts.push('<div class="cw-info-wrap">'
        + '<span class="cw-info-label">' + escapeHtml(t('cwe_infoPrompt')) + '</span>'
        + '<span title="' + escapeHtml(f.snippet) + '" class="cw-info-snippet ' + (f.hasSnippet ? 'cw-info-snippet--plain' : 'cw-info-snippet--faint') + '">' + escapeHtml(f.snippet) + '</span>'
        + '</div>');
      parts.push(chip(t('cwe_infoDate'), f.dateStr, true));
      parts.push(chip(t('cwe_infoTurns'), fmtCompact(f.turns), true));
      if (f.modelStr) parts.push(chip(t('cwe_infoModel'), f.modelStr, true));
      if (f.peakStr)  parts.push(chip(t('cwe_infoPeak'), f.peakStr, true));
      sessionInfo.innerHTML = parts.join('');
      sessionInfo.style.display = 'flex';
    }

    function selectSession(sessionId) {
      const events = buildSessionEventsScoped(sessionId);
      state.sessionId = sessionId;
      state.sessionEvents = events;
      state.sessionLabelStash = null; // new selection — discard any stashed previous label
      ui.search = '';
      // Bump the budget to 1M for sessions whose peak cumulative exceeds 200K
      // (those sessions must have been on a 1m-context model).
      const peak = events.reduce((m, e) => e.cumulative > m ? e.cumulative : m, 0);
      state.budget = peak > MAX ? BIG_MAX : MAX;
      // Default to "full view": show the whole timeline immediately.
      state.time = 1;
      state.gatesPassed = 0;
      state.selIdx = null;
      state.hovIdx = null;
      state.playing = false;
      applySessionInputLabel();
      renderSessionInfo();
      closeSessionList();
      update();
      // Persist selection in the URL so refresh keeps the user on this session.
      contextSubPath = sessionId;
      try { pushState(false); } catch (e) { /* ignore */ }
    }

    function updateSortStyling() {
      sortBtns.forEach((b) => {
        const active = b.getAttribute('data-cw-sort') === ui.sort;
        b.style.background = active ? 'var(--cw-bg)' : 'transparent';
        b.style.color = active ? 'var(--cw-text)' : 'var(--cw-text-2)';
        b.style.boxShadow = active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none';
      });
    }

    function setMode(mode) {
      if (mode === state.mode) return;
      if (mode === 'session' && replayableSessions.length === 0) return;
      state.mode = mode;
      state.time = 0;
      state.gatesPassed = 0;
      state.selIdx = null;
      state.hovIdx = null;
      state.playing = false;
      state.hasInteracted = true;
      modeBtns.forEach((b) => {
        const active = b.getAttribute('data-cw-mode') === mode;
        b.style.background = active ? 'var(--cw-bg)' : 'transparent';
        b.style.color = active ? 'var(--cw-text)' : 'var(--cw-text-2)';
        b.style.boxShadow = active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none';
      });
      if (mode === 'session') {
        sessionTools.style.display = 'inline-flex';
        bottomBar.style.display = 'none';
        if (tlNav) tlNav.style.display = 'flex';
        // Bar hidden → give cw-main the same 16px bottom that the bar used to provide.
        mainEl.style.paddingBottom = '16px';
        // Entering session mode always starts fresh — nothing selected,
        // input shows only the placeholder. User must pick a session.
        state.sessionId = null;
        state.sessionEvents = [];
        state.sessionLabelStash = null;
        state.budget = MAX;
        sessionInput.value = '';
        ui.search = '';
        renderSessionInfo();
        update();
        // Persist mode so refresh keeps the user on the session tab even without a pick.
        contextSubPath = 'session';
        try { pushState(false); } catch (e) { /* ignore */ }
      } else {
        sessionTools.style.display = 'none';
        bottomBar.style.display = 'flex';
        if (tlNav) { tlNav.style.display = 'none'; tlNav.style.opacity = '0'; tlNav.style.pointerEvents = 'none'; }
        mainEl.style.paddingBottom = '0';
        state.budget = MAX;
        closeSessionList();
        renderSessionInfo();
        update();
        // Use 'example' (not '') so re-renders stay in example mode.
        // Empty path '' is reserved for "fresh navigation → default to session".
        contextSubPath = 'example';
        try { pushState(false); } catch (e) { /* ignore */ }
      }
    }

    // Initialize empty-state hint
    if (replayableSessions.length === 0) {
      sessionEmpty.style.display = 'inline';
      modeBtns.forEach((b) => {
        if (b.getAttribute('data-cw-mode') === 'session') {
          b.disabled = true;
          b.style.opacity = '0.4';
          b.style.cursor = 'not-allowed';
        }
      });
    }

    // Restore session state from contextSubPath so re-renders (e.g. scope /
    // period changes) don't bounce the user back to example mode.
    // `pendingContextSid` was only used by the original deep-link path; we now
    // rely on the module-level `contextSubPath` which is kept in sync by
    // setMode() / selectSession() / applyHash().
    pendingContextSid = null;
    const tlNav = document.getElementById('cw-tl-nav');
    const deepLinkSid = contextSubPath;
    if (deepLinkSid === 'session' && replayableSessions.length > 0) {
      state.mode = 'session';
      sessionTools.style.display = 'inline-flex';
      bottomBar.style.display = 'none';
      if (tlNav) tlNav.style.display = 'flex';
      mainEl.style.paddingBottom = '16px';
    } else if (deepLinkSid && deepLinkSid !== 'example' && replayableSessions.some((s) => s.id === deepLinkSid)) {
      state.mode = 'session';
      sessionTools.style.display = 'inline-flex';
      bottomBar.style.display = 'none';
      if (tlNav) tlNav.style.display = 'flex';
      mainEl.style.paddingBottom = '16px';
      selectSession(deepLinkSid);
    } else if (!deepLinkSid && replayableSessions.length > 0) {
      // Fresh navigation (#context with no sub-path) → default to session mode.
      state.mode = 'session';
      sessionTools.style.display = 'inline-flex';
      bottomBar.style.display = 'none';
      if (tlNav) tlNav.style.display = 'flex';
      mainEl.style.paddingBottom = '16px';
      contextSubPath = 'session';
      try { pushState(false); } catch (e) { /* ignore */ }
    }

    // Initialize mode + sort tab styling on first render.
    modeBtns.forEach((b) => {
      const active = b.getAttribute('data-cw-mode') === state.mode;
      if (active) {
        b.style.background = 'var(--cw-bg)';
        b.style.color = 'var(--cw-text)';
        b.style.boxShadow = '0 1px 3px rgba(0,0,0,0.08)';
      }
    });
    updateSortStyling();
    renderSessionInfo();

    modeBtns.forEach((b) => {
      b.addEventListener('click', () => setMode(b.getAttribute('data-cw-mode')));
    });

    // Combobox interactions
    // When a session is selected, any re-interaction (focus via Tab, or mousedown
    // while the input is already focused) should clear the value. We use mousedown
    // AND focus because focus does not re-fire on already-focused inputs.
    function clearInputIfSessionPicked() {
      if (state.sessionId && sessionInput.value && !state.sessionLabelStash) {
        state.sessionLabelStash = sessionInput.value;
        sessionInput.value = '';
        ui.search = '';
      }
    }
    sessionInput.addEventListener('focus', () => {
      clearInputIfSessionPicked();
      openSessionList();
    });
    sessionInput.addEventListener('mousedown', () => {
      clearInputIfSessionPicked();
      openSessionList();
    });
    sessionInput.addEventListener('input', () => {
      ui.search = sessionInput.value;
      openSessionList();
    });
    sessionInput.addEventListener('blur', () => {
      // If the user blurred without actually picking a new session, restore the
      // previous label. selectSession() clears the stash on successful selection,
      // so when stash is still set here it means "no new pick happened".
      if (state.sessionLabelStash) {
        sessionInput.value = state.sessionLabelStash;
        ui.search = '';
      }
      state.sessionLabelStash = null;
    });
    sessionInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeSessionList(); sessionInput.blur(); }
      else if (e.key === 'Enter') {
        const first = sessionList.querySelector('[data-cw-pick]');
        if (first) selectSession(first.getAttribute('data-cw-pick'));
      }
    });
    sessionItems.addEventListener('mousedown', (e) => {
      // mousedown (not click) so the input doesn't lose focus before we select.
      const row = e.target.closest('[data-cw-pick]');
      if (!row) return;
      e.preventDefault();
      selectSession(row.getAttribute('data-cw-pick'));
    });
    // Stored on window (like _cwKeyHandler) so teardownContextExplorer()
    // can remove it — an anonymous listener here would pin detached DOM.
    window._cwMouseHandler = (e) => {
      if (!sessionTools.contains(e.target)) closeSessionList();
    };
    document.addEventListener('mousedown', window._cwMouseHandler);
    // Session list scroll nav — sticky overlay inside the list
    const listTopBtn = document.getElementById('cw-list-top');
    const listBottomBtn = document.getElementById('cw-list-bottom');
    if (listTopBtn) listTopBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); sessionList.scrollTop = 0; });
    if (listBottomBtn) listBottomBtn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); sessionList.scrollTop = sessionList.scrollHeight; });

    // Timeline scroll nav — overlay at bottom-right, visible on hover
    const tlTopBtn = document.getElementById('cw-tl-top');
    const tlBottomBtn = document.getElementById('cw-tl-bottom');
    if (tlNav && timelineEl) {
      const tlWrap = timelineEl.parentElement;
      tlWrap.addEventListener('mouseenter', () => { tlNav.style.opacity = '1'; tlNav.style.pointerEvents = 'auto'; });
      tlWrap.addEventListener('mouseleave', () => { tlNav.style.opacity = '0'; tlNav.style.pointerEvents = 'none'; });
      if (tlTopBtn) tlTopBtn.addEventListener('click', () => { timelineEl.scrollTop = 0; updateVirtualRows(); });
      if (tlBottomBtn) tlBottomBtn.addEventListener('click', () => { timelineEl.scrollTop = timelineEl.scrollHeight; updateVirtualRows(); });
    }
    // Virtual timeline: re-render visible rows on scroll
    timelineEl.addEventListener('scroll', updateVirtualRows, { passive: true });

    sortBtns.forEach((b) => {
      b.addEventListener('mousedown', (e) => {
        // Prevent input blur so the session list stays open and label stash is not restored.
        e.preventDefault();
      });
      b.addEventListener('click', () => {
        const next = b.getAttribute('data-cw-sort');
        if (next === ui.sort) return; // no change, nothing to do
        ui.sort = next;
        updateSortStyling();
        if (sessionList.style.display !== 'none') {
          // Layer is open → apply immediately and reset scroll now.
          renderSessionList();
          sessionList.scrollTop = 0;
        } else {
          // Layer is hidden → defer scroll reset until the next open.
          ui._pendingScrollReset = true;
        }
      });
    });

    playBtn.addEventListener('click', togglePlay);
    const skipBtn = document.getElementById('cw-skip');
    if (skipBtn) skipBtn.addEventListener('click', () => {
      state.playing = false;
      if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
      // In example mode, jump to the current gate rather than past it.
      const nextGate = activeGates().find((g, i) => i >= state.gatesPassed);
      if (state.mode === 'example' && nextGate) {
        state.time = nextGate.at;
      } else {
        state.time = 1;
      }
      update();
    });
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else root.requestFullscreen && root.requestFullscreen().catch(() => {});
    });
    window._cwFsHandler = () => {
      state.isFullscreen = !!document.fullscreenElement;
      fsBtn.textContent = state.isFullscreen ? '⤡' : '⛶';
    };
    document.addEventListener('fullscreenchange', window._cwFsHandler);

    // Keyboard: Space
    window._cwKeyHandler = (e) => {
      if (!root.isConnected) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
      const rect = root.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;
      if (e.code === 'Space') {
        if (!state.hasInteracted) return;
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', window._cwKeyHandler);

    update();
  }

