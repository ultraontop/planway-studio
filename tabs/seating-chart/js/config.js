'use strict';

/* ---------- Fixed choices ---------- */
// Ready-made sign sizes. Anything else can be typed as feet and inches.
const SIZES = [
  { label: '18 × 24 in', w: 18, h: 24, unit: 'in' },
  { label: '24 × 36 in', w: 24, h: 36, unit: 'in' },
  { label: '30 × 40 in', w: 30, h: 40, unit: 'in' },
  { label: '3 × 4 ft', w: 3, h: 4, unit: 'ft' },
  { label: '3 × 6 ft', w: 3, h: 6, unit: 'ft' },
  { label: '4 × 6 ft', w: 4, h: 6, unit: 'ft' },
  { label: '4 × 8 ft', w: 4, h: 8, unit: 'ft' },
];
const SMALLEST_SIDE = 6;    // inches
const LARGEST_SIDE = 200;   // inches, the largest page a PDF reliably holds

// The chart's own faces (board.css), listed in the font picker under "Built in".
const EVERY_WEIGHT = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const FONTS = [
  ['Chart Elegant', 'Elegant sans', EVERY_WEIGHT],
  ['Chart Roman', 'Engraved serif', [400, 500, 600, 700, 800, 900]],
  ['Chart Garamond', 'Garamond', [300, 400, 500, 600, 700]],
  ['Chart Clean', 'Clean sans'],
  ['Chart SF', 'SF UI Display', EVERY_WEIGHT],
  ['Chart Wasted', 'Wasted Vindey', [400]],
  ['Chart Flourish', 'Flourish (Gabriola)'],
  ['Chart Palatino', 'Palatino'],
  ['Chart Constantia', 'Constantia'],
  ['Chart Gothic', 'Century Gothic'],
  ['Chart Candara', 'Candara'],
];
fontLibrary.addBuiltIn(FONTS);

const color = (bg, canvas, text, accent) => ({ bg, canvas, text, accent });
const THEMES = {
  'Cream and cocoa':     [color('#e6d8cc', '#fcf3ec', '#0f0a07', '#4a321f'), color('#e6d8cc', '#fcf3ec', '#0f0a07', '#4a321f')],
  'Mulberry and harbor': [color('#6e2f45', '#fcf7f6', '#2b1b22', '#6e2f45'), color('#1f4254', '#f5f9f9', '#14262f', '#1f4254')],
  'Blush and sage':      [color('#e7c9c6', '#fffbfa', '#3a2a2c', '#8c4a52'), color('#a9bcaa', '#fbfdfa', '#223026', '#3f6149')],
  'Midnight and gold':   [color('#d6b56c', '#17243c', '#f5f1e6', '#e3c47e'), color('#c3c9d3', '#10202b', '#eef3f6', '#d3dbe6')],
  'Black on white':      [color('#ffffff', '#ffffff', '#111111', '#111111'), color('#ffffff', '#ffffff', '#111111', '#111111')],
};

const MAX_COLUMNS = 10;

/* ---------- Sample guests (made up) ---------- */
const HOUSEHOLDS = [
  ['B', 'Okafor', 'Ada Chidi Ngozi Emeka'], ['B', 'Lindqvist', 'Freja Anders'],
  ['B', 'Marchetti', 'Giulia Paolo Sofia'], ['B', 'Raman', 'Priya Vikram Anjali Dev'],
  ['B', 'Boateng', 'Kwame Efua'], ['B', 'Castellanos', 'Marisol Diego Lucía'],
  ['B', 'Whitfield', 'June Harold'], ['B', 'Nakamura', 'Hana Ren Yui'],
  ['B', 'Delacroix', 'Camille Rémy'], ['B', 'Ashworth', 'Imogen Theo Beatrix'],
  ['B', 'Haddad', 'Layla Omar Nour'], ['B', 'Kowalczyk', 'Zofia Marek'],
  ['B', 'Ferreira', 'Inês Tiago Beatriz'], ['B', 'Sinclair', 'Moira Callum'],
  ['G', 'Abernathy', 'Julian Ruth Peter Clara'], ['G', 'Villanueva', 'Rosa Mateo'],
  ['G', 'Hollingsworth', 'Edith Simon'], ['G', 'Petrov', 'Katya Ivan Misha'],
  ['G', 'Adeyemi', 'Tolu Femi Bisi'], ['G', 'Brennan', 'Aoife Declan Niamh'],
  ['G', 'Yildiz', 'Selin Emre'], ['G', 'Chen', 'Mei Wen Lucas Grace'],
  ['G', 'Novak', 'Petra Luka'], ['G', 'Fitzgerald', 'Nora Owen'],
  ['G', 'Moreau', 'Élise Gabriel Louis'], ['G', 'Eriksen', 'Sigrid Magnus'],
  ['G', 'Quintero', 'Valentina Andrés'], ['G', 'Rosenthal', 'Miriam Asher Talia'],
];

function sampleCsv() {
  const rows = ['Name, Table, Side'];
  let seated = 0;
  for (const [side, family, firsts] of HOUSEHOLDS) {
    for (const first of firsts.split(' ')) {
      rows.push(`${first} ${family}, ${Math.floor(seated++ / 8) + 1}, ${side === 'B' ? 'Bride' : 'Groom'}`);
    }
  }
  return rows.join('\n');
}
