'use strict';

/* The floor plan tab: the settings, the layers and moving things on the sheet.
   Nothing is stored, so every visit starts empty. All sizes are in feet.
   Uses planLayout (layout.js), planScene (scene.js), planPdf (pdf.js), picker and
   fontLibrary. */
(() => {
  const $ = (id) => document.getElementById(id);
  const limit = (value, low, high) => Math.min(high, Math.max(low, value));
  const snap = (value) => Math.round(value * 2) / 2; // half a foot

  // What each thing added to the floor starts as.
  const ELEMENTS = {
    couple: { name: 'Couple', label: 'COUPLE', w: 8, h: 4, shape: 'rect', wish: (W, H, w, h) => ({ x: W / 2, y: h / 2 + 1 }) },
    band: { name: 'Band / DJ', label: 'BAND', w: 10, h: 6, shape: 'rect', wish: (W, H, w, h) => ({ x: W / 2, y: H - h / 2 - 1 }) },
    photo: { name: 'Photography', label: 'P', w: 4, h: 4, shape: 'rect', wish: (W, H, w, h) => ({ x: W - w / 2 - 1, y: h / 2 + 1 }) },
    entrance: { name: 'Entrance', label: 'ENTRANCE', w: 8, h: 2, shape: 'rect', wish: (W, H, w, h) => ({ x: w / 2, y: H / 2 }) },
    buffet: { name: 'Buffet', label: 'BUFFET', w: 12, h: 3, shape: 'rect', wish: (W, H, w) => ({ x: W - w / 2 - 1, y: H / 2 }) },
    bar: { name: 'Bar', label: 'BAR', w: 8, h: 3, shape: 'rect', wish: (W, H, w, h) => ({ x: w / 2 + 1, y: h / 2 + 1 }) },
    dance: { name: 'Dance floor', label: 'DANCE FLOOR', w: 16, h: 16, shape: 'rect', wish: (W, H) => ({ x: W / 2, y: H / 2 }) },
    custom: { name: 'Block', label: 'BLOCK', w: 5, h: 4, shape: 'rect', wish: (W, H, w, h) => ({ x: w / 2 + 1, y: H - h / 2 - 1 }) },
  };

  const blank = () => ({
    couple: '', heading: '', venue: '', date: '', note: '',
    groundW: '', groundH: '', count: '', shape: 'round', size: '', depth: '',
    ground: null,   // the ground the items are laid out on, once both sides are known
    orientation: 'auto',
    grid: true,
    headFont: '',
    labelFont: '',
    colors: { page: '#ffffff', ground: '#ffffff', table: '#ffffff', line: '#1d1d1f', ink: '#1d1d1f', title: '#4a321f' },
    items: [],      // back to front
    next: 1,
    moved: false,   // tables placed by hand are not rearranged when an item is added
    short: 0,       // tables that did not fit
  });

  let state = blank();
  let selected = null;
  let zoom = 1;
  let sheet = null; // what was last drawn

  const find = (id) => state.items.find((item) => item.id === id);
  const current = () => find(selected);
  const tables = () => state.items.filter((item) => item.kind === 'table');
  function nameOf(item) {
    if (item.kind === 'table') return `Table ${item.label}`;
    if (item.kind === 'custom') return item.label || 'Block';
    const type = ELEMENTS[item.kind];
    // "Band" alone says enough until the label is something else, such as "DJ".
    return !item.label || item.label === type.label ? type.name : `${type.name}: ${item.label}`;
  }

  const BEGIN = 'Enter the ground size to begin.';
  const READY = 'Drag to adjust, then save as an A4 or A3 PDF.';

  /* ---------- History ---------- */
  const past = [];
  const future = [];
  let present = JSON.stringify(state);
  let pending = 0;

  function commit() {
    clearTimeout(pending);
    pending = 0;
    const now = JSON.stringify(state);
    if (now !== present) {
      past.push(present);
      if (past.length > 100) past.shift();
      future.length = 0;
      present = now;
    }
    historyButtons();
  }

  // Typing makes one undo step, not one for each letter.
  function changed() {
    clearTimeout(pending);
    pending = setTimeout(commit, 500);
    refresh();
    historyButtons();
  }

  function travel(from, to) {
    settle();
    commit();
    if (!from.length) return;
    to.push(present);
    present = from.pop();
    state = JSON.parse(present);
    if (!current()) selected = null;
    picker.close();
    fillForm();
    refresh();
    historyButtons();
  }

  const undo = () => travel(past, future);
  const redo = () => travel(future, past);

  function historyButtons() {
    $('undoButton').disabled = !past.length && !pending;
    $('redoButton').disabled = !future.length;
  }

  /* ---------- Placing tables ---------- */
  const number = (text, low, high) => {
    const value = Number(text);
    return text !== '' && value >= low && value <= high ? value : null;
  };

  function tableSize() {
    const w = number(state.size, 1, 40);
    const h = state.shape === 'round' ? w : number(state.depth, 1, 40);
    return w && h ? { w, h, shape: state.shape } : null;
  }

  // Numbers run left to right, row by row. Names typed by hand are kept.
  function renumber() {
    const list = tables().sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
    list.forEach((table, i) => { if (/^\d+$/.test(table.label)) table.label = String(i + 1); });
  }

  const newTable = (size) => ({
    id: state.next++, kind: 'table', label: String(tables().length + 1), x: 0, y: 0,
    w: size.w, h: size.h, shape: size.shape, rotate: 0, fill: null, line: null, ink: null, hidden: false, locked: false,
  });

  // Matches the tables to the settings and spreads out those that are not locked.
  function arrange() {
    state.short = 0;
    const ground = state.ground;
    const size = tableSize();
    if (!ground || !size) return;

    let list = tables();
    const wanted = number(state.count, 0, 300);
    const count = wanted === null ? list.length : Math.floor(wanted);

    // Too many: take away from the highest numbers, leaving locked ones.
    const spare = list.filter((t) => !t.locked)
      .sort((a, b) => (parseInt(b.label, 10) || 0) - (parseInt(a.label, 10) || 0))
      .slice(0, Math.max(0, list.length - count));
    state.items = state.items.filter((item) => !spare.includes(item));
    list = tables();
    // Too few: new ones go to the back of the floor.
    while (list.length < count) {
      const table = newTable(size);
      state.items.unshift(table);
      list.push(table);
    }

    const free = list.filter((t) => !t.locked).sort((a, b) => (parseInt(a.label, 10) || 0) - (parseInt(b.label, 10) || 0));
    const blocks = state.items.filter((item) => !item.hidden && (item.kind !== 'table' || item.locked));
    const places = planLayout.arrange(ground.w, ground.h, free.length, size, blocks);
    free.forEach((table, i) => Object.assign(table, { w: size.w, h: size.h, shape: size.shape, rotate: 0 }, places[i]));
    // Those with no room are left out, and reported.
    const homeless = free.slice(places.length);
    state.items = state.items.filter((item) => !homeless.includes(item));
    state.short = homeless.length;
    state.moved = false;
    renumber();
    if (selected && !current()) selected = null;
  }

  // A new ground size keeps each item in the same part of the floor.
  function fitGround() {
    const w = number(state.groundW, 5, 2000);
    const h = number(state.groundH, 5, 2000);
    if (!w || !h) return;
    const old = state.ground;
    state.ground = { w, h };
    if (!old) return;
    for (const item of state.items) {
      item.x *= w / old.w;
      item.y *= h / old.h;
      Object.assign(item, planLayout.inside(item, w, h));
    }
  }

  // The settings are applied shortly after typing stops.
  let waiting = 0;
  function apply() {
    clearTimeout(waiting);
    waiting = 0;
    fitGround();
    arrange();
    commit();
    refresh();
  }
  function settle() {
    if (waiting) apply();
  }
  function later() {
    clearTimeout(waiting);
    waiting = setTimeout(apply, 600);
  }

  /* ---------- Adding and removing ---------- */
  function addElement(kind) {
    settle();
    const ground = state.ground;
    if (!ground) return;
    let item;
    if (kind === 'table') {
      const size = tableSize() || { w: Math.min(5, ground.w), h: Math.min(5, ground.h), shape: state.shape };
      item = newTable(size);
      Object.assign(item, planLayout.spot(ground.w, ground.h, item, state.items, { x: ground.w / 2, y: ground.h / 2 }));
      state.items.push(item);
      state.count = String(tables().length);
      state.moved = true;
    } else {
      const type = ELEMENTS[kind];
      const w = Math.min(type.w, ground.w);
      const h = Math.min(type.h, ground.h);
      item = { id: state.next++, kind, label: type.label, w, h, shape: type.shape, rotate: 0, fill: null, line: null, ink: null, hidden: false, locked: false, ...type.wish(ground.w, ground.h, w, h) };
      // Tables still where they were placed make room; otherwise the item finds it.
      const rearrange = !state.moved && tables().length && tableSize();
      const others = state.items.filter((other) => (rearrange ? other.kind !== 'table' : true));
      Object.assign(item, planLayout.spot(ground.w, ground.h, item, others, item));
      state.items.push(item);
      if (rearrange) arrange();
    }
    selected = item.id;
    fillForm();
    refresh();
    commit();
    if (kind === 'custom') $('pLabel').select();
  }

  function remove(id) {
    commit();
    const item = find(id);
    if (!item) return;
    state.items = state.items.filter((other) => other !== item);
    if (item.kind === 'table') state.count = String(tables().length);
    if (selected === id) selected = null;
    picker.close();
    fillForm();
    refresh();
    commit();
  }

  function duplicate() {
    const item = current();
    if (!item) return;
    const copy = { ...item, id: state.next++, locked: false };
    if (item.kind === 'table') copy.label = String(tables().length + 1);
    const { w, h } = state.ground;
    Object.assign(copy, planLayout.spot(w, h, copy, state.items, item));
    state.items.splice(state.items.indexOf(item) + 1, 0, copy);
    if (item.kind === 'table') {
      state.count = String(tables().length);
      state.moved = true;
    }
    selected = copy.id;
    fillForm();
    refresh();
    commit();
  }

  function reorder(step) {
    const from = state.items.indexOf(current());
    const to = from + step;
    if (from < 0 || to < 0 || to >= state.items.length) return;
    const [item] = state.items.splice(from, 1);
    state.items.splice(to, 0, item);
    refresh();
    commit();
  }

  function reset() {
    if ((past.length || pending || waiting) && !window.confirm('Clear the whole floor plan? This can’t be undone.')) return;
    clearTimeout(waiting);
    clearTimeout(pending);
    waiting = pending = 0;
    state = blank();
    selected = null;
    zoom = 1;
    past.length = future.length = 0;
    present = JSON.stringify(state);
    picker.close();
    fillForm();
    refresh();
    historyButtons();
    $('status').textContent = BEGIN;
  }

  /* ---------- Drawing ---------- */
  function overlapping() {
    const shown = state.items.filter((item) => !item.hidden);
    const bad = new Set();
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        if (planLayout.gap(shown[i], shown[j]) < -0.01) bad.add(shown[i]).add(shown[j]);
      }
    }
    return bad;
  }

  function draw() {
    sheet = planScene.build(state);
    const { page, ground } = sheet;
    const stage = $('stage');
    const fit = Math.max(0.5, Math.min((stage.clientWidth - 56) / page.w, (stage.clientHeight - 100) / page.h));
    const scale = fit * zoom; // screen pixels per millimetre of A4
    let over = '';

    if (ground) {
      const box = (item, className) => {
        const [w, h] = [item.w * ground.scale, item.h * ground.scale];
        const [cx, cy] = [ground.x + item.x * ground.scale, ground.y + item.y * ground.scale];
        const turn = item.rotate ? ` transform="rotate(${item.rotate} ${cx} ${cy})"` : '';
        return item.shape === 'round'
          ? `<ellipse class="${className}" cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}"${turn}/>`
          : `<rect class="${className}" x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}"${turn}/>`;
      };
      for (const item of overlapping()) over += box(item, 'clash');
      const item = current();
      if (item && !item.hidden) {
        over += box(item, 'selection');
        if (!item.locked) {
          const a = ((item.rotate || 0) * Math.PI) / 180;
          const hx = ground.x + (item.x + (item.w * Math.cos(a) - item.h * Math.sin(a)) / 2) * ground.scale;
          const hy = ground.y + (item.y + (item.w * Math.sin(a) + item.h * Math.cos(a)) / 2) * ground.scale;
          const side = 9 / scale;
          over += `<rect class="handle" data-handle="size" x="${hx - side / 2}" y="${hy - side / 2}" width="${side}" height="${side}"/>`;
          // The knob sits a little way out from the middle of the top side.
          const at = (out) => [ground.x + item.x * ground.scale + Math.sin(a) * out, ground.y + item.y * ground.scale - Math.cos(a) * out];
          const edge = (item.h / 2) * ground.scale;
          const [from, to] = [at(edge), at(edge + 18 / scale)];
          over += `<line class="selection" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"/>`
            + `<circle class="handle turn" data-handle="turn" cx="${to[0]}" cy="${to[1]}" r="${side * 0.65}"><title>Drag to rotate</title></circle>`;
        }
      }
    } else {
      over = `<text x="${page.w / 2}" y="${page.h / 2}" text-anchor="middle" font-size="5" fill="#8e8e93">Enter the ground size to begin</text>`;
    }

    const shapes = sheet.shapes.map(planScene.element).join('');
    $('sheet').innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${page.w * scale}" height="${page.h * scale}" viewBox="0 0 ${page.w} ${page.h}">${shapes}${over}</svg>`;
    for (const node of $('sheet').querySelectorAll('[data-id]')) {
      if (find(Number(node.dataset.id))?.locked) node.dataset.locked = '';
    }
    $('zoomValue').textContent = `${Math.round(zoom * 100)}%`;
  }

  const fill = (field, value) => { if (field !== document.activeElement) field.value = value; };

  // Settings fields, from the state.
  function fillForm() {
    for (const id of ['couple', 'heading', 'venue', 'date', 'note', 'groundW', 'groundH', 'count', 'shape', 'size', 'depth', 'orientation']) fill($(id), state[id]);
    $('grid').checked = state.grid;
    shapeFields();
    showFonts();
  }

  const FONT_BUTTONS = ['headFont', 'labelFont'];
  function showFonts() {
    for (const id of FONT_BUTTONS) fontLibrary.show($(id), state[id]);
  }

  function shapeFields() {
    const round = state.shape === 'round';
    $('sizeLabel').textContent = round ? 'Diameter (ft)' : 'Length (ft)';
    $('depthRow').hidden = round;
  }

  const EYE = '<svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M1 6s2.5-4.5 7-4.5S15 6 15 6s-2.5 4.5-7 4.5S1 6 1 6z"/><circle cx="8" cy="6" r="2"/></svg>';
  const LOCK = '<svg width="11" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1" y="5" width="9" height="6" rx="1.5"/><path d="M3 5V3.500a2.500 2.500 0 0 1 5 0V5"/></svg>';

  function iconButton(html, label, pressed, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = html;
    button.title = label;
    button.setAttribute('aria-label', label);
    if (pressed !== null) button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      action();
    });
    return button;
  }

  function toggle(item, key) {
    item[key] = !item[key];
    fillForm();
    refresh();
    commit();
  }

  // The top of the list is the front of the floor.
  function listLayers() {
    const scroll = $('layers').scrollTop;
    $('layers').replaceChildren(...[...state.items].reverse().map((item) => {
      const row = document.createElement('li');
      row.setAttribute('aria-selected', String(item.id === selected));
      row.tabIndex = 0;
      row.classList.toggle('off', item.hidden);
      const name = document.createElement('span');
      name.className = 'layer-name';
      name.textContent = nameOf(item);
      row.append(
        iconButton(EYE, `${item.hidden ? 'Show' : 'Hide'} ${nameOf(item)}`, !item.hidden, () => toggle(item, 'hidden')),
        name,
        iconButton(LOCK, `${item.locked ? 'Unlock' : 'Lock'} ${nameOf(item)}`, item.locked, () => toggle(item, 'locked')),
        iconButton('✕', `Delete ${nameOf(item)}`, null, () => remove(item.id)),
      );
      row.addEventListener('click', () => select(item.id));
      row.addEventListener('keydown', (event) => { if (event.target === row && event.key === 'Enter') select(item.id); });
      return row;
    }));
    $('layers').scrollTop = scroll;
  }

  function report() {
    const notes = [];
    const list = tables().filter((t) => !t.hidden);
    let closest = Infinity;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) closest = Math.min(closest, planLayout.gap(list[i], list[j]));
    }
    const size = tableSize();
    if (state.ground && number(state.count, 1, 300) && !size) notes.push(['Enter the table size to place the tables.', '']);
    if (state.ground && size && (size.w > state.ground.w || size.h > state.ground.h)) notes.push(['The table is bigger than the ground.', 'warn']);
    else if (state.short) notes.push([`${state.short} table${state.short === 1 ? '' : 's'} did not fit. Use smaller tables, fewer of them, or a bigger ground.`, 'warn']);
    const bad = overlapping().size;
    if (bad) notes.push([`${bad} items overlap. They are marked in red.`, 'warn']);
    if (closest >= 0 && closest < 2) notes.push([`Some tables are only ${+closest.toFixed(1)} ft apart. Allow about 2 ft or more for chairs.`, 'warn']);

    $('notices').replaceChildren(...notes.map(([text, kind]) => Object.assign(document.createElement('li'), { textContent: text, className: kind })));
    $('statGround').textContent = state.ground ? `${+state.ground.w.toFixed(2)} × ${+state.ground.h.toFixed(2)} ft` : '–';
    $('statTables').textContent = tables().length;
    $('statGap').textContent = Number.isFinite(closest) ? `${Math.max(0, closest).toFixed(1)} ft` : '–';
  }

  function sync() {
    const item = current();
    const index = state.items.indexOf(item);
    // The hint follows along, but never replaces news about a PDF.
    const hint = $('status').textContent;
    if (hint === BEGIN || hint === READY) $('status').textContent = state.ground ? READY : BEGIN;
    $('props').hidden = !item;
    $('nothing').hidden = Boolean(item);
    $('layerUp').disabled = !item || index === state.items.length - 1;
    $('layerDown').disabled = !item || index === 0;
    $('layerCopy').disabled = !item;
    $('layerDelete').disabled = !item;
    $('renumber').disabled = !tables().length;
    $('arrange').disabled = !state.ground || !tableSize();
    for (const button of document.querySelectorAll('[data-add]')) button.disabled = !state.ground;
    for (const button of document.querySelectorAll('[data-pdf]')) button.disabled = !state.ground || saving;
    for (const swatch of document.querySelectorAll('[data-color]')) swatch.style.setProperty('--swatch', state.colors[swatch.dataset.color]);
    if (!item) return;

    const look = planScene.colorsOf(state, item);
    for (const swatch of document.querySelectorAll('[data-item]')) swatch.style.setProperty('--swatch', look[swatch.dataset.item]);
    fill($('pLabel'), item.label);
    $('pShape').value = item.shape;
    fill($('pW'), +item.w.toFixed(2));
    fill($('pH'), +item.h.toFixed(2));
    fill($('pX'), +(item.x - item.w / 2).toFixed(2));
    fill($('pY'), +(item.y - item.h / 2).toFixed(2));
    fill($('pRotate'), item.rotate);
    $('pLock').checked = item.locked;
  }

  function refresh() {
    listLayers();
    sync();
    report();
    draw();
  }

  function select(id) {
    commit();
    if (selected !== id) picker.close();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    selected = id;
    refresh();
  }

  /* ---------- Moving and resizing on the sheet ---------- */
  function setupPointer() {
    const holder = $('sheet');
    let drag = null;

    // The pointer, in feet from the ground's top left corner.
    function at(event) {
      const svg = holder.querySelector('svg');
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      const { ground } = sheet;
      return { x: (point.x - ground.x) / ground.scale, y: (point.y - ground.y) / ground.scale };
    }

    holder.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      settle();
      const handle = event.target.closest('[data-handle]');
      const shape = event.target.closest('[data-id]');
      if (!handle && !shape) {
        select(null);
        return;
      }
      event.preventDefault();
      if (!handle) select(Number(shape.dataset.id));
      const item = current();
      if (!item || item.locked) return;
      drag = { from: at(event), start: { ...item }, resize: handle?.dataset.handle === 'size', turn: handle?.dataset.handle === 'turn', moved: false };
      holder.setPointerCapture(event.pointerId);
    });

    holder.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const item = current();
      const now = at(event);
      const dx = now.x - drag.from.x;
      const dy = now.y - drag.from.y;
      if (!drag.moved && Math.hypot(dx, dy) * sheet.ground.scale < 0.6) return;
      drag.moved = true;
      const s = drag.start;
      const round = event.shiftKey ? (v) => v : snap; // Shift moves freely
      if (drag.turn) {
        const angle = (Math.atan2(now.y - s.y, now.x - s.x) * 180) / Math.PI + 90;
        const next = ((Math.round(angle) + 540) % 360) - 180;
        item.rotate = event.shiftKey ? next : Math.round(next / 15) * 15; // Shift turns freely
      } else if (drag.resize) {
        // Measured along the item's own sides; the middle stays put.
        const a = (-(s.rotate || 0) * Math.PI) / 180;
        let w = Math.max(1, round(s.w + 2 * (dx * Math.cos(a) - dy * Math.sin(a))));
        let h = Math.max(1, round(s.h + 2 * (dx * Math.sin(a) + dy * Math.cos(a))));
        // Round tables stay round.
        if (item.kind === 'table' && item.shape === 'round') w = h = Math.max(w, h);
        Object.assign(item, { w, h });
      } else {
        const left = round(s.x - s.w / 2 + dx);
        const top = round(s.y - s.h / 2 + dy);
        Object.assign(item, { x: left + s.w / 2, y: top + s.h / 2 });
      }
      Object.assign(item, planLayout.inside(item, state.ground.w, state.ground.h));
      sync();
      report();
      draw();
    });

    const end = () => {
      if (!drag) return;
      if (drag.moved && current()?.kind === 'table') state.moved = true;
      drag = null;
      commit();
      refresh();
    };
    holder.addEventListener('pointerup', end);
    holder.addEventListener('pointercancel', end);

    // Clicking the grey around the sheet lets go of the item.
    $('stage').addEventListener('pointerdown', (event) => { if (event.target === $('stage')) select(null); });
  }

  /* ---------- Saving ---------- */
  let saving = false;

  async function savePdf(paper) {
    settle();
    if (saving || !state.ground) return;
    saving = true;
    commit();
    sync();
    $('status').textContent = `Making your ${paper.toUpperCase()} PDF…`;
    try {
      const blob = await planPdf.build(JSON.parse(present), paper);
      const name = `Floor plan - ${state.couple || `${state.ground.w} x ${state.ground.h} ft`} - ${paper.toUpperCase()}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      $('status').textContent = `Downloading “${name}”.`;
    } catch (error) {
      console.error(error);
      $('status').textContent = `The PDF couldn’t be made. ${error.message}`;
    }
    saving = false;
    sync();
  }

  /* ---------- Controls ---------- */
  function setup() {
    for (const id of ['couple', 'heading', 'venue', 'date', 'note']) {
      $(id).addEventListener('input', () => { state[id] = $(id).value; changed(); });
    }
    for (const id of ['groundW', 'groundH', 'count', 'size', 'depth']) {
      $(id).addEventListener('input', () => {
        state[id] = $(id).value;
        sync();
        later();
      });
      $(id).addEventListener('change', settle);
    }
    $('shape').addEventListener('change', () => {
      state.shape = $('shape').value;
      shapeFields();
      apply();
    });
    $('orientation').addEventListener('change', () => { state.orientation = $('orientation').value; refresh(); commit(); });
    $('grid').addEventListener('change', () => { state.grid = $('grid').checked; refresh(); commit(); });
    for (const form of document.querySelectorAll('form')) {
      form.addEventListener('submit', (event) => event.preventDefault());
    }
    $('settings').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.matches('input')) {
        event.preventDefault();
        settle();
      }
    });

    $('arrange').addEventListener('click', apply);
    $('renumber').addEventListener('click', () => { renumber(); fillForm(); refresh(); commit(); });
    for (const button of document.querySelectorAll('[data-add]')) button.addEventListener('click', () => addElement(button.dataset.add));

    for (const id of FONT_BUTTONS) {
      $(id).addEventListener('click', () => fontLibrary.open({
        current: state[id],
        defaultLabel: 'Default',
        onPick: async (family) => {
          state[id] = family;
          showFonts();
          refresh();
          commit();
          const missing = await fontLibrary.ready([family], planScene.textOf(state));
          if (missing.length) $('status').textContent = `Couldn’t load ${missing.join(', ')}. Check your internet connection.`;
          draw();
        },
      }));
    }

    for (const swatch of document.querySelectorAll('[data-color]')) {
      const key = swatch.dataset.color;
      swatch.addEventListener('click', () => picker.open(swatch, state.colors[key], 'Choose a color', (value) => {
        state.colors[key] = value;
        changed();
      }));
    }
    for (const swatch of document.querySelectorAll('[data-item]')) {
      const key = swatch.dataset.item;
      swatch.addEventListener('click', () => {
        const id = selected;
        picker.open(swatch, planScene.colorsOf(state, current())[key], 'Choose a color', (value) => {
          const item = find(id);
          if (!item) return;
          item[key] = value;
          changed();
        });
      });
    }
    $('pColors').addEventListener('click', () => {
      Object.assign(current(), { fill: null, line: null, ink: null });
      picker.close();
      refresh();
      commit();
    });

    const edit = (id, event, change) => $(id).addEventListener(event, () => {
      const item = current();
      if (!item) return;
      change(item, $(id));
      changed();
    });
    const size = (key) => (item, field) => {
      const value = Number(field.value);
      if (!(value >= 0.5)) return;
      item[key] = value;
      if (item.kind === 'table' && item.shape === 'round') item.w = item.h = value;
    };
    const place = (axis, side) => (item, field) => {
      if (field.value === '') return;
      item[axis] = Number(field.value) + item[side] / 2;
      if (item.kind === 'table') state.moved = true;
    };
    edit('pLabel', 'input', (item, field) => { item.label = field.value; });
    edit('pShape', 'change', (item, field) => { item.shape = field.value; });
    edit('pW', 'input', size('w'));
    edit('pH', 'input', size('h'));
    edit('pX', 'input', place('x', 'w'));
    edit('pY', 'input', place('y', 'h'));
    edit('pRotate', 'input', (item, field) => { item.rotate = limit(Number(field.value) || 0, -180, 180); });
    edit('pLock', 'change', (item, field) => { item.locked = field.checked; });
    // Once a number is finished, keep the item on the ground.
    for (const id of ['pW', 'pH', 'pX', 'pY', 'pRotate']) {
      $(id).addEventListener('change', () => {
        const item = current();
        if (!item) return;
        Object.assign(item, planLayout.inside(item, state.ground.w, state.ground.h));
        $(id).blur();
        refresh();
        commit();
      });
    }

    $('layerUp').addEventListener('click', () => reorder(1));
    $('layerDown').addEventListener('click', () => reorder(-1));
    $('layerCopy').addEventListener('click', duplicate);
    $('layerDelete').addEventListener('click', () => remove(selected));
    $('undoButton').addEventListener('click', undo);
    $('redoButton').addEventListener('click', redo);
    $('reset').addEventListener('click', reset);
    for (const button of document.querySelectorAll('[data-pdf]')) button.addEventListener('click', () => savePdf(button.dataset.pdf));

    const zoomTo = (next) => { zoom = limit(next, 0.5, 8); draw(); };
    $('zoomIn').addEventListener('click', () => zoomTo(zoom * 1.25));
    $('zoomOut').addEventListener('click', () => zoomTo(zoom / 1.25));
    $('zoomFit').addEventListener('click', () => zoomTo(1));
    $('stage').addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    new ResizeObserver(draw).observe($('stage'));

    document.addEventListener('keydown', (event) => {
      const key = event.key.toLowerCase();
      const typing = event.target.matches('textarea, input[type="text"], input[type="number"], select');
      if (event.ctrlKey || event.metaKey) {
        let action = null;
        if (key === 's') action = () => savePdf('a4');
        else if (key === '=' || key === '+') action = () => zoomTo(zoom * 1.25);
        else if (key === '-') action = () => zoomTo(zoom / 1.25);
        else if (key === '0') action = () => zoomTo(1);
        else if (typing) return;
        else if (key === 'z') action = event.shiftKey ? redo : undo;
        else if (key === 'y') action = redo;
        else if (key === 'd') action = duplicate;
        if (!action) return;
        event.preventDefault();
        action();
        return;
      }
      if (typing || event.altKey || document.querySelector('.picker:not([hidden])')) return;
      if (key === 'escape') select(null);
      const item = current();
      if (!item || event.target.matches('input')) return;
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        remove(item.id);
        return;
      }
      const move = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (!move || item.locked) return;
      event.preventDefault();
      const step = event.shiftKey ? 2 : 0.5;
      item.x += move[0] * step;
      item.y += move[1] * step;
      Object.assign(item, planLayout.inside(item, state.ground.w, state.ground.h));
      if (item.kind === 'table') state.moved = true;
      changed();
    });

    // Nothing is kept after closing, so ask before throwing away a plan.
    window.addEventListener('beforeunload', (event) => {
      if (past.length || pending || waiting) event.preventDefault();
    });
  }

  setup();
  setupPointer();
  fillForm(); // also undoes any values the browser put back after a reload
  refresh();
  historyButtons();
  // Text is measured again whenever a font, or more of its letters, arrives.
  let redraw = 0;
  document.fonts.addEventListener('loadingdone', () => {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(() => { if (!document.querySelector('.font-modal[open]')) draw(); });
  });
})();
