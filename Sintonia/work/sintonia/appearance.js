(() => {
  const root = document.documentElement;
  const themeKey = 'sintonia:theme';
  const paletteKey = 'sintonia:palette';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const moon = '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>';
  const sun = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>';
  let preference;
  let palette;
  try {
    preference = localStorage.getItem(themeKey);
    palette = localStorage.getItem(paletteKey);
  } catch {}

  function applyPalette() {
    const value = palette === 'original' ? 'original' : 'teal-amber';
    root.dataset.palette = value;
    const picker = document.querySelector('#palette-select');
    if (picker) picker.value = value;
  }

  function applyTheme() {
    const dark = preference === 'dark' || (preference !== 'light' && system.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    const button = document.querySelector('#theme-toggle');
    if (!button) return;
    const label = dark ? t("فعال‌کردن حالت روز") : t("فعال‌کردن حالت شب");
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (dark ? sun : moon) + '</svg>';
  }

  applyPalette();
  applyTheme();
  document.addEventListener('DOMContentLoaded', () => {
    applyPalette();
    applyTheme();
    document.querySelector('#palette-select')?.addEventListener('change', event => {
      palette = event.target.value;
      try { localStorage.setItem(paletteKey, palette); } catch {}
      applyPalette();
    });
    document.querySelector('#theme-toggle')?.addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(themeKey, preference); } catch {}
      applyTheme();
    });
  });
  system.addEventListener('change', applyTheme);
  window.addEventListener('storage', event => {
    if (event.key === themeKey || event.key === null) {
      preference = event.newValue;
      applyTheme();
    }
    if (event.key === paletteKey || event.key === null) {
      palette = event.newValue;
      applyPalette();
    }
  });
})();
