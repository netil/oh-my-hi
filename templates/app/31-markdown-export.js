  // ── Simple Markdown renderer ──
  function renderMarkdown(md) {
    if (!md) return '';
    let html = escapeHtml(md);

    html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      let trimmed = code.trim();
      if (lang === 'json') return '<pre><code class="lang-json">' + syntaxHighlightJson(trimmed, true, true) + '</code></pre>';
      return '<pre><code>' + trimmed + '</code></pre>';
    });
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    html = html.replace(/^---$/gm, '<hr>');
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    // Markdown sources include externally-influenced text (memory files,
    // subagent prompts), so only safe URL schemes become live links:
    // http(s), mailto, and fragment/relative URLs. Anything else (e.g.
    // javascript:) renders as plain text. Control chars/whitespace are
    // stripped before the scheme check since browsers ignore them in URLs.
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, url) => {
      const href = url.trim();
      const scheme = (href.replace(/[\u0000-\u0020]/g, '').match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/) || [])[1];
      if (scheme && !/^(https?|mailto)$/i.test(scheme)) return text;
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
    });
    html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

    html = html.replace(/^(\|.+\|)\n(\|[-| :]+\|)\n((?:\|.+\|\n?)*)/gm, (_, header, sep, body) => {
      const ths = header.split('|').filter((c) => { return c.trim(); }).map((c) => { return '<th>' + c.trim() + '</th>'; }).join('');
      const rows = body.trim().split('\n').map((row) => {
        const tds = row.split('|').filter((c) => { return c.trim(); }).map((c) => { return '<td>' + c.trim() + '</td>'; }).join('');
        return '<tr>' + tds + '</tr>';
      }).join('');
      return '<table><thead><tr>' + ths + '</tr></thead><tbody>' + rows + '</tbody></table>';
    });

    html = html.replace(/^(\s*)[-*] (.+)$/gm, (_, indent, text) => {
      return '<li>' + text + '</li>';
    });
    html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');
    html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');

    html = html.split('\n').map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (/^<(h[1-4]|p|ul|ol|li|pre|blockquote|hr|table|thead|tbody|tr|th|td)/.test(trimmed)) return line;
      return '<p>' + trimmed + '</p>';
    }).join('\n');

    html = html.replace(/<p><\/p>/g, '');
    return html;
  }

  /** Format number with Intl.NumberFormat */
  let _numFmt = new Intl.NumberFormat(t('numLocale'));
  function fmtNum(n) {
    if (typeof n !== 'number') return String(n);
    return _numFmt.format(n);
  }
  function updateNumFmt() {
    _numFmt = new Intl.NumberFormat(t('numLocale'));
  }

  /**
   * Canonical number formatter — see docs/number-formatting.md for the rules.
   *   - Absolute value < 10,000 → Intl.NumberFormat (locale-aware thousands
   *     separator, keeps full precision for small numbers)
   *   - ≥ 10,000 → SI prefix (K / M / B). Decimal kept only when meaningful
   *     (e.g. 12.3K, but 12K instead of 12.0K)
   * This is the ONE function that should be used for every number the user
   * sees in the dashboard. Use fmtNum if you explicitly want no SI conversion
   * (rare — for IDs, versions, etc.), and fmtCost for currency.
   */
  function fmtCompact(n) {
    if (typeof n !== 'number' || !isFinite(n)) return String(n);
    const abs = Math.abs(n);
    if (abs < 1e4) return fmtNum(n);
    const sign = n < 0 ? '-' : '';
    const stripZero = (v) => v.toFixed(1).replace(/\.0$/, '');
    if (abs >= 1e9) return sign + stripZero(abs / 1e9) + 'B';
    if (abs >= 1e6) return sign + stripZero(abs / 1e6) + 'M';
    return sign + stripZero(abs / 1e3) + 'K';
  }

  /**
   * Canonical percent formatter.
   *   |n| >= 10  → integer (Math.round) + '%'
   *   |n| <  10  → 1 decimal + '%'
   *   sign preserved for negative values
   *   null / undefined / NaN → '0%'
   */
  function fmtPct(n) {
    if (n === null || n === undefined || (typeof n === 'number' && !isFinite(n))) return '0%';
    if (typeof n !== 'number' || isNaN(n)) return '0%';
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 10) return sign + Math.round(abs) + '%';
    return sign + abs.toFixed(1) + '%';
  }

  /**
   * Canonical duration formatter (ms → human-readable).
   * Hoisted from 3 local copies in renderTokensSession / renderSessionDetail
   * / renderCompareView.
   */
  function fmtDur(ms) {
    if (ms >= 3600000) return (ms / 3600000).toFixed(1) + t('unitHour');
    if (ms >= 60000) return (ms / 60000).toFixed(0) + t('unitMin');
    return (ms / 1000).toFixed(0) + 's';
  }

  /**
   * Canonical millisecond formatter (ms → human-readable, sub-second precision).
   * Hoisted from 2 local copies. The copy in renderRegressionCard (line ~7148)
   * used Math.round(ms) for the raw-ms branch; we adopt that here for correctness.
   */
  function fmtMs(ms) {
    if (ms >= 60000) return (ms / 60000).toFixed(1) + t('unitMin');
    if (ms >= 1000) return (ms / 1000).toFixed(1) + 's';
    return Math.round(ms) + 'ms';
  }

  function fmtCost(n) {
    if (n >= 1000) return '$' + fmtNum(Math.round(n));
    if (n >= 100) return '$' + n.toFixed(1);
    if (n >= 1) return '$' + n.toFixed(2);
    if (n >= 0.01) return '$' + n.toFixed(3);
    if (n > 0) return '<$0.01';
    return '$0.00';
  }

  // Claude model pricing per 1M tokens (USD).
  // Pricing table and cost formula live in templates/pricing.mjs (inlined
  // before this file by the build). Prices fetched from the Anthropic pricing
  // page at build time (DATA.modelPricing) overlay the fallback table; the
  // fallback's OpenAI/Codex entries persist since the Claude feed omits them.
  const MODEL_PRICING = Object.assign({}, PRICING_FALLBACK, DATA.modelPricing || {});

  function resolvePricingKey(model) {
    return pricingKeyFor(model, MODEL_PRICING);
  }

  function calcEntryCost(entry) {
    return entryCost(entry, MODEL_PRICING);
  }

  // ── Usage export (CSV / JSON) ──
  // Client-side export of the currently filtered token entries via Blob +
  // anchor click — works on file:// and static hosting, no server required.
  // serve.mjs produces the same rows at /api/usage?format=csv|json for
  // scripting use; keep columns and escaping in sync with scripts/export.mjs.
  const EXPORT_COLUMNS = [
    'timestamp', 'scope', 'sessionId', 'model', 'context', 'contextName',
    'inputTokens', 'outputTokens', 'cacheRead', 'cacheWrite', 'cost',
  ];

  /** RFC 4180 field escaping: quote when the value contains `"`, `,`, CR or LF. */
  function csvEscape(value) {
    if (value == null) return '';
    const s = String(value);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildUsageExportRows(entries) {
    return entries.map((e) => {
      const ts = Number(e.timestamp) || new Date(e.timestamp).getTime();
      return {
        timestamp: ts > 0 ? new Date(ts).toISOString() : '',
        scope: currentScope,
        sessionId: e.sessionId || '',
        model: e.model || '',
        context: e.context || '',
        contextName: e.contextName || '',
        inputTokens: e.rawInput || 0,
        outputTokens: e.outputTokens || 0,
        cacheRead: e.cacheRead || 0,
        cacheWrite: e.cacheCreation || 0,
        cost: Math.round(calcEntryCost(e) * 1e6) / 1e6,
      };
    });
  }

  function usageRowsToCsv(rows) {
    const lines = [EXPORT_COLUMNS.map(csvEscape).join(',')];
    rows.forEach((row) => {
      lines.push(EXPORT_COLUMNS.map((c) => csvEscape(row[c])).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  function exportUsageData(format) {
    const usage = getUsage();
    const days = customDateRange ? 0 : currentPeriod;
    const entries = filterByPeriod(usage.tokenEntries || [], 'timestamp', days);
    const rows = buildUsageExportRows(entries);
    const isCsv = format === 'csv';
    const body = isCsv ? usageRowsToCsv(rows) : JSON.stringify(rows, null, 2);
    const now = new Date();
    const stamp = String(now.getFullYear())
      + String(now.getMonth() + 1).padStart(2, '0')
      + String(now.getDate()).padStart(2, '0');
    const blob = new Blob([body], { type: isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = 'oh-my-hi-usage-' + stamp + '.' + (isCsv ? 'csv' : 'json');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { URL.revokeObjectURL(href); }, 1000);
  }

  function renderExportButtons() {
    return '<div class="export-actions" title="' + escapeHtml(t('exportTooltip')) + '">'
      + '<button type="button" class="export-btn" data-export="csv">⬇ ' + t('exportCsv') + '</button>'
      + '<button type="button" class="export-btn" data-export="json">⬇ ' + t('exportJson') + '</button>'
      + '</div>';
  }

  // F2: Efficiency aggregation over tokenEntries.
  // Returns per-item stats for a given context type ('skill' or 'agent').
  // Cached per scope/entries-reference to avoid recomputing across renders.
  let _efficiencyCache = null;
  function computeEfficiencyMap(contextType) {
    const usage = getUsage();
    const entries = usage.tokenEntries || [];
    if (!_efficiencyCache || _efficiencyCache.entries !== entries) {
      _efficiencyCache = { entries, skill: null, agent: null };
    }
    if (_efficiencyCache[contextType]) return _efficiencyCache[contextType];
    const map = {};
    let totalContextCost = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.context !== contextType) continue;
      const name = e.contextName || 'unknown';
      const row = map[name] || (map[name] = {
        name, callCount: 0, totalInput: 0, totalOutput: 0, totalCache: 0, totalCost: 0,
      });
      row.callCount += 1;
      row.totalInput += (e.rawInput || 0);
      row.totalOutput += (e.outputTokens || 0);
      row.totalCache += (e.cacheRead || 0) + (e.cacheCreation || 0);
      const c = calcEntryCost(e);
      row.totalCost += c;
      totalContextCost += c;
    }
    const result = { map, totalCost: totalContextCost };
    _efficiencyCache[contextType] = result;
    return result;
  }

  /** Top N names (by totalCost) within a context type, optionally restricted
   *  to a whitelist (e.g. names that appear in the user's item list). */
  function topCostContributors(contextType, n, whitelist) {
    const { map } = computeEfficiencyMap(contextType);
    const wl = whitelist && whitelist.length ? new Set(whitelist) : null;
    return Object.values(map)
      .filter((r) => r.totalCost > 0 && (!wl || wl.has(r.name)))
      .sort((a, b) => b.totalCost - a.totalCost)
      .slice(0, n)
      .map((r) => r.name);
  }

  function localizeDocsUrl(url) {
    if (!url) return url;
    // docs.anthropic.com/en/docs/ → /{lang}/docs/
    // code.claude.com/docs/en/   → /docs/{lang}/
    return url.replace('/en/docs/', '/' + currentLang + '/docs/')
              .replace('/docs/en/', '/docs/' + currentLang + '/');
  }

  function docsLinkHtml(url) {
    if (!url) return '';
    return '<br><a href="' + localizeDocsUrl(url) + '" target="_blank" class="docs-link">📖 ' + t('viewOfficialDocs') + '</a>';
  }

  function escapeHtml(text) {
    let map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return text.replace(/[&<>"']/g, (c) => { return map[c]; });
  }

  // Memory type badge: the type comes from user-authored frontmatter, so escape
  // the label and only let known types into the class attribute.
  const MEMORY_TYPES = ['user', 'feedback', 'project', 'reference'];
  function memoryTypeBadge(type) {
    const mtype = String(type || 'reference');
    const cls = MEMORY_TYPES.indexOf(mtype) !== -1 ? ' badge-type-' + mtype : '';
    return '<span class="badge' + cls + '">' + escapeHtml(mtype) + '</span>';
  }

  // ── Data range helpers ──
  function getDataDateRange() {
    const usage = getUsage();
    // tokenEntries is the canonical activity source and the only one Codex
    // populates (its skills/agents live in the structure catalog, not usage) —
    // include it so the all-time range shows for every provider. Single-pass
    // min/max avoids sorting large token arrays on each render.
    const sources = [usage.tokenEntries, usage.commands, usage.skills, usage.agents, usage.promptStats, usage.latencyEntries];
    let min = Infinity, max = -Infinity;
    for (const arr of sources) {
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const ts = new Date(arr[i].timestamp).getTime();
        if (!Number.isFinite(ts)) continue;
        if (ts < min) min = ts;
        if (ts > max) max = ts;
      }
    }
    if (min === Infinity) return null;
    return { start: new Date(min), end: new Date(max) };
  }

  function getPeriodLabel() {
    if (customDateRange) {
      return formatDate(customDateRange.start.toISOString()) + ' ~ ' + formatDate(customDateRange.end.toISOString());
    }
    if (currentPeriod === 0) {
      let range = getDataDateRange();
      if (range) return formatDate(range.start.toISOString()) + ' ~ ' + formatDate(range.end.toISOString());
      return t('all');
    }
    return currentPeriod + 'd';
  }

