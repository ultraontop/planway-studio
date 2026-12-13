'use strict';

/* Undo and Redo for every change to the chart, and the keyboard shortcuts.
   Uses state, $, render, syncControls, textStyle and picker. */

const undo = (() => {
  const LIMIT = 100;
  const past = [];
  const future = [];
  let present = null;
  let timer = null;

  function paint() {
    $('undoButton').disabled = !past.length && timer === null;
    $('redoButton').disabled = !future.length;
  }

  // Typing and slider drags settle first, so each becomes a single step.
  function note() {
    if (present === null) return;
    clearTimeout(timer);
    timer = setTimeout(commit, 500);
    paint();
  }

  function commit() {
    clearTimeout(timer);
    timer = null;
    const now = JSON.stringify(state);
    if (now !== present) {
      past.push(present);
      if (past.length > LIMIT) past.shift();
      present = now;
      future.length = 0;
    }
    paint();
  }

  function step(from, to) {
    // Leaving a field first lets a half-finished edit count as its own step.
    if (document.activeElement?.matches('input, textarea')) document.activeElement.blur();
    commit();
    if (!from.length) return;
    to.push(present);
    present = from.pop();
    picker.close();
    Object.assign(state, JSON.parse(present));
    syncControls();
    $('theme').value = '';
    render();
    paint();
  }

  const back = () => step(past, future);
  const forward = () => step(future, past);

  function shortcut(event) {
    if (event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    // In a text field the keys keep their usual meaning.
    const typing = event.target.matches('textarea, input[type="text"], input[type="number"]');

    if (event.ctrlKey || event.metaKey) {
      let action = null;
      if (key === 's') action = () => $('savePdf').click();
      else if (key === '=' || key === '+') action = () => $('zoomIn').click();
      else if (key === '-') action = () => $('zoomOut').click();
      else if (key === '0') action = () => $('zoomFit').click();
      else if (key === 'z' && !typing) action = event.shiftKey ? forward : back;
      else if (key === 'y' && !typing) action = forward;
      if (!action) return;
      event.preventDefault();
      action();
      return;
    }

    // Arrow keys resize or space out the selected text.
    if (event.altKey || event.target.matches('input, textarea, select') || document.querySelector('.picker:not([hidden])')) return;
    const nudges = { ArrowUp: ['pt', 1], ArrowDown: ['pt', -1], ArrowRight: ['tracking', 10], ArrowLeft: ['tracking', -10] };
    const nudge = nudges[event.key];
    if (nudge && textStyle.nudge(nudge[0], nudge[1] * (event.shiftKey ? 10 : 1))) event.preventDefault();
  }

  function setup() {
    present = JSON.stringify(state);
    $('undoButton').addEventListener('click', back);
    $('redoButton').addEventListener('click', forward);
    document.addEventListener('keydown', shortcut);
    paint();
  }

  return { note, setup };
})();
