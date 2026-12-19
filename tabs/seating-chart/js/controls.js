'use strict';

/* ---------- Controls ---------- */
let timer;
let timeline = null; // Undo and Redo, made in setup()
const autosave = store.autosave('seating-chart', () => state);

function update(delay = 0) {
  timeline?.note();
  autosave.later();
  clearTimeout(timer);
  timer = setTimeout(render, delay);
}

// The two main faces, shown on their buttons in the sidebar.
const MAIN_FONTS = ['headFont', 'nameFont'];
function showFonts() {
  for (const id of MAIN_FONTS) fontLibrary.show($(id), state[id]);
}

function colorControls() {
  const names = state.mode === 'split' ? [state.side0 || 'First side', state.side1 || 'Second side'] : ['Sign 1', 'Sign 2'];
  const shown = state.mode === 'split' ? 2 : Number(state.pages[state.mode]);
  const labels = { bg: 'Background', canvas: 'Canvas', text: 'Text', accent: 'Accent' };
  picker.close();
  $('colorControls').replaceChildren(...Array.from({ length: shown }, (_, i) => {
    const set = el('fieldset', 'color-set');
    set.append(el('legend', '', shown === 1 ? 'Sign' : names[i]));
    const row = el('div', 'swatches');
    for (const [key, text] of Object.entries(labels)) {
      const label = el('label', '', text);
      const swatch = el('button', 'swatch');
      const name = `${text} color, ${shown === 1 ? 'sign' : names[i]}`;
      const paint = () => {
        swatch.style.setProperty('--swatch', state.colors[i][key]);
        swatch.setAttribute('aria-label', `${name}: ${state.colors[i][key]}`);
      };
      swatch.type = 'button';
      swatch.setAttribute('aria-haspopup', 'dialog');
      paint();
      swatch.addEventListener('click', () => picker.open(swatch, state.colors[i][key], name, (value) => {
        state.colors[i][key] = value;
        $('theme').value = '';
        paint();
        update(80);
      }));
      label.append(swatch);
      row.append(label);
    }
    set.append(row);
    return set;
  }));
}

function pageChoices() {
  const split = state.mode === 'split';
  $('pages').replaceChildren(
    new Option(split ? 'One sign, sides next to each other' : 'One sign', '1'),
    new Option(split ? 'Two signs, one per side' : 'Two signs', '2'),
  );
  $('pages').value = state.pages[state.mode];
}

// Title size sliders and the style value each one sets.
const TITLE_SIZES = [['headScale', '--head-scale'], ['sideScale', '--side-scale'], ['tableScale', '--table-scale']];

const TITLE_KINDS = { headScale: 'heading', sideScale: 'side', tableScale: 'table' };

// What the chosen resolution means for this sign.
let showDpi = () => {};

function dpiNote(wanted) {
  if (!hasSize()) return 'Enter a sign size to see the pixel size.';
  const size = sheetSize();
  const dpi = exportDpi(size, wanted);
  const [w, h] = [Math.round(size.w * dpi), Math.round(size.h * dpi)];
  let note = `Each sign is saved at ${w} × ${h} pixels.`;
  if (dpi < wanted) note += ` This wide a sign is limited to ${Math.floor(dpi)} dpi.`;
  if (w * h > 120e6) note += ' Saving takes longer and the file is large.';
  return note;
}

function showTitleSizes() {
  for (const [id] of TITLE_SIZES) {
    $(id).value = state[id];
    $(`${id}Value`).textContent = `${state[id]}%`;
  }
}

function syncControls() {
  for (const radio of document.querySelectorAll('input[name="mode"]')) radio.checked = radio.value === state.mode;
  for (const node of document.querySelectorAll('[data-mode]')) node.hidden = node.dataset.mode !== state.mode;
  for (const id of ['splitBy', 'side0', 'side1', 'tableCount', 'seats', 'columns', 'balance', 'sortBy', 'spacing', 'style', 'guests', 'subtitle']) {
    $(id).value = state[id];
  }
  syncSize();
  showTitleSizes();
  $('bleed').checked = state.bleed;
  showDpi();
  pageChoices();
  showFonts();
  colorControls();
  textures.sync();
}

