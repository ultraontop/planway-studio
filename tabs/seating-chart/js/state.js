'use strict';

/* ---------- State ---------- */
const DEFAULTS = {
  mode: 'split',
  pages: { split: 2, tables: 1, az: 1 },
  splitBy: 'table',
  side0: '',
  side1: '',
  tableCount: '',
  seats: '',
  columns: 'auto',
  balance: 'height',
  sortBy: 'last',
  spacing: '1',
  headScale: 100,
  sideScale: 100,
  tableScale: 100,
  textStyles: { roles: {}, items: {} },
  textures: [{}, {}],
  guests: '',
  subtitle: '',
  style: 'grid',
  headFont: 'Chart Elegant',
  nameFont: 'Cormorant Garamond',
  colors: THEMES['Black on white'],
  wFt: '',
  wIn: '',
  hFt: '',
  hIn: '',
  bleed: false,
  dpi: 150,
};

// Every visit starts fresh: nothing is read from, or written to, browser storage.
const state = structuredClone(DEFAULTS);

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
