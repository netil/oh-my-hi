  // ── Init ──
  function init() {
    // Resolve the tool filter to a concrete tool (no 'all'): keep a still-valid
    // stored value, else the current scope's tool, else the first tool present.
    const _provs = availableProviders();
    if (_provs.indexOf(currentProvider) === -1) {
      currentProvider = _provs.indexOf(scopeProvider(currentScope)) !== -1
        ? scopeProvider(currentScope)
        : (_provs[0] || 'claude');
    }
    renderProviderFilter();
    populateScopeSelect();
    scopeSelect.addEventListener('change', onScopeChange);
    searchInput.addEventListener('input', onSearchInput);
    updateSearchPlaceholder();

    // Logo click → overview
    document.getElementById('sidebar-logo').addEventListener('click', () => {
      currentView = 'overview';
      currentDetail = null;
      pushState(true);
      render();
      content.scrollTop = 0;
    });

    // Dark mode toggle
    const themeBtn = document.createElement('button');
    themeBtn.id = 'theme-toggle';
    themeBtn.className = 'theme-btn';
    themeBtn.title = 'Toggle dark mode';
    themeBtn.textContent = document.body.classList.contains('dark') ? '☀️' : '🌙';
    themeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isDark = document.body.classList.toggle('dark');
      localStorage.setItem('harness-theme', isDark ? 'dark' : 'light');
      themeBtn.textContent = isDark ? '☀️' : '🌙';
      // Toggle billboard.js dark theme — swaps a <style> block. The chart SVGs
      // restyle via CSS on the next paint, no regeneration needed.
      setBbDarkTheme(isDark);
      // Most pages are purely CSS-themed, so a full renderContent() rebuild is
      // wasted work (DOM churn, chart regen, scroll save/restore flicker).
      // Only these views compute theme-dependent values in JS and need a
      // rebuild to pick up the new theme:
      //   - overview: drawDonutChart uses getComputedStyle to resolve CSS var colors
      //   - structure: flowchart uses hardcoded hex colors that look wrong in
      //                the opposite theme and need re-render for correct swap
      // context is NOT in this list: all colors are now CSS-variable driven
      // and the floatTip re-applies its theme at show time, so no rebuild needed.
      const THEME_REBUILD_VIEWS = { overview: 1, structure: 1 };
      if (THEME_REBUILD_VIEWS[currentView] && !currentDetail) {
        const scrollPos = content.scrollTop;
        skipScrollReset = true;
        renderContent();
        skipScrollReset = false;
        requestAnimationFrame(function () { content.scrollTop = scrollPos; });
      }
    });

    // Help button
    const helpBtn = document.createElement('button');
    helpBtn.className = 'theme-btn';
    helpBtn.title = t('help');
    helpBtn.textContent = '❓';
    helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      currentView = 'help';
      currentDetail = null;
      pushState(true);
      render();
    });

    // Place theme toggle + help button in sidebar logo
    const logoEl = document.getElementById('sidebar-logo');
    const logoMainEl = logoEl ? logoEl.querySelector('.sidebar-logo-main') : null;
    const inlineToggle = document.getElementById('sidebar-toggle');
    if (logoMainEl) {
      if (inlineToggle) {
        logoMainEl.insertBefore(themeBtn, inlineToggle);
        logoMainEl.insertBefore(helpBtn, inlineToggle);
      } else {
        logoMainEl.appendChild(themeBtn);
        logoMainEl.appendChild(helpBtn);
      }
    }

    // Language toggle
    const langGroup = document.getElementById('lang-toggle-group');
    if (langGroup) {
      updateLangToggle();
      langGroup.addEventListener('click', (e) => {
        e.stopPropagation();
        const btn = e.target.closest('.lang-btn');
        if (!btn) return;
        let lang = btn.dataset.lang;
        if (lang && lang !== currentLang) {
          currentLang = lang;
          localStorage.setItem('harness-lang', currentLang);
          document.documentElement.lang = currentLang;
          updateNumFmt();
          updateLangToggle();
          updateSearchPlaceholder();
          const scrollPos = content.scrollTop;
          skipScrollReset = true;
          render();
          skipScrollReset = false;
          requestAnimationFrame(() => { content.scrollTop = scrollPos; });
        }
      });
    }

    // Browser history. Always re-derive the full route from the hash —
    // e.state only carries view/detail, not currentSessionId, compare
    // session IDs or contextSubPath, so trusting it restores wrong pages.
    // applyHash() is side-effect free w.r.t. history (no push/replace).
    window.addEventListener('popstate', () => {
      if (!window.location.hash) {
        currentView = 'overview';
        currentDetail = null;
      }
      applyHash();
      render();
    });

    // Dev build badge
    if (DATA._devBuild) {
      const badge = document.createElement('div');
      badge.className = 'dev-build-badge';
      badge.textContent = 'DEV BUILD';
      document.body.appendChild(badge);
    }

    initSidebarCollapse();

    // Wire unified tooltip for content area heatmap cells.
    // Health-factor-help elements have their own tooltip binding in
    // bindContentActions and are intentionally excluded here to avoid conflicts.
    bindDelegatedTooltips(content, '.heatmap-cell[data-tooltip], .ov-heat-cell[data-tooltip]');

    // Sidebar containers persist across re-renders (only their innerHTML is
    // replaced), so their delegated listeners are bound once here rather than in
    // renderSidebar()/renderSidebarPeriod(), which would stack a copy per render.
    const sidebarPeriodEl = document.getElementById('sidebar-period');
    if (sidebarPeriodEl) bindDelegatedTooltips(sidebarPeriodEl);
    // Keyboard: Enter/Space activates toggle-category items (which are non-anchor)
    sidebarNav.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const navItemEl = e.target.closest('[data-action]');
      if (!navItemEl) return;
      const action = navItemEl.dataset.action;
      if (action === 'toggle-category') {
        e.preventDefault();
        navItemEl.click();
      }
    });

    // Apply initial hash
    if (window.location.hash) {
      applyHash();
    }

    render();
    pushState(false);
  }

  // ── Sidebar collapse ──
  function initSidebarCollapse() {
    if (sidebarCollapsed) document.body.classList.add('sidebar-collapsed');

    function onToggleClick(e) {
      e.stopPropagation();
      sidebarAutoCollapsed = false;
      sidebarCollapsed = !sidebarCollapsed;
      localStorage.setItem('harness-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
      document.body.classList.toggle('sidebar-collapsed', sidebarCollapsed);
      removeNavTooltips();
    }
    document.getElementById('sidebar-toggle')?.addEventListener('click', onToggleClick);
    document.querySelector('.sidebar-toggle-collapsed')?.addEventListener('click', onToggleClick);

    const mql = window.matchMedia('(max-width: 1100px)');
    function onBreakpoint(e) {
      if (e.matches) {
        sidebarAutoCollapsed = true;
        document.body.classList.add('sidebar-collapsed');
      } else {
        sidebarAutoCollapsed = false;
        document.body.classList.toggle('sidebar-collapsed', sidebarCollapsed);
      }
      removeNavTooltips();
    }
    mql.addEventListener('change', onBreakpoint);
    onBreakpoint(mql);
    initMobileDrawer();
  }

  // ── Mobile off-canvas drawer ──
  function initMobileDrawer() {
    const hamburger = document.getElementById('mobile-hamburger');
    const backdrop = document.getElementById('mobile-backdrop');
    if (!hamburger || !backdrop) return;

    function openDrawer() {
      document.body.classList.add('mobile-nav-open');
      hamburger.setAttribute('aria-expanded', 'true');
      hamburger.setAttribute('aria-label', t('mobileMenuOpen'));
    }

    function closeDrawer() {
      document.body.classList.remove('mobile-nav-open');
      hamburger.setAttribute('aria-expanded', 'false');
      hamburger.setAttribute('aria-label', t('mobileMenuOpen'));
    }

    hamburger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (document.body.classList.contains('mobile-nav-open')) {
        closeDrawer();
      } else {
        openDrawer();
      }
    });

    backdrop.addEventListener('click', closeDrawer);

    // Auto-close drawer after a nav item is tapped
    sidebarNav.addEventListener('click', (e) => {
      const navEl = e.target.closest('[data-action="nav"], [data-action="detail"]');
      if (navEl && window.matchMedia('(max-width: 768px)').matches) {
        closeDrawer();
      }
    });
  }

  // ── Unified tooltip ──
  // One shared element, reused for all tooltip triggers (collapsed sidebar nav
  // items with data-label, period buttons with data-tooltip, heatmap cells with
  // data-tooltip). Replaces the old .nav-tooltip and .period-tooltip JS systems.
  let _sharedTipEl = null;
  let _sharedTipTarget = null;

  function _getSharedTip() {
    if (!_sharedTipEl) {
      _sharedTipEl = document.createElement('div');
      _sharedTipEl.className = 'nav-tooltip';
      _sharedTipEl.id = 'shared-tooltip';
      _sharedTipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(_sharedTipEl);
    }
    return _sharedTipEl;
  }

  function showSharedTooltip(text, anchorEl, position) {
    if (!text) return;
    const tip = _getSharedTip();
    tip.textContent = text;
    tip.style.display = 'block';
    tip.removeAttribute('hidden');
    _sharedTipTarget = anchorEl;
    if (anchorEl) anchorEl.setAttribute('aria-describedby', 'shared-tooltip');

    const rect = anchorEl.getBoundingClientRect();
    const tipW = tip.offsetWidth;
    const tipH = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left, top;
    if (position === 'right') {
      const sidebarEl = document.querySelector('.sidebar');
      const sidebarRight = sidebarEl ? sidebarEl.getBoundingClientRect().right : 52;
      left = sidebarRight + 8;
      top = rect.top + rect.height / 2 - tipH / 2;
    } else {
      // Default: above the element, horizontally centered
      left = rect.left + (rect.width - tipW) / 2;
      top = rect.top - tipH - 4;
    }
    // Clamp within viewport
    if (left < 4) left = 4;
    if (left + tipW > vw - 4) left = vw - 4 - tipW;
    if (top < 4) top = rect.bottom + 4; // flip below if no room above

    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function hideSharedTooltip(anchorEl) {
    if (_sharedTipEl) {
      _sharedTipEl.style.display = 'none';
    }
    if (anchorEl) anchorEl.removeAttribute('aria-describedby');
    _sharedTipTarget = null;
  }

  function removeNavTooltips() {
    // Hide the shared tooltip (legacy callers still call this)
    hideSharedTooltip(_sharedTipTarget);
  }

  function bindNavTooltips() {
    sidebarNav.querySelectorAll('.nav-item[data-label]').forEach((item) => {
      // Keep a local tipEl reference so the test assertion on click cleanup passes
      let tipEl = null;
      item.addEventListener('mouseenter', () => {
        if (!document.body.classList.contains('sidebar-collapsed')) return;
        const label = item.dataset.label;
        if (!label) return;
        tipEl = _sharedTipEl || _getSharedTip();
        showSharedTooltip(label, item, 'right');
      });
      item.addEventListener('focusin', () => {
        if (!document.body.classList.contains('sidebar-collapsed')) return;
        const label = item.dataset.label;
        if (!label) return;
        tipEl = _sharedTipEl || _getSharedTip();
        showSharedTooltip(label, item, 'right');
      });
      item.addEventListener('mouseleave', () => {
        if (tipEl) { hideSharedTooltip(item); tipEl = null; }
      });
      item.addEventListener('focusout', () => {
        if (tipEl) { hideSharedTooltip(item); tipEl = null; }
      });
      item.addEventListener('click', () => {
        if (tipEl) { tipEl.remove(); tipEl = null; }
      });
    });
  }

  // bindDelegatedTooltips: wire unified JS tooltip to all [data-tooltip] elements
  // in a container. Pass an optional CSS selector to restrict which elements are
  // handled (useful to avoid double-firing with legacy per-element tooltip code).
  function bindDelegatedTooltips(container, selector) {
    selector = selector || '[data-tooltip]';
    container.addEventListener('mouseenter', (e) => {
      const el = e.target.closest(selector);
      if (!el || !container.contains(el)) return;
      if (el.classList.contains('active')) return;
      const tip = el.dataset.tooltip;
      if (!tip) return;
      showSharedTooltip(tip, el, 'above');
    }, true);
    container.addEventListener('focusin', (e) => {
      const el = e.target.closest(selector);
      if (!el || !container.contains(el)) return;
      if (el.classList.contains('active')) return;
      const tip = el.dataset.tooltip;
      if (!tip) return;
      showSharedTooltip(tip, el, 'above');
    }, true);
    container.addEventListener('mouseleave', (e) => {
      const el = e.target.closest(selector);
      if (el && container.contains(el)) hideSharedTooltip(el);
    }, true);
    container.addEventListener('focusout', (e) => {
      const el = e.target.closest(selector);
      if (el && container.contains(el)) hideSharedTooltip(el);
    }, true);
  }

  function updateSearchPlaceholder() {
    searchInput.placeholder = t('searchPlaceholder');
    const scopeLabel = document.querySelector('.scope-label');
    if (scopeLabel) scopeLabel.textContent = t('scopeLabel');
    const tagline = document.getElementById('sidebar-logo-tagline');
    if (tagline) tagline.textContent = t('tagline');
  }

  function updateLangToggle() {
    const group = document.getElementById('lang-toggle-group');
    if (!group) return;
    // Re-read from DATA in API mode (systemLocale may not be set at module init time)
    const activeLocale = (DATA.systemLocale || '').substring(0, 2) || systemLocale;
    if (activeLocale !== systemLocale) systemLocale = activeLocale;
    group.querySelectorAll('.lang-btn').forEach((btn) => {
      if (btn.dataset.lang === currentLang) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  // ── History / Hash ──
  function getHash() {
    if (currentView === 'compare' && _compareSessionA && _compareSessionB) {
      return '#compare/' + encodeURIComponent(_compareSessionA) + '/' + encodeURIComponent(_compareSessionB);
    }
    if (currentView === 'session' && currentSessionId) {
      return '#session/' + encodeURIComponent(currentSessionId);
    }
    if (currentView === 'context' && contextSubPath) {
      return '#context/' + encodeURIComponent(contextSubPath);
    }
    if (currentDetail) {
      return '#' + currentDetail.category + '/' + encodeURIComponent(currentDetail.name);
    }
    return '#' + currentView;
  }

  function pushState(addToHistory) {
    let hash = getHash();
    const state = { view: currentView, detail: currentDetail };
    if (addToHistory !== false) {
      history.pushState(state, '', hash);
    } else {
      history.replaceState(state, '', hash);
    }
  }

  // Compare state — holds two session IDs for the compare view
  var _compareSessionA = null;
  var _compareSessionB = null;

  function applyHash() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    let parts = hash.split('/');
    let view = parts[0];
    if (view === 'compare' && parts.length >= 3) {
      currentView = 'compare';
      _compareSessionA = decodeURIComponent(parts[1]);
      _compareSessionB = decodeURIComponent(parts.slice(2).join('/'));
      currentDetail = null;
      return;
    }
    if (view === 'context') {
      currentView = 'context';
      currentDetail = null;
      pendingContextSid = parts.length > 1 ? decodeURIComponent(parts.slice(1).join('/')) : null;
      contextSubPath = pendingContextSid || '';
      return;
    }
    // Any other view → reset context sub-path so returning to #context doesn't stick
    if (view !== 'context') contextSubPath = '';
    if (view === 'session' && parts.length > 1) {
      currentView = 'session';
      currentSessionId = decodeURIComponent(parts.slice(1).join('/'));
      currentDetail = null;
      expandedCategories._tokens = true;
    } else if (parts.length > 1) {
      let name = decodeURIComponent(parts.slice(1).join('/'));
      currentView = view;
      currentDetail = { category: view, name: name };
      expandedCategories[view] = true;
    } else if (view === 'insights') {
      currentView = 'insights';
      currentDetail = null;
    } else if (view === 'overview' || view === 'structure' || view === 'context' || view === 'tokens' || view === 'tokens-cost' || view === 'tokens-cache' || view === 'tokens-prompt' || view === 'tokens-session' || view === 'tokens-analysis' || view === 'breakdown' || view === 'help') {
      currentView = view === 'tokens-analysis' ? 'tokens-prompt' : view;
      currentDetail = null;
      if (view.startsWith('tokens') || view === 'breakdown') expandedCategories._tokens = true;
    } else {
      // Check if it's a category key
      const isCat = CATEGORIES.some((c) => { return c.key === view; });
      if (isCat) {
        currentView = view;
        currentDetail = null;
        expandedCategories[view] = true;
      }
    }
  }

