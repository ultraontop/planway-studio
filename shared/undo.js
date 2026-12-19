'use strict';

/* Undo and Redo, the same in every tool: whole snapshots of the tool's state,
   the two buttons, and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y.

   read()          the state as a string
   write(snapshot) puts a snapshot back on screen
   before()        finishes anything half done, ahead of a step
   changed()       something new is current (used to save) */
function createHistory({ read, write, undoButton, redoButton, before = () => {}, changed = () => {}, delay = 500, limit = 100 }) {
  const past = [];
  const future = [];
  let present = read();
  let timer = 0;

  function paint() {
    undoButton.disabled = !past.length && !timer;
    redoButton.disabled = !future.length;
  }

  function commit() {
    clearTimeout(timer);
    timer = 0;
    const now = read();
    if (now !== present) {
      past.push(present);
      if (past.length > limit) past.shift();
      future.length = 0;
      present = now;
      changed();
    }
    paint();
  }

  // Typing and slider drags settle first, so each becomes a single step.
  function note() {
    clearTimeout(timer);
    timer = setTimeout(commit, delay);
    paint();
  }

  function step(from, to) {
    before();
    commit();
    if (!from.length) return;
    to.push(present);
    present = from.pop();
    write(present);
    paint();
    changed();
  }

  const undo = () => step(past, future);
  const redo = () => step(future, past);

  undoButton.addEventListener('click', undo);
  redoButton.addEventListener('click', redo);
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
    // In a text field the keys keep their usual meaning.
    if (event.target.matches('textarea, input[type="text"], input[type="number"]')) return;
    const key = event.key.toLowerCase();
    const action = key === 'z' ? (event.shiftKey ? redo : undo) : key === 'y' ? redo : null;
    if (!action) return;
    event.preventDefault();
    action();
  });
  paint();

  return {
    commit,
    note,
    undo,
    redo,
    // Starts over from whatever is current.
    reset() {
      clearTimeout(timer);
      timer = 0;
      past.length = future.length = 0;
      present = read();
      paint();
    },
    get present() { return present; },
  };
}