function setup() {
  $('columns').append(new Option('Auto', 'auto'), ...Array.from({ length: MAX_COLUMNS }, (_, i) => new Option(String(i + 1), String(i + 1))));
  $('preset').append(new Option('Choose a size…', ''), ...SIZES.map((size, i) => new Option(size.label, String(i))), new Option('Custom size', 'custom'));
  $('theme').append(...Object.keys(THEMES).map((name) => new Option(name, name)));
  for (const id of MAIN_FONTS) {
    $(id).addEventListener('click', () => fontLibrary.open({
      current: state[id],
      onPick: (family) => {
        state[id] = family;
        showFonts();
        update();
      },
    }));
  }
  showDpi = dpiControl($('dpiBox'), {
    get: () => state.dpi,
    set: (value) => { state.dpi = value; update(150); },
    note: dpiNote,
  });
  syncControls();

  for (const id of ['splitBy', 'columns', 'balance', 'sortBy', 'spacing', 'style']) {
    $(id).addEventListener('change', () => { state[id] = $(id).value; update(); });
  }
  for (const id of ['side0', 'side1', 'tableCount', 'seats', 'guests', 'subtitle']) {
    $(id).addEventListener('input', () => {
      state[id] = $(id).value;
      if (id === 'side0' || id === 'side1') {
        colorControls();
        textures.sync();
      }
      update(350);
    });
  }
  for (const [id] of TITLE_SIZES) {
    $(id).addEventListener('input', () => {
      state[id] = Number($(id).value);
      textStyle.clearSizes(TITLE_KINDS[id]);
      showTitleSizes();
      update(150);
    });
  }
  $('resetSizes').addEventListener('click', () => {
    for (const [id] of TITLE_SIZES) {
      state[id] = DEFAULTS[id];
      textStyle.clearSizes(TITLE_KINDS[id]);
    }
    showTitleSizes();
    update();
  });
  for (const id of ['wFt', 'wIn', 'hFt', 'hIn']) {
    $(id).addEventListener('input', () => {
      state[id] = $(id).value;
      $('preset').value = matchingPreset();
      update(600); // wait for the whole number to be typed
    });
  }
  $('preset').addEventListener('change', () => {
    const size = SIZES[$('preset').value];
    if (!size) {
      $('wIn').focus();
      return;
    }
    const feet = size.unit === 'ft';
    Object.assign(state, {
      wFt: feet ? String(size.w) : '', wIn: feet ? '' : String(size.w),
      hFt: feet ? String(size.h) : '', hIn: feet ? '' : String(size.h),
    });
    syncSize();
    update();
  });
  $('swap').addEventListener('click', () => {
    Object.assign(state, { wFt: state.hFt, wIn: state.hIn, hFt: state.wFt, hIn: state.wIn });
    syncSize();
    update();
  });
  $('bleed').addEventListener('change', () => { state.bleed = $('bleed').checked; update(); });

  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener('change', () => { state.mode = radio.value; syncControls(); update(); });
  }
  $('pages').addEventListener('change', () => {
    state.pages = { ...state.pages, [state.mode]: Number($('pages').value) };
    colorControls();
    update();
  });
  $('theme').addEventListener('change', () => {
    const theme = THEMES[$('theme').value];
    if (!theme) return;
    state.colors = structuredClone(theme);
    colorControls();
    update();
  });

  $('importCsv').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    try {
      state.guests = (await file.text()).replace(/^\uFEFF/, '');
    } catch {
      toast(`Couldn’t read ${file.name}.`);
      return;
    }
    $('guests').value = state.guests;
    event.target.value = '';
    update();
  });

  $('exportCsv').addEventListener('click', () => {
    const { guests } = parseGuests(state.guests);
    seatUnassigned(guests);
    const quote = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const sides = ['Bride', 'Groom'];
    const rows = guests.map((g) => [g.name, g.table, sides[g.side] || 'Both'].map(quote).join(','));
    const link = el('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + ['Name,Table,Side', ...rows].join('\r\n')], { type: 'text/csv' }));
    link.download = 'seating-list.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  $('loadSample').addEventListener('click', () => replaceList(sampleCsv(), 'Sample loaded.'));

  $('fontFile').addEventListener('change', async (event) => {
    const { added, failed } = await fontLibrary.upload([...event.target.files]);
    event.target.value = '';
    let message = added.length ? `Added ${added.length === 1 ? '1 font' : `${added.length} fonts`} under “Your fonts”.` : '';
    if (failed.length) toast(`Couldn’t read ${failed.join(', ')} as a font.`);
    $('fontStatus').textContent = message.trim();
    update();
  });

  $('savePdf').addEventListener('click', savePdf);

  setupZoom();
  textStyle.setup();
  textures.setup();
  // On narrower windows the right-hand panel opens from the toolbar.
  $('formatToggle').addEventListener('click', () => {
    const open = $('inspector').classList.toggle('open');
    $('formatToggle').setAttribute('aria-expanded', String(open));
  });
  timeline = createHistory({
    read: () => JSON.stringify(state),
    // Leaving a field first lets a half-finished edit count as its own step.
    before: () => { if (document.activeElement?.matches('input, textarea')) document.activeElement.blur(); },
    write: (snapshot) => {
      picker.close();
      Object.assign(state, JSON.parse(snapshot));
      syncControls();
      $('theme').value = '';
      render();
    },
    changed: () => autosave.later(),
    undoButton: $('undoButton'),
    redoButton: $('redoButton'),
  });
  setupShortcuts();
  new ResizeObserver(scaleSheets).observe($('stage'));
  // Fit the names again when another face, or more of its letters, has arrived.
  let fontTimer = 0;
  document.fonts.addEventListener('loadingdone', () => {
    clearTimeout(fontTimer);
    fontTimer = setTimeout(() => { if (!document.querySelector('.font-modal[open]')) render(); }, 200);
  });
  render();
  // Saved textures arrive a moment after the first drawing of the boards.
  textures.restore().then((found) => { if (found) render(); });
  $('resetAll').addEventListener('click', async () => {
    if (JSON.stringify(state) !== JSON.stringify(DEFAULTS) && !window.confirm('Clear the guest list, sizes and styles? This can’t be undone.')) return;
    autosave.stop();
    store.clear('seating-chart');
    await store.files.clear('texture');
    window.location.reload();
  });
}

setup();
