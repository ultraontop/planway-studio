'use strict';

/* Short messages in the corner that never block the work. */
const toast = (() => {
  let box = null;

  return (message, kind = 'error') => {
    if (!box) {
      box = Object.assign(document.createElement('div'), { className: 'toasts' });
      box.setAttribute('aria-live', 'polite');
      document.body.append(box);
    }
    const item = Object.assign(document.createElement('div'), { className: `toast ${kind}` });
    const close = Object.assign(document.createElement('button'), { type: 'button', textContent: '✕' });
    close.setAttribute('aria-label', 'Dismiss');
    close.addEventListener('click', () => item.remove());
    item.append(Object.assign(document.createElement('span'), { textContent: message }), close);
    box.append(item);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => item.remove(), kind === 'error' ? 10000 : 5000);
  };
})();
