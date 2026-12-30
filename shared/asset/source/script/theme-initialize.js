(function () {
  var theme = 'light';
  try {
    var match = document.cookie.match(/(?:^|;\s*)homory_theme=(dark|light)/);
    var stored = match ? match[1] : null;
    if (!stored) { try { stored = localStorage.getItem('homory-theme'); } catch (e) {} }
    theme = stored === 'dark' || stored === 'light'
      ? stored
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  } catch (e) {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff');
})();
