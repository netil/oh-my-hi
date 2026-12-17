  // ── Provider (tool) helpers ──
  // A scope belongs to a provider (harness/tool). Claude scopes omit the field,
  // so it defaults to 'claude'. Codex (and future tools) set scope.provider.
  function scopeProvider(id) {
    const s = (DATA.scopes || []).find((x) => x.id === id);
    return (s && s.provider) || 'claude';
  }
  function providerLabel(p) {
    if (p === 'codex') return t('providerCodex');
    return t('providerClaude');
  }
  // Classify a pricing-table key by tool: OpenAI/Codex keys are gpt-*, the rest
  // are Anthropic/Claude. Used to show only the active tool's rate table.
  function pricingKeyProvider(key) {
    return key.indexOf('gpt-') === 0 ? 'codex' : 'claude';
  }

  // Distinct providers present in the data, in scope order.
  function availableProviders() {
    const seen = [];
    (DATA.scopes || []).forEach((s) => {
      const p = s.provider || 'claude';
      if (seen.indexOf(p) === -1) seen.push(p);
    });
    return seen;
  }

  function populateScopeSelect() {
    scopeSelect.innerHTML = '';
    const scopes = DATA.scopes || [];
    const addOption = (parent, s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      opt.title = s.projectPath || s.configPath || '';
      if (s.id === currentScope) opt.selected = true;
      parent.appendChild(opt);
    };
    // Scopes for the active tool filter (C) — always a single concrete tool,
    // so no <optgroup> grouping is needed (the filter separates tools instead).
    scopes.filter((s) => (s.provider || 'claude') === currentProvider).forEach((s) => addOption(scopeSelect, s));
    const sel = scopes.find((s) => s.id === currentScope);
    scopeSelect.title = sel ? (sel.projectPath || sel.configPath || '') : '';
  }

  // C: segmented tool filter — one pill per tool that actually has data
  // (Claude / Codex), no "All". Hidden unless more than one tool is present.
  function renderProviderFilter() {
    if (!providerFilter) return;
    const provs = availableProviders();
    if (provs.length <= 1) { providerFilter.hidden = true; return; }
    providerFilter.hidden = false;
    providerFilter.innerHTML = provs.map((p) =>
      '<button type="button" class="provider-filter-btn' + (p === currentProvider ? ' active' : '') +
      '" data-provider="' + p + '" title="' + escapeHtml(providerLabel(p)) + '">' +
      escapeHtml(providerLabel(p)) + '</button>'
    ).join('');
    providerFilter.querySelectorAll('.provider-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => onProviderChange(btn.dataset.provider));
    });
  }

  function onProviderChange(p) {
    // Switching tool always jumps to that tool's first scope.
    if (p === currentProvider) return;
    currentProvider = p;
    try { localStorage.setItem('harness-provider', p); } catch (_) {}
    const first = (DATA.scopes || []).find((s) => (s.provider || 'claude') === p);
    if (first) { currentScope = first.id; try { localStorage.setItem('harness-scope', currentScope); } catch (_) {} }
    renderProviderFilter();
    populateScopeSelect();
    currentDetail = null;
    pushState(true);
    render();
    if (DATA._apiMode) {
      const range = computeCurrentPeriodRange();
      if (range) refetchUsage(range);
    }
  }

  function onScopeChange() {
    currentScope = scopeSelect.value;
    try { localStorage.setItem('harness-scope', currentScope); } catch (_) {}
    const sel = DATA.scopes.find((s) => { return s.id === currentScope; });
    scopeSelect.title = sel ? (sel.projectPath || sel.configPath || '') : '';
    // Clear detail view but keep current category/page
    currentDetail = null;
    const scrollPos = content.scrollTop;
    skipScrollReset = true;
    pushState(true);
    render();
    skipScrollReset = false;
    requestAnimationFrame(() => { content.scrollTop = scrollPos; });
    // API mode: fetch usage for the new scope if not already hydrated.
    if (DATA._apiMode) {
      const sd = DATA.scopeData[currentScope];
      if (sd && (!sd.usage || !sd.usage.tokenEntries)) {
        const range = computeCurrentPeriodRange();
        if (range) refetchUsage(range);
      }
    }
  }

  function onSearchInput() {
    searchQuery = searchInput.value.trim().toLowerCase();
    renderSidebar();
  }

  // ── Data helpers ──
  function getScopeData() {
    return DATA.scopeData[currentScope] || {};
  }

  // Accumulated set of days (local Y-M-D) that have activity, per scope. Grows
  // as usage is fetched for any period and never shrinks — so the calendar's
  // has-data markers stay complete even after a narrow custom-range fetch
  // replaces DATA.scopeData[scope].usage. Keyed by scope.
  const _activeDaysByScope = {};
  function recordActiveDays(scope, usage) {
    if (!usage) return;
    let set = _activeDaysByScope[scope] || (_activeDaysByScope[scope] = new Set());
    const arrs = [usage.tokenEntries, usage.promptStats, usage.latencyEntries, usage.skills, usage.agents, usage.commands];
    for (const arr of arrs) {
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const ts = arr[i].timestamp;
        let dt = null;
        if (typeof ts === 'number') dt = new Date(ts);
        else if (typeof ts === 'string') dt = new Date(ts);
        else if (arr[i].date) dt = new Date(arr[i].date);
        if (dt && !isNaN(dt.getTime())) {
          set.add(dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0'));
        }
      }
    }
  }

  // The calendar must offer the FULL data range regardless of the current
  // period, so once per scope fetch all-time usage (into the accumulator only —
  // never replacing the current view's usage) to complete the active-days set.
  const _activeDaysFull = {};
  async function ensureAllActiveDays(scope) {
    if (_activeDaysFull[scope]) return false;
    if (!DATA._apiMode) {
      recordActiveDays(scope, (DATA.scopeData[scope] || {}).usage);
      _activeDaysFull[scope] = true;
      return true;
    }
    const dr = DATA._dateRange;
    const from = dr && dr.from ? Math.floor(dr.from) : 0;
    const to = dr && dr.to ? Math.floor(dr.to) : Date.now();
    try {
      const res = await fetch('/api/usage?scope=' + encodeURIComponent(scope) + '&from=' + from + '&to=' + to);
      if (!res.ok) return false;
      const u = await res.json();
      if (u && u.error) return false;
      recordActiveDays(scope, u);
      _activeDaysFull[scope] = true;
      return true;
    } catch (e) { return false; }
  }

  // The overview's 30-day panels compare against the 30 days before them.
  const USAGE_MIN_FETCH_DAYS = 60;

  // Compute the timestamp range (ms) matching the current period / custom
  // range controls. Used by the API loader to request only the needed slice.
  function computeCurrentPeriodRange() {
    const now = Date.now();
    if (customDateRange) {
      return { from: customDateRange.start.getTime(), to: customDateRange.end.getTime() };
    }
    if (currentPeriod === 0 || currentPeriod < 0) {
      // All-time — use the scope's dateRange if available, otherwise a wide window.
      const sd = DATA.scopeData && DATA.scopeData[currentScope];
      const dr = sd && sd.dateRange;
      if (dr && dr.start && dr.end) {
        return { from: new Date(dr.start).getTime(), to: new Date(dr.end).getTime() };
      }
      return { from: 0, to: now };
    }
    // Fetch more than the period: the previous equal-length period (for the
    // % change figures) and at least USAGE_MIN_FETCH_DAYS for the overview's
    // fixed 7/30-day panels. Pages filter to the period themselves (as in file
    // mode, which holds all data). Start at local midnight like filterByPeriod.
    const start = new Date();
    start.setDate(start.getDate() - (Math.max(currentPeriod * 2, USAGE_MIN_FETCH_DAYS) - 1));
    start.setHours(0, 0, 0, 0);
    return { from: start.getTime(), to: now };
  }

  // Abort controller for in-flight /api/usage fetches — cancelled on each new request.
  let _usageFetchAbort = null;

  // Fetch usage data for the given scope+range from the server API and
  // replace DATA.scopeData[scope].usage. Returns true on success.
  async function fetchUsageForPeriod(scope, fromMs, toMs) {
    if (!DATA._apiMode) return false;
    if (!DATA.scopeData[scope]) return false;
    if (_usageFetchAbort) _usageFetchAbort.abort();
    _usageFetchAbort = new AbortController();
    const signal = _usageFetchAbort.signal;
    try {
      const params = new URLSearchParams({
        scope,
        from: String(Math.floor(fromMs)),
        to: String(Math.floor(toMs))
      });
      const res = await fetch('/api/usage?' + params, { signal });
      if (!res.ok) return false;
      const usage = await res.json();
      if (usage && usage.error) return false; // e.g. db_not_ready
      DATA.scopeData[scope].usage = usage;
      recordActiveDays(scope, usage); // accumulate for the calendar's has-data markers
      DATA._usageReady = true;
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return null; // superseded by newer fetch
      return false;
    }
  }

  // Refetch usage for the current scope and the given range. While the fetch
  // is in flight the content area is dimmed (DATA._usageReady drives the
  // `usage-loading` class); on failure a dismissible error strip with a retry
  // action is shown instead of silently keeping mislabeled stale data.
  function setUsageLoading(loading) {
    DATA._usageReady = !loading;
    content.classList.toggle('usage-loading', loading);
  }

  function refetchUsage(range) {
    removeUsageFetchError();
    setUsageLoading(true);
    fetchUsageForPeriod(currentScope, range.from, range.to).then((ok) => {
      if (ok === null) return; // aborted — a newer request owns the UI state
      setUsageLoading(false);
      if (ok) {
        render();
      } else {
        showUsageFetchError();
      }
    });
  }

  function removeUsageFetchError() {
    const prev = document.getElementById('usage-fetch-error');
    if (prev) prev.remove();
  }

  function showUsageFetchError() {
    removeUsageFetchError();
    const strip = document.createElement('div');
    strip.id = 'usage-fetch-error';
    strip.className = 'usage-error-strip';
    strip.innerHTML = '<span>' + t('usageFetchError') + '</span>'
      + '<button type="button" class="usage-error-retry">' + t('usageFetchRetry') + '</button>'
      + '<button type="button" class="usage-error-dismiss" aria-label="' + t('dismiss') + '">✕</button>';
    strip.querySelector('.usage-error-retry').addEventListener('click', () => {
      const range = computeCurrentPeriodRange();
      strip.remove();
      if (range) refetchUsage(range);
    });
    strip.querySelector('.usage-error-dismiss').addEventListener('click', () => { strip.remove(); });
    content.insertBefore(strip, content.firstChild);
  }

  function getItems(category) {
    return getScopeData()[category] || [];
  }

  function getUsage() {
    return getScopeData().usage || {};
  }

  function getItemName(category, item) {
    if (category === 'hooks' && item.event) {
      return item.matcher && item.matcher !== '*'
        ? item.event + ' (' + item.matcher + ')'
        : item.event;
    }
    return item.name || item.event || item.filePath || 'Unknown';
  }

  function getPluginAuthor(pluginName) {
    if (!pluginName) return null;
    let plugins = getScopeData().plugins || [];
    let plugin = plugins.find((p) => { return p.name === pluginName; });
    return plugin ? plugin.author || null : null;
  }

  // Category color map for type badges
  const TYPE_BADGE_COLORS = {
    configFiles: '#059669',
    skills: '#4263eb', agents: '#7c3aed', plugins: '#0ca678',
    hooks: '#e8590c', memory: '#0891b2', mcpServers: '#dc2626',
    rules: '#6b7280', principles: '#4f46e5'
  };

  /** Render a round type badge for a category */
  function typeBadge(category) {
    let cat = CATEGORIES.find((c) => { return c.key === category; });
    const label = cat ? getCatLabel(cat) : category;
    let color = TYPE_BADGE_COLORS[category] || '#6b7280';
    return '<span class="type-badge" style="background:' + color + '">' + escapeHtml(label) + '</span>';
  }

  /** Render parent plugin info if applicable */
  function parentBadge(category, itemName) {
    if (category !== 'skills') return '';
    let sd = getScopeData();
    const skill = (sd.skills || []).find((s) => { return s.name === itemName; });
    if (!skill || !skill.plugin) return '';
    return '<span class="parent-badge" data-action="goto-detail" data-category="plugins" data-name="' + escapeHtml(skill.plugin) + '">' + escapeHtml(skill.plugin) + '</span>';
  }

  function filterByPeriod(items, dateField, days) {
    if ((days === 0 || days < 0) && !customDateRange) return items;
    if (customDateRange) {
      return items.filter((i) => {
        let d = new Date(i[dateField]);
        return d >= customDateRange.start && d <= customDateRange.end;
      });
    }
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (days - 1));
    cutoff.setHours(0, 0, 0, 0);
    return items.filter((i) => { return new Date(i[dateField]) >= cutoff; });
  }

  function getUsageList(type) {
    let usage = getUsage();
    if (type === 'mcpServers') return usage.mcpCalls || [];
    return usage[type] || [];
  }

  function countUsage(type, name, days) {
    let list = getUsageList(type);
    const filtered = filterByPeriod(list, 'timestamp', days);
    const matched = name ? filtered.filter((i) => matchUsageName(i.name, name)) : filtered;
    return matched.reduce((sum, r) => sum + countOf(r), 0);
  }

  function getLastUsed(type, name) {
    let list = getUsageList(type);
    let items = list.filter((i) => { return matchUsageName(i.name, name); }).sort((a, b) => { return new Date(b.timestamp) - new Date(a.timestamp); });
    return items.length > 0 ? items[0].timestamp : null;
  }

  function calcChange(type, name, days) {
    if (days === 0 && !customDateRange) return null;
    const list = getUsageList(type);
    if (customDateRange) {
      const rangeDays = Math.ceil((customDateRange.end - customDateRange.start) / 86400000);
      const prevEnd = new Date(customDateRange.start);
      prevEnd.setDate(prevEnd.getDate() - 1);
      let prevStart = new Date(prevEnd);
      prevStart.setDate(prevStart.getDate() - rangeDays);
      let cur = list.filter((i) => {
        let d = new Date(i.timestamp);
        return d >= customDateRange.start && d <= customDateRange.end && (!name || matchUsageName(i.name, name));
      }).length;
      let prev = list.filter((i) => {
        let d = new Date(i.timestamp);
        return d >= prevStart && d <= prevEnd && (!name || matchUsageName(i.name, name));
      }).length;
      if (prev === 0) return cur > 0 ? 100 : 0;
      return Math.round(((cur - prev) / prev) * 100);
    }
    let now = new Date();
    let curStart = new Date(now);
    curStart.setDate(curStart.getDate() - days);
    const prevStart2 = new Date(curStart);
    prevStart2.setDate(prevStart2.getDate() - days);
    const cur2 = list.filter((i) => {
      let d = new Date(i.timestamp);
      return d >= curStart && (!name || matchUsageName(i.name, name));
    }).length;
    let prev2 = list.filter((i) => {
      let d = new Date(i.timestamp);
      return d >= prevStart2 && d < curStart && (!name || matchUsageName(i.name, name));
    }).length;
    if (prev2 === 0) return cur2 > 0 ? 100 : 0;
    return Math.round(((cur2 - prev2) / prev2) * 100);
  }

  // ── Date formatting ──
  function relativeTime(dateStr) {
    if (!dateStr) return '-';
    let now = new Date();
    let d = new Date(dateStr);
    const diff = now - d;
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    let days = Math.floor(hours / 24);
    const months = Math.floor(days / 30);
    if (seconds < 60) return t('justNow');
    if (minutes < 60) return t('minutesAgo', minutes);
    if (hours < 24) return t('hoursAgo', hours);
    if (days < 30) return t('daysAgo', days);
    if (months < 12) return t('monthsAgo', months);
    return t('yearsAgo', Math.floor(months / 12));
  }

  function formatDate(dateStr) {
    if (!dateStr) return '-';
    let d = new Date(dateStr);
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
  }

  function fmtChartTooltipTitle(d) {
    let dayNames = t('dayNames').split(',');
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0')
      + ' (' + dayNames[d.getDay()] + ')';
  }

  function formatDateTime(dateStr) {
    if (!dateStr) return '-';
    let d = new Date(dateStr);
    const date = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
    const time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
    const offset = -d.getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const hrs = Math.floor(Math.abs(offset) / 60);
    const tz = 'UTC' + sign + hrs;
    return date + ' ' + time + ' (' + tz + ')';
  }

