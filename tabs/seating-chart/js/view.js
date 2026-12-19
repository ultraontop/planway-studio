'use strict';

/* ---------- Sign geometry ---------- */
const toInches = (ft, inches) => (Math.max(0, Number(ft)) || 0) * 12 + (Math.max(0, Number(inches)) || 0);
const withinLimits = (n) => Math.min(LARGEST_SIDE, Math.max(SMALLEST_SIDE, n));

function sheetSize() {
  const typedW = toInches(state.wFt, state.wIn);
  const typedH = toInches(state.hFt, state.hIn);
  const w = withinLimits(typedW);
  const h = withinLimits(typedH);
  const shortSide = Math.min(w, h);
  const bleed = state.bleed ? 0.125 : 0;
  // Name sizes in points. The floor stops rising once text is readable from a few steps away.
  const min = Math.min(30, Math.max(7, shortSide * 0.8));
  const max = Math.max(min * 2.4, shortSide * 1.8);
  return { w: w + bleed * 2, h: h + bleed * 2, bleed, min, max, shortSide, limited: w !== typedW || h !== typedH };
}

function dimensionText(ft, inches) {
  const parts = [];
  if (Number(ft)) parts.push(`${Number(ft)} ft`);
  if (Number(inches) || !parts.length) parts.push(`${Number(inches) || 0} in`);
  return parts.join(' ');
}

function sizeText() {
  const { wFt, wIn, hFt, hIn } = state;
  if (!Number(wFt) && !Number(hFt)) return `${Number(wIn) || 0} × ${Number(hIn) || 0} in`;
  if (!Number(wIn) && !Number(hIn)) return `${Number(wFt) || 0} × ${Number(hFt) || 0} ft`;
  return `${dimensionText(wFt, wIn)} × ${dimensionText(hFt, hIn)}`;
}

// Nothing is drawn until both sides have a size.
const hasSize = () => toInches(state.wFt, state.wIn) > 0 && toInches(state.hFt, state.hIn) > 0;

function matchingPreset() {
  if (!toInches(state.wFt, state.wIn) && !toInches(state.hFt, state.hIn)) return '';
  const w = toInches(state.wFt, state.wIn);
  const h = toInches(state.hFt, state.hIn);
  const found = SIZES.findIndex((size) => {
    const per = size.unit === 'ft' ? 12 : 1;
    const [a, b] = [size.w * per, size.h * per];
    return (a === w && b === h) || (a === h && b === w);
  });
  return found < 0 ? 'custom' : String(found);
}

function syncSize() {
  for (const id of ['wFt', 'wIn', 'hFt', 'hIn']) $(id).value = state[id];
  $('preset').value = matchingPreset();
}

/* ---------- Render ---------- */
let renderRun = 0;

