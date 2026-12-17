  // ── Overview (control panel) ──
  // KPI strip, daily calls + things to check, health / context budget /
  // hourly activity, then the harness items workbench.

  // Local day keys the selected period covers, oldest first.
  function periodDayKeys(days) {
    if (customDateRange) {
      const start = customDateRange.start, end = customDateRange.end;
      const n = Math.round((new Date(end.getFullYear(), end.getMonth(), end.getDate())
        - new Date(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000) + 1;
      return dayKeysEnding(end, Math.max(n, 1));
    }
    if (days === 0) {
      const range = getDataDateRange();
      if (!range) return dayKeysEnding(new Date(), 30);
      const s = range.start, e = range.end;
      const n = Math.round((new Date(e.getFullYear(), e.getMonth(), e.getDate())
        - new Date(s.getFullYear(), s.getMonth(), s.getDate())) / 86400000) + 1;
      return dayKeysEnding(e, Math.max(n, 1));
    }
    return dayKeysEnding(new Date(), days);
  }

  function periodShortLabel(days) {
    if (customDateRange) return getPeriodLabel();
    return days === 0 ? t('all') : t('ovDays', fmtNum(days));
  }

  const sumArr = (arr) => arr.reduce((s, v) => s + v, 0);

  // % change of `cur` over `prev`; null when there is nothing to compare with.
  function pctChange(cur, prev) {
    if (!prev) return null;
    return Math.round((cur - prev) / prev * 100);
  }

  function signedPct(n) {
    return (n > 0 ? '+' : '') + fmtPct(n);
  }

  // Sparkline polyline points in a 120x24 box.
  function sparkPoints(values) {
    if (!values || values.length < 2) return '';
    const max = Math.max.apply(null, values) || 1;
    return values.map((v, i) => (i * 120 / (values.length - 1)).toFixed(1) + ',' + (22 - v / max * 20).toFixed(1)).join(' ');
  }

  // tone: which direction is good. 'up' = rise is good, 'down' = rise is bad.
  function ovKpi(label, value, change, tone, spark, note) {
    let deltaHtml = '';
    if (note) {
      deltaHtml = '<span class="ov-kpi-delta" data-tone="flat">' + escapeHtml(note) + '</span>';
    } else if (change !== null && change !== undefined) {
      const good = change === 0 ? 'flat' : ((change > 0) === (tone === 'up') ? 'pos' : 'neg');
      deltaHtml = '<span class="ov-kpi-delta" data-tone="' + good + '">' + signedPct(change) + '</span>';
    }
    return '<div class="ov-kpi">'
      + '<span class="ov-kpi-label">' + escapeHtml(label) + '</span>'
      + '<span class="ov-kpi-row"><span class="ov-kpi-value">' + value + '</span>' + deltaHtml + '</span>'
      + (spark ? '<svg class="ov-spark" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + spark + '"/></svg>' : '<span class="ov-spark"></span>')
      + '</div>';
  }

  // Health score with only the data available at `atMs` (for the trend spark).
  function healthInputAt(usage, sd, days, atMs) {
    const upTo = (list) => (list || []).filter((r) => {
      const ms = typeof r.timestamp === 'number' ? r.timestamp : new Date(r.timestamp).getTime();
      return ms <= atMs && (days === 0 || ms > atMs - days * 86400000);
    });
    return {
      tokenEntries: upTo(usage.tokenEntries),
      trendEntries: usage.tokenEntries || [],
      contextStats: sd.contextStats,
      skills: sd.skills || [], agents: sd.agents || [],
      mcpServers: sd.mcpServers || [],
      usage: { skills: usage.skills || [], agents: usage.agents || [], mcpCalls: usage.mcpCalls || [] },
      calcEntryCostFn: calcEntryCost,
      days: days,
      now: atMs,
    };
  }

  // Context budget for the period: visible/brief turns plus startup context
  // (hidden) multiplied by the number of sessions.
  function overviewContextBudget(usage, sd, days) {
    const visLabels = {
      globalClaude: tp('visGlobalClaude'), projectClaude: tp('visProjectClaude'),
      autoMemory: t('visAutoMemory'), skillsDesc: t('visSkillsDesc'),
      mcpTools: t('visMcpTools'), principles: t('visPrinciples')
    };
    const filteredUsage = {
      tokenEntries: filterByPeriod(usage.tokenEntries || [], 'timestamp', days),
      promptStats: filterByPeriod(usage.promptStats || [], 'timestamp', days)
    };
    // Count distinct sessions in the filtered period for startup cost scaling.
    const periodSessionIds = new Set();
    filteredUsage.tokenEntries.forEach((e) => { if (e.sessionId) periodSessionIds.add(e.sessionId); });
    const visData = aggregateVisibility(filteredUsage, sd.contextStats || {}, visLabels, periodSessionIds.size);
    const visOf = (v) => v.hidden > 0 ? 'hidden' : (v.full > 0 ? 'full' : 'brief');
    const sumVis = (vis) => visData.reduce((s, v) => s + (visOf(v) === vis ? v.totalTokens : 0), 0);
    const segments = [
      { key: 'full', label: t('visFull'), tokens: sumVis('full'), color: 'var(--vis-full)' },
      { key: 'hidden', label: t('visHidden'), tokens: sumVis('hidden'), color: 'var(--vis-hidden)' },
      { key: 'brief', label: t('visBrief'), tokens: sumVis('brief'), color: 'var(--vis-brief)' },
    ];
    return {
      visData: visData,
      visOf: visOf,
      segments: segments,
      total: visData.reduce((s, v) => s + v.totalTokens, 0),
      hidden: segments[1].tokens,
      sessions: periodSessionIds.size,
    };
  }

  // Things worth a look, newest first: token/cost spikes, regressions,
  // weak health factors and structure warnings.
  function overviewEvents(usage, sd, days, healthData, anomalies) {
    const events = [];
    filterByPeriod(anomalies.map((a) => Object.assign({ timestamp: a.date + 'T12:00:00' }, a)), 'timestamp', days)
      .slice(0, 3).forEach((a) => {
        const ratio = a.kind === 'cost' ? a.costRatio : a.tokenRatio;
        const value = a.kind === 'cost' ? fmtCost(a.cost) : fmtCompact(a.tokens);
        events.push({
          date: a.date.slice(5).replace('-', '.'), kind: t('ovEventSpike'), tone: 'neg',
          text: t('ovEventSpikeText', value, fmtCompact(Math.round(ratio * 10) / 10)),
          attrs: 'data-action="goto-anomaly-day" data-date="' + a.date + '" title="' + escapeHtml(t('anomalyClickHint')) + '"',
        });
      });
    const reg = computeRegression(usage, Date.now());
    if (reg.anyRegressed) {
      const parts = [];
      if (reg.latency && reg.latency.regressed) parts.push(t('regressionLatency') + ' ' + signedPct(reg.latency.deltaPct));
      if (reg.tokensPerTurn && reg.tokensPerTurn.regressed) parts.push(t('regressionTokens') + ' ' + signedPct(reg.tokensPerTurn.deltaPct));
      events.push({ date: t('ovEventNow'), kind: t('ovEventRegression'), tone: 'neg', text: parts.join(', '), attrs: 'href="#tokens-prompt"' });
    }
    const weak = healthData.factors.filter((f) => !f.na && f.score < 50);
    if (weak.length > 0) {
      events.push({
        date: t('ovEventNow'), kind: t('ovEventScore'), tone: 'accent',
        text: weak.map((f) => healthFactorLabel(f.name) + ' ' + fmtNum(f.score)).join(', '),
        attrs: 'href="#insights"',
      });
    }
    const lintCount = (sd.lint || []).length;
    if (lintCount > 0) {
      events.push({ date: t('ovEventNow'), kind: t('ovEventStructure'), tone: 'accent', text: t('ovEventLintText', fmtNum(lintCount)), attrs: 'href="#structure"' });
    }
    return events.slice(0, 5);
  }

  function healthFactorLabel(name) {
    return {
      contextEfficiency: t('healthFactorContext'), costTrend: t('healthFactorCostTrend'),
      unusedItems: t('healthFactorUnused'), cacheEfficiency: t('healthFactorCache'),
      coverage: t('healthFactorCoverage'),
    }[name] || name;
  }

  function scoreTone(score) {
    return score >= 80 ? 'pos' : score >= 50 ? 'warn' : 'neg';
  }

  // Harness items workbench (overview): kind chips, filters, table and the
  // selected item's summary. Its state survives re-renders of the section.
  const OV_ITEM_KINDS = [
    { key: 'skills', i18nKey: 'catSkills', color: 'var(--color-skills)' },
    { key: 'agents', i18nKey: 'catAgents', color: 'var(--color-agents)' },
    { key: 'mcpServers', i18nKey: 'catMcpServers', color: 'var(--color-mcp)' },
    { key: 'principles', i18nKey: 'catPrinciples', color: 'var(--color-principles)' },
  ];
  const OV_ITEMS_SHOWN = 12;
  const OV_BIG_CTX = 1e6;
  const ovItemsState = { kind: 'all', unusedOnly: false, bigCtx: false, sel: null };
  // Set by renderOverview: what the summary panel needs beyond the row itself
  let ovItemsCtx = { dayKeys: [], lists: {}, descOf: {} };

  // One line describing a catalog item: its description, an MCP server's
  // command, or a principle's first paragraph.
  function ovItemDescription(kind, it) {
    if (it.description) return it.description;
    if (kind === 'mcpServers') return [it.command].concat(it.args || []).filter(Boolean).join(' ') || it.type || '';
    if (it.body) {
      const para = it.body.split(/\n\s*\n/).map((p) => p.replace(/^#+\s.*$/gm, '').trim()).find(Boolean);
      return para || '';
    }
    return '';
  }

  function buildOverviewItemRows(usage, sd, days, ctx) {
    const items = [];
    const descOf = {};
    OV_ITEM_KINDS.forEach((k) => (sd[k.key] || []).forEach((it) => {
      items.push({ kind: k.key, name: it.name });
      descOf[k.key + '/' + it.name] = ovItemDescription(k.key, it);
    }));
    const lists = { skills: usage.skills || [], agents: usage.agents || [], mcpServers: usage.mcpCalls || [] };
    ovItemsCtx = { dayKeys: periodDayKeys(days), lists: lists, descOf: descOf, inPeriodSet: null };
    const inPeriodSet = new Set([].concat(
      filterByPeriod(lists.skills, 'timestamp', days),
      filterByPeriod(lists.agents, 'timestamp', days),
      filterByPeriod(lists.mcpServers, 'timestamp', days)));
    ovItemsCtx.inPeriodSet = inPeriodSet;
    const turnTokens = {};
    ctx.visData.forEach((v) => { if (ctx.visOf(v) !== 'hidden') turnTokens[v.name] = v.totalTokens; });
    const visByName = {};
    ctx.visData.forEach((v) => { visByName[v.name] = ctx.visOf(v); });
    const rows = buildItemRows({
      items: items, usage: lists, inPeriod: (r) => inPeriodSet.has(r),
      turnTokens: turnTokens, startup: (sd.contextStats && sd.contextStats.items) || [], sessions: ctx.sessions,
    });
    // Visibility: startup-only items are hidden context, the rest follow their turns
    rows.forEach((r) => { r.vis = visByName[r.name] || (r.ctx > 0 ? 'hidden' : null); });
    return rows;
  }

  function renderOverviewItems(rows) {
    const st = ovItemsState;
    const kindOf = {};
    OV_ITEM_KINDS.forEach((k) => { kindOf[k.key] = k; });
    const shown = filterItemRows(rows, { kind: st.kind, unusedOnly: st.unusedOnly, minCtx: st.bigCtx ? OV_BIG_CTX : 0 });
    const visible = shown.slice(0, OV_ITEMS_SHOWN);
    const sel = shown.find((r) => r.kind + '/' + r.name === st.sel) || visible[0] || null;
    const maxCalls = Math.max.apply(null, visible.map((r) => r.calls || 0).concat([1]));
    const dash = '<span class="ov-dim">-</span>';

    const chip = (key, label, color, count) => '<button type="button" class="ov-chip" data-ov-kind="' + key + '" aria-pressed="' + (st.kind === key) + '">'
      + '<i style="background:' + color + '"></i>' + escapeHtml(label) + ' <span class="ov-num">' + fmtNum(count) + '</span></button>';
    let html = '<div class="ov-items-head">'
      + '<h2 id="ov-items-title">' + t('ovItemsTitle') + ' <span class="ov-sub ov-num">' + fmtNum(rows.length) + '</span></h2>'
      + '<div class="ov-chips" role="group" aria-label="' + escapeHtml(t('ovItemsKind')) + '">'
      + chip('all', t('all'), 'var(--border-strong)', rows.length)
      + OV_ITEM_KINDS.map((k) => chip(k.key, t(k.i18nKey), k.color, rows.filter((r) => r.kind === k.key).length)).join('')
      + '</div><span class="ov-flex"></span>'
      + '<label class="ov-check"><input type="checkbox" data-ov-filter="unusedOnly"' + (st.unusedOnly ? ' checked' : '') + '> ' + t('ovItemsUnusedOnly') + '</label>'
      + '<label class="ov-check"><input type="checkbox" data-ov-filter="bigCtx"' + (st.bigCtx ? ' checked' : '') + '> ' + t('ovItemsBigCtx', fmtCompact(OV_BIG_CTX)) + '</label>'
      + '</div>';

    html += '<div class="ov-items-body"><div class="ov-table-wrap">';
    if (visible.length === 0) {
      html += '<div class="ov-empty">' + t('ovItemsEmpty') + '</div>';
    } else {
      html += '<table class="ov-table"><thead><tr>'
        + '<th scope="col">' + t('ovColName') + '</th>'
        + '<th scope="col">' + t('ovColKind') + '</th>'
        + '<th scope="col" class="ov-r">' + t('ovColCalls') + '</th>'
        + '<th scope="col" class="ov-bar-col"><span class="sr-only">' + t('ovColShare') + '</span></th>'
        + '<th scope="col" class="ov-r">' + t('ovColContext') + '</th>'
        + '<th scope="col" class="ov-r">' + t('ovColLast') + '</th>'
        + '</tr></thead><tbody>';
      visible.forEach((r) => {
        const k = kindOf[r.kind];
        const key = r.kind + '/' + r.name;
        const isSel = sel && key === sel.kind + '/' + sel.name;
        html += '<tr class="ov-row' + (isSel ? ' selected' : '') + '" data-ov-select="' + escapeHtml(key) + '">'
          + '<td><a class="ov-row-name" href="#' + r.kind + '/' + encodeURIComponent(r.name) + '">' + escapeHtml(r.name) + '</a>'
          + (r.unused ? ' <span class="ov-flag">' + t('ovItemsUnused') + '</span>' : '') + '</td>'
          + '<td><span class="ov-kind"><i style="background:' + k.color + '"></i>' + t(k.i18nKey) + '</span></td>'
          + '<td class="ov-r ov-num ov-strong">' + (r.calls === null ? dash : fmtNum(r.calls)) + '</td>'
          + '<td class="ov-bar-col"><span class="ov-track"><span style="width:' + Math.round((r.calls || 0) / maxCalls * 100) + '%;background:' + k.color + '"></span></span></td>'
          + '<td class="ov-r ov-num">' + (r.ctx > 0 ? fmtCompact(r.ctx) : dash) + '</td>'
          + '<td class="ov-r ov-num">' + (r.last ? escapeHtml(relativeTime(r.last)) : dash) + '</td>'
          + '</tr>';
      });
      html += '</tbody></table>';
    }
    html += '<div class="ov-table-foot"><span>' + t('ovItemsShown', fmtNum(visible.length), fmtNum(shown.length)) + '</span>'
      + (st.kind !== 'all' ? '<a href="#' + st.kind + '">' + t('ovItemsAll') + '</a>' : '') + '</div>';
    html += '</div>';

    html += renderOverviewItemDetail(sel);
    html += '</div>';
    return html;
  }

  // Summary of the hovered / focused row (the first row until then): its
  // description, figures, daily calls over the period and latest calls.
  function renderOverviewItemDetail(sel) {
    if (!sel) return '';
    const k = OV_ITEM_KINDS.find((x) => x.key === sel.kind);
    const key = sel.kind + '/' + sel.name;
    const href = '#' + sel.kind + '/' + encodeURIComponent(sel.name);
    const visLabel = sel.vis === 'hidden' ? t('visHidden') : sel.vis === 'full' ? t('visFull') : sel.vis === 'brief' ? t('visBrief') : '-';
    const desc = ovItemsCtx.descOf[key] || '';
    let html = '<aside class="ov-item-detail" aria-label="' + escapeHtml(t('ovItemsSelected')) + '">'
      + '<div><span class="ov-kind"><i style="background:' + k.color + '"></i>' + t(k.i18nKey) + '</span>'
      + '<h3><a href="' + href + '" data-ov-open="' + escapeHtml(key) + '" title="' + escapeHtml(t('ovItemsOpen')) + '">' + escapeHtml(sel.name) + '</a></h3>'
      + (desc ? '<p class="ov-item-desc" title="' + escapeHtml(desc) + '">' + escapeHtml(desc) + '</p>' : '')
      + '</div>'
      + '<dl>'
      + '<dt>' + t('ovColCalls') + '</dt><dd class="ov-num ov-strong">' + (sel.calls === null ? '-' : fmtNum(sel.calls)) + '</dd>'
      + '<dt>' + t('ovColLast') + '</dt><dd class="ov-num">' + (sel.last ? escapeHtml(relativeTime(sel.last)) : '-') + '</dd>'
      + '<dt>' + t('ovColContext') + '</dt><dd class="ov-num">' + (sel.ctx > 0 ? fmtCompact(sel.ctx) : '-') + '</dd>'
      + '<dt>' + t('ovColVisibility') + '</dt><dd>' + escapeHtml(visLabel) + '</dd>'
      + '</dl>';
    const list = ovItemsCtx.lists[sel.kind];
    if (list) {
      const calls = list.filter((r) => matchUsageName(r.name, sel.name));
      const inPeriod = calls.filter((r) => ovItemsCtx.inPeriodSet && ovItemsCtx.inPeriodSet.has(r));
      const daily = buildDailySeries({ [sel.kind === 'mcpServers' ? 'mcpCalls' : sel.kind]: inPeriod }, ovItemsCtx.dayKeys);
      const perDay = sel.kind === 'mcpServers' ? daily.mcp : daily[sel.kind];
      const max = Math.max.apply(null, perDay.concat([1]));
      const dayLabel = (d) => d ? d.slice(5).replace('-', '.') : '';
      const days = ovItemsCtx.dayKeys;
      // Minimal axes: y shows only max and 0, x only the first and last day
      html += '<div class="ov-item-section"><span class="ov-item-label">' + t('ovItemsDaily') + '</span>'
        + '<div class="ov-item-chart">'
        +   '<span class="ov-item-y ov-num"><span>' + fmtCompact(max) + '</span><span>0</span></span>'
        +   '<div class="ov-item-bars" role="img" aria-label="' + escapeHtml(t('ovItemsDaily')) + '">'
        +   perDay.map((v, i) => '<span style="height:' + (v ? Math.max(8, Math.round(v / max * 100)) : 0) + '%;background:' + k.color + '" title="'
              + escapeHtml(dayLabel(days[i]) + ' · ' + fmtNum(v)) + '"></span>').join('')
        +   '</div>'
        +   '<span class="ov-item-x ov-num"><span>' + dayLabel(days[0]) + '</span><span>' + dayLabel(days[days.length - 1]) + '</span></span>'
        + '</div></div>';
      const recent = calls.slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 3);
      html += '<div class="ov-item-section"><span class="ov-item-label">' + t('ovItemsRecent') + '</span>';
      if (recent.length === 0) {
        html += '<span class="ov-dim">' + t('ovItemsNoCalls') + '</span>';
      } else {
        html += '<ul class="ov-item-recent">' + recent.map((r) => '<li class="ov-num">' + escapeHtml(formatDateTime(new Date(r.timestamp).toISOString())) + '</li>').join('') + '</ul>';
      }
      html += '</div>';
    }
    return html + '</aside>';
  }

  // One delegated listener on the persistent section; only it re-renders.
  function bindOverviewItems(rows) {
    const el = document.getElementById('ov-items');
    if (!el) return;
    const rerender = () => { el.innerHTML = renderOverviewItems(rows); };
    const rowOf = (key) => rows.find((r) => r.kind + '/' + r.name === key);
    const openItem = (key) => {
      const r = rowOf(key);
      if (!r) return;
      currentView = r.kind;
      currentDetail = { category: r.kind, name: r.name };
      expandedCategories[r.kind] = true;
      pushState(true);
      render();
    };
    // Hover or focus previews a row in the summary panel; only the panel is replaced
    const preview = (rowEl) => {
      const key = rowEl.dataset.ovSelect;
      if (key === ovItemsState.sel) return;
      ovItemsState.sel = key;
      el.querySelectorAll('.ov-row.selected').forEach((x) => x.classList.remove('selected'));
      rowEl.classList.add('selected');
      const aside = el.querySelector('.ov-item-detail');
      if (aside) aside.outerHTML = renderOverviewItemDetail(rowOf(key));
    };
    el.addEventListener('mouseover', (e) => {
      const rowEl = e.target.closest('tr[data-ov-select]');
      if (rowEl) preview(rowEl);
    });
    el.addEventListener('focusin', (e) => {
      const rowEl = e.target.closest('tr[data-ov-select]');
      if (rowEl) preview(rowEl);
    });
    el.addEventListener('click', (e) => {
      const kindBtn = e.target.closest('[data-ov-kind]');
      if (kindBtn) { ovItemsState.kind = kindBtn.dataset.ovKind; rerender(); return; }
      // Item rows, their name links and the summary button open the detail page.
      // Modified clicks on a link keep the browser default (new tab, copy link).
      const link = e.target.closest('a[href]');
      if (link && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return;
      const target = e.target.closest('[data-ov-open], tr[data-ov-select]');
      if (!target) return;
      e.preventDefault();
      openItem(target.dataset.ovOpen || target.dataset.ovSelect);
    });
    el.addEventListener('change', (e) => {
      const f = e.target.dataset && e.target.dataset.ovFilter;
      if (f) { ovItemsState[f] = e.target.checked; rerender(); }
    });
  }

  function renderOverview() {
    const usage = getUsage();
    const sd = getScopeData();
    const days = customDateRange ? 0 : currentPeriod;

    // Period panels
    const dayKeys = periodDayKeys(days);
    const series = buildDailySeries(usage, dayKeys, calcEntryCost);
    // Calls = skill + agent calls (the bars below); compared with the equal
    // period before, and left without a delta when that period has no data
    const dailyCalls = series.skills.map((v, i) => v + series.agents[i]);
    const totalCalls = sumArr(dailyCalls);
    let changeCalls = null;
    if (days > 0 && !customDateRange) {
      const before = new Date(); before.setDate(before.getDate() - days);
      const prev = buildDailySeries(usage, dayKeysEnding(before, days));
      changeCalls = pctChange(totalCalls, sumArr(prev.skills) + sumArr(prev.agents));
    }

    // Fixed 7-day panels: the last 7 days against the 7 before them
    const wk = buildDailySeries(usage, dayKeysEnding(new Date(), 14), calcEntryCost);
    const cur7 = (arr) => sumArr(arr.slice(7)), prev7 = (arr) => sumArr(arr.slice(0, 7));
    const weekSessions = (from, to) => {
      const set = new Set();
      (usage.tokenEntries || []).forEach((e) => {
        const k = tsDateKey(e.timestamp);
        if (e.sessionId && k >= from && k <= to) set.add(e.sessionId);
      });
      return set.size;
    };
    const sessions7 = weekSessions(wk.days[7], wk.days[13]);
    const sessionsPrev7 = weekSessions(wk.days[0], wk.days[6]);

    const healthData = computeHealthScore(healthInputAt(usage, sd, days, Date.now()));
    const healthTrend = [];
    for (let i = 6; i >= 0; i--) {
      const end = new Date(); end.setDate(end.getDate() - i); end.setHours(23, 59, 59, 999);
      healthTrend.push(computeHealthScore(healthInputAt(usage, sd, days, Math.min(end.getTime(), Date.now()))).total);
    }

    const ctx = overviewContextBudget(usage, sd, days);
    const anomalySeries = buildDailyUsageSeries(usage.tokenEntries || [], calcEntryCost);
    const anomalies = detectDailyAnomalies(anomalySeries.dailyMap, anomalySeries.sortedDates);
    const events = overviewEvents(usage, sd, days, healthData, anomalies);
    const insightCount = sidebarInsightCount(usage, sd);

    const scopeName = scopeSelect && scopeSelect.selectedIndex >= 0 ? scopeSelect.options[scopeSelect.selectedIndex].textContent : currentScope;
    let html = '<div class="page-header ov-header">'
      + '<h1>' + t('navOverview') + '</h1>'
      + '<span class="ov-meta">' + escapeHtml(scopeName) + ' · ' + escapeHtml(providerLabel(currentProvider)) + ' · ' + escapeHtml(periodShortLabel(days)) + '</span>'
      + '</div>';

    // KPI strip
    html += '<div class="ov-kpis">'
      + ovKpi(t('ovKpiCalls', periodShortLabel(days)), fmtCompact(totalCalls), changeCalls, 'up', sparkPoints(dailyCalls.slice(-14)))
      + ovKpi(t('ovKpiTokens7'), fmtCompact(cur7(wk.tokens)), pctChange(cur7(wk.tokens), prev7(wk.tokens)), 'down', sparkPoints(wk.tokens.slice(7)))
      + ovKpi(t('ovKpiSessions7'), fmtNum(sessions7), pctChange(sessions7, sessionsPrev7), 'up', sparkPoints(wk.sessions.slice(7)))
      + ovKpi(t('ovKpiCost7'), fmtCost(cur7(wk.cost)), pctChange(cur7(wk.cost), prev7(wk.cost)), 'down', sparkPoints(wk.cost.slice(7)),
        prev7(wk.cost) ? null : t('ovPrevZero'))
      + ovKpi(t('healthScoreTitle'), fmtNum(healthData.total), null, 'up', sparkPoints(healthTrend),
        t('healthGrade' + healthData.grade))
      + ovKpi(t('visHeatmapTitle'), fmtCompact(ctx.total), null, 'down', '', t('ovHiddenShare', fmtCompact(ctx.hidden)))
      + '</div>';

    // Daily calls + things to check
    const anomalyDays = new Set(anomalies.map((a) => a.date));
    html += '<div class="ov-grid ov-grid-main">'
      + '<section class="card ov-panel">'
      +   '<div class="ov-panel-head"><h2>' + t('ovDailyCalls') + '</h2>'
      +   '<span class="ov-legend">'
      +     '<span><i style="background:var(--color-agents)"></i>' + t('catAgents') + ' <b>' + fmtCompact(sumArr(series.agents)) + '</b></span>'
      +     '<span><i style="background:var(--color-skills)"></i>' + t('catSkills') + ' <b>' + fmtCompact(sumArr(series.skills)) + '</b></span>'
      +     (dayKeys.some((d) => anomalyDays.has(d)) ? '<span><i class="ov-legend-band"></i>' + t('ovSpikeDays') + '</span>' : '')
      +   '</span></div>'
      +   '<div id="daily-calls-chart"></div>'
      + '</section>'
      + '<section class="card ov-panel ov-events">'
      +   '<div class="ov-panel-head"><h2>' + t('ovEventsTitle') + '</h2>'
      +   (insightCount > 0 ? '<a href="#insights">' + t('ovInsightsLink', fmtNum(insightCount)) + '</a>' : '') + '</div>';
    if (events.length === 0) {
      html += '<div class="ov-empty">' + t('ovEventsEmpty') + '</div>';
    } else {
      html += '<ul class="ov-event-list">';
      events.forEach((ev) => {
        const tag = ev.attrs.indexOf('href=') === 0 ? 'a' : 'button';
        html += '<li><' + tag + ' class="ov-event" ' + (tag === 'button' ? 'type="button" ' : '') + ev.attrs + '>'
          + '<span class="ov-event-date">' + escapeHtml(ev.date) + '</span>'
          + '<span class="ov-tag" data-tone="' + ev.tone + '">' + escapeHtml(ev.kind) + '</span>'
          + '<span class="ov-event-text">' + escapeHtml(ev.text) + '</span>'
          + '</' + tag + '></li>';
      });
      html += '</ul>';
    }
    html += '</section></div>';

    // Health / context budget / hourly activity
    html += '<div class="ov-grid ov-grid-3">';
    html += '<section class="card ov-panel">'
      + '<div class="ov-panel-head"><h2>' + t('healthScoreTitle') + '</h2>'
      + '<span class="ov-score"><b>' + fmtNum(healthData.total) + '</b> / 100 ' + t('healthGrade' + healthData.grade) + '</span></div>';
    healthData.factors.forEach((f) => {
      const tip = f.name === 'costTrend' ? ' data-tooltip="' + escapeHtml(t('healthCostTrendHelp')) + '"' : '';
      html += '<div class="ov-factor"' + tip + '>'
        + '<span class="ov-factor-label">' + healthFactorLabel(f.name) + '</span>'
        + '<span class="ov-track">' + (f.na ? '' : '<span data-tone="' + scoreTone(f.score) + '" style="width:' + f.score + '%"></span>') + '</span>'
        + '<span class="ov-factor-score">' + (f.na ? t('healthNa') : fmtNum(f.score)) + '</span>'
        + '<span class="ov-factor-weight">' + fmtPct(f.weight * 100) + '</span>'
        + '</div>';
    });
    html += '</section>';

    html += '<section class="card ov-panel">'
      + '<div class="ov-panel-head"><h2>' + t('visHeatmapTitle') + ' <span class="ov-sub">' + t('ovEstimate') + '</span></h2>'
      + '<span class="ov-sub">' + fmtCompact(ctx.total) + '</span></div>';
    if (ctx.visData.length > 0) {
      html += '<div class="ov-vis-bar"><canvas id="vis-bar"></canvas></div>'
        + '<div class="ov-legend ov-legend-sm">'
        + ctx.segments.filter((s) => s.tokens > 0).map((s) => '<span><i style="background:' + s.color + '"></i>' + escapeHtml(s.label) + '</span>').join('')
        + '</div>';
      ctx.visData.slice(0, 4).forEach((v) => {
        html += '<div class="ov-ctx-row"><i style="background:var(--vis-' + ctx.visOf(v) + ')"></i>'
          + '<span title="' + escapeHtml(v.name) + '">' + escapeHtml(v.name) + '</span>'
          + '<span class="ov-num">' + fmtCompact(v.totalTokens) + '</span></div>';
      });
    } else {
      html += '<div class="ov-empty">' + t('noUsageData') + '</div>';
    }
    html += '</section>';

    const heat = buildHourMatrix(filterByPeriod(usage.tokenEntries || [], 'timestamp', days));
    const dayNames = t('dayNames').split(','); // Sunday first
    html += '<section class="card ov-panel">'
      + '<div class="ov-panel-head"><h2>' + t('ovHourly') + '</h2>'
      + '<a href="#tokens-session">' + t('ovSessions', fmtNum(heat.sessions)) + '</a></div>'
      + '<div class="ov-heat" role="img" aria-label="' + escapeHtml(t('ovHourlyAria')) + '">';
    heat.cells.forEach((row, r) => {
      html += '<span class="ov-heat-day">' + escapeHtml(dayNames[(r + 1) % 7] || '') + '</span>';
      row.forEach((v, h) => {
        const level = v === 0 ? 0 : Math.min(4, Math.ceil(v / (heat.max || 1) * 4));
        const tip = t('ovHeatTipWhen', dayNames[(r + 1) % 7], h, h + 1) + '\n'
          + (v === 0 ? t('ovHeatTipNone')
            : t('ovHeatTipCounts', fmtNum(v), fmtNum(heat.sessionCounts[r][h])) + '\n' + t('ovHeatTipTokens', fmtCompact(heat.tokens[r][h])));
        html += '<span class="ov-heat-cell" data-level="' + level + '" data-tooltip="' + escapeHtml(tip) + '"></span>';
      });
    });
    html += '</div><div class="ov-heat-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>'
      + '<div class="ov-heat-legend"><span>' + t('ovHeatLegend', fmtNum(heat.max)) + '</span>'
      + '<span class="ov-heat-scale">' + t('less')
      + [0, 1, 2, 3, 4].map((l) => '<span class="ov-heat-cell" data-level="' + l + '"></span>').join('')
      + t('more') + '</span></div>'
      + '</section></div>';

    const itemRows = buildOverviewItemRows(usage, sd, days, ctx);
    html += '<section class="card ov-items" id="ov-items" aria-labelledby="ov-items-title">' + renderOverviewItems(itemRows) + '</section>';

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';

    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();
    bindOverviewItems(itemRows);

    drawDailyCallsChart(series, anomalyDays);
    const visSegments = ctx.segments.filter((s) => s.tokens > 0);
    if (visSegments.length > 0) {
      const css = getComputedStyle(document.body);
      drawStackedBar('vis-bar', visSegments.map((s) => ({ value: s.tokens, color: css.getPropertyValue('--vis-' + s.key).trim() })));
    }
  }

  // Stacked daily bars (agents + skills) with spike days marked by x-grid lines.
  function drawDailyCallsChart(series, anomalyDays) {
    const el = document.getElementById('daily-calls-chart');
    if (!el) return;
    if (sumArr(series.skills) + sumArr(series.agents) === 0) {
      el.innerHTML = '<div class="ov-empty">' + t('noUsageData') + '</div>';
      return;
    }
    const css = getComputedStyle(document.body);
    const agentsKey = t('catAgents'), skillsKey = t('catSkills');
    makeChart({
      bindto: '#daily-calls-chart',
      data: {
        x: 'x',
        columns: [['x'].concat(series.days), [agentsKey].concat(series.agents), [skillsKey].concat(series.skills)],
        type: 'bar',
        groups: [[agentsKey, skillsKey]],
        order: null,
        colors: { [agentsKey]: css.getPropertyValue('--color-agents').trim(), [skillsKey]: css.getPropertyValue('--color-skills').trim() },
      },
      bar: { width: { ratio: 0.7 } },
      axis: {
        x: { type: 'timeseries', tick: { format: '%m.%d', count: 6, outer: false } },
        y: { min: 0, padding: { bottom: 0 }, tick: { count: 4, format: (v) => fmtCompact(Math.round(v)) } },
      },
      // Spike days get a background band (half a day either side of the bar).
      // Canvas mode reads the band color from `#daily-calls-chart .bb-region rect`.
      regions: series.days.filter((d) => anomalyDays.has(d)).map((d) => {
        const [y, m, day] = d.split('-').map(Number);
        return { axis: 'x', start: new Date(y, m - 1, day, -12), end: new Date(y, m - 1, day, 12), class: 'ov-spike-region' };
      }),
      legend: { show: false },
      size: { height: 200 },
      tooltip: { format: { title: fmtChartTooltipTitle } },
    });
  }

  // ── Reusable canvas stacked bar ──
  // segments: [{ value: number, color: string }]
  // Draws proportional segments into a <canvas>, respecting devicePixelRatio.
  // Layout math lives in layoutStackedBar() (canvas-bars.mjs) and is unit-tested.
  function drawStackedBar(canvasId, segments) {
    const el = document.getElementById(canvasId);
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const W = el.clientWidth * dpr;
    const H = el.clientHeight * dpr;
    el.width = W;
    el.height = H;
    const ctx = el.getContext('2d');
    const rects = layoutStackedBar(segments, W);
    for (const r of rects) {
      ctx.fillStyle = r.color;
      ctx.fillRect(r.x, 0, r.w, H);
    }
  }

  const countOf = (r) => typeof r.count === 'number' ? r.count : 1;

  function countUsageList(list, days) {
    if (!list) return 0;
    return filterByPeriod(list, 'timestamp', days).reduce((s, r) => s + countOf(r), 0);
  }

  function calcChangeForList(list, days) {
    if ((days === 0 && !customDateRange) || customDateRange) return null;
    const now = new Date();
    const curStart = new Date(now);
    curStart.setDate(curStart.getDate() - days);
    const prevStart = new Date(curStart);
    prevStart.setDate(prevStart.getDate() - days);
    let cur = 0, prev = 0;
    for (const r of list) {
      const d = new Date(r.timestamp);
      const v = countOf(r);
      if (d >= curStart) cur += v;
      else if (d >= prevStart) prev += v;
    }
    if (prev === 0) return cur > 0 ? 100 : 0;
    return Math.round(((cur - prev) / prev) * 100);
  }

  function statCard(label, value, change, opts) {
    let changeHtml = '';
    if (change !== null && change !== undefined) {
      const cls = change > 0 ? 'positive' : change < 0 ? 'negative' : 'neutral';
      const prefix = change > 0 ? '+' : '';
      changeHtml = '<div class="stat-change ' + cls + '">' + prefix + fmtNum(change) + t('vsPrevPeriod') + '</div>';
    }
    // badge: displayed in same style as change but with neutral color (for ratios/percentages)
    let badgeHtml = '';
    if (opts && opts.badge) {
      const badgeCls = 'stat-badge' + (opts.badgeColor ? ' stat-badge--' + opts.badgeColor : '');
      badgeHtml = '<div class="' + badgeCls + '">' + opts.badge + '</div>';
    }
    const useRaw = opts && opts.raw;
    const useSI = opts && opts.si;
    const displayValue = useRaw ? value : (useSI ? fmtCompact(value) : fmtNum(value));
    const rawHtml = !useRaw && useSI && value >= 1e4 ? '<div class="stat-raw">' + fmtNum(value) + '</div>' : '';
    let compareHtml = '';
    if (opts && opts.compare && typeof opts.compare === 'object') {
      compareHtml = '<div class="stat-compare">'
        + '<span class="stat-compare-label">' + opts.compare.label + '</span>'
        + '<span class="stat-compare-value">' + opts.compare.value + '</span>'
        + '</div>';
    }
    const valueStyle = (opts && opts.valueColor) ? ' style="color:' + opts.valueColor + '"' : '';
    const noteHtml = (opts && opts.note) ? '<div class="stat-note">' + opts.note + '</div>' : '';
    return '<div class="stat-card">'
      + '<div class="stat-label">' + label + '</div>'
      + '<div class="stat-value"' + valueStyle + '>' + displayValue + '</div>'
      + rawHtml
      + changeHtml + badgeHtml + compareHtml + noteHtml + '</div>';
  }

  function buildActivityMap(items, valueFn) {
    const map = {};
    items.forEach((item) => {
      let ts = item.timestamp;
      let key = tsDateKey(ts);
      if (key) map[key] = (map[key] || 0) + (valueFn ? valueFn(item) : 1);
    });
    return map;
  }

  function renderHeatmapFromMap(activityMap, days, unitLabel, useSI) {

    let endDate, numDays;
    if (customDateRange) {
      endDate = customDateRange.end;
      numDays = Math.ceil((customDateRange.end - customDateRange.start) / 86400000) + 1;
    } else if (days === 0) {
      const dataRange = getDataDateRange();
      if (dataRange) {
        endDate = dataRange.end;
        numDays = Math.ceil((dataRange.end - dataRange.start) / 86400000) + 1;
      } else {
        endDate = new Date();
        numDays = 90;
      }
    } else {
      endDate = new Date();
      numDays = days;
    }
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - numDays + 1);
    const dayOfWeek = startDate.getDay();
    startDate.setDate(startDate.getDate() - dayOfWeek);

    let maxVal = 0;
    const tempDate = new Date(startDate);
    while (tempDate <= endDate) {
      let key = dateKey(tempDate);
      const val = activityMap[key] || 0;
      if (val > maxVal) maxVal = val;
      tempDate.setDate(tempDate.getDate() + 1);
    }

    let weeksHtml = '';
    const cur = new Date(startDate);
    while (cur <= endDate) {
      let weekHtml = '';
      for (let d = 0; d < 7; d++) {
        if (cur > endDate) {
          weekHtml += '<div class="heatmap-cell" style="visibility:hidden"></div>';
        } else {
          const key2 = dateKey(cur);
          let val2 = activityMap[key2] || 0;
          const level = maxVal === 0 ? 0 : Math.min(4, Math.ceil((val2 / maxVal) * 4));
          const dayNames = t('dayNames').split(',');
          const tooltip = key2 + ' (' + dayNames[cur.getDay()] + '): ' + (useSI ? fmtCompact(val2) : fmtNum(val2)) + ' ' + (unitLabel || t('activities'));
          weekHtml += '<div class="heatmap-cell" data-level="' + (val2 === 0 ? 0 : level) + '" data-tooltip="' + tooltip + '"></div>';
        }
        cur.setDate(cur.getDate() + 1);
      }
      weeksHtml += '<div class="heatmap-week">' + weekHtml + '</div>';
    }

    return '<div class="heatmap-container">'
      + '<div class="heatmap-grid">' + weeksHtml + '</div>'
      + '<div class="heatmap-labels">'
      + '<span>' + t('less') + '</span>'
      + '<div class="heatmap-cell" data-level="0"></div>'
      + '<div class="heatmap-cell" data-level="1"></div>'
      + '<div class="heatmap-cell" data-level="2"></div>'
      + '<div class="heatmap-cell" data-level="3"></div>'
      + '<div class="heatmap-cell" data-level="4"></div>'
      + '<span>' + t('more') + '</span>'
      + '</div></div>';
  }

