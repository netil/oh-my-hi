  // ── Budget threshold alert banner ──
  // Shown at the top of the content area on every page when spend reaches 80%
  // (warning) or 100% (error) of a configured budget. Dismissals persist per
  // period+threshold in localStorage, so a new day/week/month or crossing a
  // higher threshold shows the banner again.
  const BUDGET_ALERT_DISMISS_KEY = 'harness-budget-alert-dismissed';

  function getBudgetAlertDismissals() {
    try { return JSON.parse(localStorage.getItem(BUDGET_ALERT_DISMISS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }

  // Returns [{ type, labelKey, spent, budget, pct, threshold, dismissKey }]
  // for every configured budget at >= 80% spend. Spend windows mirror
  // renderBudgetSection: daily = today, weekly = last 7 days, monthly = last 30.
  function computeBudgetAlerts() {
    if (!tokenBudget) return [];
    const entries = getUsage().tokenEntries || [];
    if (entries.length === 0) return [];
    const costDailyMap = {};
    entries.forEach((e) => {
      const dk = tsDateKey(e.timestamp);
      costDailyMap[dk] = (costDailyMap[dk] || 0) + calcEntryCost(e);
    });
    const sumLastDays = (n) => {
      let s = 0;
      for (let i = 0; i < n; i++) {
        const d = new Date(); d.setDate(d.getDate() - i);
        s += costDailyMap[dateKey(d)] || 0;
      }
      return s;
    };
    const today = dateKey(new Date());
    // Dismissal period keys: calendar day / week (Monday) / month — a new
    // period produces a new key, which un-hides the banner.
    const wd = new Date();
    const dow = wd.getDay();
    wd.setDate(wd.getDate() + (dow === 0 ? -6 : 1 - dow));
    const weekKey = dateKey(wd);
    const monthKey = today.substring(0, 7);
    const defs = [
      { type: 'daily', labelKey: 'budgetDaily', spent: costDailyMap[today] || 0, budget: tokenBudget.daily, periodKey: today },
      { type: 'weekly', labelKey: 'budgetWeekly', spent: sumLastDays(7), budget: tokenBudget.weekly, periodKey: weekKey },
      { type: 'monthly', labelKey: 'budgetMonthly', spent: sumLastDays(30), budget: tokenBudget.monthly, periodKey: monthKey },
    ];
    const alerts = [];
    defs.forEach((d) => {
      if (!d.budget) return;
      const pct = (d.spent / d.budget) * 100;
      if (pct < 80) return;
      const threshold = pct >= 100 ? 100 : 80;
      alerts.push({
        type: d.type, labelKey: d.labelKey, spent: d.spent, budget: d.budget,
        pct: Math.round(pct), threshold,
        dismissKey: d.type + ':' + d.periodKey + ':' + threshold,
      });
    });
    return alerts;
  }

  function renderBudgetAlertBanner() {
    const old = document.getElementById('budget-alert-banner');
    if (old) old.remove();
    const dismissed = getBudgetAlertDismissals();
    const allAlerts = computeBudgetAlerts();
    const alerts = allAlerts.filter((a) => !dismissed[a.dismissKey]);
    if (alerts.length === 0) return;
    const severe = alerts.some((a) => a.threshold >= 100);
    const banner = document.createElement('div');
    banner.id = 'budget-alert-banner';
    banner.className = 'budget-alert-banner ' + (severe ? 'error' : 'warning');
    const linesHtml = alerts.map((a) =>
      '<span class="budget-alert-line">' + t('budgetAlertLine', t(a.labelKey), fmtCost(a.spent), fmtCost(a.budget), fmtCompact(a.pct)) + '</span>'
    ).join('');
    banner.innerHTML = '<span class="budget-alert-icon">' + (severe ? '🚨' : '⚠️') + '</span>'
      + '<div class="budget-alert-body">'
      + '<span class="budget-alert-title">' + (severe ? t('budgetAlertOverTitle') : t('budgetAlertWarnTitle')) + '</span>'
      + '<span class="budget-alert-lines">' + linesHtml + '</span>'
      + '</div>'
      + '<button class="budget-alert-dismiss" title="' + escapeHtml(t('budgetAlertDismiss')) + '">✕</button>';
    banner.querySelector('.budget-alert-dismiss').addEventListener('click', () => {
      const prev = getBudgetAlertDismissals();
      // Keep only keys still relevant to the current periods (auto-prune),
      // then add every alert shown in this banner.
      const currentKeys = allAlerts.map((a) => a.dismissKey);
      const next = {};
      Object.keys(prev).forEach((k) => { if (currentKeys.indexOf(k) !== -1) next[k] = true; });
      alerts.forEach((a) => { next[a.dismissKey] = true; });
      localStorage.setItem(BUDGET_ALERT_DISMISS_KEY, JSON.stringify(next));
      banner.remove();
    });
    content.insertBefore(banner, content.firstChild);
  }

  function drawCostTrendCharts(costDailyMap, days) {
    const keys = Object.keys(costDailyMap).sort();
    const noData = '<div style="text-align:center;color:#6c757d;padding:20px 0;font-size:13px">' + t('noUsageData') + '</div>';

    // Compute date range
    let numDays, endDate;
    if (customDateRange) {
      numDays = Math.ceil((customDateRange.end - customDateRange.start) / 86400000) + 1;
      endDate = customDateRange.end;
    } else if (days === 0) {
      const dataRange = getDataDateRange();
      if (dataRange) {
        const startDay = new Date(dataRange.start.getFullYear(), dataRange.start.getMonth(), dataRange.start.getDate());
        const endDay = new Date(dataRange.end.getFullYear(), dataRange.end.getMonth(), dataRange.end.getDate());
        endDate = endDay;
        numDays = Math.round((endDay - startDay) / 86400000) + 1;
      } else {
        numDays = 90; endDate = new Date();
      }
    } else {
      numDays = days; endDate = new Date();
    }

    // 1. Daily chart
    const elDaily = document.getElementById('cost-trend-daily');
    if (elDaily) {
      if (keys.length === 0) { elDaily.innerHTML = noData; }
      else {
        const dateLabels = ['x'];
        const costData = [t('estimatedCost')];
        for (let i = 0; i < numDays; i++) {
          const d = new Date(endDate);
          d.setDate(d.getDate() - (numDays - 1 - i));
          const key = dateKey(d);
          dateLabels.push(key);
          costData.push(costDailyMap[key] || 0);
        }
        const budgetLines = [];
        if (tokenBudget && tokenBudget.daily) {
          budgetLines.push({ value: tokenBudget.daily, text: fmtCost(tokenBudget.daily), class: 'budget-grid-line' });
        }
        makeChart({
          bindto: '#cost-trend-daily',
          data: { x: 'x', columns: [dateLabels, costData], type: 'area', colors: {} },
          axis: {
            x: { type: 'timeseries', tick: { format: '%m-%d', count: 6, outer: false } },
            y: { min: 0, padding: { bottom: 0, top: budgetLines.length > 0 ? 10 : 0 }, tick: { count: 4, format: (v) => fmtCost(v) } }
          },
          grid: { y: { lines: budgetLines } },
          point: { r: 2, focus: { only: true } },
          legend: { show: false },
          size: { height: 150 },
          color: { pattern: ['#e8590c'] },
          clipPath: false,
          area: { linearGradient: true },
          tooltip: { format: { title: fmtChartTooltipTitle, value: (v) => fmtCost(v) } }
        });
      }
    }

    // 2. Weekly chart — aggregate daily costs into weeks
    const elWeekly = document.getElementById('cost-trend-weekly');
    if (elWeekly) {
      if (keys.length === 0) { elWeekly.innerHTML = noData; }
      else {
        const weekMap = {};
        for (let i = 0; i < numDays; i++) {
          const d = new Date(endDate);
          d.setDate(d.getDate() - (numDays - 1 - i));
          const key = dateKey(d);
          // Week key = Monday of that week
          const wd = new Date(d);
          const dayOfWeek = wd.getDay();
          const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
          wd.setDate(wd.getDate() + diff);
          const wk = dateKey(wd);
          weekMap[wk] = (weekMap[wk] || 0) + (costDailyMap[key] || 0);
        }
        const weekKeys = Object.keys(weekMap).sort();
        const wDateLabels = ['x'].concat(weekKeys);
        const wCostData = [t('estimatedCost')].concat(weekKeys.map((k) => weekMap[k]));
        const budgetLines = [];
        if (tokenBudget && tokenBudget.weekly) {
          budgetLines.push({ value: tokenBudget.weekly, text: fmtCost(tokenBudget.weekly), class: 'budget-grid-line' });
        }
        makeChart({
          bindto: '#cost-trend-weekly',
          data: { x: 'x', columns: [wDateLabels, wCostData], type: 'area', colors: {} },
          axis: {
            x: { type: 'timeseries', tick: { format: '%m-%d', count: Math.min(weekKeys.length, 8), outer: false } },
            y: { min: 0, padding: { bottom: 0, top: budgetLines.length > 0 ? 10 : 0 }, tick: { count: 4, format: (v) => fmtCost(v) } }
          },
          grid: { y: { lines: budgetLines } },
          point: { r: 2, focus: { only: true } },
          legend: { show: false },
          size: { height: 150 },
          color: { pattern: ['#7c3aed'] },
          clipPath: false,
          area: { linearGradient: true },
          tooltip: { format: { title: (d) => {
            const dt = d instanceof Date ? d : new Date(d);
            const monthNames = t('monthNames').split(',');
            const monthStr = monthNames[dt.getMonth()] || String(dt.getMonth() + 1);
            const w = Math.ceil(dt.getDate() / 7);
            const isEn = currentLang === 'en';
            const wStr = isEn ? (w + (['th','st','nd','rd'][w] || 'th')) : String(w);
            return t('weekLabel', monthStr, wStr);
          }, value: (v) => fmtCost(v) } }
        });
      }
    }

    // 3. Monthly chart — aggregate daily costs into months
    const elMonthly = document.getElementById('cost-trend-monthly');
    if (elMonthly) {
      if (keys.length === 0) { elMonthly.innerHTML = noData; }
      else {
        const monthMap = {};
        for (let i = 0; i < numDays; i++) {
          const d = new Date(endDate);
          d.setDate(d.getDate() - (numDays - 1 - i));
          const key = dateKey(d);
          const mk = key.substring(0, 7) + '-01';
          monthMap[mk] = (monthMap[mk] || 0) + (costDailyMap[key] || 0);
        }
        const monthKeys = Object.keys(monthMap).sort();
        const mDateLabels = ['x'].concat(monthKeys);
        const mCostData = [t('estimatedCost')].concat(monthKeys.map((k) => monthMap[k]));
        const budgetLines = [];
        if (tokenBudget && tokenBudget.monthly) {
          budgetLines.push({ value: tokenBudget.monthly, text: fmtCost(tokenBudget.monthly), class: 'budget-grid-line' });
        }
        makeChart({
          bindto: '#cost-trend-monthly',
          data: { x: 'x', columns: [mDateLabels, mCostData], type: 'area', colors: {} },
          axis: {
            x: { type: 'timeseries', tick: { format: '%Y-%m', count: Math.min(monthKeys.length, 12), outer: false } },
            y: { min: 0, padding: { bottom: 0, top: budgetLines.length > 0 ? 10 : 0 }, tick: { count: 4, format: (v) => fmtCost(v) } }
          },
          grid: { y: { lines: budgetLines } },
          point: { r: 2, focus: { only: true } },
          legend: { show: false },
          size: { height: 150 },
          color: { pattern: ['#0ca678'] },
          clipPath: false,
          area: { linearGradient: true },
          tooltip: { format: { title: (d) => {
            const dt = d instanceof Date ? d : new Date(d);
            return dt.getFullYear() + '.' + String(dt.getMonth() + 1).padStart(2, '0');
          }, value: (v) => fmtCost(v) } }
        });
      }
    }
  }

  // ── Breakdown page ──
  function renderBreakdown() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const allEntries = usage.tokenEntries || [];
    const tokenEntries = filterByPeriod(allEntries, 'timestamp', days);

    // Aggregate: typeMap[type] = { tokens, count, items: { name: { tokens, count } } }
    const typeMap = {};
    tokenEntries.forEach((e) => {
      const type = e.context || 'general';
      const item = e.contextName || 'conversation';
      const tokens = (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      if (!typeMap[type]) typeMap[type] = { tokens: 0, count: 0, items: {} };
      typeMap[type].tokens += tokens;
      typeMap[type].count += 1;
      if (!typeMap[type].items[item]) typeMap[type].items[item] = { tokens: 0, count: 0 };
      typeMap[type].items[item].tokens += tokens;
      typeMap[type].items[item].count += 1;
    });

    const totalTokens = Object.values(typeMap).reduce((s, v) => s + v.tokens, 0);
    const sumTokens = (e) => (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
    const totalChange = calcTokenChange(allEntries, days, sumTokens);

    const typeInfo = {
      skill:   { icon: '🧠', label: t('catSkills'),          color: '#e8590c' },
      agent:   { icon: '🤖', label: t('catAgents'),          color: '#0ca678' },
      mcp:     { icon: '🔌', label: 'MCP',                   color: '#7c3aed' },
      tool:    { icon: '🔧', label: t('bdTypeTools'),        color: '#4263eb' },
      general: { icon: '💬', label: t('bdTypeConversation'), color: '#6b7280' }
    };
    const typeEntries = Object.entries(typeMap).sort((a, b) => b[1].tokens - a[1].tokens);

    // Sync accordion state from localStorage (each render reads fresh)
    const LS_KEY = 'harness-bd-expanded';
    breakdownExpandedTypes.clear();
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
      saved.forEach((v) => breakdownExpandedTypes.add(v));
    } catch (e) { /* ignore */ }

    let html = '<div class="page-header">'
      + '<h1>📊 ' + t('bdTitle') + '</h1>'
      + '<div class="page-desc">' + t('bdDesc') + '</div>'
      + '</div>'
      + renderPeriodFilter();

    if (tokenEntries.length === 0) {
      html += '<div class="empty-state">' + t('noUsageData') + '</div>';
      content.innerHTML = html;
      bindContentActions();
      bindPeriodFilter();
      return;
    }

    // ── 0. Startup + Type charts side-by-side ──
    const cs = getScopeData().contextStats || {};
    const startupItems = [
      { key: 'globalClaudeTokens',   icon: '📄', labelKey: 'bdStartupClaudeMd',   color: '#4263eb' },
      { key: 'projectClaudeTokens',  icon: '📄', labelKey: 'bdStartupProjectMd',  color: '#0891b2' },
      { key: 'skillsDescTokens',     icon: '🧠', labelKey: 'bdStartupSkills',     color: '#e8590c' },
      { key: 'principlesTokens',     icon: '📐', labelKey: 'bdStartupPrinciples', color: '#7c3aed' },
      { key: 'mcpToolsTokens',       icon: '🔌', labelKey: 'bdStartupMcp',        color: '#dc2626' },
      { key: 'autoMemoryTokens',     icon: '🧠', labelKey: 'bdStartupMemory',     color: '#0ca678' },
    ].filter((item) => (cs[item.key] || 0) > 0);

    const sessionIds = new Set(tokenEntries.map((e) => e.sessionId).filter(Boolean));
    const sessionCount = sessionIds.size;
    const perSessionTokens = startupItems.reduce((s, item) => s + (cs[item.key] || 0), 0);
    const cumulativeTokens = perSessionTokens * sessionCount;

    // Average input cost per token from actual session data (for startup cost estimate)
    let avgInputCostPerToken = 0;
    if (tokenEntries.length > 0) {
      let totalCost = 0, totalInput = 0;
      tokenEntries.forEach((e) => { totalCost += calcEntryCost(e); totalInput += (e.rawInput || 0); });
      if (totalInput > 0) avgInputCostPerToken = totalCost / totalInput;
    }
    const startupCost = cumulativeTokens * avgInputCostPerToken;

    // Startup period-over-period change (session count comparison)
    let startupTotalChange = null;
    if (!customDateRange && days > 0 && sessionCount > 0) {
      const now = new Date();
      const curStart = new Date(now); curStart.setDate(curStart.getDate() - (days - 1)); curStart.setHours(0, 0, 0, 0);
      const prevStart = new Date(curStart); prevStart.setDate(prevStart.getDate() - days);
      const prevSessions = new Set(
        allEntries.filter((e) => { const d = new Date(e.timestamp); return d >= prevStart && d < curStart; })
          .map((e) => e.sessionId).filter(Boolean)
      ).size;
      startupTotalChange = prevSessions === 0
        ? 100
        : Math.round((sessionCount - prevSessions) / prevSessions * 100);
    }

    // One-row flex container for startup + type charts
    html += '<div class="chart-row">';

    if (startupItems.length > 0) {
      html += '<div class="section chart-section">'
        + renderBarCard({
            titleHtml: t('bdStartupTitle'),
            subtitleHtml: t('bdStartupDesc'),
            valueLabelHtml: t('bdStartupCumulative'),
            total: cumulativeTokens,
            totalChange: startupTotalChange,
            labelWidth: 150,
            fillHeight: true,
            summaryHtml: '<span style="font-size:12px;color:var(--text-secondary)">'
              + t('bdStartupPerSession') + ' <strong>' + fmtCompact(perSessionTokens) + '</strong>'
              + ' &nbsp;·&nbsp; ' + fmtNum(sessionCount) + ' ' + t('bdStartupSessions')
              + ' &nbsp;·&nbsp; ' + t('estimatedCost') + ' <strong>' + fmtCost(startupCost) + '</strong>'
              + '</span>',
            rows: startupItems.map((item) => ({
              labelHtml: item.icon + ' ' + t(item.labelKey),
              value: (cs[item.key] || 0) * sessionCount,
              change: startupTotalChange,
              color: item.color
            })),
            footerHtml: t('bdStartupNote')
          })
        + '</div>';
    }

    // ── 1. Type bar chart (renderBarCard style) ──
    html += '<div class="section chart-section">'
      + renderBarCard({
          titleHtml: t('bdByTypeTitle'),
          valueLabelHtml: t('totalTokens'),
          total: totalTokens,
          totalChange: totalChange,
          labelWidth: 110,
          fillHeight: true,
          rows: typeEntries.map(([type, data]) => {
            const info = typeInfo[type] || { icon: '📦', label: type, color: '#6b7280' };
            const typeAllEntries = allEntries.filter((e) => (e.context || 'general') === type);
            const rowChange = calcTokenChange(typeAllEntries, days, sumTokens);
            return {
              labelHtml: info.icon + ' ' + escapeHtml(info.label),
              value: data.tokens,
              change: rowChange,
              color: info.color
            };
          })
        })
      + '</div>';

    html += '</div>'; // chart-row

    // ── 2. Top 5 per type cards (general 제외) + 전체 Top 5 ──
    const renderTop5Card = (headerHtml, items, baseTokens) => {
      let card = '<div class="card" style="padding:14px">'
        + '<div style="font-size:13px;font-weight:700;margin-bottom:10px;display:flex;align-items:center;gap:6px">'
        + headerHtml + '</div>';
      items.slice(0, 5).forEach(([item, d], idx) => {
        const pct = baseTokens > 0 ? Math.round(d.tokens / baseTokens * 100) : 0;
        const barW = Math.max(2, pct);
        card += '<div style="margin-bottom:7px">'
          + '<div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:2px">'
          + '<span class="bd-tip-trigger" data-bd-tip="' + escapeHtml(item) + '" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:130px;cursor:default">'
          + '<span style="color:var(--text-secondary);margin-right:4px">' + (idx + 1) + '.</span>'
          + escapeHtml(item) + '</span>'
          + '<span style="color:var(--text-secondary);flex-shrink:0;margin-left:4px">' + pct + '%</span>'
          + '</div>'
          + '<div style="height:4px;background:var(--border);border-radius:2px">'
          + '<div style="height:4px;width:' + barW + '%;background:' + (d.color || 'var(--accent)') + ';border-radius:2px;opacity:0.75"></div>'
          + '</div>'
          + '</div>';
      });
      return card + '</div>';
    };

    html += '<div class="section"><div class="section-title">' + t('bdTop5Title') + '</div>'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-top:8px">';

    // 전체 Top 5 (유형 구분 없음)
    const allItemsMap = {};
    typeEntries.forEach(([type, data]) => {
      Object.entries(data.items).forEach(([item, d]) => {
        if (!allItemsMap[item]) allItemsMap[item] = { tokens: 0, count: 0, color: (typeInfo[type] || {}).color || '#6b7280' };
        allItemsMap[item].tokens += d.tokens;
        allItemsMap[item].count += d.count;
      });
    });
    const allItemsSorted = Object.entries(allItemsMap).sort((a, b) => b[1].tokens - a[1].tokens);
    html += renderTop5Card(
      '🏆 ' + t('bdTop5All') + '<span style="margin-left:auto;font-size:11px;font-weight:400;color:var(--text-secondary)">' + t('bdAllTag') + '</span>',
      allItemsSorted,
      totalTokens
    );

    // 유형별 Top 5
    typeEntries.filter(([type]) => type !== 'general').forEach(([type, data]) => {
      const info = typeInfo[type] || { icon: '📦', label: type };
      const items = Object.entries(data.items).sort((a, b) => b[1].tokens - a[1].tokens);
      html += renderTop5Card(
        info.icon + ' ' + escapeHtml(info.label)
        + '<span style="margin-left:auto;font-size:11px;font-weight:400;color:var(--text-secondary)">'
        + (totalTokens > 0 ? Math.round(data.tokens / totalTokens * 100) + '%' : '') + '</span>',
        items,
        data.tokens
      );
    });
    html += '</div></div>';

    // ── 3. Accordion: type rows → expandable item list ──
    html += '<div class="section"><div class="section-title">' + t('bdDetailTitle') + '</div>'
      + '<div class="card" style="overflow:hidden">';

    typeEntries.forEach(([type, data], tIdx) => {
      const info = typeInfo[type] || { icon: '📦', label: type };
      const pct = totalTokens > 0 ? (data.tokens / totalTokens * 100).toFixed(1) : '0.0';
      const avg = data.count > 0 ? Math.round(data.tokens / data.count) : 0;
      const isOpen = breakdownExpandedTypes.has(type);
      const borderTop = tIdx > 0 ? 'border-top:1px solid var(--border);' : '';
      const itemsSorted = Object.entries(data.items).sort((a, b) => b[1].tokens - a[1].tokens);

      // Header row
      html += '<div class="bd-accordion-header" data-bd-type="' + escapeHtml(type) + '" '
        + 'style="' + borderTop + 'display:flex;align-items:center;gap:12px;padding:12px 16px;cursor:pointer;'
        + 'transition:background 0.15s" '
        + 'onmouseenter="this.style.background=\'rgba(66,99,235,0.05)\'" '
        + 'onmouseleave="this.style.background=\'\'">'
        + '<span style="font-size:16px">' + info.icon + '</span>'
        + '<span style="font-weight:600;font-size:14px;flex:1">' + escapeHtml(info.label) + '</span>'
        + '<span style="font-size:13px;color:var(--text-secondary);margin-right:8px">' + fmtNum(itemsSorted.length) + ' ' + t('bdItems') + '</span>'
        + '<span style="font-size:13px;min-width:60px;text-align:right">' + fmtCompact(data.tokens) + '</span>'
        + '<span style="font-size:12px;color:var(--text-secondary);min-width:40px;text-align:right">' + pct + '%</span>'
        + '<span style="font-size:11px;color:var(--accent);margin-left:8px;transition:transform 0.2s'
        + (isOpen ? ';transform:rotate(90deg)' : '') + '"  class="bd-chevron">▶</span>'
        + '</div>';

      // Expanded item table
      html += '<div class="bd-accordion-body" data-bd-body="' + escapeHtml(type) + '" '
        + 'style="' + (isOpen ? '' : 'display:none;') + 'background:var(--sidebar-bg,rgba(0,0,0,0.02));border-top:1px solid var(--border)">'
        + '<table class="config-table" style="width:100%;margin:0"><thead><tr style="background:transparent">'
        + '<th style="padding-left:24px">' + t('bdColItem') + '</th>'
        + '<th style="text-align:right">' + t('totalTokens') + '</th>'
        + '<th style="text-align:right">' + t('bdColCalls') + '</th>'
        + '<th style="text-align:right">' + t('bdColAvg') + '</th>'
        + '<th style="text-align:right">' + t('bdColShare') + '</th>'
        + '</tr></thead><tbody>';
      itemsSorted.forEach(([item, d]) => {
        const iPct = data.tokens > 0 ? (d.tokens / data.tokens * 100).toFixed(1) : '0.0';
        const iAvg = d.count > 0 ? Math.round(d.tokens / d.count) : 0;
        html += '<tr>'
          + '<td style="padding-left:24px">' + escapeHtml(item) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(d.tokens) + '</td>'
          + '<td style="text-align:right">' + fmtNum(d.count) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(iAvg) + '</td>'
          + '<td style="text-align:right">' + iPct + '%</td>'
          + '</tr>';
      });
      html += '</tbody></table></div>';
    });

    html += '</div></div>'; // card + section

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';

    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();

    // Accordion toggle
    const saveExpanded = () => {
      try { localStorage.setItem('harness-bd-expanded', JSON.stringify([...breakdownExpandedTypes])); } catch (e) { /* ignore */ }
    };
    content.querySelectorAll('.bd-accordion-header').forEach((hdr) => {
      hdr.addEventListener('click', () => {
        const type = hdr.dataset.bdType;
        const body = content.querySelector('[data-bd-body="' + type + '"]');
        const chevron = hdr.querySelector('.bd-chevron');
        if (breakdownExpandedTypes.has(type)) {
          breakdownExpandedTypes.delete(type);
          if (body) body.style.display = 'none';
          if (chevron) chevron.style.transform = '';
        } else {
          breakdownExpandedTypes.add(type);
          if (body) body.style.display = '';
          if (chevron) chevron.style.transform = 'rotate(90deg)';
        }
        saveExpanded();
      });
    });

    // Custom tooltip for truncated top-5 item names
    let _bdTip = null;
    content.querySelectorAll('.bd-tip-trigger').forEach((el) => {
      el.addEventListener('mouseenter', () => {
        if (el.scrollWidth <= el.clientWidth) return; // not truncated
        _bdTip = document.createElement('div');
        _bdTip.className = 'period-tooltip';
        _bdTip.style.position = 'fixed';
        _bdTip.textContent = el.dataset.bdTip;
        document.body.appendChild(_bdTip);
        const r = el.getBoundingClientRect();
        let left = r.left;
        let top = r.top - _bdTip.offsetHeight - 6;
        if (left + _bdTip.offsetWidth > window.innerWidth - 4) left = window.innerWidth - 4 - _bdTip.offsetWidth;
        if (top < 4) top = r.bottom + 6;
        _bdTip.style.left = left + 'px';
        _bdTip.style.top = top + 'px';
      });
      el.addEventListener('mouseleave', () => {
        if (_bdTip) { _bdTip.remove(); _bdTip = null; }
      });
    });

    // bar chart is rendered inline via renderBarCard — no deferred draw needed
  }

