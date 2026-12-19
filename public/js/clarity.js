// Loads Microsoft Clarity (visitor recordings) with the project id this page was given. The page only carries this script where
// Clarity is allowed; the check below is a second lock so it never starts on a private page. A failed load changes nothing on the page.
(function () {
  try {
    var me = document.currentScript, id = me && me.getAttribute('data-clarity-id');
    if (!id || !/^[a-z0-9]{6,16}$/.test(id)) return;
    var p = location.pathname.toLowerCase();
    if (/^\/(admin|api|webhooks|pay|test-checkout|checkout|order|proof|cards\/(?!new\/?$).)/.test(p)) return;
    if (/[?&](t|token|draft)=/.test(location.search)) return;
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', id);
  } catch (e) { /* analytics must never break a page */ }
})();
