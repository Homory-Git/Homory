function applyTheme(theme: 'light' | 'dark'): void {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff');
  const host = window.location.hostname;
  const production = host === 'homory.com' || host.endsWith('.homory.com');
  document.cookie = production
    ? `homory_theme=${theme}; Path=/; Domain=.homory.com; Max-Age=31536000; Secure; SameSite=Lax`
    : `homory_theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  try { localStorage.setItem('homory-theme', theme); } catch { /* storage disabled */ }
}

document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((button) => {
  button.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });
});
