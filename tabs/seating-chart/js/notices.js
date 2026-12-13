'use strict';

/* ---------- Notices ---------- */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const listSome = (names) => names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function report({ guests, unknownSides, loose, count, overfull, oversized, signs, limited }) {
  const notes = [];
  const warn = (text) => notes.push([text, 'warn']);
  const info = (text) => notes.push([text, '']);

  if (limited) warn(`Each side must be between ${SMALLEST_SIDE} in and 16 ft 8 in, so the preview uses the nearest size.`);
  if (oversized) warn('Some text is set larger than the board can hold. Lower its size.');
  if (overfull) warn('Some names don’t fit at the smallest readable size. Choose a larger size, use two signs, or set Columns to Auto.');
  if (loose.length) info(`Placed ${plural(loose.length, 'guest')} without a table ${count === 1 ? 'at table 1' : `across tables 1–${count}`}: ${listSome(loose.map((g) => g.name))}.`);

  if (state.mode === 'split') {
    const unsided = guests.filter((g) => g.side === null);
    if (unsided.length) info(`${plural(unsided.length, 'guest')} with no side, listed on both boards: ${listSome(unsided.map((g) => g.name))}.`);
  }
  if (unknownSides.length) warn(`Side not recognised: ${listSome([...new Set(unknownSides)])}. Use Bride, Groom or Both.`);

  const seen = new Map();
  for (const g of guests) seen.set(g.name.toLowerCase(), [...(seen.get(g.name.toLowerCase()) || []), g.name]);
  const doubles = [...seen.values()].filter((v) => v.length > 1).map((v) => v[0]);
  if (doubles.length) warn(`Listed more than once: ${listSome(doubles)}.`);

  const seats = Number(state.seats) || 10;
  const crowded = groupByTable(guests).filter((t) => t.guests.length > seats);
  if (crowded.length) warn(`More than ${seats} people at: ${listSome(crowded.map((t) => t.title))}.`);

  const shown = state.mode === 'split' ? 2 : Number(state.pages[state.mode]);
  for (let i = 0; i < shown; i++) {
    const c = state.colors[i];
    if (contrast(c.text, c.canvas) < 4.5 || contrast(c.accent, c.canvas) < 3) {
      warn(`Sign ${i + 1}: text or accent color is hard to read on its canvas color.`);
    }
  }

  $('notices').replaceChildren(...notes.map(([text, kind]) => el('li', kind, text)));
  const tables = new Set(guests.map((g) => g.table).filter(Boolean)).size;
  $('statGuests').textContent = guests.length;
  $('statTables').textContent = tables;
  $('statSigns').textContent = signs;
  $('statSize').textContent = sizeText();
}
