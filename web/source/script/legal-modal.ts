const modal = document.querySelector<HTMLElement>('[data-legal-modal]');
if (modal) {
  const inertRegions = [
    document.querySelector('.site-header'),
    document.querySelector('main'),
    document.querySelector('.site-footer'),
  ].filter((el): el is Element => el !== null);
  let lastFocused: Element | null = null;
  let active = false;

  const open = () => {
    lastFocused = document.activeElement;
    modal.hidden = false;
    active = true;
    document.body.classList.add('modal-open');
    inertRegions.forEach((el) => el.setAttribute('inert', ''));
    modal.querySelector<HTMLButtonElement>('.modal-close')?.focus();
  };
  const close = () => {
    modal.hidden = true;
    active = false;
    document.body.classList.remove('modal-open');
    inertRegions.forEach((el) => el.removeAttribute('inert'));
    if (lastFocused instanceof HTMLElement) lastFocused.focus();
  };

  document.querySelectorAll<HTMLElement>('[data-open-convention], [data-open-legal]').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.preventDefault();
      open();
    });
  });
  modal.querySelectorAll<HTMLElement>('[data-close-modal]').forEach((el) => el.addEventListener('click', close));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && active) {
      close();
      return;
    }
    if (event.key !== 'Tab' || !active) return;
    const focusables = Array.from(modal.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ));
    if (!focusables.length) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement;
    if (event.shiftKey) {
      if (current === first || !modal.contains(current)) {
        event.preventDefault();
        last?.focus();
      }
    } else if (current === last || !modal.contains(current)) {
      event.preventDefault();
      first?.focus();
    }
  });
}
