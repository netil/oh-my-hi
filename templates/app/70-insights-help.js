  // ── Insights page ──
  // Render insight detail: if the string contains "text: item1, item2, ..." pattern,
  // split at the first colon and render items after it as inline tag chips.
  function renderInsightDetail(detail) {
    var colonIdx = detail.indexOf(': ');
    if (colonIdx === -1) return escapeHtml(detail);
    var prose = detail.slice(0, colonIdx + 2); // "30일간 호출이 없는 MCP 서버 5개: "
    var rest = detail.slice(colonIdx + 2);     // "naver-works-mcp, github, ..."
    // Only treat as list if it looks like comma-separated short tokens (no spaces within items, or short words)
    var items = rest.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    if (items.length < 2) return escapeHtml(detail);
    var chips = items.map(function(item) {
      return '<code class="insight-detail-chip">' + escapeHtml(item) + '</code>';
    }).join(' ');
    return '<span class="insight-detail-prose">' + escapeHtml(prose) + '</span>' + chips;
  }

  function renderInsightsPage() {
    var usage = getUsage();
    var sd = getScopeData();
    var allInsights = (typeof computeAllInsights === 'function')
      ? computeAllInsights(usage, currentPeriod, sd)
      : [];

    // Source filter buttons
    var sources = ['all', 'optimizer', 'anomaly', 'lint', 'cache'];
    var counts = { all: allInsights.length };
    sources.slice(1).forEach(function(src) {
      counts[src] = allInsights.filter(function(i) { return i.source === src; }).length;
    });

    // Severity summary counts
    var sevCounts = { high: 0, medium: 0, low: 0, info: 0 };
    allInsights.forEach(function(i) { if (sevCounts[i.severity] !== undefined) sevCounts[i.severity]++; });

    // Filter bar
    var filterHtml = '<div class="insight-filter-bar">';
    sources.forEach(function(src) {
      var label = src === 'all' ? t('insightsAll') : t('insightsSource_' + src);
      var isActive = activeInsightSource === src;
      filterHtml += '<button class="insight-filter-btn' + (isActive ? ' active' : '') + '" data-action="insight-filter" data-source="' + src + '">'
        + escapeHtml(label)
        + (counts[src] > 0 ? ' <span>' + fmtNum(counts[src]) + '</span>' : '')
        + '</button>';
    });

    // Severity summary (right-aligned via margin-left:auto on the element)
    var sevHtml = '<div class="insight-severity-summary">';
    if (sevCounts.high > 0)   sevHtml += '<span class="sev-high">● ' + fmtNum(sevCounts.high) + ' High</span>';
    if (sevCounts.medium > 0) sevHtml += '<span class="sev-medium">● ' + fmtNum(sevCounts.medium) + ' Medium</span>';
    if (sevCounts.low > 0)    sevHtml += '<span class="sev-low">● ' + fmtNum(sevCounts.low) + ' Low</span>';
    if (sevCounts.info > 0)   sevHtml += '<span class="sev-info">● ' + fmtNum(sevCounts.info) + ' Info</span>';
    sevHtml += '</div>';
    filterHtml += sevHtml + '</div>';

    // Filtered list
    var filtered = activeInsightSource === 'all'
      ? allInsights
      : allInsights.filter(function(i) { return i.source === activeInsightSource; });

    var listHtml = '';
    if (filtered.length === 0) {
      listHtml = '<div class="insight-empty">' + escapeHtml(t('insightsEmpty')) + '</div>';
    } else {
      listHtml = '<div class="insight-row-list">';
      filtered.forEach(function(ins) {
        // Click navigation
        var actionAttr = '';
        if (ins.source === 'optimizer') {
          actionAttr = ' data-action="nav" data-view="overview"';
        } else if (ins.source === 'lint') {
          actionAttr = ' data-action="nav" data-view="structure"';
        } else if (ins.source === 'anomaly' && ins.meta && ins.meta.date) {
          actionAttr = ' data-action="goto-anomaly-day" data-date="' + escapeHtml(ins.meta.date) + '"';
        }

        // Impact block — tokens + cost as labeled pairs
        var impactHtml = '';
        if (ins.impact && (ins.impact.tokens || ins.impact.cost)) {
          var isAnomaly = ins.source === 'anomaly';
          impactHtml = '<div class="insight-row-impact">';
          if (ins.impact.tokens) {
            impactHtml += '<div class="insight-impact-item">'
              + '<span class="insight-impact-label">' + (isAnomaly ? t('insImpactUsage') : t('insImpactSave')) + '</span>'
              + '<span class="insight-impact-val">' + (isAnomaly ? '' : '−') + fmtCompact(ins.impact.tokens) + '</span>'
              + '</div>';
          }
          if (ins.impact.cost) {
            impactHtml += '<div class="insight-impact-item">'
              + '<span class="insight-impact-label">' + t('insImpactCost') + '</span>'
              + '<span class="insight-impact-val">' + (isAnomaly ? '' : '−') + fmtCost(ins.impact.cost) + '</span>'
              + '</div>';
          }
          impactHtml += '</div>';
        }

        var sourceLabel = t('insightsSource_' + ins.source) || ins.source || '';
        listHtml += '<div class="insight-row" data-sev="' + escapeHtml(ins.severity || 'low') + '" data-source="' + escapeHtml(ins.source || '') + '"' + actionAttr + '>'
          + '<span class="insight-row-dot" data-sev="' + escapeHtml(ins.severity || 'low') + '"></span>'
          + '<div class="insight-row-body">'
          + '<div class="insight-row-header">'
          + '<span class="insight-row-title">' + escapeHtml(ins.title || '') + '</span>'
          + '<span class="insight-source-chip" data-source="' + escapeHtml(ins.source || '') + '">' + escapeHtml(sourceLabel) + '</span>'
          + '</div>'
          + (ins.detail ? '<div class="insight-row-detail">' + renderInsightDetail(ins.detail) + '</div>' : '')
          + '</div>'
          + impactHtml
          + '</div>';
      });
      listHtml += '</div>';
    }

    var html = '<div class="page-header">'
      + '<h1 class="page-title">' + t('insights') + '</h1>'
      + '</div>'
      + '<div class="section">'
      + filterHtml
      + listHtml
      + '</div>';

    content.innerHTML = html;
    bindContentActions();

    // Wire filter buttons
    content.querySelectorAll('[data-action="insight-filter"]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        activeInsightSource = btn.dataset.source || 'all';
        renderInsightsPage();
      });
    });
  }

  // ── Help page ──
  function renderHelp() {
    function helpRow(titleKey, descKey, icon) {
      return '<div class="help-row">'
        + '<span class="help-row-icon">' + icon + '</span>'
        + '<span class="help-row-title">' + t(titleKey) + '</span>'
        + '<span class="help-row-desc">' + t(descKey) + '</span>'
        + '</div>';
    }

    let html = '<div class="page-header">'
      + '<h1>❓ ' + t('helpTitle') + ' <a href="https://github.com/netil/oh-my-hi" target="_blank" style="font-size:14px;font-weight:400;color:var(--text-secondary);text-decoration:none;vertical-align:middle;margin-left:8px">GitHub ↗</a></h1>'
      + '</div>';

    // Parameters
    html += '<div class="section">'
      + '<div class="section-title">' + t('helpParams') + '</div>'
      + '<div class="card help-card">'
      + '<table class="config-table help-param-table" style="width:100%"><tbody>'
      + '<tr><td class="help-param-code"><code>/omh</code></td><td>' + t('helpParamDefault') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --data-only</code></td><td>' + t('helpParamDataOnly') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --enable-auto</code></td><td>' + t('helpParamEnableAuto') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --disable-auto</code></td><td>' + t('helpParamDisableAuto') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --update</code></td><td>' + t('helpParamUpdate') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --status</code></td><td>' + t('helpParamStatus') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --enable-auto-update</code></td><td>' + t('helpParamEnableAutoUpdate') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh --disable-auto-update</code></td><td>' + t('helpParamDisableAutoUpdate') + '</td></tr>'
      + '<tr><td class="help-param-code"><code>/omh &lt;path&gt; [path...]</code></td><td>' + t('helpParamPaths') + '</td></tr>'
      + '</tbody></table>'
      + '</div></div>';

    // Breadcrumb helper: "부모 › 아이콘 라벨"
    function breadcrumb(parent, icon, label) {
      return '<span class="help-breadcrumb">' + parent + ' ›</span> ' + icon + ' ' + label;
    }

    // 📊 Overview (control panel)
    html += '<div class="section">'
      + '<div class="section-title">📊 ' + t('navOverview') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpOvKpis', 'helpOvKpisDesc', '▦')
      + helpRow('helpOvDailyCalls', 'helpOvDailyCallsDesc', '📊')
      + helpRow('helpOvToCheck', 'helpOvToCheckDesc', '⚠️')
      + helpRow('helpOvHealth', 'helpOvHealthDesc', '❤️')
      + helpRow('helpOvContext', 'helpOvContextDesc', '🪟')
      + helpRow('helpOvHourly', 'helpOvHourlyDesc', '🕒')
      + helpRow('helpOvItems', 'helpOvItemsDesc', '🧩')
      + '</div></div>';

    // 🧰 Multi-tool (Claude Code + Codex)
    html += '<div class="section">'
      + '<div class="section-title">🧰 ' + t('helpMultiTool') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpMultiToolTitle', 'helpMultiToolDesc', '🧰')
      + helpRow('helpCodexTitle', 'helpCodexDesc', '⚙️')
      + '</div></div>';

    // 🪙 토큰
    html += '<div class="section">'
      + '<div class="section-title">🪙 ' + t('tokens') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpTokens', 'helpTokensDesc', '🪙')
      + helpRow('helpActivity', 'helpActivityDesc', '📊')
      + helpRow('helpCommands', 'helpCommandsDesc', '⌨️')
      + helpRow('helpBudgetBar', 'helpBudgetBarDesc', '▬')
      + helpRow('helpBudgetTable', 'helpBudgetTableDesc', '📋')
      + '</div></div>';

    // 🪙 토큰 > 💰 비용
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb('🪙 ' + t('tokens'), '💰', t('tokensCost')) + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpUsageBar', 'helpUsageBarDesc', '▭')
      + helpRow('helpLogScale', 'helpLogScaleDesc', '📐')
      + helpRow('helpCostProjection', 'helpCostProjectionDesc', '💰')
      + '</div></div>';

    // 🪙 토큰 > 📊 항목별 분석
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb('🪙 ' + t('tokens'), '📊', t('bdTitle')) + '</div>'
      + '<div class="card" style="padding:16px 20px">'
      + '<p style="margin:0 0 12px;font-size:14px;color:var(--text-secondary);line-height:1.6">' + t('helpBreakdownDesc') + '</p>'
      + '<div class="help-list" style="border:none;padding:0;margin:0">'
      + helpRow('helpBreakdownStartup', 'helpBreakdownStartupDesc', '⚡')
      + helpRow('helpBreakdownType', 'helpBreakdownTypeDesc', '📊')
      + helpRow('helpBreakdownTop5', 'helpBreakdownTop5Desc', '🏆')
      + helpRow('helpBreakdownAccordion', 'helpBreakdownAccordionDesc', '▶')
      + '</div>'
      + '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">'
      + '<a href="#breakdown" style="font-size:13px;font-weight:600;color:var(--accent);text-decoration:none">→ ' + t('bdTitle') + '</a>'
      + '</div>'
      + '</div></div>';

    // 사용 분석 > 🪟 컨텍스트 익스플로러
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb(t('usageAnalysis'), '🪟', t('helpContextExplorer')) + '</div>'
      + '<div class="card" style="padding:16px 20px">'
      + '<p style="margin:0 0 12px;font-size:14px;color:var(--text-secondary);line-height:1.6">' + t('helpContextExplorerDesc') + '</p>'
      + '<div class="help-list" style="border:none;padding:0;margin:0">'
      + helpRow('helpCweSession', 'helpCweSessionDesc', '⏵')
      + helpRow('helpCweExample', 'helpCweExampleDesc', '▶')
      + helpRow('helpCweBar', 'helpCweBarDesc', '▬')
      + helpRow('helpCweTimeline', 'helpCweTimelineDesc', '⋮')
      + helpRow('helpCweSessionInfo', 'helpCweSessionInfoDesc', 'ℹ')
      + '</div>'
      + '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">'
      + '<a href="#context" style="font-size:13px;font-weight:600;color:var(--accent);text-decoration:none">→ ' + t('helpContextExplorer') + '</a>'
      + '</div>'
      + '</div></div>';

    // 사용 분석 > 💬 프롬프트
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb(t('usageAnalysis'), '💬', t('tokensPrompt')) + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpPromptStats', 'helpPromptStatsDesc', '📝')
      + helpRow('helpLatency', 'helpLatencyDesc', '⏱️')
      + '</div></div>';

    // 사용 분석 > 📋 세션
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb(t('usageAnalysis'), '📋', t('tokensSession')) + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpRegression', 'helpRegressionDesc', '⚠️')
      + helpRow('helpEfficiency', 'helpEfficiencyDesc', '⚡')
      + '</div></div>';

    // 💡 인사이트 & 최적화
    html += '<div class="section">'
      + '<div class="section-title">💡 ' + t('helpInsightsTitle') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpInsightsPage', 'helpInsightsPageDesc', '💡')
      + helpRow('helpAnomalyDetection', 'helpAnomalyDetectionDesc', '⚠️')
      + helpRow('helpBudgetAlerts', 'helpBudgetAlertsDesc', '🎯')
      + helpRow('helpWeeklyDigest', 'helpWeeklyDigestDesc', '📊')
      + helpRow('helpRegression', 'helpRegressionDesc', '📉')
      + helpRow('helpEfficiency', 'helpEfficiencyDesc', '⚡')
      + '</div></div>';

    // 🪙 토큰 > 📦 캐시
    html += '<div class="section">'
      + '<div class="section-title">' + breadcrumb('🪙 ' + t('tokens'), '📦', t('tokensCache')) + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpCachePage', 'helpCachePageDesc', '📦')
      + '</div></div>';

    // 📤 내보내기 & 검색
    html += '<div class="section">'
      + '<div class="section-title">📤 ' + t('helpExport') + ' / 🔍 ' + t('helpFtsSearch') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpExport', 'helpExportDesc', '📤')
      + helpRow('helpFtsSearch', 'helpFtsSearchDesc', '🔍')
      + helpRow('helpMultiMachine', 'helpMultiMachineDesc', '🖥️')
      + '</div></div>';

    // 🔄 Updates & data
    html += '<div class="section">'
      + '<div class="section-title">🔄 ' + t('helpUpdatesTitle') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpAutoUpdate', 'helpAutoUpdateDesc', '🔄')
      + helpRow('helpDataLocation', 'helpDataLocationDesc', '💾')
      + '</div></div>';

    // Data parsing reference
    html += '<div class="section">'
      + '<div class="section-title">' + t('helpDataSources') + '</div>'
      + '<div class="card help-list">'
      + helpRow('helpConfigFiles', 'helpConfigFilesDesc', '📄')
      + helpRow('helpSkills', 'helpSkillsDesc', '🧠')
      + helpRow('helpAgents', 'helpAgentsDesc', '🤖')
      + helpRow('helpPlugins', 'helpPluginsDesc', '📦')
      + helpRow('helpHooks', 'helpHooksDesc', '🪝')
      + helpRow('helpMemory', 'helpMemoryDesc', '💾')
      + helpRow('helpMcpServers', 'helpMcpServersDesc', '🔌')
      + helpRow('helpRules', 'helpRulesDesc', '📏')
      + helpRow('helpCustomCommands', 'helpCustomCommandsDesc', '⌨️')
      + helpRow('helpTeams', 'helpTeamsDesc', '👥')
      + helpRow('helpPlans', 'helpPlansDesc', '📋')
      + helpRow('helpTodos', 'helpTodosDesc', '✅')
      + helpRow('helpScopes', 'helpScopesDesc', '🗂️')
      + '</div></div>';

    html += '<div class="generated-at">oh-my-hi v' + __VERSION__ + ' · <a href="https://github.com/netil/oh-my-hi" target="_blank" style="color:inherit">GitHub</a></div>';
    content.innerHTML = html;
  }

