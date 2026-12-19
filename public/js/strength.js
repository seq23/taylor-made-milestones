// Shows a plain strength hint under a new-password box. Length is the only rule (mirrors strengthHint in src/lib/auth.js).
(function () {
  var f = document.querySelector('[data-strength]'); var out = document.getElementById('strength');
  if (!f || !out) return;
  f.addEventListener('input', function () {
    var p = f.value; var min = 10;
    if (!p) { out.textContent = ''; return; }
    if (p.length < min) { out.textContent = (min - p.length) + ' more characters needed'; return; }
    var kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(p); }).length;
    out.textContent = (p.length >= 16 || (p.length >= 12 && kinds >= 2)) ? 'Strong' : 'OK. A few words in a row is stronger.';
  });
})();
