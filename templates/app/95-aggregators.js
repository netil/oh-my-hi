  // ── Insights aggregator ──
  // computeAllInsights(usage, days, sd) collects findings from 4 sources:
  //   1. optimizer suggestions (computeSuggestions)
  //   2. daily anomalies (buildDailyUsageSeries + detectDailyAnomalies)
  //   3. lint warnings (getLintWarnings)
  //   4. cache inefficiencies (tokenEntries cache fields)
  // Returns a unified sorted array. Each item has the schema:
  //   { id, source, severity, title, detail, impact: {tokens, cost}, meta }
  // Sorted descending by: severity weight * 1000 + impact.cost * 100 + impact.tokens / 1e6
  function computeAllInsights(usage, days, sd) {
    var items = [];
    var sevWeight = { high: 3, medium: 2, low: 1, info: 0 };

    // ── 1. Optimizer suggestions ──
    try {
      var suggestions = computeSuggestions({
        tokenEntries: filterByPeriod(usage.tokenEntries || [], 'timestamp', days),
        contextStats: sd.contextStats,
        skills: sd.skills || [], agents: sd.agents || [],
        mcpServers: sd.mcpServers || [],
        memory: sd.memory || [],
        usage: { skills: usage.skills || [], agents: usage.agents || [], mcpCalls: usage.mcpCalls || [] },
        dismissed: [],
        calcEntryCostFn: calcEntryCost,
      });
      for (var si = 0; si < suggestions.length; si++) {
        var s = suggestions[si];
        var desc = t(s.descKey);
        for (var di = 0; di < s.descArgs.length; di++) {
          desc = desc.replace('{' + di + '}', s.descArgs[di]);
        }
        items.push({
          id: 'opt-' + s.titleKey,
          source: 'optimizer',
          severity: s.severity || 'medium',
          title: t(s.titleKey),
          detail: desc,
          impact: { tokens: s.savingsTokens || 0, cost: s.savingsCost || 0 },
          meta: { titleKey: s.titleKey, descKey: s.descKey },
        });
      }
    } catch (e) { /* computeSuggestions not available or failed */ }

    // ── 2. Daily anomalies ──
    try {
      var anomalySeries = buildDailyUsageSeries(usage.tokenEntries || [], calcEntryCost);
      var allAnomalies = detectDailyAnomalies(anomalySeries.dailyMap, anomalySeries.sortedDates);
      var anomalyList = filterByPeriod(
        allAnomalies.map(function(a) { return Object.assign({ timestamp: a.date + 'T12:00:00' }, a); }),
        'timestamp', days
      );
      for (var ai = 0; ai < anomalyList.length; ai++) {
        var a = anomalyList[ai];
        var isTok = a.kind !== 'cost';
        var ratio = isTok ? a.tokenRatio : a.costRatio;
        var roundedRatio = Math.round(ratio * 10) / 10;
        var kindLabel = a.kind === 'cost' ? t('anomalyKindCost') : a.kind === 'both' ? t('anomalyKindBoth') : t('anomalyKindTokens');
        var aSev = ratio >= 5 ? 'high' : ratio >= 3 ? 'medium' : 'low';
        var aDetail = t('anomalyVsAvg', fmtCompact(roundedRatio));
        if (a.kind === 'both') {
          aDetail += ' · ' + fmtCompact(a.tokens) + ' / ' + fmtCost(a.cost);
        } else if (a.kind === 'cost') {
          aDetail += ' · ' + fmtCost(a.cost);
        } else {
          aDetail += ' · ' + fmtCompact(a.tokens);
        }
        items.push({
          id: 'anomaly-' + a.date,
          source: 'anomaly',
          severity: aSev,
          title: a.date + ' · ' + kindLabel,
          detail: aDetail,
          impact: { tokens: a.tokens || 0, cost: a.cost || 0 },
          meta: { date: a.date, kind: a.kind, tokenRatio: a.tokenRatio, costRatio: a.costRatio },
        });
      }
    } catch (e) { /* anomaly detection not available or failed */ }

    // ── 3. Lint warnings ──
    try {
      var lintWarnings = getLintWarnings();
      for (var li = 0; li < lintWarnings.length; li++) {
        var w = lintWarnings[li];
        items.push({
          id: 'lint-' + (w.code || 'unknown') + '-' + li,
          source: 'lint',
          severity: w.severity || 'medium',
          title: lintMessage(w),
          detail: w.path || w.file || '',
          impact: { tokens: 0, cost: 0 },
          meta: { code: w.code, category: w.category, file: w.file, path: w.path },
        });
      }
    } catch (e) { /* getLintWarnings not available or failed */ }

    // ── 4. Cache inefficiencies ──
    // TODO: Per-day cache efficiency breakdown would require building a
    // dailyCacheMap (by iterating tokenEntries day-by-day). That logic is
    // non-trivial to extract cleanly without duplicating drawCacheEfficiencyChart.
    // For now, flag a single overall insight when the aggregate hit rate is below 30%.
    try {
      var cacheEntries = filterByPeriod(usage.tokenEntries || [], 'timestamp', days);
      var cTotalRead = 0, cTotalWrite = 0, cTotalFresh = 0;
      for (var ci = 0; ci < cacheEntries.length; ci++) {
        var ce = cacheEntries[ci];
        cTotalRead += ce.cacheRead || 0;
        cTotalWrite += ce.cacheCreation || 0;
        cTotalFresh += ce.rawInput || 0;
      }
      var cTotal = cTotalRead + cTotalWrite + cTotalFresh;
      if (cTotal > 0) {
        var hitPct = Math.round((cTotalRead / cTotal) * 100);
        if (hitPct < 30) {
          var cacheSev = hitPct < 10 ? 'high' : 'medium';
          items.push({
            id: 'cache-low-hit-rate',
            source: 'cache',
            severity: cacheSev,
            title: t('cacheTipLowHitTitle'),
            detail: t('cacheTipLowHitDetail', hitPct),
            impact: { tokens: 0, cost: 0 },
            meta: { hitPct: hitPct, totalRead: cTotalRead, totalWrite: cTotalWrite, totalFresh: cTotalFresh },
          });
        }
      }
    } catch (e) { /* cache data not available or failed */ }

    // ── Sort: severity weight * 1000 + impact.cost * 100 + impact.tokens / 1e6 ──
    items.sort(function(a, b) {
      var scoreA = (sevWeight[a.severity] || 0) * 1000 + a.impact.cost * 100 + a.impact.tokens / 1e6;
      var scoreB = (sevWeight[b.severity] || 0) * 1000 + b.impact.cost * 100 + b.impact.tokens / 1e6;
      return scoreB - scoreA;
    });

    return items;
  }

  // ── Detail-page helpers ──
  // These extract the repeated blocks used by renderSkillDetail,
  // renderAgentDetail, renderMemoryDetail, etc. Each helper renders nothing
  // (empty string) when the field is missing, so callers can chain them
  // unconditionally and keep each detail renderer focused on its unique bits.

  function filePathBlock(filePath) {
    if (!filePath) return '';
    return '<div class="file-path"><span class="file-path-label">' + t('configPathLabel') + '</span> ' + escapeHtml(filePath) + '</div>';
  }

  function descriptionBlock(text) {
    if (!text) return '';
    return '<div class="section"><div class="section-title">' + t('description') + '</div>'
      + '<div class="card" style="padding:16px;font-size:13px;color:var(--text-secondary)">' + escapeHtml(text) + '</div></div>';
  }

  function markdownBodyBlock(body, titleKey) {
    if (!body) return '';
    const title = titleKey ? ('<div class="section-title">' + t(titleKey) + '</div>') : '';
    const wrapOpen = titleKey ? '<div class="section">' + title : '';
    const wrapClose = titleKey ? '</div>' : '';
    return wrapOpen + '<div class="content-preview">' + renderMarkdown(body) + '</div>' + wrapClose;
  }

  function usageMetaCards(category, name) {
    const usageCount = countUsage(category, name, 0);
    const lastUsed = getLastUsed(category, name);
    return metaCard('USAGE', fmtNum(usageCount) + ' ' + t('calls'))
      + metaCard('LAST USED', lastUsed ? relativeTime(lastUsed) : t('never'));
  }

  // F6: Generic bar breakdown card — one card showing a total with its
  // sub-metrics rendered as proportional bars (relative to the total).
  // Used on #overview (harness usage) and #tokens (token breakdown).
  //
  // opts = {
  //   titleKey: string,             // i18n key for the card title
  //   total:    number,             // total value, used as 100% baseline
  //   totalChange: number|null,     // percentage change vs previous period
  //   rows: [{ label, value, change, color }]
  //   barScale: 'linear' | 'log' | 'auto' (default: 'auto')
  // }
  //
  // barScale auto-switches to log when max(row.value)/min(row.value) > 100,
  // so wide-range data (e.g. tokens where cache dwarfs input/output) still
  // shows visible sub-metrics. The %/value columns always display the real
  // linear share — only the bar fill width changes.
  function renderBarCard(opts) {
    const total = opts.total || 0;
    const rows = opts.rows || [];
    const valueFmt = opts.valueFmt || fmtCompact;
    const totalFmt = opts.totalFmt || fmtCompact;
    const labelStyle = opts.labelWidth ? ' style="flex:0 0 ' + opts.labelWidth + 'px;width:' + opts.labelWidth + 'px;min-width:0"' : '';
    const changeBadge = (change) => {
      if (change === null || change === undefined) return '';
      const cls = change > 0 ? 'positive' : change < 0 ? 'negative' : 'neutral';
      const prefix = change > 0 ? '+' : '';
      return '<span class="usage-bar-change ' + cls + '" title="' + escapeHtml(t('vsPrevPeriodTooltip')) + '">'
        + prefix + fmtCompact(change) + '%</span>';
    };

    // Decide scale. Layout math (log-threshold + width computation) lives
    // in canvas-bars.mjs and is unit-tested.
    const rowValues = rows.map((r) => r.value);
    const autoScale = computeBarScale(rowValues);
    /** @type {{ useLog: boolean, logMinExp: number, logMaxExp: number }} */
    let scale = autoScale;
    if (opts.barScale === 'linear') {
      scale = { useLog: false, logMinExp: 0, logMaxExp: 0 };
    } else if (opts.barScale === 'log') {
      scale = { useLog: true, logMinExp: autoScale.logMinExp, logMaxExp: autoScale.logMaxExp };
    }
    const useLog = scale.useLog;

    const headLeftHtml = opts.titleHtml || (opts.titleKey ? t(opts.titleKey) : '');
    const headSubtitle = opts.subtitleHtml ? '<div class="usage-bar-head-subtitle">' + opts.subtitleHtml + '</div>' : '';
    const valueLabel = !!opts.valueLabelHtml;
    const fillClass = opts.fillHeight ? ' usage-bar-card--fill' : '';

    let html = '<div class="usage-bar-card' + fillClass + '">'
      + '<div class="usage-bar-head">'
      +   '<div><div class="usage-bar-head-label">' + headLeftHtml + '</div>' + headSubtitle + '</div>'
      +   '<div class="usage-bar-head-right">'
      +     (valueLabel ? '<div class="usage-bar-value-label">' + (opts.valueLabelHtml || '') + '</div>' : '')
      +     '<div class="usage-bar-head-value">'
      +       changeBadge(opts.totalChange)
      +       '<span class="usage-bar-total">' + totalFmt(total) + '</span>'
      +     '</div>'
      +     '<div class="usage-bar-head-sub">' + t('vsPrevPeriodCaption') + '</div>'
      +   '</div>'
      + '</div>';
    if (useLog) {
      html += '<div class="usage-bar-scale-notice">'
        +   '<span class="usage-bar-scale-badge">' + t('barScaleLog') + '</span>'
        +   '<span class="usage-bar-scale-desc">' + t('barScaleLogDesc') + '</span>'
        + '</div>';
    }
    if (opts.summaryHtml) {
      html += '<div class="usage-bar-summary">' + opts.summaryHtml + '</div>';
    }
    const rowsStyle = opts.fillHeight ? ' style="flex:1"' : '';

    html += '<div class="usage-bar-rows"' + rowsStyle + '>';
    for (const r of rows) {
      const linearPct = total > 0 ? (r.value / total) * 100 : 0;
      const barWidth = computeBarWidth(r.value, total, scale);
      html += '<div class="usage-bar-row">'
        + '<div class="usage-bar-row-label"' + labelStyle + '>' + (r.labelHtml || escapeHtml(String(r.label))) + '</div>'
        + '<div class="usage-bar-row-track">'
        +   '<div class="usage-bar-row-fill" style="width:' + barWidth.toFixed(1) + '%;background:' + r.color + '"></div>'
        + '</div>'
        + '<div class="usage-bar-row-value">' + valueFmt(r.value) + '</div>'
        + '<div class="usage-bar-row-pct">' + (linearPct < 1 && linearPct > 0 ? '<1' : Math.round(linearPct)) + '%</div>'
        + '<div class="usage-bar-row-change">' + changeBadge(r.change) + '</div>'
        + '</div>';
    }
    html += '</div>';
    if (opts.footerHtml) {
      html += '<div class="usage-bar-footer">' + opts.footerHtml + '</div>';
    }
    html += '</div>';
    return html;
  }

  // F2: Efficiency section for a skill or agent detail page
  function renderEfficiencyBlock(contextType, name) {
    const { map, totalCost } = computeEfficiencyMap(contextType);
    const row = map[name];
    if (!row || row.callCount === 0) return '';
    const avgTokens = (row.totalInput + row.totalOutput + row.totalCache) / row.callCount;
    const avgOutput = row.totalOutput / row.callCount;
    const sharePct = totalCost > 0 ? Math.round((row.totalCost / totalCost) * 100) : 0;
    return '<div class="section">'
      + '<div class="section-title">⚡ ' + t('efficiencyTitle')
      + ' <span class="section-title-sub">' + t('efficiencyDesc') + '</span></div>'
      + '<div class="card-grid">'
      + statCard(t('effCalls'), fmtCompact(row.callCount), null)
      + statCard(t('effAvgTokens'), fmtCompact(Math.round(avgTokens)), null, { badge: fmtCompact(Math.round(avgOutput)) + ' out' })
      + statCard(t('effTotalCost'), fmtCost(row.totalCost), null, { raw: true, badge: sharePct + '% ' + t('effShare') })
      + statCard(t('effAvgCost'), fmtCost(row.totalCost / row.callCount), null, { raw: true })
      + '</div></div>';
  }

