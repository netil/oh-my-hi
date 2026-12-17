  // ── Content action binding ──
  function bindContentActions() {
    // Usage export buttons (CSV / JSON)
    content.querySelectorAll('[data-export]').forEach((el) => {
      el.addEventListener('click', () => { exportUsageData(el.dataset.export); });
    });
    content.querySelectorAll('[data-action="goto-detail"]').forEach((el) => {
      el.addEventListener('click', () => {
        const cat = el.dataset.category;
        const name = el.dataset.name;
        if (cat && name) {
          currentView = cat;
          currentDetail = { category: cat, name: name };
          expandedCategories[cat] = true;
          pushState(true);
          render();
        }
      });
    });
    // Session row click
    content.querySelectorAll('.session-row').forEach((el) => {
      el.addEventListener('click', () => {
        currentView = 'session';
        currentSessionId = el.dataset.sessionId;
        currentDetail = null;
        expandedCategories._tokens = true;
        pushState(true);
        render();
      });
    });
    // Anomaly row click → tokens page filtered to that single day.
    // Reuses the calendar-picker custom range path (customDateRange +
    // currentPeriod = -1), so no new drill-down infrastructure is needed.
    content.querySelectorAll('[data-action="goto-anomaly-day"]').forEach((el) => {
      el.addEventListener('click', () => {
        const dk = el.dataset.date;
        if (!dk) return;
        const p = dk.split('-').map((x) => parseInt(x, 10));
        customDateRange = {
          start: new Date(p[0], p[1] - 1, p[2]),
          end: new Date(p[0], p[1] - 1, p[2], 23, 59, 59)
        };
        currentPeriod = -1;
        localStorage.setItem('harness-period', String(currentPeriod));
        currentView = 'tokens';
        currentDetail = null;
        expandedCategories._tokens = true;
        pushState(true);
        render();
        // API mode: refetch usage for the selected day.
        if (DATA._apiMode) {
          const range = computeCurrentPeriodRange();
          if (range) {
            fetchUsageForPeriod(currentScope, range.from, range.to).then((ok) => {
              if (ok) render();
            });
          }
        }
      });
    });
    // F5: Regression banner insight → navigate to sub-page
    content.querySelectorAll('[data-action="nav-view"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const view = el.dataset.view;
        if (!view) return;
        currentView = view;
        currentDetail = null;
        if (view === 'tokens-cost' || view === 'tokens-cache' || view === 'tokens-prompt' || view === 'tokens-session' || view === 'tokens') {
          expandedCategories._tokens = true;
        }
        pushState(true);
        render();
      });
    });
    // Bookmark toggle
    content.querySelectorAll('[data-action="toggle-bookmark"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        var sid = el.dataset.sessionId;
        if (!sid) return;
        var map = _loadBm();
        map = toggleStar(map, sid);
        _saveBm(map);
        var starred = map[sid] && map[sid].starred;
        el.classList.toggle('active', starred);
        el.title = starred ? t('bmUnstar') : t('bmStar');
      });
    });
    // Bookmark tag input
    content.querySelectorAll('[data-action="set-tags"]').forEach((el) => {
      var handler = function() {
        var sid = el.dataset.sessionId;
        if (!sid) return;
        var tags = el.value.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
        var map = _loadBm();
        map = setTags(map, sid, tags);
        _saveBm(map);
      };
      el.addEventListener('blur', handler);
      el.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); handler(); } });
    });
    // Bookmark filter
    content.querySelectorAll('[data-action="filter-bookmarks"]').forEach((el) => {
      el.addEventListener('click', () => {
        var filter = el.dataset.filter;
        _bmFilter = filter || 'all';
        skipScrollReset = true;
        renderContent();
        skipScrollReset = false;
      });
    });
    // Health factor help tooltip
    content.querySelectorAll('.health-factor-help[data-tooltip]').forEach((el) => {
      let tipEl = null;
      el.addEventListener('mouseenter', () => {
        tipEl = document.createElement('div');
        tipEl.className = 'health-factor-tooltip';
        tipEl.textContent = el.dataset.tooltip;
        document.body.appendChild(tipEl);
        const r = el.getBoundingClientRect();
        const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
        let left = r.left + (r.width - tw) / 2;
        let top = r.top - th - 6;
        if (left < 4) left = 4;
        if (left + tw > window.innerWidth - 4) left = window.innerWidth - 4 - tw;
        if (top < 4) top = r.bottom + 6;
        tipEl.style.left = left + 'px';
        tipEl.style.top = top + 'px';
      });
      el.addEventListener('mouseleave', () => {
        if (tipEl) { tipEl.remove(); tipEl = null; }
      });
    });
    // Team member toggle
    content.querySelectorAll('.team-member-toggle').forEach((el) => {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        let idx = el.dataset.memberIdx;
        let detail = document.getElementById('team-member-' + idx);
        const chevron = el.querySelector('.chevron');
        if (detail) {
          const open = detail.style.display !== 'none';
          detail.style.display = open ? 'none' : 'block';
          if (chevron) chevron.textContent = open ? '▶' : '▼';
        }
      });
    });
  }

  // ── Data staleness check (once on load) ──
  var _updateBannerShown = false;

  function checkDataVersion() {
    // Only works with HTTP (local server / index.html), not file://
    if (location.protocol === 'file:') return;
    fetch('./version.json?' + Date.now()).then(r => r.json()).then(v => {
      if (!v || !v.generatedAt) return;
      if (v.generatedAt !== DATA.generatedAt && !_updateBannerShown) {
        _updateBannerShown = true;
        showUpdateBanner();
      }
    }).catch(() => {});
  }

  // Poll every 30 s so the banner appears after --data-only auto-refresh
  function startVersionPolling() {
    if (location.protocol === 'file:') return;
    setInterval(checkDataVersion, 30000);
  }

  function showUpdateBanner() {
    // Remove partial banner if still present — update banner supersedes it
    var partial = document.querySelector('.partial-banner');
    if (partial) partial.remove();
    var banner = document.createElement('div');
    banner.className = 'update-banner';
    var msg = document.createElement('span');
    msg.textContent = t('updateBannerMsg');
    var refreshBtn = document.createElement('button');
    refreshBtn.textContent = t('updateBannerRefresh');
    refreshBtn.onclick = function () { location.reload(); };
    var closeBtn = document.createElement('button');
    closeBtn.textContent = t('close');
    closeBtn.onclick = function () { banner.remove(); };
    banner.appendChild(msg);
    banner.appendChild(refreshBtn);
    banner.appendChild(closeBtn);
    document.body.prepend(banner);
  }

  // ── Partial data banner ──
  function showPartialBanner() {
    if (!DATA._partial) return;
    const banner = document.createElement('div');
    banner.className = 'partial-banner';
    banner.innerHTML = '<span class="partial-spinner"></span><span>' + t('partialBannerMsg') + '</span>';
    document.body.prepend(banner);
  }

  // ── New-data banner ──
  function showFirstRunBanner() {
    // Only show when the server explicitly marks this as the first full history collection.
    // Subsequent /omh runs regenerate data but do not set _firstRun, so this banner
    // does not appear on every refresh after a data update.
    if (!DATA._firstRun) return;
    const current = DATA.generatedAt;
    if (!current) return;
    // Use URL ?seen=<generatedAt> to track "already shown" state across tab duplicates.
    const params = new URLSearchParams(location.search);
    if (params.get('seen') === current) return;
    params.set('seen', current);
    try { history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash); } catch (e) { /* ignore */ }
    const dr = DATA._dateRange;
    let dateStr = '';
    if (dr && dr.from && dr.to) {
      const fmt = d => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
      dateStr = ' · ' + fmt(dr.from) + ' – ' + fmt(dr.to);
    }
    const banner = document.createElement('div');
    banner.className = 'firstrun-banner';
    banner.innerHTML = '<span>' + t('firstRunBannerMsg') + dateStr + '</span>'
      + '<button class="firstrun-close" onclick="this.parentElement.remove()" title="' + t('close') + '">✕</button>';
    document.body.prepend(banner);
    setTimeout(() => {
      banner.classList.add('firstrun-banner--hiding');
      const removeBanner = () => { if (banner.isConnected) banner.remove(); };
      banner.addEventListener('transitionend', removeBanner, { once: true });
      setTimeout(removeBanner, 500); // fallback if transitionend doesn't fire
    }, 3000);
  }

  // ── Boot ──
  tryApiInit().then(() => {
    init();
    render();
    showPartialBanner();
    showFirstRunBanner();
    checkDataVersion();
    startVersionPolling();
  }).catch(() => {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
      overlay.innerHTML = '<div style="text-align:center"><div style="font-size:2rem;margin-bottom:.5rem">⚠️</div><div style="color:#dc2626">Could not connect to oh-my-hi server.<br>Run <code>/omh</code> to start it.</div></div>';
    }
  });
