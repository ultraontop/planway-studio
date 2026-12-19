'use strict';

/* Inside a tool: follow the top bar's theme, dot grid and print guides, and
   pass the quick-switch keys up to it. Uses store (store.js). */
(() => {
  const root = document.documentElement;

  function apply({ theme = 'dark', dots = false, guides = false } = {}) {
    root.dataset.theme = theme === 'light' ? 'light' : 'dark';
    root.toggleAttribute('data-dots', Boolean(dots));
    root.toggleAttribute('data-guides', Boolean(guides));
  }

  // Until the top bar speaks (or when opened on its own): the last choices.
  apply(store.load('prefs') || {});

  if (window.parent === window) return;
  window.addEventListener('message', (event) => {
    if (event.source === window.parent && event.data?.type === 'planway:prefs') apply(event.data.prefs);
  });
  window.addEventListener('keydown', (event) => {
    const number = event.altKey && /^Digit([1-9])$/.exec(event.code);
    if (!number) return;
    event.preventDefault();
    window.parent.postMessage({ type: 'planway:switch', to: Number(number[1]) }, '*');
  });
})();
