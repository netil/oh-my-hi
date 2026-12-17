  // ── Category overview page ──
  function renderCategoryOverview() {
    let cat = CATEGORIES.find((c) => { return c.key === currentView; });
    if (!cat) { renderOverview(); return; }

    let items = getItems(currentView);
    const scope = DATA.scopes.find((s) => { return s.id === currentScope; });
    const days = customDateRange ? 0 : currentPeriod;

    // Category descriptions
    const CATEGORY_DESC = {
      skills: { key: 'catDescSkills', docs: 'https://docs.anthropic.com/en/docs/claude-code/skills' },
      agents: { key: 'catDescAgents', docs: 'https://docs.anthropic.com/en/docs/claude-code/sub-agents' },
      rules: { key: 'catDescRules' },
      principles: { key: 'catDescPrinciples' },
      hooks: { key: 'catDescHooks', docs: 'https://docs.anthropic.com/en/docs/claude-code/hooks' },
      memory: { key: 'catDescMemory', docs: 'https://docs.anthropic.com/en/docs/claude-code/memory' },
      mcpServers: { key: 'catDescMcpServers', docs: 'https://docs.anthropic.com/en/docs/claude-code/mcp' },
      plugins: { key: 'catDescPlugins', docs: 'https://docs.anthropic.com/en/docs/claude-code/plugins' },
      configFiles: { key: 'catDescConfigFiles', docs: 'https://docs.anthropic.com/en/docs/claude-code/settings' }
    };
    const catDesc = CATEGORY_DESC[currentView];
    const catDescText = catDesc ? escapeHtml(tp(catDesc.key)) : '';
    // The doc links point to Claude Code docs — hide them under a Codex scope.
    const catDocsHtml = (catDesc && catDesc.docs && scopeProvider(currentScope) !== 'codex') ? docsLinkHtml(catDesc.docs) : '';

    let html = '<div class="page-header">'
      + '<h1>' + cat.icon + ' ' + t('categoryOverview', getCatLabel(cat)) + '</h1>'
      + '<div class="subtext">' + t('itemsIn', items.length, scope ? scope.label : currentScope) + '</div>'
      + (catDescText ? '<div class="page-desc">' + catDescText
        + catDocsHtml
        + '</div>' : '')
      + '</div>';

    // Stat cards for category
    let usageType = currentView;
    const hasUsageTracking = usageType === 'skills' || usageType === 'agents' || usageType === 'commands' || usageType === 'mcpServers';

    if (hasUsageTracking) {
      html += renderPeriodFilter();
    }

    if (hasUsageTracking) {
      const totalUsage = countUsageList(getUsageList(usageType), days);
      let usedCount = items.filter((item) => {
        return countUsage(usageType, getItemName(currentView, item), days) > 0;
      }).length;
      const unusedCount = items.length - usedCount;
      html += '<div class="card-grid">'
        + statCard(t('totalCount'), items.length, null)
        + statCard(t('periodUsage'), totalUsage, null)
        + statCard(t('usedCount'), usedCount, null)
        + statCard(t('unusedCount'), unusedCount, null)
        + '</div>';
    } else {
      html += '<div class="card-grid">'
        + statCard(t('totalCount'), items.length, null)
        + '</div>';
    }

    // Top used (for skills/agents/mcpServers) — overview style with ranked colors
    if (usageType === 'skills' || usageType === 'agents' || usageType === 'mcpServers') {
      const usageCounts = {};
      const uList = filterByPeriod(getUsageList(usageType), 'timestamp', days);
      // Normalize skill names
      const actualNames = items.map((i) => { return getItemName(currentView, i); });
      uList.forEach((u) => {
        let name = u.name;
        if (usageType === 'skills' && name.includes(':')) {
          let short = name.split(':').pop();
          if (actualNames.indexOf(short) !== -1) name = short;
        }
        usageCounts[name] = (usageCounts[name] || 0) + 1;
      });
      const topUsed = Object.entries(usageCounts).sort((a, b) => { return b[1] - a[1]; }).slice(0, 5);

      if (topUsed.length > 0) {
        const rankColors = ['#4263eb', '#7c3aed', '#0ca678', '#e8590c', '#dc2626'];
        html += '<div class="section"><div class="section-title">' + t('topUsed') + '</div><div class="popular-grid">';
        topUsed.forEach((pair, i) => {
          const bgColor = rankColors[i] || '#6b7280';
          const rankClass = 'popular-card popular-card-ranked' + (i === 0 ? ' popular-rank-1' : '');
          html += '<div class="' + rankClass + '" data-action="goto-detail" data-category="' + currentView + '" data-name="' + escapeHtml(pair[0]) + '">'
            + '<div class="pop-badges">' + typeBadge(currentView) + parentBadge(currentView, pair[0]) + '</div>'
            + '<div class="pop-rank-big" style="color:' + bgColor + '">' + (i + 1) + '</div>'
            + '<div class="pop-name">' + escapeHtml(pair[0]) + '</div>'
            + '<div class="pop-count">' + fmtNum(pair[1]) + ' ' + t('calls') + '</div>'
            + '</div>';
        });
        html += '</div></div>';
      }

      // Recently used
      const recentUsed = [].concat(getUsageList(usageType)).sort((a, b) => { return new Date(b.timestamp) - new Date(a.timestamp); });
      const seen = {};
      let recentUnique = [];
      recentUsed.forEach((u) => {
        let name = u.name;
        if (usageType === 'skills' && name.includes(':')) {
          const short = name.split(':').pop();
          if (actualNames.indexOf(short) !== -1) name = short;
        }
        if (!seen[name]) { seen[name] = true; recentUnique.push({ name: name, timestamp: u.timestamp }); }
      });
      recentUnique = recentUnique.slice(0, 10);

      if (recentUnique.length > 0) {
        html += '<div class="section"><div class="section-title">' + t('recentlyUsed') + '</div><div class="recent-list">';
        recentUnique.forEach((item) => {
          html += '<div class="recent-item" data-action="goto-detail" data-category="' + currentView + '" data-name="' + escapeHtml(item.name) + '">'
            + '<span class="ri-icon">' + cat.icon + '</span>'
            + '<span class="ri-name">' + escapeHtml(item.name) + '</span>'
            + '<span class="ri-time">' + relativeTime(item.timestamp) + '</span>'
            + '</div>';
        });
        html += '</div></div>';
      }

      // Unused
      const unusedItems = items.filter((item) => {
        return countUsage(usageType, getItemName(currentView, item), days) === 0;
      });
      if (unusedItems.length > 0) {
        html += '<div class="section"><div class="section-title">' + t('unused') + ' (' + fmtNum(unusedItems.length) + ') <span class="section-title-sub">' + t('unusedCriteria') + '</span></div><div class="unused-grid">';
        unusedItems.forEach((item) => {
          let name = getItemName(currentView, item);
          html += '<div class="unused-item" data-action="goto-detail" data-category="' + currentView + '" data-name="' + escapeHtml(name) + '">'
            + typeBadge(currentView) + parentBadge(currentView, name) + '<span>' + escapeHtml(name) + '</span></div>';
        });
        html += '</div></div>';
      }
    }

    // All items list
    html += '<div class="section"><div class="section-title">' + t('allItems') + '</div>';

    if (items.length === 0) {
      html += '<div class="empty-state">'
        + '<div class="empty-icon">' + cat.icon + '</div>'
        + '<div class="empty-text">' + t('noItems', getCatLabel(cat).toLowerCase()) + '</div>'
        + '</div>';
    } else {
      html += '<div class="recent-list">';
      items.forEach((item) => {
        let name = getItemName(currentView, item);
        const desc = item.description || '';
        let extra = '';
        if (currentView === 'skills') {
          const cnt = countUsage('skills', name, 0);
          extra = '<span class="ri-time">' + fmtNum(cnt) + ' ' + t('calls') + '</span>';
        } else if (currentView === 'agents') {
          let model = item.model || '';
          let modelClass = model.includes('haiku') ? 'haiku' : model.includes('sonnet') ? 'sonnet' : model.includes('opus') ? 'opus' : 'default';
          extra = model ? '<span class="badge badge-model-' + modelClass + '">' + escapeHtml(model) + '</span>' : '';
        } else if (currentView === 'plugins') {
          extra = item.enabled !== false
            ? '<span class="badge badge-enabled">Enabled</span>'
            : '<span class="badge badge-disabled">Disabled</span>';
        } else if (currentView === 'memory') {
          extra = memoryTypeBadge(item.type);
        } else if (currentView === 'teams') {
          extra = '<span class="ri-time">' + (item.members || 0) + ' members</span>';
        } else if (currentView === 'todos') {
          extra = '<span class="ri-time">' + (item.pending || 0) + '/' + (item.total || 0) + '</span>';
        } else if (currentView === 'commands') {
          extra = item.allowedTools ? '<span class="ri-time" style="font-size:11px">' + escapeHtml((item.allowedTools + '').slice(0, 40)) + '</span>' : '';
        }
        html += '<div class="recent-item" data-action="goto-detail" data-category="' + currentView + '" data-name="' + escapeHtml(name) + '">'
          + '<span class="ri-icon">' + cat.icon + '</span>'
          + '<span class="ri-name">' + escapeHtml(name) + '</span>'
          + (desc ? '<span class="ri-time" style="flex:2;color:var(--text-secondary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escapeHtml(desc.slice(0, 60)) + '</span>' : '')
          + extra + '</div>';
      });
      html += '</div>';
    }
    html += '</div>';

    content.innerHTML = html;
    bindContentActions();
    bindPeriodFilter();
  }

  // ── Detail views ──
  function renderDetailView() {
    let category = currentDetail.category;
    let name = currentDetail.name;
    const items = getItems(category);
    let item = items.find((i) => { return getItemName(category, i) === name; });

    // Resolve plugin:skill names (e.g., "superpowers:brainstorming" → skill "brainstorming")
    if (!item && category === 'skills' && name.includes(':')) {
      const shortName = name.split(':').pop();
      item = items.find((i) => { return getItemName(category, i) === shortName; });
      if (item) { name = shortName; currentDetail.name = shortName; }
    }
    // Resolve agent description names to actual agent names
    if (!item && category === 'agents') {
      item = items.find((i) => {
        return i.name && (name.toLowerCase().includes(i.name.toLowerCase()) || i.name.toLowerCase().includes(name.toLowerCase()));
      });
      if (item) { name = item.name; currentDetail.name = item.name; }
    }

    if (!item) {
      const cat = CATEGORIES.find((c) => { return c.key === category; });
      const catLabel = cat ? getCatLabel(cat) : category;
      // Fuzzy suggestions: find items whose names share a subsequence or prefix with the requested name
      const lowerName = name.toLowerCase();
      const suggestions = items
        .map((i) => { return getItemName(category, i); })
        .filter((n) => {
          const ln = n.toLowerCase();
          return ln.includes(lowerName) || lowerName.includes(ln) || ln.startsWith(lowerName.slice(0, 3));
        })
        .slice(0, 5);

      let html = '<div class="empty-state">'
        + '<div class="empty-icon">🔍</div>'
        + '<div class="empty-text">' + t('itemNotFound', escapeHtml(name)) + '</div>'
        + '<div style="margin-top:12px">'
        +   '<button class="session-back-btn" data-action="nav-view" data-view="' + escapeHtml(category) + '">'
        +   '← ' + t('itemNotFoundBack', escapeHtml(catLabel))
        +   '</button>'
        + '</div>';
      if (suggestions.length > 0) {
        html += '<div style="margin-top:16px;font-size:13px;color:var(--text-secondary)">' + t('itemNotFoundSuggest') + '</div>'
          + '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center">';
        suggestions.forEach((sug) => {
          html += '<span class="skill-chip" data-action="goto-detail" data-category="' + escapeHtml(category) + '" data-name="' + escapeHtml(sug) + '">'
            + escapeHtml(sug) + '</span>';
        });
        html += '</div>';
      }
      html += '</div>';
      content.innerHTML = html;
      bindContentActions();
      return;
    }

    let cat = CATEGORIES.find((c) => { return c.key === category; });
    let html = '<div class="page-header">'
      + '<div class="detail-badges">' + typeBadge(category) + parentBadge(category, name) + '</div>'
      + '<h1>' + (cat ? cat.icon : '') + ' ' + escapeHtml(name) + '</h1>'
      + '</div>';

    switch (category) {
      case 'configFiles': html += renderConfigFileDetail(item); break;
      case 'skills': html += renderSkillDetail(item); break;
      case 'agents': html += renderAgentDetail(item); break;
      case 'plugins': html += renderPluginDetail(item); break;
      case 'hooks': html += renderHookDetail(item); break;
      case 'memory': html += renderMemoryDetail(item); break;
      case 'mcpServers': html += renderMcpDetail(item); break;
      case 'rules': html += renderRuleDetail(item); break;
      case 'principles': html += renderPrincipleDetail(item); break;
      case 'commands': html += renderCommandDetail(item); break;
      case 'teams': html += renderTeamDetail(item); break;
      case 'plans': html += renderPlanDetail(item); break;
      case 'todos': html += renderTodoDetail(item); break;
    }

    content.innerHTML = html;
    bindContentActions();
  }

  function syntaxHighlightJson(json, showLineNumbers, alreadyEscaped) {
    const highlighted = (alreadyEscaped ? json : escapeHtml(json)).replace(
      /("(?:\\.|[^"\\])*")\s*:/g,
      '<span class="json-key">$1</span>:'
    ).replace(
      /:\s*("(?:\\.|[^"\\])*")/g,
      ': <span class="json-string">$1</span>'
    ).replace(
      /:\s*(true|false)/g,
      ': <span class="json-bool">$1</span>'
    ).replace(
      /:\s*(\d+(?:\.\d+)?)/g,
      ': <span class="json-number">$1</span>'
    ).replace(
      /:\s*(null)/g,
      ': <span class="json-null">$1</span>'
    );
    if (!showLineNumbers) return highlighted;
    const lines = highlighted.split('\n');
    const pad = String(lines.length).length;
    return lines.map((line, i) => {
      let num = String(i + 1);
      while (num.length < pad) num = ' ' + num;
      return '<span class="line-num">' + num + '</span>' + line;
    }).join('\n');
  }

  function renderConfigFileDetail(item) {
    let html = '';
    if (item.scope) {
      html += '<div class="detail-meta">' + metaCard('SCOPE', item.scope) + '</div>';
    }
    if (item.filePath) {
      html += '<div class="file-path"><span class="file-path-label">' + t('configPathLabel') + '</span> ' + escapeHtml(item.filePath) + '</div>';
    }

    // Per-file descriptions
    const CONFIG_DESC = {
        'settings.json': { key: 'configDescSettings', docs: 'https://docs.anthropic.com/en/docs/claude-code/settings' },
        'settings.local.json': { key: 'configDescSettingsLocal', docs: 'https://docs.anthropic.com/en/docs/claude-code/settings' },
        'CLAUDE.md': { key: 'configDescClaudeMd', docs: 'https://docs.anthropic.com/en/docs/claude-code/memory' },
        'AGENTS.md': { key: 'configDescAgentsMd', docs: 'https://docs.anthropic.com/en/docs/claude-code/sub-agents' }
      };
      const descEntry = CONFIG_DESC[item.name];
      if (descEntry) {
        html += '<div class="section"><div class="section-title">' + t('description') + '</div>'
          + '<div class="card" style="padding:16px;font-size:13px;color:var(--text-secondary)">' + escapeHtml(t(descEntry.key))
          + docsLinkHtml(descEntry.docs)
          + '</div></div>';
      }

    // JSON config file (settings.json, etc.)
    if (item.jsonContent) {
      const stats = item.jsonStats || {};
      const keys = item.jsonKeys || [];

      // Summary section
      const summaryParts = [];
      if (stats.hooks) summaryParts.push('hooks: ' + fmtNum(stats.hooks) + t('unitEvents'));
      if (stats.enabledPlugins) summaryParts.push('enabledPlugins: ' + fmtNum(stats.enabledPlugins));
      if (stats.permissions) summaryParts.push('permissions: ' + t('configuredLabel'));
      if (stats.env) summaryParts.push('env: ' + fmtNum(stats.env) + t('unitVars'));

      html += '<div class="section"><div class="section-title">' + t('configSummary') + '</div>'
        + '<div class="card" style="padding:16px;font-size:13px;color:var(--text-secondary)">'
        + '<strong>' + t('configTopLevelKeys') + '</strong> ' + keys.map((k) => { return '<code>' + escapeHtml(k) + '</code>'; }).join(', ')
        + (summaryParts.length > 0 ? '<br>' + summaryParts.join(' · ') : '')
        + '</div></div>';

      // JSON code
      html += '<div class="section"><div class="section-title">' + t('configFull') + '</div>'
        + '<div class="content-preview"><pre><code class="lang-json">' + syntaxHighlightJson(item.jsonContent, true) + '</code></pre></div></div>';

    } else {
      // Markdown config files (CLAUDE.md, AGENTS.md)
      if (item.body) {
        html += '<div class="content-preview">' + renderMarkdown(item.body) + '</div>';
      } else {
        html += '<div class="empty-state"><div class="empty-text">' + t('noContent') + '</div></div>';
      }
    }
    return html;
  }

  function renderSkillDetail(item) {
    let html = '<div class="detail-meta">';
    html += usageMetaCards('skills', item.name);
    if (item.version) html += metaCard('VERSION', item.version);
    if (item.plugin) html += metaCard('PLUGIN', item.plugin);
    const skillAuthor = getPluginAuthor(item.plugin);
    if (skillAuthor) html += metaCard('AUTHOR', skillAuthor);
    html += '</div>';

    html += renderEfficiencyBlock('skill', item.name);
    html += descriptionBlock(item.description);

    if (item.argumentHint) {
      html += '<div class="section"><div class="section-title">' + t('argumentHint') + '</div>'
        + '<div class="card" style="padding:16px;font-size:13px"><code>' + escapeHtml(item.argumentHint) + '</code></div></div>';
    }

    if (item.allowedTools && item.allowedTools.length > 0) {
      const tools = Array.isArray(item.allowedTools) ? item.allowedTools : item.allowedTools.split(/,\s*/);
      html += '<div class="section"><div class="section-title">' + t('allowedTools') + '</div>'
        + '<div class="card" style="padding:16px"><div class="skills-list">'
        + tools.map((tt) => { return '<span class="skill-chip" style="cursor:default">' + escapeHtml(tt.trim()) + '</span>'; }).join('')
        + '</div></div></div>';
    }

    html += filePathBlock(item.filePath);
    html += markdownBodyBlock(item.body, 'content');
    return html;
  }

  function renderAgentDetail(item) {
    const model = item.model || '';
    const modelClass = model.includes('haiku') ? 'haiku' : model.includes('sonnet') ? 'sonnet' : model.includes('opus') ? 'opus' : 'default';

    let html = '<div class="detail-meta">';
    html += usageMetaCards('agents', item.name);
    if (model) html += '<div class="meta-card"><div class="meta-label">MODEL</div><div class="meta-value"><span class="badge badge-model-' + modelClass + '">' + escapeHtml(model) + '</span></div></div>';
    if (item.plugin) html += metaCard('PLUGIN', item.plugin);
    const agentAuthor = getPluginAuthor(item.plugin);
    if (agentAuthor) html += metaCard('AUTHOR', agentAuthor);
    html += '</div>';

    html += renderEfficiencyBlock('agent', item.name);
    html += descriptionBlock(item.description);
    html += filePathBlock(item.filePath);
    html += markdownBodyBlock(item.body, 'content');
    return html;
  }

  function renderPluginDetail(item) {
    const enabled = item.enabled !== false;
    let html = '<div class="detail-meta">';
    if (item.version) html += metaCard('VERSION', item.version);
    if (item.author) html += metaCard('AUTHOR', item.author);
    html += '<div class="meta-card"><div class="meta-label">STATUS</div><div class="meta-value"><span class="badge ' + (enabled ? 'badge-enabled' : 'badge-disabled') + '">' + (enabled ? 'Enabled' : 'Disabled') + '</span></div></div>';
    if (item.scope) html += metaCard('SCOPE', item.scope);
    if (item.marketplace) html += metaCard('MARKETPLACE', item.marketplace);
    if (item.installedAt) html += metaCard('INSTALLED', formatDate(item.installedAt));
    if (item.lastUpdated) html += metaCard('UPDATED', formatDate(item.lastUpdated));
    html += '</div>';

    html += filePathBlock(item.installPath);

    const pluginSkills = getItems('skills').filter((s) => { return s.plugin === item.name; });
    if (pluginSkills.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('includedSkills') + ' (' + pluginSkills.length + ')</div>'
        + '<div class="card" style="padding:16px"><div class="skills-list">'
        + pluginSkills.map((s) => { return '<span class="skill-chip" data-action="goto-detail" data-category="skills" data-name="' + escapeHtml(s.name) + '">' + escapeHtml(s.name) + '</span>'; }).join('')
        + '</div></div></div>';
    }

    return html;
  }

  function renderHookDetail(item) {
    let html = '<div class="detail-meta">';
    if (item.event) html += metaCard('EVENT', item.event);
    if (item.type) html += metaCard('TYPE', item.type);
    if (item.commandCount > 1) html += metaCard('COMMANDS', item.commandCount);
    html += '</div>';

    // Hook event description
    const hookDescKey = item.event ? 'hookDesc' + item.event : '';
    const hookDesc = hookDescKey && I18N.en[hookDescKey] ? t(hookDescKey) : '';
    if (hookDesc) {
      html += '<div class="section"><div class="section-title">' + t('description') + '</div>'
        + '<div class="card" style="padding:16px;font-size:13px;color:var(--text-secondary)">' + escapeHtml(hookDesc)
        + docsLinkHtml('https://docs.anthropic.com/en/docs/claude-code/hooks#' + item.event.toLowerCase())
        + '</div></div>';
    }

    html += '<div class="section"><div class="section-title">' + t('configuration') + '</div>'
      + '<div class="card" style="padding:16px"><table class="config-table">';
    if (item.event) html += '<tr><td>Event</td><td>' + escapeHtml(item.event) + '</td></tr>';
    if (item.matcher) html += '<tr><td>Matcher</td><td>' + escapeHtml(item.matcher) + '</td></tr>';
    if (item.type) html += '<tr><td>Type</td><td>' + escapeHtml(item.type) + '</td></tr>';
    if (item.command) html += '<tr><td>Command</td><td>' + escapeHtml(item.command) + '</td></tr>';
    html += '</table></div></div>';

    if (item.command) {
      html += '<div class="section"><div class="section-title">' + t('script') + '</div>'
        + '<div class="content-preview"><pre><code>' + escapeHtml(item.command) + '</code></pre></div></div>';
    }

    if (item.rawJson) {
      html += '<div class="section"><div class="section-title">settings.json</div>'
        + '<div class="content-preview"><pre><code class="lang-json">' + syntaxHighlightJson(item.rawJson, true) + '</code></pre></div></div>';
    }

    return html;
  }

  function renderMemoryDetail(item) {
    let html = '<div class="detail-meta">';
    html += '<div class="meta-card"><div class="meta-label">TYPE</div><div class="meta-value">' + memoryTypeBadge(item.type) + '</div></div>';
    if (item.scope) html += metaCard('SCOPE', item.scope);
    html += '</div>';

    html += descriptionBlock(item.description);
    html += filePathBlock(item.filePath);
    html += markdownBodyBlock(item.body, 'content');
    return html;
  }

  function renderMcpDetail(item) {
    let html = '<div class="detail-meta">';
    html += usageMetaCards('mcpServers', item.name);
    if (item.type) html += metaCard('TYPE', item.type);
    html += '</div>';

    html += '<div class="section"><div class="section-title">' + t('serverConfig') + '</div>'
      + '<div class="card" style="padding:16px"><table class="config-table">';
    if (item.command) html += '<tr><td>Command</td><td>' + escapeHtml(item.command) + '</td></tr>';
    if (item.args && item.args.length) html += '<tr><td>Args</td><td>' + item.args.map((a) => { return escapeHtml(a); }).join(' ') + '</td></tr>';
    if (item.type) html += '<tr><td>Type</td><td>' + escapeHtml(item.type) + '</td></tr>';
    if (item.sourcePath) html += '<tr><td>Source</td><td>' + escapeHtml(item.sourcePath) + '</td></tr>';
    html += '</table></div></div>';

    if (item.envKeys && item.envKeys.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('envKeys') + '</div>'
        + '<div class="card" style="padding:16px">'
        + item.envKeys.map((k) => { return '<span class="env-key">' + escapeHtml(k) + '</span>'; }).join('')
        + '</div></div>';
    }

    if (item.rawJson) {
      html += '<div class="section"><div class="section-title">.claude.json</div>'
        + '<div class="content-preview"><pre><code class="lang-json">' + syntaxHighlightJson(item.rawJson, true) + '</code></pre></div></div>';
    }

    html += filePathBlock(item.sourcePath);
    return html;
  }

  // Shared body for "simple" detail pages — path header + markdown body or
  // an empty-state hint. Used by rules, principles, and plans.
  function renderSimpleBodyDetail(item) {
    let html = filePathBlock(item.filePath);
    if (item.body) {
      html += '<div class="content-preview">' + renderMarkdown(item.body) + '</div>';
    } else {
      html += '<div class="empty-state"><div class="empty-text">' + t('noContent') + '</div></div>';
    }
    return html;
  }

  function renderRuleDetail(item) { return renderSimpleBodyDetail(item); }
  function renderPrincipleDetail(item) { return renderSimpleBodyDetail(item); }

  function renderCommandDetail(item) {
    let html = descriptionBlock(item.description);
    if (item.allowedTools) {
      html += '<div class="section"><div class="section-title">' + t('allowedTools') + '</div>'
        + '<div class="card" style="padding:16px"><code>' + escapeHtml(item.allowedTools) + '</code></div></div>';
    }
    html += filePathBlock(item.filePath);
    if (item.body) {
      html += '<div class="content-preview">' + renderMarkdown(item.body) + '</div>';
    }
    return html;
  }

  function renderTeamDetail(item) {
    let html = filePathBlock(item.filePath);
    html += descriptionBlock(item.description);
    html += '<div class="detail-meta">'
      + metaCard(t('labelMembers'), item.members || 0)
      + (item.leadAgentId ? metaCard('Lead', item.leadAgentId) : '')
      + (item.createdAt ? metaCard(t('labelCreated'), formatDateTime(item.createdAt)) : '')
      + '</div>';
    // Member list
    if (item.memberList && item.memberList.length > 0) {
      html += '<div class="section"><div class="section-title">' + t('memberList') + '</div>'
        + '<div class="card" style="padding:0;overflow:hidden">'
        + '<div class="recent-item" style="background:var(--hover);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-secondary);cursor:default;border-bottom:1px solid var(--border)">'
        + '<span class="ri-icon" style="visibility:hidden">🤖</span>'
        + '<span class="ri-name">' + t('colName') + '</span>'
        + '<span class="ri-time" style="flex:2">' + t('colRole') + '</span>'
        + '<span style="font-size:11px">' + t('colModel') + '</span>'
        + '</div>'
        + '<div class="recent-list" style="margin:0">';
      item.memberList.forEach((m, idx) => {
        let modelShort = (m.model || '').replace(/^claude-/, '').replace(/-\d{8,}$/, '');
        let modelClass = m.model && m.model.includes('haiku') ? 'haiku' : m.model && m.model.includes('sonnet') ? 'sonnet' : m.model && m.model.includes('opus') ? 'opus' : 'default';
        let hasDetail = m.prompt || m.cwd;
        html += '<div class="recent-item' + (hasDetail ? ' team-member-toggle' : '') + '"' + (hasDetail ? ' data-member-idx="' + idx + '" style="cursor:pointer"' : '') + '>'
          + '<span class="ri-icon">🤖</span>'
          + '<span class="ri-name">' + escapeHtml(m.name) + (m.color ? ' <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + escapeHtml(m.color) + ';vertical-align:middle;margin-left:4px"></span>' : '') + '</span>'
          + '<span class="ri-time" style="flex:2;color:var(--text-secondary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escapeHtml(m.agentType || '') + '</span>'
          + (modelShort ? '<span class="badge badge-model-' + modelClass + '">' + escapeHtml(modelShort) + '</span>' : '')
          + (hasDetail ? '<span class="chevron" style="font-size:10px;color:var(--text-secondary);margin-left:8px">▶</span>' : '')
          + '</div>';
        if (hasDetail) {
          html += '<div class="team-member-detail" id="team-member-' + idx + '" style="display:none;padding:12px 16px 12px 44px;border-bottom:1px solid var(--border);background:var(--hover)">';
          if (m.cwd) {
            html += '<div class="file-path" style="margin-bottom:8px"><span class="file-path-label">cwd</span> ' + escapeHtml(m.cwd) + '</div>';
          }
          if (m.prompt) {
            html += '<div class="content-preview" style="font-size:12px;line-height:1.6">' + renderMarkdown(m.prompt) + '</div>';
          }
          html += '</div>';
        }
      });
      html += '</div></div></div>';
    }
    return html;
  }

  function renderPlanDetail(item) { return renderSimpleBodyDetail(item); }

  function renderTodoDetail(item) {
    let html = '<div class="detail-meta">'
      + metaCard(t('labelTotal'), item.total || 0)
      + metaCard(t('labelPending'), item.pending || 0)
      + metaCard(t('labelCompleted'), item.completed || 0)
      + '</div>';
    html += filePathBlock(item.filePath);
    return html;
  }

  function metaCard(label, value) {
    return '<div class="meta-card">'
      + '<div class="meta-label">' + label + '</div>'
      + '<div class="meta-value">' + escapeHtml(String(value)) + '</div>'
      + '</div>';
  }

