'use strict';

/* ---------- Building boards ---------- */
function boardPlan(guests) {
  const pages = Number(state.pages[state.mode]) || 1;
  if (state.mode === 'split') {
    const group = state.splitBy === 'az' ? groupByLetter : groupByTable;
    // Guests with no side are listed on both boards so nobody is left off.
    const boards = [0, 1].map((side) => ({
      colors: side,
      heading: side ? state.side1 : state.side0,
      groups: group(guests.filter((g) => g.side === side || g.side === null)),
    }));
    return pages === 1 ? [boards] : [[boards[0]], [boards[1]]];
  }
  const groups = state.mode === 'az' ? groupByLetter(guests) : groupByTable(guests);
  const runs = pages === 2 && groups.length > 1 ? partition(groups, 2, heightOf) : [groups];
  return runs.map((run, i) => [{ colors: i, heading: '', groups: run }]);
}

function groupNode(group) {
  const node = el('div', group.letters ? 'group letters' : 'group');
  const title = state.style === 'grid' ? group.title.replace(/^Table (\d)$/, 'Table 0$1') : group.title;
  const heading = el('h3', '', title);
  textStyle.apply(heading, `table:${group.title}`);
  node.append(heading);
  const list = el('ul');
  for (const g of group.guests) {
    const item = el('li');
    if (group.letters) {
      const label = state.sortBy === 'first' || g.last === g.name ? g.name : `${g.last}, ${g.name.replace(g.last, '').trim()}`;
      item.append(el('span', 'who', label), el('span', 'leader'), el('span', 'seat', g.table));
    } else {
      item.textContent = g.name;
    }
    if (g.name.length > 40) item.classList.add('long');
    textStyle.apply(item, `name:${g.name}|${g.table}`);
    list.append(item);
  }
  node.append(list);
  return node;
}

function boardNode(board) {
  const scheme = state.colors[board.colors];
  const node = el('div', state.style === 'grid' ? 'board elegant' : 'board');
  node.style.setProperty('--bg', scheme.bg);
  node.style.setProperty('--canvas', scheme.canvas);
  node.style.setProperty('--text', scheme.text);
  node.style.setProperty('--accent', scheme.accent);

  const canvas = el('div', 'canvas');
  const inner = el('div', 'inner');
  const head = el('header', 'head');
  if (state.subtitle) head.append(el('h2', '', state.subtitle));
  if (board.heading) head.append(el('p', 'side', board.heading));
  if (state.mode === 'az' || (state.mode === 'split' && state.splitBy === 'az')) {
    head.append(el('p', 'when', 'Your table number follows your name'));
  }
  for (const line of head.children) {
    textStyle.apply(line, line.matches('h2') ? 'heading:' : line.matches('.side') ? `side:${board.colors}` : 'when:');
  }

  const body = el('div', 'body');
  if (head.childElementCount) inner.append(head);
  inner.append(body);
  canvas.append(inner);
  node.append(canvas);
  textures.apply(node, board.colors, 'bg');
  textures.apply(canvas, board.colors, 'canvas');
  return { node, canvas, body, groups: board.groups };
}

const isGrid = (view) => state.style === 'grid' && !view.groups[0]?.letters;

// Tables sit in rows so their headings line up, and a short last row is centred.
function fillGrid(view, count) {
  const grid = el('div', 'columns grid');
  grid.style.setProperty('--cols', count);
  const nodes = view.groups.map(groupNode);
  const alone = nodes.length % count === 1 && count > 1;
  if (alone && view.groups[nodes.length - 1].guests.length > 8) nodes[nodes.length - 1].classList.add('wide');
  grid.append(...nodes);
  view.body.replaceChildren(grid);
}

function fillColumns(view, count) {
  if (isGrid(view)) {
    fillGrid(view, count);
    return;
  }
  const columns = el('div', 'columns');
  for (const run of partition(view.groups, count, columnWeight)) {
    const column = el('div', 'column');
    column.append(...run.map(groupNode));
    columns.append(column);
  }
  view.body.replaceChildren(columns);
}

/* ---------- Fitting text to the board ---------- */
function fits(view) {
  const columns = view.body.firstElementChild;
  const limit = view.body.clientHeight + 1;
  if (columns.scrollWidth > columns.clientWidth + 1 || columns.offsetHeight > limit) return false;
  for (const column of columns.children) if (column.offsetHeight > limit) return false;
  for (const line of columns.querySelectorAll('li, h3')) if (line.scrollWidth > line.clientWidth + 1) return false;
  return true;
}

function largestFit(view) {
  let low = 0.2;
  let high = 3.5;
  view.canvas.classList.remove('wrap');
  view.canvas.style.setProperty('--fit', low);
  if (!fits(view)) {
    view.canvas.classList.add('wrap');
    if (!fits(view)) return { fit: low, ok: false };
  }
  for (let i = 0; i < 11; i++) {
    const mid = (low + high) / 2;
    view.canvas.style.setProperty('--fit', mid);
    if (fits(view)) low = mid;
    else high = mid;
  }
  view.canvas.style.setProperty('--fit', low);
  return { fit: low, ok: true };
}

// Finds room again after some text was given a set size.
function refit(view) {
  const most = Number(view.canvas.style.getPropertyValue('--fit'));
  for (const wrap of [false, true]) {
    if (wrap) view.canvas.classList.add('wrap');
    let low = 0.2;
    let high = most;
    view.canvas.style.setProperty('--fit', low);
    if (!fits(view)) continue;
    for (let i = 0; i < 10; i++) {
      const mid = (low + high) / 2;
      view.canvas.style.setProperty('--fit', mid);
      if (fits(view)) low = mid;
      else high = mid;
    }
    view.canvas.style.setProperty('--fit', low);
    return true;
  }
  view.canvas.style.setProperty('--fit', most);
  return false;
}

// Try each column count and keep the one that gives the largest, best filled layout.
function chooseColumns(view) {
  const n = view.groups.length;
  const wanted = Number(state.columns);
  const options = wanted
    ? [Math.min(wanted, n)]
    : isGrid(view)
      ? Array.from({ length: Math.max(1, Math.min(6, n) - 1) }, (_, i) => Math.min(n, i + 2))
      : Array.from({ length: Math.min(MAX_COLUMNS, n) }, (_, i) => i + 1);

  const tried = options.map((count) => {
    fillColumns(view, count);
    const { fit, ok } = largestFit(view);
    const columns = view.body.firstElementChild;
    const size = parseFloat(getComputedStyle(columns).fontSize);
    const used = columns.offsetHeight / Math.max(1, view.body.clientHeight);
    // The grid favours three across.
    const ragged = isGrid(view) ? (count === 3 ? 0 : 0.3) : state.mode !== 'az' && n % count ? 0.06 : 0;
    const wrapped = view.canvas.classList.contains('wrap');
    return { count, fit, ok, size, wrapped, balance: Math.abs(used - 0.85) + ragged };
  });

  let usable = tried.filter((t) => t.ok && !t.wrapped);
  if (!usable.length) usable = tried.filter((t) => t.ok);
  if (!usable.length) return tried[tried.length - 1];
  const biggest = Math.max(...usable.map((t) => t.size));
  return usable.filter((t) => t.size >= biggest * (isGrid(view) ? 0.82 : 0.95)).sort((a, b) => a.balance - b.balance)[0];
}
