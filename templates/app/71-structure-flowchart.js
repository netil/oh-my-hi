  // ── Structure page ──
  function getLintWarnings() {
    return getScopeData().lint || [];
  }

  function lintMessage(w) {
    return t.apply(null, ['lint_' + w.code].concat(w.args || []));
  }

  function renderStructure() {
    let sd = getScopeData();
    let html = '<div class="page-header">'
      + '<h1>' + t('structure') + '</h1>'
      + '<div class="subtext">' + t('structureSub') + '</div>'
      + '</div>';

    // Health check summary
    const lint = getLintWarnings();
    html += '<div class="section">'
      + '<div class="section-title">' + t('lintTitle') + '</div>';
    if (lint.length === 0) {
      html += '<div class="card lint-card"><div class="lint-all-clear">✅ ' + t('lintAllClear') + '</div></div>';
    } else {
      html += '<div class="card lint-card">'
        + '<div class="lint-summary">⚠️ ' + t('lintWarnCount', fmtNum(lint.length)) + '</div>';
      CATEGORIES.forEach((cat) => {
        const group = lint.filter((w) => { return w.category === cat.key; });
        if (group.length === 0) return;
        html += '<div class="lint-group">'
          + '<div class="lint-group-header">'
          + '<span class="tree-icon">' + cat.icon + '</span>'
          + '<span class="lint-group-label">' + getCatLabel(cat) + '</span>'
          + '<span class="lint-warn-badge">' + fmtNum(group.length) + '</span>'
          + '</div>';
        group.forEach((w) => {
          html += '<div class="lint-item">'
            + '<div class="lint-item-msg">' + escapeHtml(lintMessage(w)) + '</div>'
            + '<div class="lint-item-file">' + escapeHtml(w.file || '') + '</div>'
            + '</div>';
        });
        html += '</div>';
      });
      html += '</div>';
    }
    html += '</div>';

    // Flowchart
    html += '<div class="section">'
      + '<div class="section-title">' + t('flowTitle') + '</div>'
      + '<div class="card flowchart-card"><svg id="flowchart-svg"></svg></div>'
      + '</div>';

    // File tree
    html += '<div class="section">'
      + '<div class="section-title">' + t('fileTree') + '</div>'
      + '<div class="tree">';

    CATEGORIES.forEach((cat) => {
      let items = sd[cat.key] || [];
      if (items.length === 0) return;
      const isExpanded = expandedCategories['tree_' + cat.key] || false;
      const catWarns = lint.filter((w) => { return w.category === cat.key; }).length;

      html += '<div class="tree-category">'
        + '<div class="tree-category-header" data-action="toggle-tree" data-tree-key="' + cat.key + '">'
        + '<span class="tree-icon">' + cat.icon + '</span>'
        + '<span class="tree-label">' + getCatLabel(cat) + '</span>'
        + '<span class="tree-count" style="background:' + cat.color + '">' + fmtNum(items.length) + '</span>'
        + (catWarns > 0 ? '<span class="lint-warn-badge" title="' + escapeHtml(t('lintWarnCount', fmtNum(catWarns))) + '">⚠️ ' + fmtNum(catWarns) + '</span>' : '')
        + '<span class="tree-chevron' + (isExpanded ? ' expanded' : '') + '">▶</span>'
        + '</div>'
        + '<div class="tree-items' + (isExpanded ? ' open' : '') + '" data-tree-items="' + cat.key + '">';

      items.forEach((item) => {
        let name = getItemName(cat.key, item);
        let extraBadge = '';
        if (cat.key === 'plugins') {
          extraBadge = item.enabled !== false
            ? '<span class="tree-item-badge badge-enabled">✅ Active</span>'
            : '<span class="tree-item-badge badge-disabled">⬜ Inactive</span>';
        }
        html += '<div class="tree-item" data-action="goto-detail" data-category="' + cat.key + '" data-name="' + escapeHtml(name) + '">'
          + '<span class="tree-item-dot" style="background:' + cat.color + '"></span>'
          + '<span class="tree-item-name">' + escapeHtml(name) + '</span>'
          + extraBadge + '</div>';
      });

      html += '</div></div>';
    });

    html += '</div></div>';
    html += '<div class="generated-at">' + t('generatedAt') + ' ' + formatDateTime(DATA.generatedAt) + ' · ' + (DATA.configDir || '') + '</div>';

    content.innerHTML = html;

    // Bind tree toggles
    content.querySelectorAll('[data-action="toggle-tree"]').forEach((el) => {
      el.addEventListener('click', () => {
        let key = el.dataset.treeKey;
        expandedCategories['tree_' + key] = !expandedCategories['tree_' + key];
        const itemsEl = content.querySelector('[data-tree-items="' + key + '"]');
        const chevron = el.querySelector('.tree-chevron');
        if (itemsEl) itemsEl.classList.toggle('open');
        if (chevron) chevron.classList.toggle('expanded');
      });
    });

    bindContentActions();
    drawFlowchart();
  }

  // ── Flowchart (hierarchical) ──
  function drawFlowchart() {
    const svg = document.getElementById('flowchart-svg');
    if (!svg) return;

    const sd = getScopeData();

    const S = 'http://www.w3.org/2000/svg';
    // Horizontal layout constants
    const nodeW = 148, nodeH = 50, nodeRx = 6;
    const pad = 24, vGap = 10, groupPad = 16, groupRx = 8, hGap = 32;
    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

    // Read live CSS variables for theme compatibility.
    // Must read from body: dark-theme overrides live on body.dark, so
    // documentElement always resolves the light :root values.
    const cs = getComputedStyle(document.body);
    const isDark = document.body.classList.contains('dark');
    const bgCard   = cs.getPropertyValue('--card-bg').trim()   || (isDark ? '#1c1c1b' : '#ffffff');
    const bgPage   = cs.getPropertyValue('--bg').trim()        || (isDark ? '#111110' : '#f5f5f4');
    const clrBorder= cs.getPropertyValue('--border').trim()    || (isDark ? '#2a2927' : '#e7e5e4');
    const clrBorderStrong = cs.getPropertyValue('--border-strong').trim() || (isDark ? '#3a3937' : '#d6d3d1');
    const clrText  = cs.getPropertyValue('--text').trim()      || (isDark ? '#e7e5e4' : '#1c1917');
    const clrMuted = cs.getPropertyValue('--text-secondary').trim() || (isDark ? '#a8a29e' : '#78716c');
    const clrTertiary = cs.getPropertyValue('--text-tertiary').trim() || (isDark ? '#78716c' : '#a8a29e');
    const clrAccent= cs.getPropertyValue('--accent').trim()    || (isDark ? '#ffb454' : '#a16207');
    const clrAccentFg = cs.getPropertyValue('--accent-fg').trim() || '#fff';
    const arrowColor = clrBorderStrong;

    // Category accent colors (from CSS vars, matching sidebar)
    const catColors = {
      claudemd: cs.getPropertyValue('--color-skills').trim()     || '#2563eb',
      rules:    cs.getPropertyValue('--color-rules').trim()      || '#6b7280',
      memory:   cs.getPropertyValue('--color-memory').trim()     || '#0284c7',
      hooks:    cs.getPropertyValue('--color-hooks').trim()      || '#d97706',
      skills:   cs.getPropertyValue('--color-agents').trim()     || '#7c3aed',
      commands: cs.getPropertyValue('--color-principles').trim() || '#4f46e5',
      mcp:      cs.getPropertyValue('--color-mcp').trim()        || '#dc2626',
    };

    // --- Data ---
    let groups = [
      { id: 'context', label: t('flowContextGroup'),
        children: [
          { id: 'claudemd', label: 'CLAUDE.md',      nav: 'configFiles', count: (sd.configFiles || []).length },
          { id: 'rules',    label: t('flowRules'),    nav: 'rules',       count: (sd.rules || []).length + (sd.principles || []).length },
          { id: 'memory',   label: t('flowMemory'),   nav: 'memory',      count: (sd.memory || []).length },
        ]
      },
      { id: 'event', label: t('flowEventGroup'),
        children: [
          { id: 'hooks', label: t('flowHooksNode'), nav: 'hooks', count: (sd.hooks || []).length },
        ]
      },
      { id: 'invoke', label: t('flowInvokeGroup'),
        children: [
          { id: 'skills',   label: t('flowSkillsNode'),   nav: 'skills',     count: (sd.skills || []).length + (sd.agents || []).length },
          { id: 'commands', label: t('flowCommandsNode'), nav: 'commands',    count: (sd.commands || []).length },
          { id: 'mcp',      label: t('flowMcpNode'),      nav: 'mcpServers',  count: (sd.mcpServers || []).length },
        ]
      },
    ];
    groups.forEach((g) => { g.children = g.children.filter((c) => c.count === undefined || c.count > 0); });
    groups = groups.filter((g) => g.children.length > 0);

    // --- Horizontal layout ---
    // Children stack vertically inside each group; groups flow left → right.
    const labelH = 24;  // group label area height

    groups.forEach((g) => {
      g.innerH = g.children.length * nodeH + (g.children.length - 1) * vGap;
      g.w = nodeW + groupPad * 2;
      g.h = labelH + groupPad + g.innerH + groupPad;
    });

    const maxGroupH = groups.reduce(function(m, g) { return Math.max(m, g.h); }, 0);
    const termH = nodeH;          // prompt / output node height
    const svgH = Math.max(maxGroupH, termH) + pad * 2;

    // Horizontal positions
    const promptNode = { id: 'prompt', label: t('flowPromptNode'), w: 120, h: termH };
    const outputNode = { id: 'output', label: t('flowOutputNode'), w: 110, h: termH };

    let curX = pad;
    promptNode.x = curX; promptNode.y = svgH / 2 - termH / 2;
    curX += promptNode.w + hGap;

    groups.forEach((g) => {
      g.x = curX; g.y = svgH / 2 - g.h / 2;
      var startY = g.y + labelH + groupPad;
      g.children.forEach((c) => {
        c.x = g.x + groupPad; c.y = startY; c.w = nodeW; c.h = nodeH;
        startY += nodeH + vGap;
      });
      curX += g.w + hGap;
    });

    outputNode.x = curX; outputNode.y = svgH / 2 - termH / 2;
    curX += outputNode.w + pad;

    const svgW = curX;
    svg.setAttribute('viewBox', '0 0 ' + svgW + ' ' + svgH);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.innerHTML = '';

    // --- Defs: arrowhead + drop shadows ---
    const defs = document.createElementNS(S, 'defs');

    const marker = document.createElementNS(S, 'marker');
    marker.setAttribute('id', 'fc-arrow'); marker.setAttribute('markerWidth', '7');
    marker.setAttribute('markerHeight', '5'); marker.setAttribute('refX', '6');
    marker.setAttribute('refY', '2.5'); marker.setAttribute('orient', 'auto');
    const ap = document.createElementNS(S, 'path');
    ap.setAttribute('d', 'M0,0 L7,2.5 L0,5 Z');
    ap.setAttribute('fill', arrowColor); marker.appendChild(ap); defs.appendChild(marker);

    const filter = document.createElementNS(S, 'filter');
    filter.setAttribute('id', 'fc-shadow'); filter.setAttribute('x', '-5%'); filter.setAttribute('y', '-10%');
    filter.setAttribute('width', '110%'); filter.setAttribute('height', '130%');
    const fe = document.createElementNS(S, 'feDropShadow');
    fe.setAttribute('dx', '0'); fe.setAttribute('dy', '1'); fe.setAttribute('stdDeviation', '1.5');
    fe.setAttribute('flood-color', isDark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.08)');
    filter.appendChild(fe); defs.appendChild(filter);
    svg.appendChild(defs);

    // --- Draw helpers ---
    // Horizontal bezier arrow: exits from right edge of source, enters left edge of target
    function drawHArrow(x1, y1, x2, y2) {
      var midX = (x1 + x2) / 2;
      var path = document.createElementNS(S, 'path');
      path.setAttribute('d', 'M' + x1 + ',' + y1 + ' C' + midX + ',' + y1 + ' ' + midX + ',' + y2 + ' ' + x2 + ',' + y2);
      path.setAttribute('stroke', arrowColor); path.setAttribute('stroke-width', '1.5');
      path.setAttribute('fill', 'none'); path.setAttribute('marker-end', 'url(#fc-arrow)');
      svg.appendChild(path);
    }

    // Card node: white bg + left accent bar
    function drawNode(n, accentColor, isSpecial) {
      var g = document.createElementNS(S, 'g');
      g.setAttribute('class', 'flowchart-node');
      if (n.nav) {
        g.style.cursor = 'pointer';
        g.addEventListener('click', function() {
          currentView = n.nav; currentDetail = null;
          expandedCategories[n.nav] = true; pushState(true); render();
        });
      }
      var rect = document.createElementNS(S, 'rect');
      rect.setAttribute('x', n.x); rect.setAttribute('y', n.y);
      rect.setAttribute('width', n.w); rect.setAttribute('height', n.h);
      rect.setAttribute('rx', nodeRx);
      rect.setAttribute('fill', isSpecial ? accentColor : bgCard);
      rect.setAttribute('stroke', isSpecial ? 'none' : clrBorder);
      rect.setAttribute('stroke-width', '1');
      rect.setAttribute('filter', 'url(#fc-shadow)');
      g.appendChild(rect);

      // No decorative accent bar — category color applied to label text only

      var hasCount = n.count !== undefined;
      // Category nodes: use accent color for label text; special nodes use white
      var textColor = isSpecial ? (n.fg || '#fff') : (accentColor || clrText);
      var offsetX = 0;
      var txt = document.createElementNS(S, 'text');
      txt.setAttribute('x', n.x + n.w / 2 + offsetX);
      txt.setAttribute('y', n.y + n.h / 2 + (hasCount ? -5 : 5));
      txt.setAttribute('text-anchor', 'middle'); txt.setAttribute('fill', textColor);
      txt.setAttribute('font-size', '13'); txt.setAttribute('font-weight', '600');
      txt.setAttribute('font-family', font); txt.textContent = n.label; g.appendChild(txt);

      if (hasCount) {
        var ct = document.createElementNS(S, 'text');
        ct.setAttribute('x', n.x + n.w / 2 + offsetX);
        ct.setAttribute('y', n.y + n.h / 2 + 12);
        ct.setAttribute('text-anchor', 'middle');
        ct.setAttribute('fill', isSpecial ? 'rgba(255,255,255,0.75)' : clrMuted);
        ct.setAttribute('font-size', '11'); ct.setAttribute('font-family', font);
        ct.textContent = n.count; g.appendChild(ct);
      }
      svg.appendChild(g);
    }

    // Per-group tint colors (bg + border), themed
    var groupTints = {
      context: {
        bg:     isDark ? 'rgba(37,99,235,0.12)'  : 'rgba(37,99,235,0.07)',
        border: isDark ? 'rgba(37,99,235,0.35)'  : 'rgba(37,99,235,0.22)',
        label:  isDark ? '#93c5fd'                : '#1d4ed8',
      },
      event: {
        bg:     isDark ? 'rgba(217,119,87,0.12)' : 'rgba(217,119,87,0.08)',
        border: isDark ? 'rgba(217,119,87,0.35)' : 'rgba(217,119,87,0.25)',
        label:  isDark ? '#fdba74'                : '#c2410c',
      },
      invoke: {
        bg:     isDark ? 'rgba(124,58,237,0.12)' : 'rgba(124,58,237,0.07)',
        border: isDark ? 'rgba(124,58,237,0.35)' : 'rgba(124,58,237,0.22)',
        label:  isDark ? '#c4b5fd'                : '#6d28d9',
      },
    };
    // User Prompt: stone-500 fill (more visible than border-strong)
    var promptFill = isDark ? '#57534e' : '#78716c';

    // --- Draw ---
    drawNode(promptNode, promptFill, true);

    // prompt → first group (right edge of prompt → left edge of group, at vertical centers)
    if (groups.length > 0) {
      drawHArrow(promptNode.x + promptNode.w, promptNode.y + promptNode.h / 2,
                 groups[0].x, groups[0].y + groups[0].h / 2);
    }

    groups.forEach((g, gi) => {
      var tint = groupTints[g.id] || { bg: bgPage, border: clrBorder };
      // Group container
      var grect = document.createElementNS(S, 'rect');
      grect.setAttribute('x', g.x); grect.setAttribute('y', g.y);
      grect.setAttribute('width', g.w); grect.setAttribute('height', g.h);
      grect.setAttribute('rx', groupRx); grect.setAttribute('fill', tint.bg);
      grect.setAttribute('stroke', tint.border); grect.setAttribute('stroke-width', '1.5');
      svg.appendChild(grect);

      var glabel = document.createElementNS(S, 'text');
      glabel.setAttribute('x', g.x + groupPad);
      glabel.setAttribute('y', g.y + 16);
      glabel.setAttribute('fill', tint.label || clrMuted);
      glabel.setAttribute('font-size', '9');
      glabel.setAttribute('font-weight', '600');
      glabel.setAttribute('letter-spacing', '0.07em');
      glabel.setAttribute('font-family', font);
      glabel.textContent = g.label.toUpperCase();
      svg.appendChild(glabel);

      g.children.forEach((c) => { drawNode(c, catColors[c.id] || clrAccent, false); });

      // Arrow to next group: right edge → left edge at vertical centers
      if (gi < groups.length - 1) {
        drawHArrow(g.x + g.w, g.y + g.h / 2,
                   groups[gi + 1].x, groups[gi + 1].y + groups[gi + 1].h / 2);
      }
    });

    // last group → output
    if (groups.length > 0) {
      var lg = groups[groups.length - 1];
      drawHArrow(lg.x + lg.w, lg.y + lg.h / 2,
                 outputNode.x, outputNode.y + outputNode.h / 2);
    }
    outputNode.fg = clrAccentFg;
    drawNode(outputNode, clrAccent, true);
  }

