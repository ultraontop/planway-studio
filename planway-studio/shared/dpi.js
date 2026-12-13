'use strict';

/* The print resolution control, used by the seating chart and the dance floor.
   Type a number, drag it, the slider or its name, or press a common value.
   Returns a function that redraws it from the saved value. */
function dpiControl(box, { get, set, note }) {
  const LOW = 36;
  const HIGH = 600;
  const COMMON = [72, 100, 150, 300];

  box.className = 'scrub';
  box.innerHTML = `
    <div class="scrub-row">
      <label class="scrub-label" title="Drag left or right">Print resolution</label>
      <span class="scrub-value"><input type="number" min="${LOW}" max="${HIGH}" step="1" aria-label="Print resolution in dpi" title="Type a number, or drag left or right"><span>dpi</span></span>
    </div>
    <input type="range" min="${LOW}" max="${HIGH}" step="1" aria-label="Print resolution slider">
    <div class="segmented" role="group" aria-label="Common resolutions">${COMMON.map((n) => `<button type="button" data-dpi="${n}">${n}</button>`).join('')}</div>
    <p class="hint"></p>`;

  const number = box.querySelector('input[type="number"]');
  const slider = box.querySelector('input[type="range"]');
  const info = box.querySelector('.hint');
  const limit = (value) => Math.min(HIGH, Math.max(LOW, Math.round(value)));

  function show() {
    const value = get();
    if (document.activeElement !== number) number.value = value;
    slider.value = value;
    info.textContent = note(value);
    for (const button of box.querySelectorAll('[data-dpi]')) button.setAttribute('aria-pressed', String(Number(button.dataset.dpi) === value));
  }
  const give = (value) => {
    set(limit(value));
    show();
  };

  slider.addEventListener('input', () => give(Number(slider.value)));
  number.addEventListener('input', () => {
    // Wait for a whole value, so "1" on the way to "150" is left alone.
    const value = Number(number.value);
    if (number.value !== '' && value >= LOW && value <= HIGH) give(value);
  });
  number.addEventListener('change', () => {
    if (number.value !== '') give(Number(number.value));
    number.blur();
    show();
  });
  number.addEventListener('keydown', (event) => { if (event.key === 'Enter') number.blur(); });
  for (const button of box.querySelectorAll('[data-dpi]')) button.addEventListener('click', () => give(Number(button.dataset.dpi)));

  for (const handle of [number, box.querySelector('.scrub-label')]) {
    let drag = null;
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || document.activeElement === number) return;
      event.preventDefault();
      drag = { x: event.clientX, from: get(), moved: false };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const across = event.clientX - drag.x;
      if (!drag.moved && Math.abs(across) < 3) return;
      drag.moved = true;
      give(drag.from + across * (event.shiftKey ? 5 : 1));
    });
    handle.addEventListener('pointerup', () => {
      if (drag && !drag.moved) {
        number.focus();
        number.select();
      }
      drag = null;
    });
    handle.addEventListener('pointercancel', () => { drag = null; });
  }

  return show;
}
