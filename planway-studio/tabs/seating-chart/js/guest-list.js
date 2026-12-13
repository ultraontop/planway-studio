'use strict';

/* ---------- Reading the guest list ---------- */
function splitRow(line, delimiter) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (ch === delimiter) { cells.push(cell.trim()); cell = ''; }
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

function parseSide(value) {
  const v = value.trim().toLowerCase();
  if (!v || v === 'both') return { side: null };
  if (['b', 'bride', "bride's side", state.side0.trim().toLowerCase()].includes(v)) return { side: 0 };
  if (['g', 'groom', "groom's side", state.side1.trim().toLowerCase()].includes(v)) return { side: 1 };
  return { side: null, unknown: value };
}

function parseGuests(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const guests = [];
  const unknownSides = [];
  if (!lines.length) return { guests, unknownSides };

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  let cols = { name: 0, table: 1, side: 2 };
  const header = splitRow(lines[0], delimiter).map((c) => c.toLowerCase());
  const find = (pattern) => header.findIndex((c) => pattern.test(c));
  if (/^(name|guest|guest name|full name|first|first name)$/.test(header[0])) {
    cols = {
      name: find(/^(name|guest|guest name|full name)$/),
      first: find(/^first( name)?$/),
      last: find(/^(last( name)?|surname)$/),
      table: find(/^table/),
      side: find(/^side/),
    };
    lines.shift();
  }

  for (const line of lines) {
    const cells = splitRow(line, delimiter);
    const get = (i) => (i >= 0 && cells[i]) || '';
    let name = cols.name >= 0 ? get(cols.name) : '';
    let first = '';
    let last = '';
    if (!name) {
      first = get(cols.first);
      last = get(cols.last);
      name = `${first} ${last}`.trim();
    }
    if (!name) continue;

    if (!first && !last) {
      if (name.includes(',')) {
        [last, first] = name.split(',').map((s) => s.trim());
        name = `${first} ${last}`.trim();
      } else {
        const core = name
          .replace(/^((mr|mrs|ms|miss|dr|rev)\b\.?\s*((&|and)\s+)?)+/i, '')
          .replace(/\s+(&|and)\s+family$/i, '') || name;
        const words = core.split(/\s+/);
        if (words.length > 1 && /^(jr|sr|ii|iii|iv)\.?$/i.test(words[words.length - 1])) words.pop();
        const particle = words.length > 2 && /^(de|da|di|du|van|von|le|la)$/i.test(words[words.length - 2]);
        last = words.slice(particle ? -2 : -1).join(' ');
        first = words[0];
      }
    }

    const table = get(cols.table).replace(/^table\s*#?\s*/i, '').trim();
    const { side, unknown } = parseSide(get(cols.side));
    if (unknown) unknownSides.push(unknown);
    guests.push({ name, first: first || name, last: last || name, table: /^\d+$/.test(table) ? String(Number(table)) : table, side });
  }
  return { guests, unknownSides };
}

// Level out numbered tables, keeping people who are listed together at the same table.
function seatUnassigned(guests) {
  const loose = guests.filter((g) => !g.table);
  const highest = Math.max(0, ...guests.filter((g) => /^\d+$/.test(g.table)).map((g) => Number(g.table)));
  const seats = Math.max(1, Number(state.seats) || 10);
  let count = Math.min(100, Math.max(Math.floor(Number(state.tableCount)) || 0, highest));
  if (!count && loose.length) count = Math.ceil(loose.length / seats);
  if (!loose.length) return { loose, count };

  const load = Array.from({ length: count }, (_, i) => guests.filter((g) => g.table === String(i + 1)).length);
  const quota = load.map(() => 0);
  for (let n = 0; n < loose.length; n++) {
    let target = 0;
    for (let t = 1; t < count; t++) if (load[t] + quota[t] < load[target] + quota[target]) target = t;
    quota[target]++;
  }
  const queue = [...loose].sort((a, b) => (a.side ?? 2) - (b.side ?? 2));
  quota.forEach((q, t) => queue.splice(0, q).forEach((g) => { g.table = String(t + 1); }));
  return { loose, count };
}

/* ---------- Grouping ---------- */
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function compareNames(a, b) {
  const [x, y] = state.sortBy === 'first' ? ['first', 'last'] : ['last', 'first'];
  return collator.compare(a[x], b[x]) || collator.compare(a[y], b[y]);
}

const tableTitle = (table) => (/^\d+$/.test(table) ? `Table ${table}` : /table/i.test(table) ? table : `${table} table`);

function groupByTable(guests) {
  const map = new Map();
  for (const g of guests) {
    if (!map.has(g.table)) map.set(g.table, []);
    map.get(g.table).push(g);
  }
  // Named tables (head table and so on) come first, then numbers in order.
  const keys = [...map.keys()];
  const named = keys.filter((k) => !/^\d+$/.test(k));
  const numbered = keys.filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b);
  return [...named, ...numbered].map((k) => ({ title: tableTitle(k), letters: false, guests: map.get(k) }));
}

function groupByLetter(guests) {
  const map = new Map();
  for (const g of [...guests].sort(compareNames)) {
    const key = state.sortBy === 'first' ? g.first : g.last;
    let letter = key.normalize('NFD').charAt(0).toUpperCase();
    if (!/\p{L}/u.test(letter)) letter = '#';
    if (!map.has(letter)) map.set(letter, []);
    map.get(letter).push(g);
  }
  return [...map].map(([title, list]) => ({ title, letters: true, guests: list }));
}

// Split items, in order, into k runs whose weights are as even as possible.
function partition(items, k, weight) {
  const n = items.length;
  k = Math.max(1, Math.min(k, n));
  const sum = [0];
  items.forEach((item, i) => sum.push(sum[i] + weight(item)));
  let cost = sum.map((s) => s * s);
  const cuts = [];
  for (let c = 1; c < k; c++) {
    const next = new Array(n + 1).fill(Infinity);
    const cut = new Array(n + 1).fill(0);
    for (let i = c + 1; i <= n; i++) {
      for (let j = c; j < i; j++) {
        const total = cost[j] + (sum[i] - sum[j]) ** 2;
        if (total <= next[i]) { next[i] = total; cut[i] = j; }
      }
    }
    cost = next;
    cuts.push(cut);
  }
  const runs = [];
  let end = n;
  for (let c = cuts.length - 1; c >= 0; c--) {
    const start = cuts[c][end];
    runs.unshift(items.slice(start, end));
    end = start;
  }
  runs.unshift(items.slice(0, end));
  return runs;
}

const heightOf = (group) => group.guests.length + 2.2;
const columnWeight = (group) => (state.balance === 'count' && !group.letters ? 1 : heightOf(group));
