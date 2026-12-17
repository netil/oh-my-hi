  // ── Session Compare View ──
  // Side-by-side session comparison page (#compare/{id1}/{id2}).
  function renderCompareView() {
    const usage = getUsage();
    const entries = usage.tokenEntries || [];

    function sessionStats(sid) {
      const se = entries.filter(function(e) { return e.sessionId === sid; });
      if (se.length === 0) return null;
      var totalTokens = 0, totalCost = 0, minTs = Infinity, maxTs = 0, peakInput = 0;
      var models = {};
      var totalInput = 0, totalOutput = 0, totalCacheRead = 0, totalCacheCreation = 0;
      for (var i = 0; i < se.length; i++) {
        var e = se[i];
        totalTokens += (e.rawInput || 0) + (e.outputTokens || 0) + (e.cacheRead || 0) + (e.cacheCreation || 0);
        totalCost += calcEntryCost(e);
        var ts = typeof e.timestamp === 'number' ? e.timestamp : new Date(e.timestamp).getTime();
        if (ts < minTs) minTs = ts;
        if (ts > maxTs) maxTs = ts;
        if ((e.inputTokens || 0) > peakInput) peakInput = e.inputTokens || 0;
        var m = (e.model || 'unknown').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
        models[m] = (models[m] || 0) + 1;
        totalInput += (e.rawInput || 0);
        totalOutput += (e.outputTokens || 0);
        totalCacheRead += (e.cacheRead || 0);
        totalCacheCreation += (e.cacheCreation || 0);
      }
      return {
        sid: sid, turnCount: se.length, totalTokens: totalTokens, totalCost: totalCost,
        minTs: minTs, maxTs: maxTs, duration: maxTs - minTs,
        peakInput: peakInput, models: models,
        totalInput: totalInput, totalOutput: totalOutput,
        totalCacheRead: totalCacheRead, totalCacheCreation: totalCacheCreation,
      };
    }

    var sA = sessionStats(_compareSessionA);
    var sB = sessionStats(_compareSessionB);

    var html = '<div class="page-header">'
      + '<h1>⚖️ ' + t('cmpTitle') + '</h1>'
      + '<button class="session-back-btn" id="compare-back">← ' + t('cmpBack') + '</button>'
      + '</div>';

    if (!sA || !sB) {
      html += '<div class="card" style="padding:24px;text-align:center;color:var(--text-secondary)">Session data not found.</div>';
      content.innerHTML = html;
      bindContentActions();
      document.getElementById('compare-back').addEventListener('click', function() {
        currentView = 'context'; pushState(true); render();
      });
      return;
    }

    // Diff cards
    function diffArrow(valA, valB) {
      if (valA === valB) return '';
      return '<span class="compare-diff-arrow ' + (valA > valB ? 'up' : 'down') + '">' + (valA > valB ? '▲' : '▼') + '</span>';
    }
    function diffCard(label, valA, valB, formatter) {
      var diff = Math.abs(valA - valB);
      return '<div class="card compare-diff-card">'
        + '<div class="compare-diff-label">' + label + '</div>'
        + '<div class="compare-diff-value">' + formatter(diff) + diffArrow(valA, valB) + '</div>'
        + '</div>';
    }

    html += '<div class="compare-summary">'
      + diffCard(t('cmpTokenDiff'), sA.totalTokens, sB.totalTokens, fmtCompact)
      + diffCard(t('cmpTurnDiff'), sA.turnCount, sB.turnCount, fmtCompact)
      + diffCard(t('cmpPeakDiff'), sA.peakInput, sB.peakInput, fmtCompact)
      + diffCard(t('cmpCostDiff'), sA.totalCost, sB.totalCost, fmtCost)
      + '</div>';

    // Tab bar for mobile
    html += '<div class="compare-tab-bar">'
      + '<button class="compare-tab active" data-action="compare-tab" data-tab="a">' + t('cmpSessionA') + '</button>'
      + '<button class="compare-tab" data-action="compare-tab" data-tab="b">' + t('cmpSessionB') + '</button>'
      + '</div>';

    // Two columns
    function renderColumn(s, label) {
      var cacheHitRate = (s.totalCacheRead + s.totalCacheCreation) > 0
        ? Math.round(s.totalCacheRead / (s.totalCacheRead + s.totalCacheCreation) * 100) : 0;
      var modelList = Object.entries(s.models).sort(function(a, b) { return b[1] - a[1]; });
      var col = '<div class="compare-column-header">' + label + ' — ' + formatDateTime(new Date(s.minTs).toISOString()) + '</div>'
        + '<div class="card-grid">'
        + statCard(t('totalTokens'), fmtCompact(s.totalTokens), null)
        + statCard(t('estimatedCost'), fmtCost(s.totalCost), null, { raw: true })
        + statCard(t('sessionDuration'), fmtDur(s.duration), null)
        + statCard(t('cwe_sessionTurns'), fmtCompact(s.turnCount), null)
        + '</div>'
        + '<div class="card" style="padding:12px;margin-top:12px">'
        + '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">' + t('tokenBreakdown') + '</div>'
        + renderBarCard({
            titleKey: null,
            total: s.totalTokens,
            totalChange: null,
            rows: [
              { label: 'Input', value: s.totalInput, change: null, color: '#4263eb' },
              { label: 'Output', value: s.totalOutput, change: null, color: '#22c55e' },
              { label: 'Cache Read', value: s.totalCacheRead, change: null, color: '#0891b2' },
              { label: 'Cache Create', value: s.totalCacheCreation, change: null, color: '#f97316' },
            ]
          })
        + '</div>'
        + '<div style="margin-top:8px;font-size:12px;color:var(--text-secondary)">Cache hit: ' + cacheHitRate + '%</div>'
        + '<div style="margin-top:8px">';
      modelList.forEach(function(pair) {
        col += '<span class="model-badge">' + escapeHtml(pair[0]) + ' (' + pair[1] + ')</span> ';
      });
      col += '</div>'
        + '<div style="margin-top:12px">'
        + '<a href="#context/' + encodeURIComponent(s.sid) + '" style="font-size:13px;color:var(--accent)">' + t('contextExplorer') + ' →</a>'
        + ' · <a href="#session/' + encodeURIComponent(s.sid) + '" style="font-size:13px;color:var(--accent)">' + t('sessionDetail') + ' →</a>'
        + '</div>';
      return col;
    }

    html += '<div class="compare-container">'
      + '<div class="compare-column" id="compare-col-a">' + renderColumn(sA, t('cmpSessionA')) + '</div>'
      + '<div class="compare-column" id="compare-col-b">' + renderColumn(sB, t('cmpSessionB')) + '</div>'
      + '</div>';

    content.innerHTML = html;
    bindContentActions();

    // Back button
    document.getElementById('compare-back').addEventListener('click', function() {
      currentView = 'context'; pushState(true); render();
    });

    // Mobile tab switching
    content.querySelectorAll('[data-action="compare-tab"]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var tab = btn.dataset.tab;
        content.querySelectorAll('.compare-tab').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        var colA = document.getElementById('compare-col-a');
        var colB = document.getElementById('compare-col-b');
        if (colA) colA.classList.toggle('hidden', tab !== 'a');
        if (colB) colB.classList.toggle('hidden', tab !== 'b');
      });
    });
  }

  // Rule-based suggestions for #insights page, powered by context-optimizer.mjs.

  function renderOptimizerSection(usage, days, sd) {
    var suggestions = computeSuggestions({
      tokenEntries: filterByPeriod(usage.tokenEntries || [], 'timestamp', days),
      trendEntries: usage.tokenEntries || [],
      contextStats: sd.contextStats,
      skills: sd.skills || [], agents: sd.agents || [],
      mcpServers: sd.mcpServers || [],
      memory: sd.memory || [],
      usage: { skills: usage.skills || [], agents: usage.agents || [], mcpCalls: usage.mcpCalls || [] },
      dismissed: [],
      calcEntryCostFn: calcEntryCost,
    });

    if (suggestions.length === 0) return '';

    var html = '<div class="section optimizer-section">'
      + '<div class="section-title">' + t('optTitle') + ' <span class="section-title-sub">' + t('optDesc') + '</span></div>';

    if (suggestions.length === 0) {
      html += '<div class="card" style="padding:16px;text-align:center;color:var(--text-secondary)">' + t('optEmpty') + '</div>';
    } else {
      html += '<div class="optimizer-grid">';
      for (var i = 0; i < suggestions.length; i++) {
        var s = suggestions[i];
        var desc = t(s.descKey);
        for (var j = 0; j < s.descArgs.length; j++) {
          desc = desc.replace('{' + j + '}', escapeHtml(s.descArgs[j]));
        }
        var savings = '';
        if (s.savingsTokens > 0) {
          savings = '−' + fmtCompact(s.savingsTokens);
          if (s.savingsCost > 0.001) savings += ' / ' + fmtCost(s.savingsCost);
        }
        html += '<div class="optimizer-card" data-severity="' + s.severity + '">'
          + '<span class="optimizer-severity" data-sev="' + s.severity + '"></span>'
          + '<span class="optimizer-card-title">' + t(s.titleKey) + '</span>'
          + (savings ? '<span class="optimizer-savings">' + savings + '</span>' : '<span></span>')
          + '<div class="optimizer-card-desc">' + desc + '</div>'
          + '</div>';
      }
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

