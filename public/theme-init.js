try {
  var t = localStorage.getItem('foundyledger.theme') || 'system';
  var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
  // Keep these two colours equal to --paper in src/index.css.
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', dark ? '#121115' : '#f7f5f0');
} catch (e) {
  /* storage unavailable */
}
