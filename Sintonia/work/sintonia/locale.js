const locale = (() => {
  const key = 'sintonia:language';
  let language = 'fa';
  try {
    if (globalThis.localStorage.getItem(key) === 'en') language = 'en';
  } catch {}
  const root = globalThis.document?.documentElement;
  if (root) {
    root.lang = language;
    root.dir = language === 'fa' ? 'rtl' : 'ltr';
    document.addEventListener('DOMContentLoaded', () => {
      for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
      for (const attribute of ['aria-label','placeholder','content']) {
        for (const node of document.querySelectorAll('[data-i18n-'+attribute+']')) {
          node.setAttribute(attribute,t(node.getAttribute('data-i18n-'+attribute)));
        }
      }
      const button = document.querySelector('#language-toggle');
      if (!button) return;
      const next = language === 'fa' ? 'en' : 'fa';
      const label = next === 'fa' ? 'نمایش نسخهٔ فارسی' : 'Switch to English';
      button.lang = next;
      button.dir = 'auto';
      button.textContent = next === 'fa' ? 'فارسی' : 'EN';
      button.setAttribute('aria-label',label);
      button.title = label;
      button.addEventListener('click', () => {
        if (!document.dispatchEvent(new Event('sintonia:language-change',{cancelable:true}))) return;
        try { localStorage.setItem(key,next); } catch {}
        location.reload();
      });
    });
  }
  return language;
})();

function translate(message, language=locale) {
  return language === 'en' && Object.hasOwn(englishMessages,message) ? englishMessages[message] : message;
}

const t = message => translate(message);
const displayLocale = locale === 'en' ? 'en-US' : 'fa-IR';
