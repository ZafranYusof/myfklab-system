/* ============================================================================
   MyFKLab — INTERACTION WIRING
   ----------------------------------------------------------------------------
   Binds the generic primitives in interaction.js to this app's actual markup.
   Deliberately additive: every existing function (show, toggleSidebar,
   showProfileTab, confirmAction…) is wrapped, never replaced, so behaviour is
   identical if this file fails to load.

   Load order: after navigation.js + module scripts, before bootstrap.js.
   ============================================================================ */

(function () {
  'use strict';

  if (!window.ix) return;

  var doc = document;
  var wired = false;

  /* The app is a SPA: the authenticated shell does not exist at DOMContentLoaded.
     Wire once when it appears, and re-check on every view change so late
     renders (tables, new panels) get the same treatment. */
  function boot() {
    if (wired) { rebind(); return; }
    if (!doc.querySelector('.nav') || !doc.getElementById('appSidebar')) return;
    wired = true;
    wire();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* The authenticated shell is in the static HTML (.nav and #appSidebar both
     exist at parse time), so boot() succeeds on the first try. This poll used
     to spin 120x at 250ms — 30 seconds of pointless timers on every load.
     Keep two late passes for anything mounted asynchronously, then stop. */
  var lateTries = 0;
  var latePoll = setInterval(function () {
    lateTries++;
    if (wired || lateTries > 4) { clearInterval(latePoll); return; }
    boot();
  }, 400);

  var palette = null;

  function wire() {
    /* --- 1. roving tabindex on the real temporaries ----------------------
       The nav is rendered by the dashboard bootstrap, so it may show up after
       this runs. roving() is idempotent per container: guard with a flag and
       re-apply from rebind() until every item has a tabindex. */
    roveNav();

    var profileNav = doc.querySelector('.profile-tab') && doc.querySelector('.profile-tab').parentNode;
    if (profileNav) {
      /* give the tablist real ARIA, then keep aria-selected in sync */
      profileNav.setAttribute('role', 'tablist');
      profileNav.setAttribute('aria-label', 'Profile sections');
      Array.prototype.forEach.call(profileNav.querySelectorAll('.profile-tab'), function (b) {
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(b.classList.contains('active')));
      });
      ix.roving(profileNav, { item: '.profile-tab', autoActivate: true });

      /* wrap the existing handler instead of replacing it */
      var origShow = window.showProfileTab;
      if (typeof origShow === 'function') {
        window.showProfileTab = function (tab) {
          var out = origShow.apply(this, arguments);
          Array.prototype.forEach.call(profileNav.querySelectorAll('.profile-tab'), function (b) {
            b.setAttribute('aria-selected', String(b.classList.contains('active')));
          });
          var sync = profileNav.__ixSync;
          return out;
        };
        profileNav.__ixSync = true;
      }
    }

    /* landing role switcher is an existing tablist — just add arrow keys */
    ix.roving(doc.querySelector('.role-switcher-tabs'), { item: 'button', autoActivate: true });
    ix.roving(doc.querySelector('.mobile-nav'), { item: 'button' });

    /* --- 2. profile dropdown menu ---------------------------------------- */
    var profileTrigger = doc.getElementById('profileTrigger');
    if (profileTrigger && !profileTrigger.__ixBound) {
      profileTrigger.__ixBound = true;
      var profileMenu = ix.menu(profileTrigger, {
        labelledBy: 'profileTrigger',
        items: [
          { key: 'profile', label: 'My profile', icon: ix.icon('nav'), hint: 'P', onSelect: function () { show('profile'); } },
          { key: 'activity', label: 'Recent activity', icon: ix.icon('nav'), onSelect: function () { show('profile'); showProfileTab('activity'); } },
          { separator: true },
          { key: 'settings', label: 'Sidebar width reset', icon: ix.icon('nav'), onSelect: function () { localStorage.removeItem('myfklab_panel_w'); applySidebarWidth(250); } },
          { key: 'keys', label: 'Keyboard shortcuts', icon: ix.icon('nav'), hint: '⌘K', onSelect: function () { if (palette) palette.open(); } },
          { separator: true },
          { key: 'logout', label: 'Log out', danger: true, icon: ix.icon('nav'), onSelect: function () { var b = doc.getElementById('logoutBtn'); if (b) b.click(); } }
        ]
      });
      profileTrigger.setAttribute('aria-haspopup', 'menu');
      profileTrigger.setAttribute('aria-expanded', 'false');

      /* hover also opens after a short settle, matching desktop menus */
      profileTrigger.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        profileMenu.isOpen() ? profileMenu.close(true) : profileMenu.open(e);
      }, true);
      profileTrigger.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!profileMenu.isOpen()) profileMenu.open(e);
        }
      });
    }

    /* --- 3. command palette ---------------------------------------------- */
    palette = ix.commandPalette({
      commands: [
        {
          group: 'Actions', label: 'New reservation', hint: 'R',
          run: function () { show('reservations'); toggleForm('reservationForm'); }
        },
        {
          group: 'Actions', label: 'Borrow equipment', hint: 'B',
          run: function () { show('borrowing'); toggleForm('borrowForm'); }
        },
        {
          group: 'Actions', label: 'Export analytics CSV', hint: 'E',
          run: function () { if (typeof exportOperationalAnalytics === 'function') exportOperationalAnalytics(); }
        },
        {
          group: 'Actions', label: 'Refresh analytics', hint: 'F',
          run: function () { if (typeof loadAnalytics === 'function') loadAnalytics(); }
        },
        {
          group: 'Actions', label: 'Refresh current data',
          run: function () { if (typeof load === 'function') load(); }
        },
        {
          group: 'View', label: 'Toggle sidebar width', hint: '\\',
          run: function () { if (typeof toggleSidebar === 'function') toggleSidebar(); }
        },
        {
          group: 'View', label: 'Open physical lab mode',
          run: function () { if (typeof openLabMode === 'function') openLabMode(); }
        },
        {
          group: 'View', label: 'Reset UI preferences',
          run: function () {
            ['myfklab_panel_w', 'myfklab_sidebar_collapsed', 'myfklab_table_order'].forEach(function (k) {
              localStorage.removeItem(k);
            });
            applySidebarWidth(250);
            if (typeof toast === 'function') toast('UI preferences reset', 'success');
          }
        }
      ]
    });
    window.ixPalette = palette;

    /* --- 4. tooltips on the controls people hesitate over ---------------- */
    var tips = [
      ['#sidebarToggle', 'Collapse or expand the navigation rail'],
      ['#notificationTrigger', 'Requests and updates that need a decision'],
      ['.accessibility-trigger', 'Text size, contrast and motion options'],
      ['.logout', 'Sign out of this workstation'],
      ['#logoutBtn', 'Sign out of this workstation'],
      ['[data-quick="student"]', 'Fill the form with the demo student account'],
      ['[data-quick="faculty"]', 'Fill the form with the demo faculty account'],
      ['[data-quick="admin"]', 'Fill the form with the demo admin account'],
      ['[data-quick="technician"]', 'Fill the form with the demo technician account'],
      ['#analyticsRange', 'Change the reporting window; charts update immediately'],
      ['#profileTrigger', 'Open your account menu · ⌘K for commands']
    ];
    tips.forEach(function (pair) {
      Array.prototype.forEach.call(doc.querySelectorAll(pair[0]), function (el) {
        if (!el.getAttribute('data-ix-tip')) el.setAttribute('data-ix-tip', pair[1]);
      });
    });
    ix.tooltips(doc);

    /* --- 5. scrollable regions announce themselves ----------------------- */
    Array.prototype.forEach.call(doc.querySelectorAll('.tablewrap'), function (el) {
      el.setAttribute('data-ix-scroll', '');
    });
    ix.scrollEdges(doc);
    /* tables are re-rendered by the loaders, so re-scan after each render */
    var mo = new MutationObserver(function () { ix.scrollEdges(doc); });
    mo.observe(doc.querySelector('.main') || doc.body, { childList: true, subtree: true });

    /* --- 6. accordion polish on the native <details> --------------------- */
    ix.accordion(doc.body);

    /* --- 7. sidebar: resizable rail + drawer behaviour ------------------- */
    var side = doc.getElementById('appSidebar');
    var scrim = doc.getElementById('drawerScrim');
    var toggle = doc.getElementById('sidebarToggle');
    ix.sidebar(side, scrim, toggle);

    if (side && !doc.querySelector('.ix-resize-handle')) {
      var handle = doc.createElement('div');
      handle.className = 'ix-resize-handle';
      handle.setAttribute('aria-label', 'Resize navigation');
      side.appendChild(handle);
      doc.querySelector('.app').setAttribute('data-ix-resizable', '');
      ix.resizable(handle, doc.querySelector('.app'), {
        min: 190, max: 320, storageKey: 'myfklab_panel_w',
        onResize: null
      });
      /* resizable() writes --ix-panel-w on .app, which the grid reads */
    }

    /* --- 8. context menu on data rows ------------------------------------ */
    bindRowContextMenu();

    /* --- 9. FAB: only for roles that act on the workspace ---------------- */
    maybeBuildFab();

    /* --- 10. draggable KPI strip ---------------------------------------- */
    restoreKpiOrder();
    initKpiSort();

    /* re-bind table context menus whenever a view renders. Ignore attribute
       churn (the app toggles a lot of classes) — only childList matters here. */
    var viewObs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        if (muts[i].addedNodes && muts[i].addedNodes.length) { rebind(); return; }
      }
    });
    viewObs.observe(doc.querySelector('.main') || doc.body, { childList: true, subtree: true });
  }

  /* ---- roving nav (re-applied until the items exist) -------------------- */
  var navRoved = false;
  function roveNav() {
    var nav = doc.querySelector('.nav');
    if (!nav) return;
    var btns = nav.querySelectorAll('button');
    if (!btns.length) return;
    if (navRoved) {
      var missing = Array.prototype.some.call(btns, function (b) { return b.getAttribute('tabindex') === null; });
      if (!missing) return;
      navRoved = false; /* new buttons were rendered — re-apply */
    }
    ix.roving(nav, { vertical: true, item: 'button', autoActivate: true });
    navRoved = true;
  }

  /* ---- lightweight re-scan on view changes ------------------------------ */
  var rebindTimer = 0;
  function rebind() {
    /* MutationObserver fires on every subtree change, and a view render is
       hundreds of them. Without a delay each one queued a full re-scan of the
       document (roveNav, scrollEdges, context-menu rows, KPI sort), so the main
       thread did that work continuously while a table was painting. Debounce
       it so a burst of mutations costs one pass. */
    if (rebindTimer) clearTimeout(rebindTimer);
    var run = function () {
      rebindTimer = 0;
      roveNav();
      ix.scrollEdges(doc);
      bindRowContextMenu();
      maybeBuildFab();
      restoreKpiOrder();
      initKpiSort();
    };
    if (!doc.hidden) rebindTimer = setTimeout(run, 60); else run();
  }
  window.ixRebind = rebind;

  /* ---- sidebar width helper (also used by the menu + palette) ----------- */
  function applySidebarWidth(px) {
    var app = doc.querySelector('.app');
    if (app) app.style.setProperty('--ix-panel-w', px + 'px');
  }

  /* ---- row context menu ------------------------------------------------- */
  function bindRowContextMenu() {
    /* Only rows that have not been wired yet: this runs on every DOM mutation,
       and querySelectorAll over the whole document each time was the single
       most expensive repeated operation in the app. */
    Array.prototype.forEach.call(doc.querySelectorAll('.tablewrap tbody tr:not([data-ix-context])'), function (tr) {
      if (tr.__ixCtx || tr.querySelector('td[colspan]')) return;
      tr.__ixCtx = true;
      tr.setAttribute('data-ix-context', '');
      tr.setAttribute('tabindex', '0');
      tr.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        var cells = Array.prototype.map.call(tr.children, function (td) {
          return (td.innerText || '').replace(/\s+/g, ' ').trim();
        });
        var rowText = cells.join(' | ');
        ix.menu(tr, {
          context: true,
          items: [
            { key: 'copyrow', label: 'Copy row', icon: ix.icon('nav'),
              onSelect: function () { copy(rowText, 'Row copied'); } },
            { key: 'copyfirst', label: 'Copy first column', icon: ix.icon('nav'),
              onSelect: function () { copy(cells[0] || '', 'Value copied'); } },
            { separator: true },
            {
              key: 'copycsv', label: 'Copy as CSV', icon: ix.icon('nav'),
              onSelect: function () {
                copy(cells.map(function (c) { return '"' + c.replace(/"/g, '""') + '"'; }).join(','), 'CSV row copied');
              }
            }
          ]
        }).open(e);
      });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          var r = tr.getBoundingClientRect();
          var fake = { clientX: r.left + 40, clientY: r.top + 18, preventDefault: function () {} };
          tr.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, clientX: fake.clientX, clientY: fake.clientY
          }));
        }
      });
    });
  }

  function copy(text, msg) {
    var done = function () { if (typeof toast === 'function') toast(msg, 'success'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = doc.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      doc.body.appendChild(ta);
      ta.select();
      try { doc.execCommand('copy'); done(); } catch (e) { /* ignore */ }
      ta.remove();
    }
  }

  /* ---- draggable KPI tiles ---------------------------------------------
     The analytics strip is re-rendered on every load, so ordering is keyed by
     the tile's own label and re-applied after each render. Purely client-side:
     it changes the display order, never the data. */
  var KPI_ORDER = 'myfklab_kpi_order';

  function kpiKey(el) {
    var lab = el.querySelector('.dv-kpi-label, .dv-kpi-title, span, small');
    return ((lab && lab.textContent) || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  }

  function restoreKpiOrder() {
    var strip = doc.getElementById('analyticsKpis');
    if (!strip || !strip.children.length) return;
    var saved;
    try { saved = JSON.parse(localStorage.getItem(KPI_ORDER) || '[]'); } catch (e) { saved = []; }
    if (!saved.length) return;
    var byKey = {};
    Array.prototype.forEach.call(strip.children, function (el) { byKey[kpiKey(el)] = el; });
    saved.forEach(function (k) { if (byKey[k]) strip.appendChild(byKey[k]); });
  }

  function initKpiSort() {
    var strip = doc.getElementById('analyticsKpis');
    if (!strip || !strip.children.length) return; /* render is async; retry later */
    /* the loader replaces the tiles, so re-mark whenever they lose the attr */
    var needs = Array.prototype.some.call(strip.children, function (el) {
      return !el.hasAttribute('data-sortable');
    });
    if (strip.__ixSort && !needs) return;
    strip.__ixSort = true;
    Array.prototype.forEach.call(strip.children, function (el) {
      if (!el.hasAttribute('data-sortable')) el.setAttribute('data-sortable', kpiKey(el));
      el.setAttribute('title', 'Drag to reorder, or press Alt + arrow keys');
    });
    ix.sortable(strip, {
      item: '[data-sortable]',
      storageKey: KPI_ORDER,
      onReorder: function (items) {
        /* the key is the tile's own label, so it survives a re-render that
           replaces the nodes entirely */
        var order = Array.prototype.map.call(items, function (el) {
          var k = el.getAttribute('data-sortable') || kpiKey(el);
          if (!el.getAttribute('data-sortable')) el.setAttribute('data-sortable', k);
          return k;
        });
        try { localStorage.setItem(KPI_ORDER, JSON.stringify(order)); } catch (e) { /* quota */ }
      }
    });
  }

  /* ---- FAB ------------------------------------------------------------- */
  function maybeBuildFab() {
    if (doc.querySelector('.ix-fab')) return;
    var role = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.key : null;
    if (!role) return; /* landing / logged out */
    if (!doc.querySelector('.app.mobile-nav-open, .app') || !doc.querySelector('.nav button.active')) return;

    var items = [];
    if (typeof toggleForm === 'function') {
      items.push({ label: 'New reservation', icon: ix.icon('plus'),
        onSelect: function () { show('reservations'); toggleForm('reservationForm'); } });
    }
    if (typeof loadAnalytics === 'function') {
      items.push({ label: 'Refresh analytics', icon: ix.icon('plus'),
        onSelect: function () { loadAnalytics(); } });
    }
    items.push({ label: 'Command palette', icon: ix.icon('search'),
      onSelect: function () { if (palette) palette.open(); } });

    if (items.length) ix.fab({ label: 'Quick actions', items: items });
  }

  /* ---- table column reorder on the rules table (opt-in demo) ----------- */
  window.ixInitSortable = function (listEl, key) {
    if (!listEl) return null;
    return ix.sortable(listEl, { item: '[data-sortable]', storageKey: key });
  };
})();