async function render() {
  const run = ++renderRun;
  await textStyle.loadFonts();
  if (run !== renderRun) return;

  const { guests, unknownSides } = parseGuests(state.guests);
  const { loose, count } = seatUnassigned(guests);
  const plan = boardPlan(guests);
  const size = sheetSize();
  const stage = $('stage');
  const scroll = stage.scrollTop;
  const scrollAcross = stage.scrollLeft;
  stage.replaceChildren();

  $('savePdf').disabled = !hasSize();
  if (!hasSize()) {
    const empty = el('div', 'empty-state');
    empty.append(el('strong', '', 'No boards yet'), el('p', '', 'Enter a sign size to see them.'));
    stage.append(empty);
    stage.classList.remove('zoomed', 'stacked');
    $('notices').replaceChildren();
    $('statGuests').textContent = guests.length;
    $('statTables').textContent = new Set(guests.map((g) => g.table).filter(Boolean)).size;
    $('statSigns').textContent = 0;
    $('statSize').textContent = '–';
    $('statName').textContent = '–';
    $('zoomValue').textContent = '–';
    textStyle.refresh();
    return;
  }

  $('page-size').textContent = `@page { size: ${size.w}in ${size.h}in; margin: 0; }`;
  document.documentElement.style.setProperty('--sheet-w', `${size.w}in`);
  document.documentElement.style.setProperty('--sheet-h', `${size.h}in`);

  const views = [];
  for (const boards of plan) {
    const frame = el('div', 'sheet-frame');
    const sheet = el('div', 'sheet');
    sheet.style.width = `${size.w}in`;
    sheet.style.height = `${size.h}in`;
    sheet.style.setProperty('--bleed', `${size.bleed}in`);
    sheet.style.setProperty('--mat', `${(size.shortSide * (boards.length > 1 ? 0.022 : 0.035)).toFixed(3)}in`);
    sheet.style.setProperty('--min', `${size.min}pt`);
    sheet.style.setProperty('--max', `${size.max}pt`);
    sheet.style.setProperty('--space', state.spacing);
    for (const [id, name] of TITLE_SIZES) sheet.style.setProperty(name, state[id] / 100);
    sheet.style.setProperty('--head-font', `"${state.headFont}", Georgia, serif`);
    sheet.style.setProperty('--name-font', `"${state.nameFont}", system-ui, sans-serif`);
    frame.append(sheet);
    stage.append(frame);
    for (const board of boards) {
      const view = boardNode(board);
      view.frame = frame;
      sheet.append(view.node);
      views.push(view);
    }
  }

  const filled = views.filter((v) => v.groups.length);
  for (const view of views) {
    if (!view.groups.length) view.body.append(el('p', 'empty', 'Add guests to fill this board'));
  }
  const chosen = filled.map(chooseColumns);
  // Boards on one sign share a text size. Separate signs may differ a little, so a
  // short list does not leave its sign half empty.
  const shared = Math.min(...chosen.map((c) => c.fit));
  const spread = plan.length > 1 ? 1.35 : 1;
  let overfull = false;
  filled.forEach((view, i) => {
    fillColumns(view, chosen[i].count);
    view.canvas.classList.toggle('wrap', Boolean(chosen[i].wrapped));
    view.canvas.style.setProperty('--fit', Math.min(chosen[i].fit, shared * spread));
    if (!fits(view)) {
      overfull = true;
      view.frame.classList.add('overfull');
    }
  });

  // Sizes typed in points are exact; the rest of the board shrinks to make room.
  let oversized = false;
  for (const view of views) {
    if (!textStyle.sizes(view.node) || !view.groups.length || fits(view)) continue;
    if (!refit(view)) {
      oversized = true;
      view.frame.classList.add('overfull');
    }
  }

  // Start the lists at the same height on every board.
  const lists = filled.map((view) => view.body.firstElementChild);
  const tallest = Math.max(0, ...lists.map((list) => list.offsetHeight));
  filled.forEach((view, i) => {
    if (isGrid(view)) {
      // Share any spare height between the rows.
      lists[i].style.height = '100%';
      lists[i].style.alignContent = 'space-evenly';
    } else {
      lists[i].style.minHeight = `${Math.min(tallest, view.body.clientHeight)}px`;
    }
  });
  const points = lists.flatMap((list) => [...list.querySelectorAll('li')]).map((li) => parseFloat(getComputedStyle(li).fontSize) * 0.75);
  $('statName').textContent = points.length ? `${Math.round(Math.min(...points))} pt` : '–';

  scaleSheets();
  stage.scrollTop = scroll;
  stage.scrollLeft = scrollAcross;
  textStyle.refresh();
  report({ guests, unknownSides, loose, count, overfull, oversized, signs: plan.length, limited: size.limited });
}

// The preview zoom, as a share of the sign's real size. Null fits the window.
const ZOOM_MAX = 2;
let zoom = null;
let fitScale = 1;
let shownScale = 1;
const zoomMin = () => fitScale / 2;
const withinZoom = (value) => Math.min(ZOOM_MAX, Math.max(zoomMin(), value));

// Zooms while the spot under `point` (by default the middle of the view) stays put.
function zoomTo(value, point) {
  const stage = $('stage');
  const view = stage.getBoundingClientRect();
  const at = point || { x: view.left + stage.clientWidth / 2, y: view.top + stage.clientHeight / 2 };
  const away = (node) => {
    const r = node.getBoundingClientRect();
    return Math.hypot(Math.max(r.left - at.x, 0, at.x - r.right), Math.max(r.top - at.y, 0, at.y - r.bottom));
  };
  const frame = [...stage.querySelectorAll('.sheet-frame')].sort((a, b) => away(a) - away(b))[0];
  if (!frame) return;
  const before = frame.getBoundingClientRect();
  // A point in the gap or the margin would leave the board off screen, so a
  // board is centred across, or shown from its top, instead.
  const across = at.x >= before.left && at.x <= before.right;
  const down = at.y >= before.top && at.y <= before.bottom;
  const share = { x: across ? (at.x - before.left) / before.width : 0.5, y: down ? (at.y - before.top) / before.height : 0 };
  const to = { x: at.x, y: down ? at.y : view.top + 20 };
  zoom = value === null ? null : withinZoom(value);
  scaleSheets();
  if (zoom === null) {
    stage.scrollTo(0, 0);
    return;
  }
  const after = frame.getBoundingClientRect();
  stage.scrollLeft += after.left + share.x * after.width - to.x;
  stage.scrollTop += after.top + share.y * after.height - to.y;
}

