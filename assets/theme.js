// Runs before first paint (loaded in <head>, no defer) so the page never flashes the wrong theme.
(function () {
  var t = null;
  try { t = localStorage.getItem('theme'); } catch (e) { /* storage blocked: follow the system setting */ }
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
})();
