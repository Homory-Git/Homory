const toc = document.querySelector<HTMLElement>('[data-toc]');
const tocPanel = document.querySelector<HTMLElement>('[data-toc-panel]');
const toggle = document.querySelector<HTMLButtonElement>('[data-toc-toggle]');

if (toc && tocPanel && toggle) {
  const setOpen = (open: boolean) => {
    tocPanel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(Boolean(tocPanel.hidden)));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  document.addEventListener('click', (event) => {
    if (!toc.contains(event.target as Node)) setOpen(false);
  });
}

if (tocPanel) {
  const links = [...tocPanel.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
  const headings = links
    .map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))))
    .filter((el): el is HTMLElement => el !== null);
  if ('IntersectionObserver' in window && headings.length > 0) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((link) => link.classList.toggle('active', link.hash === `#${entry.target.id}`));
      }
    }, { rootMargin: '-80px 0px -70% 0px' });
    headings.forEach((heading) => observer.observe(heading));
  }
}