function setupZoom() {
  const stage = $('stage');
  $('zoom').addEventListener('input', () => zoomTo(zoomMin() * (ZOOM_MAX / zoomMin()) ** ($('zoom').value / 1000)));
  $('zoomOut').addEventListener('click', () => zoomTo(shownScale / 1.25));
  $('zoomIn').addEventListener('click', () => zoomTo(shownScale * 1.25));
  $('zoomFit').addEventListener('click', () => zoomTo(null));
  $('zoomActual').addEventListener('click', () => zoomTo(1));
  // Ctrl + mouse wheel, or a pinch on a touchpad.
  stage.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomTo(shownScale * Math.exp(-event.deltaY * 0.002), { x: event.clientX, y: event.clientY });
  }, { passive: false });
  // Drag to move around a zoomed board. Touch screens already scroll by dragging.
  let drag = null;
  stage.addEventListener('pointerdown', (event) => {
    if (zoom === null || event.pointerType !== 'mouse' || event.button !== 0) return;
    drag = { x: event.clientX + stage.scrollLeft, y: event.clientY + stage.scrollTop };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  stage.addEventListener('pointermove', (event) => {
    if (!drag) return;
    stage.scrollLeft = drag.x - event.clientX;
    stage.scrollTop = drag.y - event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, () => { drag = null; });
}

// Where the sign is cut, and where lettering should stay clear of the cut.
const SAFE_INCHES = 0.5;
function printGuides(frame, trim, safe) {
  let guides = frame.querySelector(':scope > .guides');
  if (!guides) {
    guides = el('div', 'guides');
    guides.append(el('i', 'trim'), el('i', 'safe'), el('b', '', 'Red: cut line · Blue: 0.5 in safe area'));
    frame.append(guides);
  }
  guides.querySelector('.trim').style.inset = `${trim}px`;
  guides.querySelector('.safe').style.inset = `${safe}px`;
}

function scaleSheets() {
  const stage = $('stage');
  const frames = [...stage.querySelectorAll('.sheet-frame')];
  if (!frames.length) return;
  const size = sheetSize();
  const w = size.w * 96;
  const h = size.h * 96;
  const style = getComputedStyle(stage);
  const gap = parseFloat(style.columnGap) || 0;
  const roomW = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 8;
  const roomH = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const side = Math.min((roomW - gap * (frames.length - 1)) / frames.length / w, roomH / h);
  const stacked = Math.min(roomW / w, roomH / h);
  // Side by side while that stays readable, otherwise one above the other.
  const inRow = side >= stacked * 0.6;
  fitScale = Math.max(0.01, Math.min(1, inRow ? side : stacked));
  const scale = zoom === null ? fitScale : withinZoom(zoom);
  shownScale = scale;
  // Zoomed boards keep the arrangement they had when fitted.
  stage.classList.toggle('zoomed', zoom !== null);
  stage.classList.toggle('stacked', !inRow);
  const position = Math.round((1000 * Math.log(scale / zoomMin())) / Math.log(ZOOM_MAX / zoomMin()));
  $('zoom').value = position;
  $('zoom').setAttribute('aria-valuetext', `${Math.round(scale * 100)}%`);
  $('zoomValue').textContent = `${Math.round(scale * 100)}%`;
  for (const frame of frames) {
    frame.style.width = `${w * scale}px`;
    frame.style.height = `${h * scale}px`;
    frame.firstElementChild.style.transform = `scale(${scale})`;
    printGuides(frame, size.bleed * 96 * scale, (size.bleed + SAFE_INCHES) * 96 * scale);
  }
  textStyle.mark();
}
