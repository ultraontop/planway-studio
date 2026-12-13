'use strict';

/* The app's own colour picker, in place of the system popup: a shade square,
   a hue bar, and the value as HEX or RGB. Colours go in and out as #rrggbb. */

const picker = (() => {
  let box = null;
  let anchor = null;
  let notify = null;
  let format = 'hex';
  const colour = { h: 0, s: 0, v: 0 };
  const parts = {};

  const limit = (value, low, high) => Math.min(high, Math.max(low, value));
  const toHex = (rgb) => `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

  // "#abc", "abc" and "#aabbcc" are all accepted.
  function readHex(text) {
    let hex = text.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map((c) => c + c).join('');
    return /^[0-9a-f]{6}$/i.test(hex) ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : null;
  }

  function toRgb({ h, s, v }) {
    const channel = (n) => {
      const k = (n + h / 60) % 6;
      return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
    };
    return [channel(5), channel(3), channel(1)].map(Math.round);
  }

  function setRgb([r, g, b]) {
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    // Greys have no hue of their own, so the bar stays where it was.
    if (range) {
      const sixth = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
      colour.h = sixth * 60;
    }
    colour.s = max ? range / max : 0;
    colour.v = max / 255;
  }

  // Redraws the controls. The field being typed in is left alone.
  function draw() {
    const rgb = toRgb(colour);
    const hex = toHex(rgb);
    parts.area.style.setProperty('--hue', `hsl(${colour.h} 100% 50%)`);
    parts.dot.style.left = `${colour.s * 100}%`;
    parts.dot.style.top = `${(1 - colour.v) * 100}%`;
    parts.dot.style.background = hex;
    parts.area.setAttribute('aria-valuetext', hex);
    parts.hue.value = Math.round(colour.h);
    parts.preview.style.background = hex;
    const set = (field, value) => { if (field !== document.activeElement) field.value = value; };
    set(parts.hex, hex.toUpperCase());
    parts.rgb.forEach((field, i) => set(field, rgb[i]));
  }

  function changed() {
    draw();
    notify(toHex(toRgb(colour)));
  }

  function showFormat(next) {
    format = next;
    for (const pill of parts.pills) pill.setAttribute('aria-pressed', String(pill.dataset.format === format));
    parts.hexRow.hidden = format !== 'hex';
    parts.rgbRow.hidden = format !== 'rgb';
  }

  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className }, props);

  function build() {
    box = make('div', 'picker', { hidden: true });
    box.setAttribute('role', 'dialog');

    parts.area = make('div', 'picker-area', { tabIndex: 0 });
    parts.area.setAttribute('role', 'slider');
    parts.area.setAttribute('aria-label', 'Shade. Left and right change strength, up and down change brightness.');
    parts.dot = make('span', 'picker-dot');
    parts.area.append(parts.dot);

    const pick = (event) => {
      const r = parts.area.getBoundingClientRect();
      colour.s = limit((event.clientX - r.left) / r.width, 0, 1);
      colour.v = 1 - limit((event.clientY - r.top) / r.height, 0, 1);
      changed();
    };
    parts.area.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      parts.area.focus();
      parts.area.setPointerCapture(event.pointerId);
      pick(event);
    });
    parts.area.addEventListener('pointermove', (event) => {
      if (parts.area.hasPointerCapture(event.pointerId)) pick(event);
    });
    parts.area.addEventListener('keydown', (event) => {
      const step = event.shiftKey ? 0.1 : 0.02;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      colour.s = limit(colour.s + move[0], 0, 1);
      colour.v = limit(colour.v + move[1], 0, 1);
      changed();
    });

    parts.preview = make('span', 'picker-preview');
    parts.hue = make('input', 'picker-hue', { type: 'range', min: 0, max: 359 });
    parts.hue.setAttribute('aria-label', 'Hue');
    parts.hue.addEventListener('input', () => { colour.h = Number(parts.hue.value); changed(); });
    const bar = make('div', 'picker-bar');
    bar.append(parts.preview, parts.hue);

    // Chromium browsers can pick a colour from anywhere on screen.
    if (window.EyeDropper) {
      const dropper = make('button', 'picker-dropper', { type: 'button', textContent: 'Pick from screen' });
      dropper.addEventListener('click', async () => {
        try {
          const { sRGBHex } = await new window.EyeDropper().open();
          const rgb = readHex(sRGBHex);
          if (rgb) { setRgb(rgb); changed(); }
        } catch { /* cancelled with Escape */ }
      });
      parts.dropper = dropper;
    }

    const pills = make('div', 'picker-pills');
    parts.pills = ['hex', 'rgb'].map((name) => {
      const pill = make('button', '', { type: 'button', textContent: name.toUpperCase() });
      pill.dataset.format = name;
      pill.addEventListener('click', () => showFormat(name));
      pills.append(pill);
      return pill;
    });

    parts.hexRow = make('div', 'picker-fields');
    parts.hex = make('input', '', { type: 'text', spellcheck: false, maxLength: 7 });
    parts.hex.setAttribute('aria-label', 'HEX value');
    parts.hex.addEventListener('input', () => {
      // Wait for all six digits, so a half-typed value does not flash on the board.
      const rgb = parts.hex.value.replace('#', '').length === 6 && readHex(parts.hex.value);
      if (rgb) { setRgb(rgb); changed(); }
    });
    parts.hex.addEventListener('change', () => {
      const rgb = readHex(parts.hex.value);
      if (rgb) { setRgb(rgb); changed(); }
      parts.hex.value = toHex(toRgb(colour)).toUpperCase();
    });
    parts.hexRow.append(parts.hex);

    parts.rgbRow = make('div', 'picker-fields');
    parts.rgb = ['R', 'G', 'B'].map((name) => {
      const label = make('label', '', { textContent: name });
      const field = make('input', '', { type: 'number', min: 0, max: 255 });
      field.addEventListener('input', () => {
        if (field.value === '') return;
        const rgb = toRgb(colour);
        rgb['RGB'.indexOf(name)] = limit(Math.round(Number(field.value)), 0, 255);
        setRgb(rgb);
        changed();
      });
      field.addEventListener('change', () => { field.value = toRgb(colour)['RGB'.indexOf(name)]; });
      label.append(field);
      parts.rgbRow.append(label);
      return field;
    });

    box.append(parts.area, bar, pills, parts.hexRow, parts.rgbRow);
    if (parts.dropper) box.append(parts.dropper);
    document.body.append(box);

    document.addEventListener('pointerdown', (event) => {
      if (!box.hidden && !box.contains(event.target) && !anchor.closest('label').contains(event.target)) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || box.hidden) return;
      close();
      anchor.focus();
    });
    // Leaving the picker with the keyboard closes it.
    box.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !box.contains(event.relatedTarget) && event.relatedTarget !== anchor) close();
    });
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
  }

  // Beside the swatch: below it when there is room, otherwise above.
  function place() {
    if (!box || box.hidden) return;
    const at = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = box;
    const below = at.bottom + 8;
    const top = below + height <= window.innerHeight - 8 ? below : at.top - height - 8;
    box.style.top = `${limit(top, 8, Math.max(8, window.innerHeight - height - 8))}px`;
    box.style.left = `${limit(at.left + at.width / 2 - width / 2, 8, Math.max(8, window.innerWidth - width - 8))}px`;
  }

  function close() {
    if (box) box.hidden = true;
  }

  // A second click on the same swatch closes the picker.
  function open(swatch, value, label, onChange) {
    if (!box) build();
    if (!box.hidden && anchor === swatch) {
      close();
      return;
    }
    anchor = swatch;
    notify = onChange;
    setRgb(readHex(value) || [0, 0, 0]);
    box.setAttribute('aria-label', label);
    box.hidden = false;
    showFormat(format);
    parts.area.focus({ preventScroll: true });
    draw();
    place();
  }

  return { open, close };
})();
