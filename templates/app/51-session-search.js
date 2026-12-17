  // ── Session full-text search (#tokens-session) ──
  // Needs the serve.mjs HTTP API (/api/search) — rendered only in API mode.
  var _sessionSearchQuery = '';
  var _sessionSearchAbort = null;
  var _sessionSearchTimer = null;

  function renderSessionSearchBox() {
    return '<div class="card session-search-card">'
      + '<input type="search" id="session-search-input" class="session-search-input"'
      + ' placeholder="' + escapeHtml(t('sessionSearchPlaceholder')) + '"'
      + ' aria-label="' + escapeHtml(t('sessionSearchPlaceholder')) + '"'
      + ' value="' + escapeHtml(_sessionSearchQuery) + '">'
      + '<div id="session-search-results" class="session-search-results"></div>'
      + '</div>';
  }

  function bindSessionSearch() {
    var input = document.getElementById('session-search-input');
    if (!input) return;
    input.addEventListener('input', function () {
      _sessionSearchQuery = input.value;
      if (_sessionSearchTimer) clearTimeout(_sessionSearchTimer);
      _sessionSearchTimer = setTimeout(runSessionSearch, 250);
    });
    // Restore results when returning to the page with a previous query
    if (_sessionSearchQuery.trim()) runSessionSearch();
  }

  async function runSessionSearch() {
    var box = document.getElementById('session-search-results');
    if (!box) return;
    var q = _sessionSearchQuery.trim();
    if (!q) { box.innerHTML = ''; return; }
    if (_sessionSearchAbort) _sessionSearchAbort.abort();
    _sessionSearchAbort = new AbortController();
    try {
      var res = await fetch('/api/search?' + new URLSearchParams({ q: q, limit: '20' }), { signal: _sessionSearchAbort.signal });
      if (!res.ok) throw new Error('search returned ' + res.status);
      var data = await res.json();
      renderSessionSearchResults(box, data.results || []);
    } catch (e) {
      if (e.name === 'AbortError') return;
      box.innerHTML = '<div class="session-search-empty">' + t('sessionSearchError') + '</div>';
    }
  }

  function renderSessionSearchResults(box, results) {
    if (results.length === 0) {
      box.innerHTML = '<div class="session-search-empty">' + t('sessionSearchNoResults') + '</div>';
      return;
    }
    var html = '';
    results.forEach(function (r) {
      var scope = (DATA.scopes || []).find(function (s) { return s.id === r.scope; });
      var scopeLabel = scope ? scope.label : (r.scope || '');
      // Server marks matches with \u0001/\u0002 sentinels — escape HTML first,
      // then convert sentinels to <mark> so prompt content can never inject markup.
      var snippet = escapeHtml(r.snippet || '').replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>');
      var dateStr = r.timestamp ? formatDate(new Date(r.timestamp).toISOString()) : '';
      html += '<a class="session-search-result" href="#session/' + encodeURIComponent(r.sessionId) + '" data-session-id="' + escapeHtml(r.sessionId) + '">'
        + '<div class="session-search-result-meta">'
        + '<span>' + dateStr + '</span>'
        + '<span class="session-search-result-scope">' + escapeHtml(scopeLabel) + '</span>'
        + (r.matches > 1 ? '<span>' + t('sessionSearchMatches', fmtNum(r.matches)) + '</span>' : '')
        + '</div>'
        + '<div class="session-search-result-snippet">' + snippet + '</div>'
        + '</a>';
    });
    box.innerHTML = html;
    box.querySelectorAll('.session-search-result').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        currentView = 'session';
        currentSessionId = el.dataset.sessionId;
        currentDetail = null;
        expandedCategories._tokens = true;
        pushState(true);
        render();
      });
    });
  }

  function renderTokensSession() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const tokenEntries = filterByPeriod(usage.tokenEntries || [], 'timestamp', days);

    const sessionMap = {};
    tokenEntries.forEach((e) => {
      const sid = e.sessionId || '_unknown';
      if (!sessionMap[sid]) sessionMap[sid] = { count: 0, minTs: Infinity, maxTs: 0, totalTokens: 0, cost: 0, models: {} };
      const s = sessionMap[sid];
      s.count += 1;
      const ts = typeof e.timestamp === 'number' ? e.timestamp : new Date(e.timestamp).getTime();
      if (ts < s.minTs) s.minTs = ts;
      if (ts > s.maxTs) s.maxTs = ts;
      s.totalTokens += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      s.cost += calcEntryCost(e);
      const m = (e.model || 'unknown').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
      s.models[m] = (s.models[m] || 0) + 1;
    });
    const sessions = Object.values(sessionMap).filter((s) => s.count > 1);
    const bmMap = _loadBm();

    let html = '<div class="page-header"><div class="page-header-row"><h1>📋 ' + t('tokensSession') + '</h1>' + renderExportButtons() + '</div></div>'
      + renderPeriodFilter();

    // Prompt search needs the serve.mjs API — hidden when not served (e.g. file://)
    if (DATA._apiMode) html += renderSessionSearchBox();

    if (sessions.length > 0) {
      const totalSessions = sessions.length;
      const shortSessions = sessions.filter((s) => s.count < 10).length;
      const longSessions = sessions.filter((s) => s.count > 30).length;
      const mediumSessions = totalSessions - shortSessions - longSessions;

      // Per-category change vs previous period
      function calcSessionCatChange(catFn) {
        if ((days === 0 && !customDateRange) || customDateRange) return null;
        const allEntries = usage.tokenEntries || [];
        const now = new Date();
        const curStart = new Date(now); curStart.setDate(curStart.getDate() - (days - 1)); curStart.setHours(0, 0, 0, 0);
        const prevStart = new Date(curStart); prevStart.setDate(prevStart.getDate() - days);
        const buildMap = (entries) => {
          const m = {};
          entries.forEach((e) => { const sid = e.sessionId || '_u'; if (!m[sid]) m[sid] = 0; m[sid]++; });
          return m;
        };
        const curMap  = buildMap(allEntries.filter((e) => new Date(e.timestamp) >= curStart));
        const prevMap = buildMap(allEntries.filter((e) => { const d = new Date(e.timestamp); return d >= prevStart && d < curStart; }));
        const cur  = Object.values(curMap).filter(catFn).length;
        const prev = Object.values(prevMap).filter(catFn).length;
        if (prev === 0) return cur > 0 ? 100 : 0;
        return Math.round(((cur - prev) / prev) * 100);
      }
      const changeShortSessions  = calcSessionCatChange((c) => c < 10);
      const changeMediumSessions = calcSessionCatChange((c) => c >= 10 && c <= 30);
      const changeLongSessions   = calcSessionCatChange((c) => c > 30);

      html += '<div class="overview-hero solo">'
        + renderBarCard({
            titleKey: 'totalSessions',
            total: totalSessions,
            labelWidth: 56,
            summaryHtml: '<span><span class="usage-bar-summary-dot" style="background:#4263eb"></span>' + t('shortSessions') + '</span>'
              + '<span><span class="usage-bar-summary-dot" style="background:#0ca678"></span>' + t('mediumSessions') + '</span>'
              + '<span><span class="usage-bar-summary-dot" style="background:#e8590c"></span>' + t('longSessions') + '</span>',
            rows: [
              { label: t('labelShort'),  value: shortSessions,  change: changeShortSessions,  color: '#4263eb' },
              { label: t('labelMedium'), value: mediumSessions, change: changeMediumSessions, color: '#0ca678' },
              { label: t('labelLong'),   value: longSessions,   change: changeLongSessions,   color: '#e8590c' },
            ],
          })
        + '</div>';

      // Bookmark filter bar
      var bmTags = allTags(bmMap);
      html += '<div class="bookmark-filter-bar" style="margin-top:12px">'
        + '<button class="bookmark-filter-btn' + (_bmFilter === 'all' ? ' active' : '') + '" data-action="filter-bookmarks" data-filter="all">' + t('bmFilterAll') + '</button>'
        + '<button class="bookmark-filter-btn' + (_bmFilter === 'starred' ? ' active' : '') + '" data-action="filter-bookmarks" data-filter="starred">' + t('bmFilterStarred') + '</button>';
      for (var ti = 0; ti < bmTags.length; ti++) {
        html += '<button class="bookmark-filter-btn' + (_bmFilter === bmTags[ti] ? ' active' : '') + '" data-action="filter-bookmarks" data-filter="' + escapeHtml(bmTags[ti]) + '">'
          + '<span class="bookmark-tag" style="border:0;background:none;padding:0">' + escapeHtml(bmTags[ti]) + '</span></button>';
      }
      html += '</div>';

      var allTopSessions = Object.entries(sessionMap)
        .filter((e) => e[0] !== '_unknown' && e[1].count > 1)
        .sort((a, b) => b[1].totalTokens - a[1].totalTokens)
        .slice(0, 50);
      // Apply bookmark filter
      if (_bmFilter === 'starred') {
        allTopSessions = filterSessions(allTopSessions.map(function(e) { return { id: e[0], _e: e }; }), bmMap, { starredOnly: true })
          .map(function(s) { return s._e; });
      } else if (_bmFilter !== 'all') {
        allTopSessions = filterSessions(allTopSessions.map(function(e) { return { id: e[0], _e: e }; }), bmMap, { tagFilter: _bmFilter })
          .map(function(s) { return s._e; });
      }
      var topSessions = allTopSessions.slice(0, 20);
      if (topSessions.length > 0) {
        html += '<div class="card" style="padding:16px;margin-top:12px;overflow-x:auto">'
          + '<div style="font-size:13px;font-weight:600;margin-bottom:4px">' + t('sessionTopList') + '</div>'
          + '<div style="font-size:11px;color:var(--text-secondary);margin-bottom:8px">' + t('sessionTopListHint') + '</div>'
          + '<table class="session-timeline"><thead><tr>'
          + '<th style="width:30px"></th>'
          + '<th>' + t('sessionDate') + '</th>'
          + '<th style="text-align:right">' + t('totalTokens') + '</th>'
          + '<th style="text-align:right">' + t('estimatedCost') + '</th>'
          + '<th style="text-align:right">' + t('sessionDuration') + '</th>'
          + '<th>Model</th>'
          + '</tr></thead><tbody>';
        topSessions.forEach((entry) => {
          const s = entry[1];
          const sid = entry[0];
          const dur = s.maxTs - s.minTs;
          const modelNames = Object.keys(s.models).join(', ');
          const sessionDate = new Date(s.minTs);
          const dowNames = t('dayNames').split(',');
          const dow = dowNames[sessionDate.getDay()] || '';
          const isStarred = bmMap[sid] && bmMap[sid].starred;
          html += '<tr class="session-row" data-session-id="' + escapeHtml(sid) + '" style="cursor:pointer">'
            + '<td><span class="bookmark-star' + (isStarred ? ' active' : '') + '" data-action="toggle-bookmark" data-session-id="' + escapeHtml(sid) + '" title="' + (isStarred ? t('bmUnstar') : t('bmStar')) + '">★</span></td>'
            + '<td>' + formatDate(sessionDate.toISOString()) + ' (' + dow + ')</td>'
            + '<td style="text-align:right">' + fmtCompact(s.totalTokens) + '</td>'
            + '<td style="text-align:right">' + fmtCost(s.cost) + '</td>'
            + '<td style="text-align:right">' + fmtDur(dur) + '</td>'
            + '<td>' + escapeHtml(modelNames) + '</td>'
            + '</tr>';
        });
        html += '</tbody></table></div>';
      } else if (_bmFilter !== 'all') {
        html += '<div class="card" style="padding:16px;text-align:center;color:var(--text-secondary)">' + t('bmNoBookmarks') + '</div>';
      }
      html += '</div>';
    }

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';
    content.innerHTML = html;
    bindContentActions();
    if (DATA._apiMode) bindSessionSearch();
  }

  function renderSessionDetail() {
    if (!currentSessionId) { currentView = 'tokens-session'; renderTokensSession(); return; }

    const usage = getUsage();
    const tokenEntries = (usage.tokenEntries || []).filter((e) => e.sessionId === currentSessionId);
    if (tokenEntries.length === 0) {
      currentView = 'tokens-session'; renderTokensSession(); return;
    }

    const skills = (usage.skills || []).filter((e) => e.sessionId === currentSessionId);
    const agents = (usage.agents || []).filter((e) => e.sessionId === currentSessionId);
    const mcpCalls = (usage.mcpCalls || []).filter((e) => e.sessionId === currentSessionId);
    let totalTokens = 0, totalCost = 0, minTs = Infinity, maxTs = 0;
    const models = {};
    tokenEntries.forEach((e) => {
      const tok = (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      totalTokens += tok;
      totalCost += calcEntryCost(e);
      const ts = typeof e.timestamp === 'number' ? e.timestamp : new Date(e.timestamp).getTime();
      if (ts < minTs) minTs = ts;
      if (ts > maxTs) maxTs = ts;
      const m = (e.model || 'unknown').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
      models[m] = (models[m] || 0) + 1;
    });
    const duration = maxTs - minTs;

    // Bookmark UI for session detail
    const bmMap = _loadBm();
    const isStarred = bmMap[currentSessionId] && bmMap[currentSessionId].starred;
    const bmEntry = bmMap[currentSessionId] || { starred: false, tags: [] };
    const bmTagsStr = (bmEntry.tags || []).join(', ');

    let html = '<button class="session-back-btn" id="session-back">← ' + t('sessionBackToSession') + '</button>'
      + '<div class="page-header">'
      + '<div style="display:flex;align-items:center;gap:12px">'
      + '<h1>📋 ' + t('sessionDetail') + '</h1>'
      + '<span class="bookmark-star' + (isStarred ? ' active' : '') + '" data-action="toggle-bookmark" data-session-id="' + escapeHtml(currentSessionId) + '" style="font-size:22px" title="' + (isStarred ? t('bmUnstar') : t('bmStar')) + '">★</span>'
      + '</div>'
      + '<div class="page-desc">' + formatDateTime(new Date(minTs).toISOString()) + '</div>'
      + '<div style="margin-top:8px;display:flex;align-items:center;gap:8px">'
      + '<span style="font-size:12px;color:var(--text-secondary)">' + t('bmTags') + ':</span>'
      + '<input class="bookmark-tag-input" data-action="set-tags" data-session-id="' + escapeHtml(currentSessionId) + '" value="' + escapeHtml(bmTagsStr) + '" placeholder="' + t('bmTagPlaceholder') + '">'
      + '</div>'
      + '</div>';

    // Stat cards
    html += '<div class="card-grid">'
      + statCard(t('totalTokens'), totalTokens, null, { si: true })
      + statCard(t('estimatedCost'), fmtCost(totalCost), null, { raw: true })
      + statCard(t('sessionDuration'), fmtDur(duration), null, { raw: true })
      + statCard(t('sessionMessages'), tokenEntries.length, null)
      + '</div>';

    // Models
    html += '<div class="section"><div class="section-title">' + t('sessionModels') + '</div>'
      + '<div class="session-badge-list">';
    Object.entries(models).sort((a, b) => b[1] - a[1]).forEach((e) => {
      html += '<span class="session-badge">' + escapeHtml(e[0]) + ' (' + e[1] + ')</span>';
    });
    html += '</div></div>';

    // Skills / Agents / MCP used
    const uniqueSkills = [...new Set(skills.map((s) => s.name))];
    const uniqueAgents = [...new Set(agents.map((a) => a.name))];
    const uniqueMcps = [...new Set(mcpCalls.map((m) => m.name))];

    if (uniqueSkills.length > 0 || uniqueAgents.length > 0 || uniqueMcps.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('sessionInvoked') + '</div>'
        + '<div class="session-badge-list">';
      uniqueSkills.forEach((n) => { html += '<span class="session-badge">🧠 ' + escapeHtml(n) + '</span>'; });
      uniqueAgents.forEach((n) => { html += '<span class="session-badge">🤖 ' + escapeHtml(n) + '</span>'; });
      uniqueMcps.forEach((n) => { html += '<span class="session-badge">🔌 ' + escapeHtml(n) + '</span>'; });
      html += '</div></div>';
    }

    // Timeline table
    html += '<div class="section"><div class="section-title">' + t('sessionTimeline') + '</div>'
      + '<div class="card" style="padding:16px;overflow-x:auto">'
      + '<table class="session-timeline"><thead><tr>'
      + '<th>' + t('sessionTime') + '</th><th>Model</th><th>Context</th>'
      + '<th style="text-align:right">Input</th><th style="text-align:right">Output</th>'
      + '<th style="text-align:right">Cache</th><th style="text-align:right">' + t('estimatedCost') + '</th>'
      + '</tr></thead><tbody>';

    const sorted = tokenEntries.slice().sort((a, b) => {
      const ta = typeof a.timestamp === 'number' ? a.timestamp : new Date(a.timestamp).getTime();
      const tb = typeof b.timestamp === 'number' ? b.timestamp : new Date(b.timestamp).getTime();
      return ta - tb;
    });
    sorted.forEach((e) => {
      const d = typeof e.timestamp === 'number' ? new Date(e.timestamp) : new Date(e.timestamp);
      const time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
      const m = (e.model || 'unknown').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
      const ctx = e.contextName || 'general';
      html += '<tr>'
        + '<td>' + time + '</td>'
        + '<td>' + escapeHtml(m) + '</td>'
        + '<td>' + escapeHtml(ctx) + '</td>'
        + '<td style="text-align:right">' + fmtCompact(e.rawInput || 0) + '</td>'
        + '<td style="text-align:right">' + fmtCompact(e.outputTokens || 0) + '</td>'
        + '<td style="text-align:right">' + fmtCompact((e.cacheRead || 0) + (e.cacheCreation || 0)) + '</td>'
        + '<td style="text-align:right">' + fmtCost(calcEntryCost(e)) + '</td>'
        + '</tr>';
    });
    html += '</tbody></table></div></div>';

    // Compare button — pick another session to compare side-by-side
    html += '<div class="section" style="text-align:center">'
      + '<button class="bookmark-filter-btn" id="session-compare-btn" style="padding:8px 20px;font-size:13px">⚖️ ' + t('cmpBtn') + '</button>'
      + '<div style="font-size:12px;color:var(--text-secondary);margin-top:4px">' + t('cmpPickSecond') + '</div>'
      + '<div id="compare-session-picker" style="display:none;margin-top:12px"></div>'
      + '</div>';

    content.innerHTML = html;
    bindContentActions();

    // Back button
    const backBtn = document.getElementById('session-back');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        currentView = 'tokens-session';
        currentSessionId = null;
        pushState(true);
        render();
      });
    }

    // Compare button — show session picker
    const compareBtn = document.getElementById('session-compare-btn');
    if (compareBtn) {
      compareBtn.addEventListener('click', function() {
        const picker = document.getElementById('compare-session-picker');
        if (!picker) return;
        if (picker.style.display !== 'none') { picker.style.display = 'none'; return; }
        // Build a list of sessions to pick from
        const allEntries = usage.tokenEntries || [];
        var sMap = {};
        allEntries.forEach(function(e) {
          var sid = e.sessionId || '_unknown';
          if (sid === currentSessionId) return; // exclude current
          if (!sMap[sid]) sMap[sid] = { count: 0, minTs: Infinity, totalTokens: 0 };
          sMap[sid].count += 1;
          var ts = typeof e.timestamp === 'number' ? e.timestamp : new Date(e.timestamp).getTime();
          if (ts < sMap[sid].minTs) sMap[sid].minTs = ts;
          sMap[sid].totalTokens += (e.rawInput || 0) + (e.outputTokens || 0);
        });
        var candidates = Object.entries(sMap).filter(function(e) { return e[1].count > 1 && e[0] !== '_unknown'; })
          .sort(function(a, b) { return b[1].minTs - a[1].minTs; }).slice(0, 20);
        var pHtml = '<div style="max-height:250px;overflow-y:auto;text-align:left">';
        candidates.forEach(function(c) {
          pHtml += '<div class="session-row" style="padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border)" data-action="start-compare" data-compare-sid="' + escapeHtml(c[0]) + '">'
            + '<span style="font-size:12px">' + formatDate(new Date(c[1].minTs).toISOString()) + '</span>'
            + '<span style="font-size:12px;color:var(--text-secondary);margin-left:8px">' + fmtCompact(c[1].totalTokens) + ' tokens · ' + c[1].count + ' turns</span>'
            + '</div>';
        });
        pHtml += '</div>';
        picker.innerHTML = pHtml;
        picker.style.display = 'block';
        // Bind compare session clicks
        picker.querySelectorAll('[data-action="start-compare"]').forEach(function(el) {
          el.addEventListener('click', function() {
            var sid = el.dataset.compareSid;
            if (!sid) return;
            _compareSessionA = currentSessionId;
            _compareSessionB = sid;
            currentView = 'compare';
            currentDetail = null;
            pushState(true);
            render();
          });
        });
      });
    }
  }

  function buildCacheTips(tokenEntries, sessionMap, hitRate, totalRawInput, totalCacheRead, totalCacheCreation, totalInputAll) {
    const tips = [];
    if (totalInputAll === 0) return tips;

    // 1. Overall low hit rate
    if (hitRate < 20) {
      tips.push({ icon: '⚠️', title: t('cacheTipLowHitTitle'), detail: t('cacheTipLowHitDetail', hitRate) });
    } else if (hitRate > 70) {
      tips.push({ icon: '✅', title: t('cacheTipGoodTitle'), detail: t('cacheTipGoodDetail', hitRate) });
    }

    // 2. High creation / low read ratio
    if (totalCacheCreation > totalCacheRead * 2 && totalCacheCreation > 0) {
      tips.push({ icon: '🔄', title: t('cacheTipHighCreationTitle'), detail: t('cacheTipHighCreationDetail') });
    }

    // 3. Sessions with no cache reads
    const sessionIds = Object.keys(sessionMap);
    if (sessionIds.length > 2) {
      const noCacheSessions = sessionIds.filter((sid) => {
        return tokenEntries.filter((e) => e.sessionId === sid).every((e) => (e.cacheRead || 0) === 0);
      });
      const noCachePct = Math.round((noCacheSessions.length / sessionIds.length) * 100);
      if (noCachePct > 50) {
        tips.push({ icon: '📊', title: t('cacheTipNoSessionTitle'), detail: t('cacheTipNoSessionDetail', noCachePct) });
      }
    }

    return tips;
  }

  function drawCacheEfficiencyChart(dailyCacheMap, sortedDates) {
    const el = document.getElementById('cache-efficiency-chart');
    if (!el || !sortedDates || sortedDates.length < 2) return;

    // 7-day rolling efficiency
    const rollingEff = computeRollingEfficiencySeries(dailyCacheMap, sortedDates);

    const dailyEff = sortedDates.map((dk) => {
      const v = dailyCacheMap[dk];
      return (v.read + v.creation) > 0 ? Math.round((v.read / (v.read + v.creation)) * 100) : 0;
    });

    const bestEff = Math.max(...rollingEff.filter((v) => v > 0));
    const minEff = Math.min(...rollingEff.filter((v) => v > 0));
    const yMin = Math.max(0, Math.floor((minEff - 10) / 10) * 10); // round down to nearest 10, floor at 0

    makeChart({
      bindto: '#cache-efficiency-chart',
      data: {
        x: 'x',
        columns: [
          ['x', ...sortedDates.map((d) => new Date(d))],
          [t('cacheEfficiencyUnit'), ...dailyEff],
          ['7d avg', ...rollingEff],
        ],
        types: { [t('cacheEfficiencyUnit')]: 'area', '7d avg': 'line' },
        colors: { [t('cacheEfficiencyUnit')]: '#4263eb', '7d avg': '#e8590c' },
      },
      axis: {
        x: { type: 'timeseries', tick: { format: '%m-%d', count: 8, outer: false } },
        y: {
          min: yMin, max: 100,
          padding: { bottom: 0, top: 0 },
          tick: { count: 5, format: (v) => +v.toFixed(2) + '%' },
        },
      },
      grid: {
        y: { lines: [
          { value: bestEff, text: t('cacheBestEfficiency') + ' ' + bestEff + '%', class: 'cache-best-line',  position: 'start' },
          { value: minEff,  text: t('cacheWorstEfficiency') + ' ' + minEff + '%',  class: 'cache-worst-line', position: 'start' },
        ] },
      },
      point: { r: 3, focus: { only: true } },
      legend: { show: true },
      area: { linearGradient: true },
      size: { height: 180 },
      clipPath: false,
      tooltip: { format: { title: fmtChartTooltipTitle, value: (v) => v + '%' } },
      onrendered() {
        const gridLines = el.querySelector('.bb-grid.bb-grid-lines');
        if (gridLines) gridLines.removeAttribute('clip-path');
        el.querySelectorAll('.bb-ygrid-line > text').forEach((node) => {
          node.setAttribute('dy', '12');
        });
      },
    });
  }

  function drawHourlyDistChart(tokenEntries) {
    const el = document.getElementById('hourly-dist-chart');
    if (!el) return;

    const hourTokens = new Array(24).fill(0);
    tokenEntries.forEach((e) => {
      const d = typeof e.timestamp === 'number' ? new Date(e.timestamp) : new Date(e.timestamp);
      if (!isNaN(d.getTime())) {
        hourTokens[d.getHours()] += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      }
    });

    const categories = Array.from({ length: 24 }, (_, i) => i + t('unitHourSuffix'));
    const values = ['tokens'].concat(hourTokens);

    makeChart({
      bindto: '#hourly-dist-chart',
      data: {
        columns: [values],
        type: 'bar',
        // Canvas render mode invokes the per-datum color callback with only the
        // series id (no index/value), so a value-driven gradient can't be
        // computed here. Use a single deep blue for every bar instead.
        colors: { tokens: '#364fc7' },
      },
      axis: {
        x: {
          type: 'category',
          categories: categories,
          tick: { outer: false }
        },
        y: {
          tick: { count: 5, format: (v) => fmtCompact(v), outer: false }
        }
      },
      bar: { width: { ratio: 0.7 } },
      legend: { show: false },
      tooltip: {
        format: {
          value: (value) => fmtNum(value)
        }
      },
      size: { height: 200 }
    });
  }

  function drawRotatedBar(bindto, items) {
    const el = document.querySelector(bindto);
    if (!el || items.length === 0) {
      if (el) el.innerHTML = '<div style="text-align:center;color:#6c757d;padding:40px 0;font-size:13px">' + t('noUsageData') + '</div>';
      return;
    }

    const categories = items.map((d) => d.label);
    const values = ['tokens'].concat(items.map((d) => d.value));

    const barHeight = Math.max(200, items.length * 32 + 40);

    makeChart({
      bindto: bindto,
      data: {
        columns: [values],
        type: 'bar',
        labels: {
          format: (v) => fmtCompact(v)
        },
        color: (color, d) => {
          const colors = ['#4263eb', '#7c3aed', '#0ca678', '#e8590c', '#dc2626', '#d97706', '#6b7280', '#0891b2', '#be185d', '#4f46e5'];
          return colors[d.index % colors.length] || color;
        }
      },
      axis: {
        rotated: true,
        x: {
          type: 'indexed',
          tick: {
            format: (i) => categories[i] || '',
            multiline: false,
            count: categories.length,
            culling: false,
            outer: false,
            show: false
          }
        },
        y: {
          clipPath: false,
          tick: { count: 5, format: (v) => fmtCompact(v) }
        }
      },
      bar: { width: { ratio: 0.6 }, radius: { ratio: 0.3 } },
      legend: { show: false },
      tooltip: {
        format: {
          value: (value) => fmtNum(value)
        }
      },
      size: { height: barHeight },
      padding: { left: 120 }
    });
  }

  function renderTokenInsights(tokenEntries, modelMap, days) {
    if (tokenEntries.length === 0) return '';
    const insights = [];

    // Totals
    let totalInput = 0, totalOutput = 0, totalCacheRead = 0, totalCacheCreation = 0, totalRawInput = 0;
    tokenEntries.forEach((e) => {
      totalRawInput += e.rawInput || 0;
      totalOutput += e.outputTokens || 0;
      totalCacheRead += e.cacheRead || 0;
      totalCacheCreation += e.cacheCreation || 0;
    });
    totalInput = totalRawInput + totalCacheRead + totalCacheCreation;
    const totalAll = totalInput + totalOutput;

    // 1. Cache efficiency
    if (totalInput > 0) {
      const cacheTotal = totalCacheRead + totalCacheCreation;
      const cacheRate = Math.round((totalCacheRead / totalInput) * 100);
      const creationRate = Math.round((totalCacheCreation / totalInput) * 100);
      const freshRate = Math.round((totalRawInput / totalInput) * 100);
      let detail = t('insightCacheDetail', cacheRate, creationRate, freshRate);
      if (cacheRate > 70) {
        detail += '\n' + t('insightCacheHighHit');
      } else if (cacheRate < 30) {
        detail += '\n' + t('insightCacheLowHit');
      }
      insights.push({ icon: '💰', title: t('insightCacheTitle'), detail: detail });
    }

    // 2. Output/Input ratio
    if (totalRawInput > 0) {
      const ratio = (totalOutput / totalRawInput).toFixed(1);
      let detail = t('insightRespDetail', ratio, fmtCompact(totalRawInput), fmtCompact(totalOutput));
      if (parseFloat(ratio) > 5) {
        detail += '\n' + t('insightRespHighRatio');
      }
      insights.push({ icon: '📊', title: t('insightRespTitle'), detail: detail });
    }

    // 3. Primary model
    const modelEntries = Object.entries(modelMap).sort((a, b) => {
      return (b[1].input + b[1].output + b[1].cache) - (a[1].input + a[1].output + a[1].cache);
    });
    if (modelEntries.length > 0) {
      const top = modelEntries[0];
      const topTotal = top[1].input + top[1].output + top[1].cache;
      const topPct = totalAll > 0 ? Math.round((topTotal / totalAll) * 100) : 0;
      let detail = t('insightModelDetail', top[0], topPct, fmtCompact(topTotal));
      if (modelEntries.length > 1) {
        const others = modelEntries.slice(1).map((e) => {
          const t2 = e[1].input + e[1].output + e[1].cache;
          return e[0] + ' ' + fmtCompact(t2);
        }).join(', ');
        detail += '\n' + t('insightModelOthers', others);
      }
      insights.push({ icon: '🤖', title: t('insightModelTitle'), detail: detail });
    }

    // 3b. Cost breakdown
    let totalCostInsight = 0;
    tokenEntries.forEach((e) => { totalCostInsight += calcEntryCost(e); });
    if (totalCostInsight > 0) {
      const costByModel = modelEntries.map((e) => e[0] + ' ' + fmtCost(e[1].cost || 0)).join(', ');
      let detail = t(scopeProvider(currentScope) === 'codex' ? 'insightCostDetailCodex' : 'insightCostDetail', fmtCost(totalCostInsight));
      detail += '\n' + t('insightCostByModel', costByModel);
      insights.push({ icon: '💵', title: t('insightCostTitle'), detail: detail });
    }

    // 4. Daily average, peak, day-of-week, peak hours
    const dailyMap = {};
    const dowTokens = [0, 0, 0, 0, 0, 0, 0]; // Sun-Sat
    const hourTokens = new Array(24).fill(0);
    tokenEntries.forEach((e) => {
      const ts = e.timestamp;
      const d = new Date(ts);
      const key = tsDateKey(ts);
      const tokVal = (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      if (key) dailyMap[key] = (dailyMap[key] || 0) + tokVal;
      if (!isNaN(d.getTime())) {
        dowTokens[d.getDay()] += tokVal;
        hourTokens[d.getHours()] += tokVal;
      }
    });
    const dailyValues = Object.entries(dailyMap);
    if (dailyValues.length > 0) {
      const totalDays = dailyValues.length;
      const dailyAvg = Math.round(totalAll / totalDays);
      const peak = dailyValues.sort((a, b) => b[1] - a[1])[0];

      // Day of week
      const dowNames = t('dayNames').split(',');
      const maxDow = dowTokens.indexOf(Math.max(...dowTokens));

      // Peak hours
      const maxHourVal = Math.max(...hourTokens);
      const peakHours = [];
      hourTokens.forEach((v, h) => { if (v >= maxHourVal * 0.7 && v > 0) peakHours.push(h); });
      const fmtH = (h) => t('amPrefix') || t('pmPrefix') ? (h < 12 ? t('amPrefix') : t('pmPrefix')) + (h === 0 ? 12 : h <= 12 ? h : h - 12) + t('unitHourSuffix') : h + ':00';
      const peakHourStr = peakHours.length <= 3
        ? peakHours.map(fmtH).join(', ')
        : fmtH(peakHours[0]) + '–' + fmtH(peakHours[peakHours.length - 1]);

      let detail = t('insightDailyDetail', fmtNum(totalDays), fmtCompact(dailyAvg));
      detail += '\n' + t('insightDailyPeak', peak[0], fmtCompact(peak[1]));
      detail += '\n' + t('insightDailyDow', dowNames[maxDow], fmtCompact(dowTokens[maxDow]), peakHourStr);
      insights.push({ icon: '📈', title: t('insightDailyTitle'), detail: detail });
    }

    // 5. Requests count & avg tokens per request
    const reqCount = tokenEntries.length;
    if (reqCount > 0) {
      const avgPerReq = Math.round(totalAll / reqCount);
      let detail = t('insightReqDetail', fmtNum(reqCount), fmtCompact(avgPerReq));
      if (avgPerReq > 50000) {
        detail += '\n' + t('insightReqHighTokens');
      }
      insights.push({ icon: '🔢', title: t('insightReqTitle'), detail: detail });
    }

    if (insights.length === 0) return '';

    let html = '<div class="section">'
      + '<div class="section-title">' + t('tokenInsights') + '</div>'
      + '<div class="insights-grid">';
    insights.forEach((ins) => {
      html += '<div class="insight-card">'
        + '<span class="insight-card-icon">' + ins.icon + '</span>'
        + '<div class="insight-card-body">'
        + '<div class="insight-card-title">' + escapeHtml(ins.title) + '</div>'
        + '<div class="insight-card-detail"><ul class="insight-list">' + escapeHtml(ins.detail).split('\n').map((line) => '<li>' + line + '</li>').join('') + '</ul></div>'
        + '</div></div>';
    });
    html += '</div></div>';
    return html;
  }

  function drawTokenTrendChart(tokenEntries, days, prevEntries) {
    let el = document.getElementById('token-trend-chart');
    if (!el) return;

    if (tokenEntries.length === 0) {
      el.innerHTML = '<div style="text-align:center;color:#6c757d;padding:40px 0;font-size:13px">' + t('noUsageData') + '</div>';
      return;
    }

    let numDays, endDate;
    if (customDateRange) {
      numDays = Math.ceil((customDateRange.end - customDateRange.start) / 86400000) + 1;
      endDate = customDateRange.end;
    } else if (days === 0) {
      let dataRange = getDataDateRange();
      if (dataRange) {
        let startDay = new Date(dataRange.start.getFullYear(), dataRange.start.getMonth(), dataRange.start.getDate());
        let endDay = new Date(dataRange.end.getFullYear(), dataRange.end.getMonth(), dataRange.end.getDate());
        endDate = endDay;
        numDays = Math.round((endDay - startDay) / 86400000) + 1;
      } else {
        numDays = 90;
        endDate = new Date();
      }
    } else {
      numDays = days;
      endDate = new Date();
    }

    const dailyInput = {};
    const dailyOutput = {};
    let dateLabels = ['x'];
    const inputData = [t('inputTokens')];
    const outputData = [t('outputTokens')];

    for (let i = 0; i < numDays; i++) {
      let d = new Date(endDate);
      d.setDate(d.getDate() - (numDays - 1 - i));
      let key = dateKey(d);
      dailyInput[key] = 0;
      dailyOutput[key] = 0;
      dateLabels.push(key);
    }

    tokenEntries.forEach((e) => {
      let ts = e.timestamp;
      let key = tsDateKey(ts);
      if (dailyInput.hasOwnProperty(key)) {
        dailyInput[key] += (e.rawInput || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
        dailyOutput[key] += e.outputTokens || 0;
      }
    });

    for (let j = 1; j < dateLabels.length; j++) {
      inputData.push(dailyInput[dateLabels[j]] || 0);
      outputData.push(dailyOutput[dateLabels[j]] || 0);
    }

    const columns = [dateLabels, inputData, outputData];
    const types = {};
    const outputKey = t('outputTokens');
    const inputKey = t('inputTokens');
    const axes = {};
    axes[outputKey] = 'y2';
    const colors = {};

    // Compare mode: add previous period data aligned to current dates
    if (prevEntries && prevEntries.length > 0) {
      const prevDailyTotal = {};
      for (let i = 0; i < numDays; i++) {
        const d = new Date(endDate);
        d.setDate(d.getDate() - (numDays - 1 - i) - numDays);
        prevDailyTotal[dateKey(d)] = 0;
      }
      prevEntries.forEach((e) => {
        const ts = e.timestamp;
        const key = tsDateKey(ts);
        if (prevDailyTotal.hasOwnProperty(key)) {
          prevDailyTotal[key] += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
        }
      });
      const prevLabel = t('comparePrev');
      const prevData = [prevLabel];
      const prevKeys = Object.keys(prevDailyTotal).sort();
      prevKeys.forEach((k) => { prevData.push(prevDailyTotal[k] || 0); });
      // Pad if shorter
      while (prevData.length < dateLabels.length) prevData.push(0);
      columns.push(prevData);
      types[prevLabel] = 'line';
      colors[prevLabel] = '#adb5bd';
    }

    // Mark anomalous days (spike vs trailing 7-day baseline) with x-grid lines
    const anomalySeries = buildDailyUsageSeries(tokenEntries, calcEntryCost);
    const anomalyGridLines = detectDailyAnomalies(anomalySeries.dailyMap, anomalySeries.sortedDates)
      .filter((a) => dailyInput.hasOwnProperty(a.date))
      // No `text:` label — canvas render mode garbles rotated grid-line text.
      // The vertical marker line stays; anomaly details are in the list below.
      .map((a) => ({ value: a.date, class: 'anomaly-grid-line' }));

    makeChart({
      bindto: '#token-trend-chart',
      data: {
        x: 'x',
        columns: columns,
        types: types,
        type: 'area',
        axes: axes,
        colors: colors
      },
      axis: {
        x: {
          type: 'timeseries',
          tick: { format: '%m-%d', count: 6, outer: false, text: { inner: true } }
        },
        y: {
          label: { text: inputKey, position: 'outer-middle' },
          min: 0,
          padding: { bottom: 0 },
          tick: {
            count: 5,
            format: (v) => fmtCompact(v)
          }
        },
        y2: {
          show: true,
          label: { text: outputKey, position: 'outer-middle' },
          min: 0,
          padding: { bottom: 0 },
          tick: {
            count: 5,
            format: (v) => fmtCompact(v)
          }
        }
      },
      grid: { x: { lines: anomalyGridLines } },
      point: { r: 3, focus: { only: true } },
      legend: { show: true },
      size: { height: 280 },
      color: { pattern: ['#4263eb', '#0ca678'] },
      clipPath: false,
      area: {
        linearGradient: true
      },
      tooltip: {
        format: {
          title: fmtChartTooltipTitle,
          value: (value) => fmtNum(value)
        }
      }
    });
  }

  function drawTokenModelDonut(modelMap) {
    let el = document.getElementById('token-model-donut');
    if (!el) return;

    const entries = Object.entries(modelMap);
    if (entries.length === 0) {
      el.innerHTML = '<div style="text-align:center;color:#6c757d;padding:40px 0;font-size:13px">' + t('noUsageData') + '</div>';
      return;
    }

    let columns = [];
    let total = 0;
    entries.forEach((e) => {
      const tot = e[1].input + e[1].output + e[1].cache;
      total += tot;
      columns.push([e[0], tot]);
    });

    // Assign distinct colors per model
    const modelColors = ['#4263eb', '#7c3aed', '#0ca678', '#e8590c', '#dc2626', '#6b7280'];
    let colors = {};
    columns.forEach((col, i) => { colors[col[0]] = modelColors[i % modelColors.length]; });

    makeChart({
      bindto: '#token-model-donut',
      data: {
        columns: columns,
        type: 'donut',
        colors: colors
      },
      donut: {
        title: fmtCompact(total),
        label: {
          format: (value, ratio) => { return Math.round(ratio * 100) + '%'; },
          ratio: 1.0
        },
        width: 51
      },
      tooltip: {
        format: {
          value: (value, ratio) => { return fmtCompact(value) + ' (' + Math.round(ratio * 100) + '%)'; }
        }
      },
      legend: { position: 'bottom' },
      size: { height: 280 }
    });
  }

  function renderBudgetSection(costDailyMap) {
    let html = '<div class="section"><div class="section-title">'
      + t('budgetTitle')
      + '</div>'
      + '<div style="margin-bottom:8px;font-size:12px;color:var(--text-secondary)">' + t('budgetDesc') + '</div>';

    // Config panel (always visible)
    const bd = tokenBudget || {};
    html += '<div class="budget-config-panel">'
      + '<div class="budget-config-row">'
      + '<label>' + t('budgetDaily') + ' $<input type="number" id="budget-daily" min="0" step="0.1" value="' + (bd.daily || '') + '"></label>'
      + '<label>' + t('budgetWeekly') + ' $<input type="number" id="budget-weekly" min="0" step="1" value="' + (bd.weekly || '') + '"></label>'
      + '<label>' + t('budgetMonthly') + ' $<input type="number" id="budget-monthly" min="0" step="1" value="' + (bd.monthly || '') + '"></label>'
      + '<div class="budget-config-actions">'
      + '<button class="period-btn" id="budget-save-btn">' + t('budgetSave') + '</button>'
      + '<button class="period-btn" id="budget-clear-btn">' + t('budgetClear') + '</button>'
      + '</div>'
      + '</div></div>';

    // Progress bars
    if (tokenBudget) {
      const today = dateKey(new Date());
      const todayCost = costDailyMap[today] || 0;

      // Weekly: sum last 7 days
      let weeklyCost = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(); d.setDate(d.getDate() - i);
        weeklyCost += costDailyMap[dateKey(d)] || 0;
      }

      // Monthly: sum last 30 days
      let monthlyCost = 0;
      for (let i = 0; i < 30; i++) {
        const d = new Date(); d.setDate(d.getDate() - i);
        monthlyCost += costDailyMap[dateKey(d)] || 0;
      }

      const bars = [];
      if (tokenBudget.daily) bars.push({ label: t('budgetDaily'), spent: todayCost, budget: tokenBudget.daily });
      if (tokenBudget.weekly) bars.push({ label: t('budgetWeekly'), spent: weeklyCost, budget: tokenBudget.weekly });
      if (tokenBudget.monthly) bars.push({ label: t('budgetMonthly'), spent: monthlyCost, budget: tokenBudget.monthly });

      if (bars.length > 0) {
        html += '<div class="budget-bars">';
        bars.forEach((b) => {
          const rawPct = (b.spent / b.budget) * 100;
          const pct = Math.min(rawPct, 100);
          const cls = rawPct >= 100 ? 'exceeded' : rawPct >= 80 ? 'warning' : '';
          let suffix = '';
          if (rawPct >= 100) {
            const over = b.spent - b.budget;
            suffix = ' ⚠️ ' + t('budgetExceededDetail', fmtCost(over), Math.round(rawPct - 100));
          } else if (rawPct >= 80) {
            suffix = ' ⚠️';
          }
          html += '<div class="budget-bar-row">'
            + '<div class="budget-bar-label">' + b.label + '</div>'
            + '<div class="budget-bar-track"><div class="budget-bar-fill ' + cls + '" style="width:' + pct.toFixed(1) + '%"></div></div>'
            + '<div class="budget-bar-text">' + fmtCost(b.spent) + ' / ' + fmtCost(b.budget) + suffix
            + '</div></div>';
        });
        html += '</div>';
      }
    }

    // Month-end projection (F1)
    const todayISO = dateKey(new Date());
    const proj = projectMonthEnd(costDailyMap, todayISO, tokenBudget && tokenBudget.monthly);
    if (proj) {
      html += '<div class="budget-projection">';
      if (proj.confidence === 'none') {
        html += '<div class="budget-projection-title">' + t('projectionTitle') + '</div>'
          + '<div class="budget-projection-empty">' + t('projectionInsufficient') + '</div>';
      } else {
        const diffCls = proj.overBudget ? 'over' : (proj.diff !== null ? 'under' : '');
        const diffText = proj.diff === null
          ? ''
          : (proj.overBudget
              ? ' · <span class="budget-projection-diff over">+' + fmtCost(proj.diff) + ' ' + t('overBudget') + '</span>'
              : ' · <span class="budget-projection-diff under">−' + fmtCost(-proj.diff) + ' ' + t('underBudget') + '</span>');
        const confBadge = proj.confidence === 'low'
          ? ' <span class="budget-projection-badge">' + t('projectionLowConfidence', proj.sampleDays) + '</span>'
          : '';
        html += '<div class="budget-projection-title">' + t('projectionTitle') + confBadge + '</div>'
          + '<div class="budget-projection-desc">' + t('projectionDesc') + '</div>'
          + '<div class="budget-projection-row">'
          + '<div class="budget-projection-metric"><div class="budget-projection-label">' + t('projected') + '</div>'
          + '<div class="budget-projection-value ' + diffCls + '">' + fmtCost(proj.projected) + '</div></div>'
          + '<div class="budget-projection-metric"><div class="budget-projection-label">' + t('monthToDate') + '</div>'
          + '<div class="budget-projection-value">' + fmtCost(proj.monthToDate) + '</div></div>'
          + '<div class="budget-projection-metric"><div class="budget-projection-label">' + t('dailyAvg7d') + '</div>'
          + '<div class="budget-projection-value">' + fmtCost(proj.dailyAvg) + '</div></div>'
          + '<div class="budget-projection-metric"><div class="budget-projection-label">' + t('daysRemaining', proj.daysRemaining) + '</div>'
          + '<div class="budget-projection-value">' + proj.daysRemaining + '</div></div>'
          + '</div>'
          + '<div class="budget-projection-footer">' + fmtCost(proj.monthToDate) + ' + ' + fmtCost(proj.dailyAvg) + ' × ' + proj.daysRemaining + diffText + '</div>';
      }
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  function bindBudgetActions() {
    const saveBtn = document.getElementById('budget-save-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const daily = parseFloat(document.getElementById('budget-daily').value) || null;
        const weekly = parseFloat(document.getElementById('budget-weekly').value) || null;
        const monthly = parseFloat(document.getElementById('budget-monthly').value) || null;
        if (daily || weekly || monthly) {
          tokenBudget = { daily, weekly, monthly };
          localStorage.setItem('harness-budget', JSON.stringify(tokenBudget));
        } else {
          tokenBudget = null;
          localStorage.removeItem('harness-budget');
        }
        skipScrollReset = true;
        renderContent();
      });
    }
    const clearBtn = document.getElementById('budget-clear-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        tokenBudget = null;
        localStorage.removeItem('harness-budget');
        skipScrollReset = true;
        renderContent();
      });
    }
  }

