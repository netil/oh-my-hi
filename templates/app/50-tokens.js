  // ── Tokens page ──
  function calcTokenChange(entries, days, sumFn) {
    if ((days === 0 && !customDateRange) || customDateRange) return null;
    let now = new Date();
    let curStart = new Date(now); curStart.setDate(curStart.getDate() - (days - 1)); curStart.setHours(0, 0, 0, 0);
    let prevStart = new Date(curStart); prevStart.setDate(prevStart.getDate() - days);
    let cur = 0, prev = 0;
    entries.forEach((e) => {
      let d = new Date(e.timestamp);
      if (d >= curStart) cur += sumFn(e);
      else if (d >= prevStart && d < curStart) prev += sumFn(e);
    });
    if (prev === 0) return cur > 0 ? 100 : 0;
    return Math.round(((cur - prev) / prev) * 100);
  }

  function renderTokensPage() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const allTokenEntries = usage.tokenEntries || [];
    const tokenEntries = filterByPeriod(allTokenEntries, 'timestamp', days);

    // Totals
    let totalInput = 0, totalOutput = 0, totalCache = 0;
    tokenEntries.forEach((e) => {
      totalInput += e.rawInput || 0;
      totalOutput += e.outputTokens || 0;
      totalCache += (e.cacheRead || 0) + (e.cacheCreation || 0);
    });
    const totalAll = totalInput + totalOutput + totalCache;

    const changeAll = calcTokenChange(allTokenEntries, days, (e) => (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0));
    const changeInput = calcTokenChange(allTokenEntries, days, (e) => e.rawInput || 0);
    const changeOutput = calcTokenChange(allTokenEntries, days, (e) => e.outputTokens || 0);
    const changeCache = calcTokenChange(allTokenEntries, days, (e) => (e.cacheRead || 0) + (e.cacheCreation || 0));

    // Compare mode
    const canCompare = compareMode && !customDateRange && days > 0;
    let prevTokenEntries = [];
    let prevInput = 0, prevOutput = 0, prevCache = 0, prevAll = 0;
    if (canCompare) {
      const now = new Date();
      const curStart = new Date(now); curStart.setDate(curStart.getDate() - (days - 1)); curStart.setHours(0, 0, 0, 0);
      const prevStart = new Date(curStart); prevStart.setDate(prevStart.getDate() - days);
      prevTokenEntries = allTokenEntries.filter((e) => { const d = new Date(e.timestamp); return d >= prevStart && d < curStart; });
      prevTokenEntries.forEach((e) => { prevInput += e.rawInput || 0; prevOutput += e.outputTokens || 0; prevCache += (e.cacheRead || 0) + (e.cacheCreation || 0); });
      prevAll = prevInput + prevOutput + prevCache;
    }

    let html = '<div class="page-header">'
      + '<div class="page-header-row"><h1>🪙 ' + t('tokensTitle') + '</h1>' + renderExportButtons() + '</div>'
      + '<div class="page-desc">' + tp('tokensDesc') + '</div>'
      + '</div>'
      + renderPeriodFilter()
      + '<div class="overview-hero solo">'
      + renderBarCard({
          titleKey: 'totalTokens',
          total: totalAll,
          totalChange: changeAll,
          labelWidth: 60,
          rows: [
            { label: t('labelInput'),  value: totalInput,  change: changeInput,  color: '#4263eb' },
            { label: t('labelOutput'), value: totalOutput, change: changeOutput, color: '#0ca678' },
            { label: t('labelCache'),  value: totalCache,  change: changeCache,  color: '#e8590c' },
          ],
        })
      + '</div>';

    // Model map
    const modelMapForInsights = {};
    tokenEntries.forEach((e) => {
      const short = (e.model || 'unknown').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
      if (!modelMapForInsights[short]) modelMapForInsights[short] = { input: 0, output: 0, cache: 0, cacheRead: 0, cacheCreation: 0, cost: 0 };
      modelMapForInsights[short].input += e.rawInput || 0;
      modelMapForInsights[short].output += e.outputTokens || 0;
      modelMapForInsights[short].cache += (e.cacheRead || 0) + (e.cacheCreation || 0);
      modelMapForInsights[short].cost += calcEntryCost(e);
    });

    // Charts: donut + trend
    html += '<div class="chart-row">'
      + '<div class="section chart-section chart-section-small">'
      + '<div class="section-title">' + t('modelDist') + '</div>'
      + '<div class="card chart-card"><div id="token-model-donut"></div></div>'
      + '</div>'
      + '<div class="section chart-section">'
      + '<div class="section-title">' + t('tokenTrend') + '</div>'
      + '<div class="card chart-card"><div id="token-trend-chart" style="padding-top:10px"></div></div>'
      + '</div>'
      + '</div>';

    // Heatmap
    const tokenActivityMap = buildActivityMap(tokenEntries, (e) => (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0));
    html += '<div class="section">'
      + '<div class="section-title">' + t('tokenActivity') + ' <span class="section-title-sub">' + t('tokenActivityDesc') + '</span></div>'
      + renderHeatmapFromMap(tokenActivityMap, days, t('tokenUnit'), true)
      + '</div>';

    // Task categories + Tool context (moved from analysis)
    const taskCatMapping = (DATA.taskCategories && DATA.taskCategories.mapping) || {};
    const taskCatMeta = (DATA.taskCategories && DATA.taskCategories.meta) || {};
    const taskCatMap = {};
    tokenEntries.forEach((e) => {
      const name = e.contextName || 'conversation';
      const catKey = taskCatMapping[name] || 'other';
      if (!taskCatMap[catKey]) taskCatMap[catKey] = { tokens: 0, count: 0 };
      taskCatMap[catKey].tokens += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      taskCatMap[catKey].count += 1;
    });
    const taskCatEntries = Object.entries(taskCatMap).sort((a, b) => b[1].tokens - a[1].tokens);

    const contextMap = {};
    tokenEntries.forEach((e) => {
      const ctx = e.contextName || 'conversation';
      if (!contextMap[ctx]) contextMap[ctx] = { tokens: 0, count: 0 };
      contextMap[ctx].tokens += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      contextMap[ctx].count += 1;
    });
    const contextEntries = Object.entries(contextMap).sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 10);

    html += '<div class="chart-row">'
      + '<div class="section chart-section">'
      + '<div class="section-title">' + t('taskCategory') + '</div>'
      + '<div class="section-subtitle">' + t('taskCategoryDesc') + '</div>'
      + '<div class="card chart-card"><div id="task-cat-bar"></div></div>'
      + '</div>'
      + '<div class="section chart-section">'
      + '<div class="section-title">' + t('tokenByContext') + '</div>'
      + '<div class="section-subtitle">' + t('tokenByContextDesc') + '</div>'
      + '<div class="card chart-card"><div id="tool-ctx-bar"></div></div>'
      + '</div>'
      + '</div>';

    // Model breakdown table
    const modelEntries = Object.entries(modelMapForInsights).sort((a, b) => (b[1].input + b[1].output + b[1].cache) - (a[1].input + a[1].output + a[1].cache));
    if (modelEntries.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('tokenByModel') + '</div>'
        + '<div class="card" style="padding:16px;overflow-x:auto"><table class="config-table" style="width:100%">'
        + '<thead><tr><th>Model</th><th style="text-align:right">Input</th><th style="text-align:right">Output</th><th style="text-align:right">Cache</th><th style="text-align:right">Total</th><th style="text-align:right">' + t('estimatedCost') + '</th></tr></thead><tbody>';
      let tableTotalCost = 0;
      modelEntries.forEach((entry) => {
        const d = entry[1], tot = d.input + d.output + d.cache;
        tableTotalCost += d.cost || 0;
        html += '<tr><td><strong>' + escapeHtml(entry[0]) + '</strong></td>'
          + '<td style="text-align:right">' + fmtCompact(d.input) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(d.output) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(d.cache) + '</td>'
          + '<td style="text-align:right"><strong>' + fmtCompact(tot) + '</strong></td>'
          + '<td style="text-align:right">' + fmtCost(d.cost || 0) + '</td></tr>';
      });
      html += '<tr style="border-top:2px solid var(--border)"><td colspan="5" style="text-align:right"><strong>Total</strong></td>'
        + '<td style="text-align:right"><strong>' + fmtCost(tableTotalCost) + '</strong></td></tr>';
      html += '</tbody></table></div></div>';
    }

    // Per-machine breakdown — only shown when usage from more than one machine
    // is present (after a cross-machine import via `node scripts/db.mjs --import`).
    const machineMap = {};
    tokenEntries.forEach((e) => {
      const m = e.machine || '';
      if (!machineMap[m]) machineMap[m] = { tokens: 0, calls: 0, cost: 0 };
      machineMap[m].tokens += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
      machineMap[m].calls += 1;
      machineMap[m].cost += calcEntryCost(e);
    });
    const machineEntries = Object.entries(machineMap).sort((a, b) => b[1].tokens - a[1].tokens);
    if (machineEntries.length > 1) {
      html += '<div class="section"><div class="section-title">' + t('machinesTitle')
        + ' <span class="section-title-sub">' + t('machinesCount').replace('{n}', String(machineEntries.length)) + '</span></div>'
        + '<div class="section-subtitle">' + t('machinesDesc') + '</div>'
        + '<div class="card" style="padding:16px;overflow-x:auto"><table class="config-table" style="width:100%">'
        + '<thead><tr><th>' + t('machineLabel') + '</th>'
        + '<th style="text-align:right">' + t('machineCalls') + '</th>'
        + '<th style="text-align:right">' + t('totalTokens') + '</th>'
        + '<th style="text-align:right">' + t('estimatedCost') + '</th></tr></thead><tbody>';
      machineEntries.forEach((entry) => {
        const label = entry[0] || t('machineUnknown');
        const d = entry[1];
        html += '<tr><td><strong>' + escapeHtml(label) + '</strong></td>'
          + '<td style="text-align:right">' + fmtCompact(d.calls) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(d.tokens) + '</td>'
          + '<td style="text-align:right">' + fmtCost(d.cost) + '</td></tr>';
      });
      html += '</tbody></table></div></div>';
    }

    // Insights
    html += renderTokenInsights(tokenEntries, modelMapForInsights, days);

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';
    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();
    drawTokenTrendChart(tokenEntries, days, canCompare ? prevTokenEntries : null);
    drawTokenModelDonut(modelMapForInsights);
    drawRotatedBar('#task-cat-bar', taskCatEntries.map((e) => {
      const meta = taskCatMeta[e[0]] || taskCatMeta['other'] || { icon: '📦', label: e[0] };
      return { label: meta.icon + ' ' + (meta.label || e[0]), value: e[1].tokens };
    }));
    drawRotatedBar('#tool-ctx-bar', contextEntries.map((e) => ({ label: e[0], value: e[1].tokens })));
  }

  // ── Tokens Analysis sub-page ──

  // ── Tokens: Cost sub-page ──
  function renderTokensCost() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const allTokenEntries = usage.tokenEntries || [];
    const tokenEntries = filterByPeriod(allTokenEntries, 'timestamp', days);

    const canCompare = compareMode && !customDateRange && days > 0;
    let prevCost = 0;
    if (canCompare) {
      const now = new Date();
      const curStart = new Date(now); curStart.setDate(curStart.getDate() - (days - 1)); curStart.setHours(0, 0, 0, 0);
      const prevStart = new Date(curStart); prevStart.setDate(prevStart.getDate() - days);
      allTokenEntries.forEach((e) => { const d = new Date(e.timestamp); if (d >= prevStart && d < curStart) prevCost += calcEntryCost(e); });
    }

    let totalCost = 0, inputCost = 0, outputCost = 0, cacheCost = 0;
    const costDailyMap = {};
    tokenEntries.forEach((e) => {
      const key = resolvePricingKey(e.model);
      const cost = calcEntryCost(e);
      totalCost += cost;
      if (key) {
        const p = MODEL_PRICING[key];
        inputCost += (e.rawInput || 0) * p.input / 1e6;
        outputCost += (e.outputTokens || 0) * p.output / 1e6;
        cacheCost += ((e.cacheRead || 0) * p.cacheRead + (e.cacheCreation || 0) * p.cacheCreation) / 1e6;
      }
      const dk = tsDateKey(e.timestamp);
      if (dk) costDailyMap[dk] = (costDailyMap[dk] || 0) + cost;
    });
    const changeCost       = calcTokenChange(allTokenEntries, days, (e) => calcEntryCost(e));
    const changeInputCost  = calcTokenChange(allTokenEntries, days, (e) => { const k = resolvePricingKey(e.model); return k ? (e.rawInput || 0) * MODEL_PRICING[k].input / 1e6 : 0; });
    const changeOutputCost = calcTokenChange(allTokenEntries, days, (e) => { const k = resolvePricingKey(e.model); return k ? (e.outputTokens || 0) * MODEL_PRICING[k].output / 1e6 : 0; });
    const changeCacheCost  = calcTokenChange(allTokenEntries, days, (e) => { const k = resolvePricingKey(e.model); return k ? ((e.cacheRead || 0) * MODEL_PRICING[k].cacheRead + (e.cacheCreation || 0) * MODEL_PRICING[k].cacheCreation) / 1e6 : 0; });

    let html = '<div class="page-header"><div class="page-header-row"><h1>💰 ' + t('tokensCost') + '</h1>' + renderExportButtons() + '</div></div>'
      + renderPeriodFilter()
      + '<div class="overview-hero solo">'
      + renderBarCard({
          titleKey: 'totalCost',
          total: totalCost,
          totalChange: changeCost,
          totalFmt: fmtCost,
          valueFmt: fmtCost,
          labelWidth: 60,
          rows: [
            { label: t('labelInput'),  value: inputCost,  change: changeInputCost,  color: '#4263eb' },
            { label: t('labelOutput'), value: outputCost, change: changeOutputCost, color: '#0ca678' },
            { label: t('labelCache'),  value: cacheCost,  change: changeCacheCost,  color: '#e8590c' },
          ],
        })
      + '</div>';

    // Budget
    html += renderBudgetSection(costDailyMap);

    // Cost trend charts
    html += '<div class="section">'
      + '<div class="section-title">' + t('costTrend') + '</div>'
      + '<div class="cost-trend-grid">'
      + '<div class="card chart-card"><div class="cost-trend-label">' + t('budgetDaily') + '</div><div id="cost-trend-daily"></div></div>'
      + '<div class="card chart-card"><div class="cost-trend-label">' + t('budgetWeekly') + '</div><div id="cost-trend-weekly"></div></div>'
      + '<div class="card chart-card"><div class="cost-trend-label">' + t('budgetMonthly') + '</div><div id="cost-trend-monthly"></div></div>'
      + '</div></div>';

    // Cost formula
    html += '<div class="section"><div class="section-title">' + t('costFormula') + '</div>'
      + '<div class="card" style="padding:16px;overflow-x:auto">'
      + '<div style="margin-bottom:12px;color:var(--text-secondary);font-size:13px">' + t(scopeProvider(currentScope) === 'codex' ? 'costFormulaDescCodex' : 'costFormulaDesc') + '</div>'
      + '<div style="margin-bottom:12px;font-size:12px;color:var(--text-secondary);font-family:monospace;line-height:1.8">' + t('costFormulaDetail') + '</div>'
      + '<details><summary style="cursor:pointer;font-size:13px;font-weight:600;margin-bottom:8px">' + t('costPricingTable') + '</summary>'
      + '<table class="config-table" style="width:100%;margin-top:8px">'
      + '<thead><tr><th>Model</th><th style="text-align:right">Input</th><th style="text-align:right">Output</th><th style="text-align:right">Cache Read</th><th style="text-align:right">Cache Write</th></tr></thead><tbody>';
    // Show only the active tool's rate table (Codex → GPT rates, Claude → Claude rates).
    const _costProvider = scopeProvider(currentScope);
    Object.entries(MODEL_PRICING).filter((entry) => pricingKeyProvider(entry[0]) === _costProvider).forEach((entry) => {
      const p = entry[1];
      html += '<tr><td><strong>' + entry[0] + '</strong></td>'
        + '<td style="text-align:right">$' + p.input + '</td><td style="text-align:right">$' + p.output + '</td>'
        + '<td style="text-align:right">$' + p.cacheRead + '</td><td style="text-align:right">$' + p.cacheCreation + '</td></tr>';
    });
    const _priceSrc = _costProvider === 'codex'
      ? { url: 'https://developers.openai.com/api/docs/pricing', label: 'openai.com/pricing' }
      : { url: 'https://www.anthropic.com/pricing', label: 'anthropic.com/pricing' };
    html += '</tbody></table>'
      + '<div style="margin-top:8px;font-size:12px;color:var(--text-secondary)">'
      + t('costPricingUnit') + ' · <a href="' + _priceSrc.url + '" target="_blank" style="color:var(--accent)">' + _priceSrc.label + '</a>'
      + '</div></details>';
    // Codex prices are always omh's built-in table (omh only fetches Claude
    // pricing), so the "fetched at {date}" note never applies to Codex.
    if (_costProvider === 'codex') {
      html += '<div style="margin-top:8px;font-size:11px;color:var(--accent)">'
        + t('costPricingFallbackCodex')
        + '</div>';
    } else if (DATA.pricingFetchedAt) {
      html += '<div style="margin-top:8px;font-size:11px;color:var(--accent)">'
        + t('costPricingFetchedAt').replace('{date}', formatDate(DATA.pricingFetchedAt))
        + '</div>';
    } else {
      html += '<div style="margin-top:8px;font-size:11px;color:var(--accent)">'
        + t('costPricingFallback')
        + '</div>';
    }
    html += '</div></div>';

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';
    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();
    bindBudgetActions();
    drawCostTrendCharts(costDailyMap, days);
  }

  // ── Tokens: Cache sub-page ──
  // Hit ratio formula: cacheRead / (cacheRead + cacheCreation + rawInput).
  // Same denominator as the Prompt page's cache composition — the share of
  // all input-side tokens served from the prompt cache.
  function cacheHitRatioPct(read, write, fresh) {
    const denom = read + write + fresh;
    return denom > 0 ? Math.round((read / denom) * 100) : 0;
  }

  // Estimated cost avoided by the prompt cache vs. sending everything as
  // fresh input: reads are billed at 0.1× the input rate (saves 0.9×),
  // writes at 1.25× (costs an extra 0.25×). Uses per-model pricing.
  function calcEntryCacheSavings(e) {
    const key = resolvePricingKey(e.model);
    if (!key) return 0;
    const p = MODEL_PRICING[key];
    return ((e.cacheRead || 0) * (p.input - p.cacheRead)
      - (e.cacheCreation || 0) * (p.cacheCreation - p.input)) / 1e6;
  }

  function renderTokensCache() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const allTokenEntries = usage.tokenEntries || [];
    const tokenEntries = filterByPeriod(allTokenEntries, 'timestamp', days);

    let totalRead = 0, totalWrite = 0, totalFresh = 0, totalSavings = 0;
    tokenEntries.forEach((e) => {
      totalRead += e.cacheRead || 0;
      totalWrite += e.cacheCreation || 0;
      totalFresh += e.rawInput || 0;
      totalSavings += calcEntryCacheSavings(e);
    });
    const hitPct = cacheHitRatioPct(totalRead, totalWrite, totalFresh);
    const changeRead = calcTokenChange(allTokenEntries, days, (e) => e.cacheRead || 0);
    const changeWrite = calcTokenChange(allTokenEntries, days, (e) => e.cacheCreation || 0);
    const savingsStr = (totalSavings < 0 ? '-' : '') + fmtCost(Math.abs(totalSavings));

    let html = '<div class="page-header"><h1>♻️ ' + t('tokensCache') + '</h1>'
      + '<div class="page-desc">' + t(scopeProvider(currentScope) === 'codex' ? 'cachePageDescCodex' : 'cachePageDesc') + '</div></div>'
      + renderPeriodFilter();

    // Headline metrics
    html += '<div class="section"><div class="section-title">' + t('cacheEfficiency')
      + ' <span class="section-title-sub">' + t('cacheFormulaNote') + '</span></div>'
      + '<div class="card-grid">'
      + statCard(t('cacheHitRate'), hitPct + '%', null, { raw: true, note: t('cacheFormulaNote') })
      + statCard(t('cacheRead'), totalRead, changeRead, { si: true })
      + statCard(t('cacheWrite'), totalWrite, changeWrite, { si: true })
      + statCard(t('cacheEstSavings'), savingsStr, null, { raw: true, valueColor: totalSavings >= 0 ? '#0ca678' : '#ef4444', note: t('cacheEstSavingsNote') })
      + '</div></div>';

    // Daily trend: read/write areas + hit-ratio overlay
    html += '<div class="section"><div class="section-title">' + t('cacheTrendTitle')
      + ' <span class="section-title-sub">' + t('cacheTrendDesc') + '</span></div>'
      + '<div class="card chart-card"><div id="cache-trend-chart" style="padding-top:10px"></div></div>'
      + '</div>';

    // Hour-of-day efficiency
    html += '<div class="section"><div class="section-title">' + t('cacheHourlyTitle')
      + ' <span class="section-title-sub">' + t('cacheHourlyDesc') + '</span></div>'
      + '<div class="card chart-card"><div id="cache-hourly-chart"></div></div>'
      + '</div>';

    // Per-workspace breakdown, sorted by cache volume
    const scopeRows = [];
    (DATA.scopes || []).forEach((s) => {
      const su = (DATA.scopeData[s.id] && DATA.scopeData[s.id].usage) || {};
      const entries = filterByPeriod(su.tokenEntries || [], 'timestamp', days);
      let read = 0, write = 0, fresh = 0, savings = 0;
      entries.forEach((e) => {
        read += e.cacheRead || 0;
        write += e.cacheCreation || 0;
        fresh += e.rawInput || 0;
        savings += calcEntryCacheSavings(e);
      });
      if (read + write + fresh === 0) return;
      scopeRows.push({ id: s.id, label: s.label, read, write, fresh, savings, hit: cacheHitRatioPct(read, write, fresh) });
    });
    scopeRows.sort((a, b) => (b.read + b.write) - (a.read + a.write));

    if (scopeRows.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('cacheByProjectTitle')
        + ' <span class="section-title-sub">' + t('cacheByProjectDesc') + '</span></div>'
        + '<div class="card" style="padding:16px;overflow-x:auto"><table class="config-table" style="width:100%">'
        + '<thead><tr><th>' + t('cacheColWorkspace') + '</th>'
        + '<th style="text-align:right">' + t('cacheRead') + '</th>'
        + '<th style="text-align:right">' + t('cacheWrite') + '</th>'
        + '<th style="text-align:right">' + t('freshInput') + '</th>'
        + '<th style="text-align:right">' + t('cacheHitRate') + '</th>'
        + '<th style="text-align:right">' + t('cacheEstSavings') + '</th></tr></thead><tbody>';
      scopeRows.forEach((r) => {
        const rowSavings = (r.savings < 0 ? '-' : '') + fmtCost(Math.abs(r.savings));
        html += '<tr>'
          + '<td><strong>' + escapeHtml(r.label) + '</strong>' + (r.id === currentScope ? ' <span class="badge">' + t('cacheCurrentScope') + '</span>' : '') + '</td>'
          + '<td style="text-align:right">' + fmtCompact(r.read) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(r.write) + '</td>'
          + '<td style="text-align:right">' + fmtCompact(r.fresh) + '</td>'
          + '<td style="text-align:right"><strong>' + r.hit + '%</strong></td>'
          + '<td style="text-align:right">' + rowSavings + '</td></tr>';
      });
      html += '</tbody></table></div></div>';
    }

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';
    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();
    drawCacheTrendChart(tokenEntries, days);
    drawCacheHourlyChart(tokenEntries);
  }

  // Daily cache read/write tokens (area) with hit-ratio % overlay (line, y2)
  function drawCacheTrendChart(tokenEntries, days) {
    const el = document.getElementById('cache-trend-chart');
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
      const dataRange = getDataDateRange();
      if (dataRange) {
        const startDay = new Date(dataRange.start.getFullYear(), dataRange.start.getMonth(), dataRange.start.getDate());
        const endDay = new Date(dataRange.end.getFullYear(), dataRange.end.getMonth(), dataRange.end.getDate());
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

    const daily = {};
    const dateLabels = ['x'];
    for (let i = 0; i < numDays; i++) {
      const d = new Date(endDate);
      d.setDate(d.getDate() - (numDays - 1 - i));
      const key = dateKey(d);
      daily[key] = { read: 0, write: 0, fresh: 0 };
      dateLabels.push(key);
    }
    tokenEntries.forEach((e) => {
      const ts = e.timestamp;
      const key = tsDateKey(ts);
      if (daily.hasOwnProperty(key)) {
        daily[key].read += e.cacheRead || 0;
        daily[key].write += e.cacheCreation || 0;
        daily[key].fresh += e.rawInput || 0;
      }
    });

    const readKey = t('cacheRead'), writeKey = t('cacheWrite'), ratioKey = t('cacheEfficiencyUnit');
    const readData = [readKey], writeData = [writeKey], ratioData = [ratioKey];
    for (let j = 1; j < dateLabels.length; j++) {
      const d = daily[dateLabels[j]];
      readData.push(d.read);
      writeData.push(d.write);
      ratioData.push(cacheHitRatioPct(d.read, d.write, d.fresh));
    }

    makeChart({
      bindto: '#cache-trend-chart',
      data: {
        x: 'x',
        columns: [dateLabels, readData, writeData, ratioData],
        types: { [readKey]: 'area', [writeKey]: 'area', [ratioKey]: 'line' },
        axes: { [ratioKey]: 'y2' },
        colors: { [readKey]: '#4263eb', [writeKey]: '#e8590c', [ratioKey]: '#0ca678' },
      },
      axis: {
        x: { type: 'timeseries', tick: { format: '%m-%d', count: 6, outer: false, text: { inner: true } } },
        y: { min: 0, padding: { bottom: 0 }, tick: { count: 5, format: (v) => fmtCompact(v) } },
        y2: {
          show: true,
          min: 0, max: 100,
          padding: { bottom: 0, top: 0 },
          label: { text: t('cacheEfficiencyUnit'), position: 'outer-middle' },
          tick: { count: 5, format: (v) => +v.toFixed(0) + '%' },
        },
      },
      point: { r: 3, focus: { only: true } },
      legend: { show: true },
      area: { linearGradient: true },
      size: { height: 260 },
      tooltip: { format: { title: fmtChartTooltipTitle, value: (v, ratio, id) => id === ratioKey ? v + '%' : fmtCompact(v) } },
    });
  }

  // Hit ratio % per hour of day — reveals whether work bursts stay within
  // the 5-minute cache TTL (warm cache) or scatter across the day (cold).
  function drawCacheHourlyChart(tokenEntries) {
    const el = document.getElementById('cache-hourly-chart');
    if (!el) return;
    if (tokenEntries.length === 0) {
      el.innerHTML = '<div style="text-align:center;color:#6c757d;padding:40px 0;font-size:13px">' + t('noUsageData') + '</div>';
      return;
    }

    const hours = Array.from({ length: 24 }, () => ({ read: 0, write: 0, fresh: 0 }));
    tokenEntries.forEach((e) => {
      const d = typeof e.timestamp === 'number' ? new Date(e.timestamp) : new Date(e.timestamp);
      if (!isNaN(d.getTime())) {
        const h = hours[d.getHours()];
        h.read += e.cacheRead || 0;
        h.write += e.cacheCreation || 0;
        h.fresh += e.rawInput || 0;
      }
    });
    const hourRatio = hours.map((h) => cacheHitRatioPct(h.read, h.write, h.fresh));

    const categories = Array.from({ length: 24 }, (_, i) => i + t('unitHourSuffix'));
    makeChart({
      bindto: '#cache-hourly-chart',
      data: {
        columns: [[t('cacheHitRate')].concat(hourRatio)],
        type: 'bar',
        color: (color, d) => {
          const v = hourRatio[d.index] || 0;
          return v > 70 ? '#087f5b' : v > 40 ? '#0ca678' : '#40a583';
        },
      },
      axis: {
        x: { type: 'category', categories: categories, tick: { outer: false } },
        y: { min: 0, max: 100, padding: { bottom: 0, top: 0 }, tick: { count: 5, format: (v) => +v.toFixed(0) + '%' } },
      },
      bar: { width: { ratio: 0.7 } },
      legend: { show: false },
      tooltip: {
        format: {
          value: (v, ratio, id, index) => {
            const h = hours[index];
            return v + '% (' + fmtCompact(h.read) + ' / ' + fmtCompact(h.read + h.write + h.fresh) + ')';
          },
        },
      },
      size: { height: 200 },
    });
  }

  // ── Tokens: Prompt sub-page ──
  function renderTokensPrompt() {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const allPromptEntries = usage.promptStats || [];
    const tokenEntries = filterByPeriod(usage.tokenEntries || [], 'timestamp', days);
    const promptEntries = filterByPeriod(allPromptEntries, 'timestamp', days);

    let html = '<div class="page-header"><h1>💬 ' + t('tokensPrompt') + '</h1></div>'
      + renderPeriodFilter();

    // Prompt statistics
    if (promptEntries.length > 0) {
      const totalPrompts = promptEntries.length;
      const shortCount = promptEntries.filter((p) => p.charLen <= 100).length;
      const longCount = promptEntries.filter((p) => p.charLen >= 500).length;
      const mediumCount = totalPrompts - shortCount - longCount;
      const changeShort  = calcTokenChange(allPromptEntries, days, (p) => p.charLen <= 100 ? 1 : 0);
      const changeMedium = calcTokenChange(allPromptEntries, days, (p) => p.charLen > 100 && p.charLen < 500 ? 1 : 0);
      const changeLong   = calcTokenChange(allPromptEntries, days, (p) => p.charLen >= 500 ? 1 : 0);

      html += '<div class="overview-hero solo">'
        + renderBarCard({
            titleKey: 'totalPrompts',
            total: totalPrompts,
            labelWidth: 56,
            summaryHtml: '<span><span class="usage-bar-summary-dot" style="background:#4263eb"></span>' + t('shortPrompts') + '</span>'
              + '<span><span class="usage-bar-summary-dot" style="background:#0ca678"></span>' + t('mediumPrompts') + '</span>'
              + '<span><span class="usage-bar-summary-dot" style="background:#e8590c"></span>' + t('longPrompts') + '</span>',
            rows: [
              { label: t('labelShort'),  value: shortCount,  change: changeShort,  color: '#4263eb' },
              { label: t('labelMedium'), value: mediumCount, change: changeMedium, color: '#0ca678' },
              { label: t('labelLong'),   value: longCount,   change: changeLong,   color: '#e8590c' },
            ],
          })
        + '</div>';
    }

    // Response latency
    const latencyEntries = filterByPeriod(usage.latencyEntries || [], 'timestamp', days);
    if (latencyEntries.length > 0) {
      const latencies = latencyEntries.map((e) => e.latencyMs).sort((a, b) => a - b);
      const avg = Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length);
      const median = latencies[Math.floor(latencies.length / 2)];
      const p95 = latencies[Math.floor(latencies.length * 0.95)];
      const max = latencies[latencies.length - 1];
        html += '<div class="section"><div class="section-title">' + t('responseLatency') + ' <span class="section-title-sub">' + t('responseLatencyDesc') + '</span></div>'
        + '<div class="card-grid">'
        + statCard(t('avgLatency'), fmtMs(avg), null)
        + statCard(t('medianLatency'), fmtMs(median), null)
        + statCard(t('p95Latency'), fmtMs(p95), null)
        + statCard(t('maxLatency'), fmtMs(max), null)
        + '</div></div>';
    }

    // Hourly distribution
    html += '<div class="section">'
      + '<div class="section-title">' + t('hourlyDist') + ' <span class="section-title-sub">' + t('hourlyDistDesc') + '</span></div>'
      + '<div class="card chart-card"><div id="hourly-dist-chart"></div></div>'
      + '</div>';

    // Cache efficiency
    const sessionMap = {};
    tokenEntries.forEach((e) => {
      const sid = e.sessionId || '_unknown';
      if (!sessionMap[sid]) sessionMap[sid] = { count: 0 };
      sessionMap[sid].count += 1;
    });
    let totalRawInput = 0, totalCacheRead = 0, totalCacheCreation = 0;
    tokenEntries.forEach((e) => {
      totalRawInput += e.rawInput || 0;
      totalCacheRead += e.cacheRead || 0;
      totalCacheCreation += e.cacheCreation || 0;
    });
    const totalInputAll = totalRawInput + totalCacheRead + totalCacheCreation;
    if (totalInputAll > 0) {
      const hitRate = Math.round((totalCacheRead / totalInputAll) * 100);
      html += '<div class="section"><div class="section-title">' + t('cacheEfficiency') + ' <span class="section-title-sub">' + t('cacheEfficiencyDesc') + '</span></div>'
        + '<div class="card-grid">'
        + statCard(t('freshInput'), totalRawInput, null, { si: true, badge: Math.round((totalRawInput / totalInputAll) * 100) + '%' })
        + statCard(t('cacheRead'), totalCacheRead, null, { si: true, badge: Math.round((totalCacheRead / totalInputAll) * 100) + '%' })
        + statCard(t('cacheCreation'), totalCacheCreation, null, { si: true, badge: Math.round((totalCacheCreation / totalInputAll) * 100) + '%' })
        + statCard(t('cacheHitRate'), hitRate + '%', null)
        + '</div>';
      const cacheTips = buildCacheTips(tokenEntries, sessionMap, hitRate, totalRawInput, totalCacheRead, totalCacheCreation, totalInputAll);
      if (cacheTips.length > 0) {
        html += '<div class="insights-grid" style="margin-top:16px">';
        cacheTips.forEach((tip) => {
          html += '<div class="insight-card"><span class="insight-card-icon">' + tip.icon + '</span>'
            + '<div class="insight-card-body"><div class="insight-card-title">' + escapeHtml(tip.title) + '</div>'
            + '<div class="insight-card-detail">' + escapeHtml(tip.detail) + '</div></div></div>';
        });
        html += '</div>';
      }
      html += '</div>';
    }

    // Cache TTL Impact
    const { dailyCacheMap, sortedDates } = buildDailyCacheMap(tokenEntries);
    if (sortedDates.length >= 3) {
      const { bestEff, worstEff, bestEffPct, worstEffPct } = computeRollingEfficiency(dailyCacheMap, sortedDates);
      const { wasteCost } = computeWasteCost(
        { totalCacheRead, totalCacheCreation, bestEff },
        tokenEntries, MODEL_PRICING, resolvePricingKey
      );

      if (wasteCost > 0.001 || bestEff > 0) {
        html += '<div class="section"><div class="section-title">' + t('cacheTtlImpact')
          + ' <span class="section-title-sub">' + t('cacheTtlImpactDesc') + '</span></div>'
          + '<div class="card-grid">'
          + statCard(t('cacheBestEfficiency'), bestEffPct + '%', null, { raw: true, badge: t('cacheHitRate'), note: t('cacheBestEfficiencyNote') })
          + statCard(t('cacheWorstEfficiency'), worstEffPct + '%', null, { raw: true, valueColor: '#ef4444', badge: t('cacheHitRate'), note: t('cacheWorstEfficiencyNote') })
          + statCard(t('cacheWasteCost'), fmtCost(wasteCost), null, { raw: true, valueColor: '#ef4444', note: t('cacheWasteCostNote') })
          + '</div>'
          + '<div class="section-title" style="margin-top:16px">' + t('cacheEfficiencyTrend')
          + ' <span class="section-title-sub">' + t('cacheEfficiencyTrendDesc') + '</span></div>'
          + '<div class="card chart-card"><div id="cache-efficiency-chart"></div></div>'
          + '</div>';
      }
    }

    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';
    content.innerHTML = html;
    bindContentActions();
    drawHourlyDistChart(tokenEntries);
    drawCacheEfficiencyChart(dailyCacheMap, sortedDates);
  }

  // ── Tokens: Session sub-page ──
  // Bookmark state — shared across session pages
  var _bmFilter = 'all'; // 'all' | 'starred' | tag name
  function _loadBm() { return loadBookmarks(localStorage.getItem('harness-bookmarks')); }
  function _saveBm(map) { localStorage.setItem('harness-bookmarks', saveBookmarks(map)); }

