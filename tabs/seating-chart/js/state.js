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

// The saved chart, with anything damaged left at its default.
const state = store.merge(structuredClone(DEFAULTS), store.load('seating-chart') || undefined);
if (!['split', 'tables', 'az'].includes(state.mode)) state.mode = DEFAULTS.mode;
if (!(state.colors.length === 2 && state.colors.every((c) => c?.bg && c.canvas && c.text && c.accent))) state.colors = structuredClone(DEFAULTS.colors);
if (!(state.textures.length === 2 && state.textures.every((t) => t && typeof t === 'object'))) state.textures = [{}, {}];

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
