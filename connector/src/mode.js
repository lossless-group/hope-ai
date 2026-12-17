// Runs in <head>, before the first paint: the mode someone picked, or else
// their device's light or dark. Share cards (#card-…) are always dark.
(function () {
  var KEY = 'hopeai-mode', root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)');
  function saved() { try { var m = localStorage.getItem(KEY); return /^(light|dark|vibrant)$/.test(m) ? m : null; } catch (e) { return null; } }
  var picked = saved();
  function paint() {
    var mode = /^#card-/.test(location.hash) ? 'dark' : picked || (device.matches ? 'dark' : 'light');
    root.setAttribute('data-mode', mode);
    document.querySelectorAll('[data-set-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-set-mode') === mode)); });
  }
  paint();
  document.addEventListener('DOMContentLoaded', paint);
  device.addEventListener('change', paint);
  window.addEventListener('storage', function (e) { if (e.key === KEY) { picked = saved(); paint(); } });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-set-mode]'); if (!b) return;
    picked = b.getAttribute('data-set-mode');
    try { localStorage.setItem(KEY, picked); } catch (err) {}
    paint();
  });
})();
