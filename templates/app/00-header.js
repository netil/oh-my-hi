'use strict';

// Claim a stable tab name so /open launcher can reuse this tab via window.open(url, name)
window.name = 'oh-my-hi';

/* =============================================================================
 * oh-my-hi dashboard client script (browser bundle), split into fragments
 * -----------------------------------------------------------------------------
 * templates/app/*.js are NOT standalone files. scripts/app-source.mjs joins
 * them in filename order (00-, 10-, ...) into one classic script that is
 * injected into dashboard.html at build time, so every fragment shares one
 * top-level scope. Each fragment uses names defined in the others, so do not
 * lint or load one alone. This file must stay first: it holds 'use strict'.
 * There are no ESM exports.
 * Helper modules from templates/*.mjs (INLINED_MODULE_FILES in
 * scripts/app-source.mjs) are stripped of `export` and prepended by
 * scripts/generate-dashboard.mjs.
 *
 * Table of contents (search the marker to jump):
 *
 *   // ── Data state ──                    DATA object + tryApiInit()
 *   // ── i18n ──                          t(), locales, numLocale
 *   // ── Dark mode ──                     theme toggle + bb dark CSS swap
 *   // ── Constants ──                     CATEGORIES, color maps
 *   // ── State ──                         currentScope/View/Detail, ui flags
 *   // ── DOM refs ──                      sidebarNav, content, searchInput
 *   // ── Init ──                          init(), theme/help/lang buttons
 *   // ── History / Hash ──                pushState, applyHash routing
 *   // ── Data helpers ──                  getScopeData, getItems, countUsage
 *   // ── Date formatting ──               formatDate, relativeTime, fmtNum
 *   // ── Simple Markdown renderer ──      renderMarkdown + fmtCompact/fmtCost
 *   // ── Data range helpers ──            computeDateRange
 *   // ── Render orchestration ──          render(), renderContent()
 *   // ── Sidebar rendering ──             renderSidebar, category cap logic
 *   // ── Content rendering ──             dispatch by currentView
 *   // ── Period filter with calendar ──   left-panel period buttons
 *   // ── Calendar Picker ──               custom date range overlay
 *   // ── Tokens page ──                   #tokens root
 *   // ── Tokens: Cost sub-page ──         #tokens-cost
 *   // ── Tokens: Cache sub-page ──        #tokens-cache
 *   // ── Tokens: Prompt sub-page ──       #tokens-prompt
 *   // ── Tokens: Session sub-page ──      #tokens-session + session detail
 *   // ── Overview page ──                 #overview
 *   // ── Charts (billboard.js) ──         drawTokenTrendChart, drawRotatedBar…
 *   // ── Insights ──                      renderInsights cards
 *   // ── Help page ──                     #help
 *   // ── Structure page ──                #structure
 *   // ── Flowchart (hierarchical) ──      drawFlowchart SVG builder
 *   // ── Context Window Explorer ──       #context (example + session modes)
 *   // ── Category overview page ──        #{category}
 *   // ── Detail views ──                  #{category}/{name}
 *   // ── Detail-page helpers ──           filePathBlock, descriptionBlock…
 *   // ── Content action binding ──        delegated click handlers
 *   // ── Data staleness check ──          update banner trigger
 *   // ── Partial data banner ──           progressive first-run UX
 *   // ── New-data banner ──               firstRun dismiss
 *   // ── Boot ──                          tryApiInit() → init() entry point
 * ========================================================================== */

