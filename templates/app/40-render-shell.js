  // ── Render orchestration ──
  function render() {
    renderSidebar();
    renderSidebarPeriod();
    renderContent();
  }

  // ── Sidebar rendering ──
  // Insight count for the sidebar badge. computeAllInsights scans every token
  // entry, so memoize on the inputs it depends on (usage/scope-data references,
  // period, custom range, and the day since 7d/30d cutoffs are relative to today).
  let _sidebarInsightCache = null;
  function sidebarInsightCount(usage, sd) {
    const range = customDateRange ? +customDateRange.start + '|' + +customDateRange.end : '';
    const day = new Date().toDateString();
    const c = _sidebarInsightCache;
    if (c && c.usage === usage && c.sd === sd && c.period === currentPeriod && c.range === range && c.day === day) {
      return c.count;
    }
    const count = computeAllInsights(usage, currentPeriod, sd).length;
    _sidebarInsightCache = { usage, sd, period: currentPeriod, range, day, count };
    return count;
  }

  function renderSidebar() {
    let sd = getScopeData();
    let html = '';

    const usage = getUsage();
    const insightCount = sidebarInsightCount(usage, sd);
    const lintCount = (sd.lint || []).length;
    html += navItem('overview', t('navOverview'), null, currentView === 'overview' && !currentDetail);
    html += navItem('insights', t('insights'), insightCount > 0 ? fmtNum(insightCount) : null, currentView === 'insights', true);
    html += '<div class="nav-section-label">' + t('navGroupTokens') + '</div>';
    html += navItem('tokens', t('navTokensUsage'), null, currentView === 'tokens');
    html += navItem('tokens-cost', t('tokensCost'), null, currentView === 'tokens-cost');
    html += navItem('tokens-cache', t('tokensCache'), null, currentView === 'tokens-cache');
    html += navItem('breakdown', t('bdTitle'), null, currentView === 'breakdown');
    html += '<div class="nav-section-label">' + t('usageAnalysis') + '</div>';
    html += navItem('context', t('contextExplorer'), null, currentView === 'context' && !currentDetail);
    html += navItem('tokens-prompt', t('tokensPrompt'), null, currentView === 'tokens-prompt');
    html += navItem('tokens-session', t('tokensSession'), null, currentView === 'tokens-session' || currentView === 'session');
    html += navItem('structure', t('structure'), lintCount > 0 ? fmtNum(lintCount) : null, currentView === 'structure' && !currentDetail, true);
    html += '<div class="nav-section-label">' + t('navGroupComponents') + '</div>';

    // F2: top 3 cost contributors for 🔥 badges on sidebar.
    // Restrict to items that actually appear in this user's item list so
    // built-in Claude contexts (Explore, general-purpose, …) don't crowd out
    // the user's own skills/agents.
    const skillNames = (sd.skills || []).map((s) => s.name);
    const agentNames = (sd.agents || []).map((a) => a.name);
    const topSkillSet = new Set(topCostContributors('skill', 3, skillNames));
    const topAgentSet = new Set(topCostContributors('agent', 3, agentNames));

    CATEGORIES.forEach((cat) => {
      let items = sd[cat.key] || [];
      if (items.length === 0) return;
      const filteredItems = searchQuery
        ? items.filter((i) => { return getItemName(cat.key, i).toLowerCase().includes(searchQuery); })
        : items;

      if (searchQuery && filteredItems.length === 0) return;

      let isExpanded = expandedCategories[cat.key] || false;
      const isActive = currentView === cat.key;

      const badgeText = searchQuery ? fmtNum(filteredItems.length) + '/' + fmtNum(items.length) : fmtNum(items.length);

      html += '<div class="nav-item' + (isActive ? ' active' : '') + '" data-action="toggle-category" data-category="' + cat.key + '" title="' + escapeHtml(getCatLabel(cat)) + '" data-label="' + escapeHtml(getCatLabel(cat)) + '" tabindex="0" role="button">'
        + '<span class="icon"><span class="nav-dot" style="background:' + cat.color + '"></span></span>'
        + '<span class="label">' + getCatLabel(cat) + '</span>'
        + '<span class="badge">' + badgeText + '</span>'
        + '<span class="chevron' + (isExpanded ? ' expanded' : '') + '">▶</span>'
        + '</div>';

      html += '<div class="nav-children' + (isExpanded ? ' open' : '') + '" data-children="' + cat.key + '">';
      // Only cap when there is no active search; search results are already
      // narrowed so hiding them would defeat the point.
      const shouldCap = !searchQuery
        && !sidebarShowAll.has(cat.key)
        && filteredItems.length > SIDEBAR_ITEM_LIMIT;
      const visibleItems = shouldCap ? filteredItems.slice(0, SIDEBAR_ITEM_LIMIT) : filteredItems;
      visibleItems.forEach((item) => {
        let name = getItemName(cat.key, item);
        const isChildActive = currentDetail && currentDetail.category === cat.key && currentDetail.name === name;
        const hotBadge = (cat.key === 'skills' && topSkillSet.has(name))
          || (cat.key === 'agents' && topAgentSet.has(name))
          ? '<span class="cost-hot" title="' + escapeHtml(t('efficiencyTopBadge')) + '">🔥</span>'
          : '';
        html += '<div class="nav-child' + (isChildActive ? ' active' : '') + '" data-action="detail" data-category="' + cat.key + '" data-name="' + escapeHtml(name) + '" title="' + escapeHtml(name) + '">'
          + '<span class="dot" style="background:' + cat.color + '"></span>'
          + '<span class="label">' + escapeHtml(name) + '</span>'
          + hotBadge
          + '</div>';
      });
      if (shouldCap) {
        const remaining = filteredItems.length - SIDEBAR_ITEM_LIMIT;
        html += '<div class="nav-child nav-child-more" data-action="show-all" data-category="' + cat.key + '" title="' + escapeHtml(t('sidebarShowAll')) + '">'
          + '<span class="dot" style="background:transparent;border:1px dashed ' + cat.color + '"></span>'
          + '<span class="label">' + escapeHtml(t('sidebarShowMore').replace('{0}', fmtNum(remaining))) + '</span>'
          + '</div>';
      }
      html += '</div>';
    });

    sidebarNav.innerHTML = html;
    bindNavTooltips();

    sidebarNav.onclick = function (e) {
      const navItemEl = e.target.closest('[data-action]');
      if (!navItemEl) return;
      let action = navItemEl.dataset.action;

      if (action === 'toggle-category') {
        let cat = navItemEl.dataset.category;
        expandedCategories[cat] = !expandedCategories[cat];
        currentView = cat;
        currentDetail = null;
        pushState(true);
        render();
      } else if (action === 'detail') {
        const cat2 = navItemEl.dataset.category;
        let name = navItemEl.dataset.name;
        currentView = cat2;
        currentDetail = { category: cat2, name: name };
        expandedCategories[cat2] = true;
        pushState(true);
        render();
      } else if (action === 'show-all') {
        // Reveal the rest of a capped category without any other state change.
        // Only the sidebar needs to rebuild; content stays put.
        sidebarShowAll.add(navItemEl.dataset.category);
        renderSidebar();
      } else if (action === 'nav') {
        // Let middle-click / cmd-click / ctrl-click open in a new tab natively.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        currentView = navItemEl.dataset.view;
        currentDetail = null;
        pushState(true);
        render();
      }
    };
  }

  // Stroke icons for the fixed pages (24px grid, drawn at 15px).
  const NAV_ICONS = {
    overview: '<rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/>',
    insights: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    tokens: '<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>',
    'tokens-cost': '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2"/>',
    'tokens-cache': '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
    breakdown: '<path d="M4 6h16M4 12h10M4 18h6"/>',
    context: '<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M3.5 9h17M9 9v10.5"/>',
    'tokens-prompt': '<path d="M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/>',
    'tokens-session': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    structure: '<path d="M3.5 6.5h6l2 2h9v10h-17z"/>',
  };

  function navIcon(view) {
    return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + (NAV_ICONS[view] || '') + '</svg>';
  }

  // `alert` styles the badge as something to look at (insights, lint warnings).
  function navItem(view, label, badge, active, alert) {
    return '<a class="nav-item' + (active ? ' active' : '') + '" href="#' + view + '" data-action="nav" data-view="' + view + '" data-label="' + escapeHtml(label) + '"' + (active ? ' aria-current="page"' : '') + '>'
      + '<span class="icon">' + navIcon(view) + '</span>'
      + '<span class="label">' + label + '</span>'
      + (badge !== null ? '<span class="badge' + (alert ? ' badge-alert' : '') + '">' + badge + '</span>' : '')
      + '</a>';
  }

  // ── Chart lifecycle ──
  // billboard.js instances survive innerHTML replacement (they keep detached
  // SVG refs + window resize handlers), so every chart must be created via
  // makeChart() and is destroyed at the top of renderContent(). This covers
  // lazy/deferred chart draws too — anything created after the last render
  // is registered here and torn down on the next navigation.
  let activeCharts = [];
  // Arc-family chart types stay on SVG rendering; every other chart uses the
  // canvas backend (billboard.js v4 `render.mode`). Canvas draws all primitives
  // into a single <canvas>, which is faster for the dense line/area/bar charts
  // here but does not create per-shape SVG nodes — arc charts (donut/gauge/…)
  // still rely on SVG DOM for their labels/interaction, so they are excluded.
  const ARC_CHART_TYPES = new Set(['donut', 'pie', 'gauge', 'polar', 'radar', 'sunburst']);
  function chartIsArc(cfg) {
    const d = cfg.data || {};
    if (d.type && ARC_CHART_TYPES.has(d.type)) return true;
    if (d.types) {
      for (const k in d.types) if (ARC_CHART_TYPES.has(d.types[k])) return true;
    }
    return false;
  }
  function makeChart(cfg) {
    if (!chartIsArc(cfg)) {
      cfg.render = Object.assign({ mode: 'canvas' }, cfg.render, { mode: 'canvas' });
      // In canvas mode billboard renders the bottom legend as an HTML element
      // and pins it with an inline `inset` to the canvas' bottom edge, leaving
      // it cramped against the x-axis tick labels. Strip that inline inset on
      // every render so the legend sits at its natural in-flow bottom position;
      // vertical spacing is then handled by the .bb-canvas-legend-bottom CSS.
      const prevOnRendered = cfg.onrendered;
      cfg.onrendered = function () {
        const host = typeof cfg.bindto === 'string' ? document.querySelector(cfg.bindto) : cfg.bindto;
        const leg = host && host.querySelector('.bb-canvas-legend-bottom');
        if (leg) leg.style.removeProperty('inset');
        if (prevOnRendered) return prevOnRendered.apply(this, arguments);
      };
    }
    const chart = bb.generate(cfg);
    activeCharts.push(chart);
    return chart;
  }
  function destroyActiveCharts() {
    activeCharts.forEach((c) => {
      try { c.destroy(); } catch (e) { /* DOM already replaced — ignore */ }
    });
    activeCharts = [];
  }

  // ── Content rendering ──
  let skipScrollReset = false;
  // Tear down Context Explorer globals (window/document handlers, rAF loop,
  // floating tooltip). Runs on EVERY navigation via renderContent() so the
  // animation loop and listeners never survive against detached DOM.
  function teardownContextExplorer() {
    if (window._cwRafId) { cancelAnimationFrame(window._cwRafId); window._cwRafId = null; }
    if (window._cwKeyHandler) { window.removeEventListener('keydown', window._cwKeyHandler); window._cwKeyHandler = null; }
    if (window._cwFsHandler) { document.removeEventListener('fullscreenchange', window._cwFsHandler); window._cwFsHandler = null; }
    if (window._cwMouseHandler) { document.removeEventListener('mousedown', window._cwMouseHandler); window._cwMouseHandler = null; }
    if (window._cwFloatTip && window._cwFloatTip.parentNode) {
      window._cwFloatTip.parentNode.removeChild(window._cwFloatTip);
      window._cwFloatTip = null;
    }
  }

  function renderContent() {
    destroyActiveCharts();
    teardownContextExplorer();
    if (!skipScrollReset) {
      content.scrollTop = 0;
      window.scrollTo(0, 0);
    }

    if (currentDetail) {
      renderDetailView();
    } else if (currentView === 'overview') {
      renderOverview();
    } else if (currentView === 'tokens') {
      renderTokensPage();
    } else if (currentView === 'tokens-cost') {
      renderTokensCost();
    } else if (currentView === 'tokens-cache') {
      renderTokensCache();
    } else if (currentView === 'tokens-prompt') {
      renderTokensPrompt();
    } else if (currentView === 'tokens-session') {
      renderTokensSession();
    } else if (currentView === 'breakdown') {
      renderBreakdown();
    } else if (currentView === 'session') {
      renderSessionDetail();
    } else if (currentView === 'structure') {
      renderStructure();
    } else if (currentView === 'insights') {
      renderInsightsPage();
    } else if (currentView === 'context') {
      renderContextExplorer();
    } else if (currentView === 'compare') {
      renderCompareView();
    } else if (currentView === 'help') {
      renderHelp();
    } else {
      renderCategoryOverview();
    }

    // Budget threshold alert — prepended to whatever page was just rendered
    renderBudgetAlertBanner();
  }

  // ── Period filter with calendar ──
  function renderSidebarPeriod() {
    hideSharedTooltip(_sharedTipTarget);
    const sidebarPeriod = document.getElementById('sidebar-period');
    if (!sidebarPeriod) return;

    const now = new Date();
    let rangeStart, rangeEnd;
    if (customDateRange) {
      rangeStart = customDateRange.start;
      rangeEnd = customDateRange.end;
    } else if (currentPeriod === 0) {
      const range = getDataDateRange();
      if (range) { rangeStart = range.start; rangeEnd = range.end; }
    } else if (currentPeriod > 0) {
      rangeEnd = now;
      rangeStart = new Date(now);
      rangeStart.setDate(rangeStart.getDate() - (currentPeriod - 1));
    }
    const rangeText = rangeStart && rangeEnd
      ? formatDate(rangeStart.toISOString()) + ' ~ ' + formatDate(rangeEnd.toISOString())
      : '';

    const start7 = new Date(now); start7.setDate(start7.getDate() - 6);
    const tip7 = formatDate(start7.toISOString()) + ' ~ ' + formatDate(now.toISOString());
    const start30 = new Date(now); start30.setDate(start30.getDate() - 29);
    const tip30 = formatDate(start30.toISOString()) + ' ~ ' + formatDate(now.toISOString());
    const dataRange = getDataDateRange();
    const tipAll = dataRange ? (formatDate(dataRange.start.toISOString()) + ' ~ ' + formatDate(dataRange.end.toISOString())) : '';

    sidebarPeriod.innerHTML = '<div class="sidebar-period-label">' + t('periodRangeLabel') + '</div>'
      + '<div class="sidebar-period-btns">'
      + '<button class="period-btn' + (currentPeriod === 7 && !customDateRange ? ' active' : '') + '" data-period="7" data-tooltip="' + tip7 + '">7d</button>'
      + '<button class="period-btn' + (currentPeriod === 30 && !customDateRange ? ' active' : '') + '" data-period="30" data-tooltip="' + tip30 + '">30d</button>'
      + '<button class="period-btn' + (currentPeriod === 0 && !customDateRange ? ' active' : '') + '" data-period="0" data-tooltip="' + tipAll + '">' + t('all') + '</button>'
      + '<button class="period-btn period-btn-calendar' + (customDateRange ? ' active' : '') + '" data-period="custom">📅</button>'
      + '<button class="period-btn period-btn-compare' + (compareMode && !customDateRange && currentPeriod !== 0 ? ' active' : '') + (customDateRange || currentPeriod === 0 ? ' disabled' : '') + '" data-period="compare" data-tooltip="' + t('compareToggle') + '"' + (customDateRange || currentPeriod === 0 ? ' disabled' : '') + '>⚖️</button>'
      + '</div>'
      + (rangeText ? '<div class="sidebar-period-range">' + rangeText + '</div>' : '');

    // Period button tooltips use the shared delegated tooltip bound once in init().

    // Bind period buttons
    const removePeriodTooltips = () => { hideSharedTooltip(_sharedTipTarget); };
    sidebarPeriod.querySelectorAll('.period-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        removePeriodTooltips();
        const val = btn.dataset.period;
        if (val === 'custom') {
          showCalendarPicker();
          return;
        }
        if (val === 'compare') {
          compareMode = !compareMode;
          localStorage.setItem('harness-compare', String(compareMode));
          renderSidebarPeriod();
          const scrollPos1 = content.scrollTop;
          skipScrollReset = true;
          renderContent();
          skipScrollReset = false;
          requestAnimationFrame(() => { content.scrollTop = scrollPos1; });
          return;
        }
        customDateRange = null;
        currentPeriod = parseInt(val);
        localStorage.setItem('harness-period', String(currentPeriod));
        renderSidebarPeriod();
        const scrollPos2 = content.scrollTop;
        skipScrollReset = true;
        renderContent();
        skipScrollReset = false;
        requestAnimationFrame(() => { content.scrollTop = scrollPos2; });
        // API mode: refetch usage for the new period and re-render on arrival.
        if (DATA._apiMode) {
          const range = computeCurrentPeriodRange();
          if (range) refetchUsage(range);
        }
      });
    });
  }

  // Legacy — no longer renders inline, returns empty string
  function renderPeriodFilter() { return ''; }

  function bindPeriodFilter() {
    // Period filter is now in sidebar, no content binding needed
  }

  // ── Calendar Picker ──
  function showCalendarPicker() {
    const existing = document.getElementById('calendar-overlay');
    if (existing) existing.remove();

    // The calendar reflects the FULL data range independent of the current
    // period. Seed with the current usage, and (below) fetch the all-time set so
    // days beyond the current period are shown and selectable too.
    recordActiveDays(currentScope, getUsage());
    const dataDays = _activeDaysByScope[currentScope] || (_activeDaysByScope[currentScope] = new Set());

    // Bounds re-read the accumulator on each render, so they widen once the
    // all-time set finishes loading.
    function computeBounds() {
      if (dataDays.size) {
        const sorted = [...dataDays].sort();
        const toLocal = (k) => { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
        return { min: toLocal(sorted[0]), max: toLocal(sorted[sorted.length - 1]) };
      }
      if (DATA._dateRange && DATA._dateRange.from && DATA._dateRange.to) {
        return { min: new Date(DATA._dateRange.from), max: new Date(DATA._dateRange.to) };
      }
      const dr = getDataDateRange();
      return { min: dr ? dr.start : new Date(2020, 0, 1), max: dr ? dr.end : new Date() };
    }
    let minDate = computeBounds().min, maxDate = computeBounds().max;

    // Initial highlighted range mirrors the CURRENT period (7d / 30d / all /
    // custom) so switching periods is reflected whenever the calendar reopens —
    // no stale range lingers. Day-boundary normalized.
    const _dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    let selStart, selEnd;
    if (customDateRange) {
      selStart = _dayStart(customDateRange.start);
      selEnd = _dayStart(customDateRange.end);
    } else if (currentPeriod === 0) {
      selStart = new Date(minDate);
      selEnd = new Date(maxDate);
    } else {
      selEnd = new Date(maxDate);
      selStart = new Date(maxDate);
      selStart.setDate(selStart.getDate() - (currentPeriod - 1));
    }

    const viewMonth = new Date(selEnd.getFullYear(), selEnd.getMonth(), 1);
    let picking = 'start'; // 'start' or 'end'
    let tempStart = new Date(selStart);
    let tempEnd = new Date(selEnd);

    const overlay = document.createElement('div');
    overlay.id = 'calendar-overlay';
    overlay.className = 'calendar-overlay';

    function renderCalendar() {
      const b = computeBounds(); minDate = b.min; maxDate = b.max; // widen once all-time loads
      const year = viewMonth.getFullYear();
      const month = viewMonth.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const firstDay = new Date(year, month, 1).getDay();
      const monthNames = t('monthNames').split(',');
      const dayNames = t('dayNamesShort').split(',');

      let html = '<div class="calendar-popup">'
        + '<div class="calendar-header-bar">'
        + '<button class="calendar-nav" data-dir="-1">◀</button>'
        + '<span class="calendar-month-label">' + year + ' ' + monthNames[month] + '</span>'
        + '<button class="calendar-nav" data-dir="1">▶</button>'
        + '</div>'
        + '<div class="calendar-range-display">'
        + '<span class="calendar-range-part' + (picking === 'start' ? ' picking' : '') + '" data-pick="start">' + formatDate(tempStart.toISOString()) + '</span>'
        + ' ~ '
        + '<span class="calendar-range-part' + (picking === 'end' ? ' picking' : '') + '" data-pick="end">' + formatDate(tempEnd.toISOString()) + '</span>'
        + '</div>'
        + '<div class="calendar-grid">';

      dayNames.forEach((d) => { html += '<div class="calendar-day-name">' + d + '</div>'; });

      for (let i = 0; i < firstDay; i++) { html += '<div class="calendar-cell empty"></div>'; }

      for (let d = 1; d <= daysInMonth; d++) {
        const cellDate = new Date(year, month, d);
        const cellKey = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        const hasData = dataDays.has(cellKey);
        // Only days with activity are selectable as a range boundary (empty days
        // in between still fall inside a selected range visually).
        const isDisabled = !hasData;
        const isInRange = cellDate >= tempStart && cellDate <= tempEnd;
        const isStart = sameDay(cellDate, tempStart);
        const isEnd = sameDay(cellDate, tempEnd);
        let cls = 'calendar-cell';
        if (isDisabled) cls += ' disabled';
        if (hasData) cls += ' has-data';
        if (isInRange) cls += ' in-range';
        if (isStart) cls += ' range-start';
        if (isEnd) cls += ' range-end';
        html += '<div class="' + cls + '" data-date="' + cellKey + '">' + d + '</div>';
      }

      html += '</div>'
        + '<div class="calendar-actions">'
        + '<button class="calendar-btn cancel">' + t('calendarCancel') + '</button>'
        + '<button class="calendar-btn apply">' + t('calendarApply') + '</button>'
        + '</div>'
        + '</div>';

      overlay.innerHTML = html;
    }

    function sameDay(a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    }

    renderCalendar();
    document.body.appendChild(overlay);

    // Load the full-history active-days set (independent of the current period)
    // and re-render so bounds/markers cover every month, not just the loaded one.
    ensureAllActiveDays(currentScope).then((added) => {
      if (added && document.body.contains(overlay)) renderCalendar();
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { overlay.remove(); return; }

      const nav = e.target.closest('.calendar-nav');
      if (nav) {
        const dir = parseInt(nav.dataset.dir);
        viewMonth.setMonth(viewMonth.getMonth() + dir);
        renderCalendar();
        return;
      }

      const pickPart = e.target.closest('[data-pick]');
      if (pickPart) {
        picking = pickPart.dataset.pick;
        renderCalendar();
        return;
      }

      const cell = e.target.closest('.calendar-cell[data-date]');
      if (cell && !cell.classList.contains('disabled')) {
        const parts = cell.dataset.date.split('-');
        const clickedDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        if (picking === 'start') {
          tempStart = clickedDate;
          if (tempStart > tempEnd) tempEnd = new Date(tempStart);
          picking = 'end';
        } else {
          tempEnd = clickedDate;
          if (tempEnd < tempStart) tempStart = new Date(tempEnd);
        }
        renderCalendar();
        return;
      }

      if (e.target.closest('.calendar-btn.cancel')) {
        overlay.remove();
        return;
      }

      if (e.target.closest('.calendar-btn.apply')) {
        customDateRange = { start: tempStart, end: new Date(tempEnd.getFullYear(), tempEnd.getMonth(), tempEnd.getDate(), 23, 59, 59) };
        currentPeriod = -1;
        localStorage.setItem('harness-period', String(currentPeriod));
        overlay.remove();
        renderSidebarPeriod();
        const scrollPosCal = content.scrollTop;
        skipScrollReset = true;
        renderContent();
        skipScrollReset = false;
        requestAnimationFrame(() => { content.scrollTop = scrollPosCal; });
        // API mode: refetch usage for the custom range.
        if (DATA._apiMode) {
          const range = computeCurrentPeriodRange();
          if (range) refetchUsage(range);
        }
        return;
      }
    });
  }

