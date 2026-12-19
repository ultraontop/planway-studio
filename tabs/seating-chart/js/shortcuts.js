'use strict';

/* The seating chart's own keys: save, zoom and nudging the selected text.
   Undo and Redo are in shared/undo.js. */
function setupShortcuts() {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    const key = event.key.toLowerCase();

    if (event.ctrlKey || event.metaKey) {
      const button = { s: 'savePdf', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', 0: 'zoomFit' }[key];
      if (!button) return;
      event.preventDefault();
      $(button).click();
      return;
    }

    // Arrow keys resize or space out the selected text.
    if (event.altKey || event.target.matches('input, textarea, select') || document.querySelector('.picker:not([hidden])')) return;
    const nudges = { ArrowUp: ['pt', 1], ArrowDown: ['pt', -1], ArrowRight: ['tracking', 10], ArrowLeft: ['tracking', -10] };
    const nudge = nudges[event.key];
    if (nudge && textStyle.nudge(nudge[0], nudge[1] * (event.shiftKey ? 10 : 1))) event.preventDefault();
  });
}
