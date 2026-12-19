'use strict';

/* What every preview area shares: Space + drag to move the view, Shift+1 to
   zoom to fit, and on narrow screens a view-only canvas for the tools marked
   <body data-canvas>, until asked to edit. */
(() => {
  const stage = document.getElementById('stage');
  let held = false;
  let drag = null;

  const release = () => {
    held = false;
    stage.classList.remove('panning');
  };

  window.addEventListener('keydown', (event) => {
    // Space still presses a focused button and types in a field.
    if (event.target.matches('input, textarea, select, button, a, summary, [contenteditable]')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      held = true;
      stage.classList.add('panning');
    } else if (event.shiftKey && event.code === 'Digit1' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      document.getElementById('zoomFit').click();
    }
  });
  window.addEventListener('keyup', (event) => { if (event.code === 'Space') release(); });
  window.addEventListener('blur', release);

  // Caught on the way down, so panning never moves what is under the pointer.
  stage.addEventListener('pointerdown', (event) => {
    if (!held || event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    drag = { x: event.clientX + stage.scrollLeft, y: event.clientY + stage.scrollTop };
    stage.setPointerCapture(event.pointerId);
  }, true);
  stage.addEventListener('pointermove', (event) => {
    if (!drag) return;
    stage.scrollLeft = drag.x - event.clientX;
    stage.scrollTop = drag.y - event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, () => { drag = null; });

  if (!document.body.hasAttribute('data-canvas')) return;
  const narrow = window.matchMedia('(max-width: 760px)');
  const notice = Object.assign(document.createElement('div'), { className: 'narrow-notice' });
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Edit anyway' });
  notice.append(Object.assign(document.createElement('span'), { textContent: 'Best on a larger screen. The canvas is view-only here.' }), button);
  stage.before(notice);
  let allowed = false;
  const check = () => {
    const viewOnly = narrow.matches && !allowed;
    notice.hidden = !viewOnly;
    document.body.classList.toggle('view-only', viewOnly);
  };
  button.addEventListener('click', () => { allowed = true; check(); });
  narrow.addEventListener('change', check);
  check();
})();
