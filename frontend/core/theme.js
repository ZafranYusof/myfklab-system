/* MyFKLab design system — theme controller.
 *
 * Applies the saved theme before first paint (index.html calls
 * dsApplyStoredTheme() in an inline script) and gives every page a toggle that
 * survives reloads. Light is the default; dark is opt-in, and the system
 * preference is only used until the user makes an explicit choice.
 */
(function () {
  var KEY = 'myfklab_theme';
  var root = document.documentElement;

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function prefersDark() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function resolve() {
    var s = stored();
    if (s === 'dark' || s === 'light') return s;
    return prefersDark() ? 'dark' : 'light';
  }

  // Runs as early as possible so the first paint already has the right ramp.
  window.dsApplyStoredTheme = function () {
    var theme = resolve();
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    return theme;
  };

  window.dsSetTheme = function (theme) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    try { localStorage.setItem(KEY, theme); } catch (e) {}
    syncToggles();
    // let charts re-read the palette
    try {
      window.dispatchEvent(new CustomEvent('myfklab:theme', { detail: { theme: theme } }));
    } catch (e) {}
  };

  window.dsToggleTheme = function () {
    window.dsSetTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  };

  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  function syncToggles() {
    var dark = root.getAttribute('data-theme') === 'dark';
    var btns = document.querySelectorAll('.ds-theme-toggle');
    for (var i = 0; i < btns.length; i++) {
      btns[i].innerHTML = dark ? SUN : MOON;
      btns[i].setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
      btns[i].setAttribute('title', dark ? 'Light theme' : 'Dark theme');
      btns[i].setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
  }

  function mountToggles() {
    var btns = document.querySelectorAll('.ds-theme-toggle');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].dataset.dsBound) continue;
      btns[i].dataset.dsBound = '1';
      btns[i].addEventListener('click', function (e) {
        e.preventDefault();
        window.dsToggleTheme();
      });
    }
    syncToggles();
  }

  window.dsMountThemeToggles = mountToggles;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountToggles, { once: true });
  } else {
    mountToggles();
  }

  // If the user has never chosen, follow the OS while the page is open.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onChange = function () {
      if (!stored()) {
        root.setAttribute('data-theme', mq.matches ? 'dark' : 'light');
        syncToggles();
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
})();
