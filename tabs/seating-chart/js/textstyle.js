'use strict';

/* Click any text on a board to style it, much as in a design program: font,
   weight, italic, size, letter spacing, case and colour, for that one piece of
   text or for every piece of its kind. Uses state, $, el and update from app.js. */

const textStyle = (() => {
  // A kind with a "scale" shares its size with the slider in the sidebar.
  const KINDS = {
    heading: { one: 'Heading', all: 'Heading', scale: 'headScale', solo: true },
    side: { one: 'Side name', all: 'All side names', scale: 'sideScale' },
    table: { one: 'Table title', all: 'All table titles', scale: 'tableScale' },
    name: { one: 'Name', all: 'All names' },
    when: { one: 'Note', all: 'Note', solo: true },
  };
  const WEIGHT_NAMES = { 100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black' };
  const nearest = (list, value) => list.reduce((best, w) => (Math.abs(w - value) < Math.abs(best - value) ? w : best));

  let picked = [];
  let scope = 'one';

  const kindOf = (key) => key.split(':')[0];
  const nodesOf = (key) => [...document.querySelectorAll('#stage [data-key]')].filter((n) => n.dataset.key === key);
  const pickedKinds = () => [...new Set(picked.map(kindOf))];
  const wholeKind = () => scope === 'all' || pickedKinds().every((kind) => KINDS[kind].solo);
  const nameOf = (key) => key.slice(key.indexOf(':') + 1, key.lastIndexOf('|'));

  // Called while a board is built.
  function apply(node, key) {
    node.dataset.key = key;
    const kind = kindOf(key);
    const shared = state.textStyles.roles[kind] || {};
    const own = state.textStyles.items[key] || {};
    const s = { ...shared, ...own };
    if (s.font) node.style.fontFamily = `"${s.font}", system-ui, sans-serif`;
    if (s.weight) node.style.fontWeight = s.weight;
    if (s.italic !== undefined) node.style.fontStyle = s.italic ? 'italic' : 'normal';
    if (s.tracking !== undefined) node.style.letterSpacing = `${s.tracking / 1000}em`;
    if (s.color) node.style.color = s.color;
    if (s.caps) {
      node.style.textTransform = s.caps === 'upper' ? 'uppercase' : 'none';
      node.style.fontVariantCaps = s.caps === 'small' ? 'small-caps' : 'normal';
    }
  }

  // Sizes in points go on after fitting, so they come out exactly as typed.
  function sizes(root) {
    let any = false;
    for (const node of root.querySelectorAll('[data-key]')) {
      const key = node.dataset.key;
      const pt = state.textStyles.items[key]?.pt || state.textStyles.roles[kindOf(key)]?.pt;
      if (!pt) continue;
      node.style.fontSize = `${pt}pt`;
      any = true;
    }
    return any;
  }

  // Moving a title slider in the sidebar replaces a typed size.
  function clearSizes(kind) {
    delete state.textStyles.roles[kind]?.pt;
    for (const [key, own] of Object.entries(state.textStyles.items)) if (kindOf(key) === kind) delete own.pt;
  }

  const ptOf = (css) => Math.round(parseFloat(css.fontSize) * 0.75);
  const trackingOf = (css) => Math.round((parseFloat(css.letterSpacing) || 0) / parseFloat(css.fontSize) * 1000);

  // Every face has to be ready before names are measured or drawn into the PDF.
  // Resolves to the names of any that could not be loaded.
  function loadFonts() {
    const styles = [...Object.values(state.textStyles.roles), ...Object.values(state.textStyles.items)];
    const families = [state.headFont, state.nameFont, ...styles.map((s) => s.font).filter(Boolean)];
    // The words go along so their accented or non-Latin letters are fetched too.
    const words = `${state.subtitle} ${state.side0} ${state.side1} ${state.guests} TABLE Please find your seat`;
    return fontLibrary.ready(families, `${words} ${words.toUpperCase()}`);
  }

  // The blue boxes sit over the preview, so they never reach the PDF.
  function mark() {
    for (const old of document.querySelectorAll('.text-mark')) old.remove();
    if (!picked.length) return;
    const kinds = wholeKind() ? pickedKinds() : [];
    for (const node of document.querySelectorAll('#stage [data-key]')) {
      if (!kinds.includes(kindOf(node.dataset.key)) && !picked.includes(node.dataset.key)) continue;
      const frame = node.closest('.sheet-frame');
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      const box = el('div', 'text-mark');
      Object.assign(box.style, { left: `${r.left - f.left - 2}px`, top: `${r.top - f.top - 1}px`, width: `${r.width + 4}px`, height: `${r.height + 2}px` });
      frame.append(box);
    }
  }

  const hexOf = (css) => `#${css.match(/[\d.]+/g).slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')}`;

  const press = (node, on) => node.setAttribute('aria-pressed', String(on));
  const fill = (field, value) => { if (field !== document.activeElement) field.value = value; };

  // Shows the current values of the first piece of selected text.
  function refresh() {
    picked = picked.filter((key) => nodesOf(key).length);
    $('textEmpty').hidden = picked.length > 0;
    $('textControls').hidden = !picked.length;
    $('inspector').classList.toggle('active', picked.length > 0);
    mark();
    if (!picked.length) return;

    const key = picked[0];
    const kind = kindOf(key);
    const all = wholeKind();
    // For a whole kind, show one that has no change of its own.
    const plain = all && [...document.querySelectorAll('#stage [data-key]')].find((n) => kindOf(n.dataset.key) === kind && !state.textStyles.items[n.dataset.key]);
    const node = plain || nodesOf(key)[0];
    const css = getComputedStyle(node);
    const style = all ? state.textStyles.roles[kind] || {} : { ...state.textStyles.roles[kind], ...state.textStyles.items[key] };

    const label = kind === 'name' ? nameOf(key) : node.textContent;
    $('textName').textContent = picked.length > 1 ? `${picked.length} pieces of text` : all ? KINDS[kind].all : `${KINDS[kind].one}: ${label}`;
    $('textScope').hidden = pickedKinds().every((k) => KINDS[k].solo);
    for (const button of $('textScope').children) press(button, button.dataset.scope === scope);

    const editable = picked.length === 1 && (kind === 'heading' || (!all && (kind === 'side' || kind === 'name')));
    $('textRow').hidden = !editable;
    if (editable) fill($('textValue'), kind === 'heading' ? state.subtitle : kind === 'side' ? state[`side${key.slice(5)}`] : nameOf(key));

    fontLibrary.show($('textFont'), style.font || '');

    const family = css.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const weights = fontLibrary.weights(family);
    $('textWeight').replaceChildren(...weights.map((w) => new Option(WEIGHT_NAMES[w], w)));
    const weight = nearest(weights, Number(css.fontWeight) || 400);
    $('textWeight').value = weight;
    press($('textBold'), weight >= 600);
    press($('textItalic'), css.fontStyle === 'italic');
    const caps = css.textTransform === 'uppercase' ? 'upper' : css.fontVariantCaps === 'small-caps' ? 'small' : 'none';
    for (const button of $('textCaps').children) press(button, button.dataset.caps === caps);

    for (const [id, value] of [['textSize', ptOf(css)], ['textTrack', trackingOf(css)]]) {
      fill($(id), value);
      fill($(`${id}Number`), value);
    }
    $('textColor').style.setProperty('--swatch', hexOf(css.color));
    $('textColor').setAttribute('aria-label', `Text color: ${hexOf(css.color)}`);
  }

  // Sets one property on the selection. An undefined value goes back to the default.
  function set(prop, value) {
    const put = (target) => { if (value === undefined) delete target[prop]; else target[prop] = value; };
    const { roles, items } = state.textStyles;
    if (wholeKind()) {
      for (const kind of pickedKinds()) {
        put(roles[kind] ||= {});
        // A change to the whole kind replaces earlier single changes.
        for (const [key, own] of Object.entries(items)) if (kindOf(key) === kind) delete own[prop];
      }
    } else {
      for (const key of picked) put(items[key] ||= {});
    }
    update(80);
  }

  function reset() {
    const { roles, items } = state.textStyles;
    if (wholeKind()) {
      for (const kind of pickedKinds()) {
        delete roles[kind];
        for (const key of Object.keys(items)) if (kindOf(key) === kind) delete items[key];
        if (KINDS[kind].scale) state[KINDS[kind].scale] = 100;
      }
    } else {
      for (const key of picked) delete items[key];
    }
    showTitleSizes();
    update();
  }

  function resetAll() {
    state.textStyles = { roles: {}, items: {} };
    state.headScale = 100;
    state.sideScale = 100;
    state.tableScale = 100;
    state.headFont = DEFAULTS.headFont;
    state.nameFont = DEFAULTS.nameFont;
    showTitleSizes();
    update();
  }

  // Changes the words themselves: the heading, a side name or a guest.
  function rename(typed) {
    const key = picked[0];
    const kind = kindOf(key);
    const value = typed.trim();
    $('textStatus').textContent = '';
    if (kind === 'heading') {
      state.subtitle = value;
      $('subtitle').value = value;
    } else if (kind === 'side') {
      const id = `side${key.slice(5)}`;
      state[id] = value;
      $(id).value = value;
      colorControls();
    } else {
      const old = nameOf(key);
      if (!value || value === old) return;
      const table = key.slice(key.lastIndexOf('|') + 1);
      const lines = state.guests.split('\n');
      const delimiter = lines[0].includes('\t') ? '\t' : ',';
      const rows = lines.map((line) => splitRow(line.replace(/\r$/, ''), delimiter));
      let at = rows.findIndex((cells) => cells.includes(old) && cells.includes(table));
      if (at < 0) at = rows.findIndex((cells) => cells.includes(old));
      if (at < 0) {
        $('textStatus').textContent = 'Change this name in the guest list on the left.';
        return;
      }
      rows[at][rows[at].indexOf(old)] = value;
      const quote = (cell) => (cell.includes(delimiter) || cell.includes('"') ? `"${cell.replace(/"/g, '""')}"` : cell);
      lines[at] = rows[at].map(quote).join(delimiter === ',' ? ', ' : delimiter);
      state.guests = lines.join('\n');
      $('guests').value = state.guests;
      const next = `name:${value}|${table}`;
      if (state.textStyles.items[key]) {
        state.textStyles.items[next] = state.textStyles.items[key];
        delete state.textStyles.items[key];
      }
      picked = [next];
    }
    update();
  }

  // One step from the keyboard. Returns false when nothing is selected.
  function nudge(prop, step) {
    if (!picked.length) return false;
    const css = getComputedStyle(nodesOf(picked[0])[0]);
    const current = prop === 'pt' ? state.textStyles.items[picked[0]]?.pt || ptOf(css) : state.textStyles.items[picked[0]]?.tracking ?? trackingOf(css);
    const [low, high] = prop === 'pt' ? [6, 1000] : [-100, 1000];
    set(prop, Math.min(high, Math.max(low, current + step)));
    return true;
  }

  function select(key, add) {
    $('textStatus').textContent = '';
    if (!key) picked = [];
    else if (add) picked = picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key];
    else picked = [key];
    if (!add) scope = 'one';
    refresh();
  }

  // A size or spacing control: type it, use the slider, or drag its name or number sideways.
  function scrubber(id, prop, low, high) {
    const slider = $(id);
    const number = $(`${id}Number`);
    const limit = (value) => Math.min(high, Math.max(low, Math.round(value)));
    const give = (value) => {
      slider.value = value;
      set(prop, value);
    };

    slider.addEventListener('input', () => { number.value = slider.value; set(prop, Number(slider.value)); });
    number.addEventListener('input', () => {
      // Wait for a whole value, so "1" on the way to "120" is left alone.
      const value = Number(number.value);
      if (number.value !== '' && value >= low && value <= high) give(Math.round(value));
    });
    number.addEventListener('change', () => {
      if (number.value === '') return;
      number.value = limit(Number(number.value));
      give(Number(number.value));
    });
    number.addEventListener('keydown', (event) => { if (event.key === 'Enter') number.blur(); });

    for (const handle of [number, number.closest('.scrub').querySelector('.scrub-label')]) {
      let drag = null;
      handle.addEventListener('pointerdown', (event) => {
        // A number already being typed in keeps its usual text selection.
        if (event.button !== 0 || document.activeElement === number) return;
        event.preventDefault();
        drag = { x: event.clientX, from: Number(number.value) || 0, moved: false };
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener('pointermove', (event) => {
        if (!drag) return;
        const across = event.clientX - drag.x;
        if (!drag.moved && Math.abs(across) < 3) return;
        drag.moved = true;
        // One step per pixel, ten with Shift.
        const value = limit(drag.from + across * (event.shiftKey ? 10 : 1));
        if (value === Number(number.value)) return;
        number.value = value;
        give(value);
      });
      handle.addEventListener('pointerup', () => {
        // A click without a drag is for typing.
        if (drag && !drag.moved) number.select();
        drag = null;
      });
      handle.addEventListener('pointercancel', () => { drag = null; });
    }
  }

  function setup() {
    const stage = $('stage');
    let down = null;
    // A press that does not move is a click; one that moves drags a zoomed board.
    stage.addEventListener('pointerdown', (event) => {
      // Clicking the boards leaves any field, so the shortcuts act on the chart.
      if (document.activeElement?.matches('input, textarea, select')) document.activeElement.blur();
      if (event.button === 0) down = { x: event.clientX, y: event.clientY, target: event.target };
    });
    stage.addEventListener('pointerup', (event) => {
      const start = down;
      down = null;
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
      select(start.target.closest('[data-key]')?.dataset.key, event.shiftKey || event.ctrlKey || event.metaKey);
    });
    stage.addEventListener('dblclick', () => {
      if (picked.length && !$('textRow').hidden) $('textValue').select();
    });

    for (const button of document.querySelectorAll('[data-all]')) {
      button.addEventListener('click', () => {
        const first = [...document.querySelectorAll('#stage [data-key]')].find((n) => kindOf(n.dataset.key) === button.dataset.all);
        if (!first) return;
        picked = [first.dataset.key];
        scope = 'all';
        refresh();
      });
    }
    for (const button of $('textScope').children) {
      button.addEventListener('click', () => { scope = button.dataset.scope; refresh(); });
    }
    $('textValue').addEventListener('change', () => rename($('textValue').value));
    $('textFont').addEventListener('click', () => {
      if (!picked.length) return;
      const key = picked[0];
      fontLibrary.open({
        current: (wholeKind() ? state.textStyles.roles[kindOf(key)] : { ...state.textStyles.roles[kindOf(key)], ...state.textStyles.items[key] })?.font || '',
        defaultLabel: 'Default',
        onPick: (family) => set('font', family || undefined),
      });
    });
    $('textWeight').addEventListener('change', () => set('weight', Number($('textWeight').value)));
    $('textBold').addEventListener('click', () => {
      const weights = [...$('textWeight').options].map((o) => Number(o.value));
      const bold = $('textBold').getAttribute('aria-pressed') === 'true';
      set('weight', nearest(weights, bold ? 400 : 700));
    });
    $('textItalic').addEventListener('click', () => set('italic', $('textItalic').getAttribute('aria-pressed') !== 'true'));
    for (const button of $('textCaps').children) button.addEventListener('click', () => set('caps', button.dataset.caps));
    scrubber('textSize', 'pt', 6, 1000);
    scrubber('textTrack', 'tracking', -100, 1000);
    $('textColor').addEventListener('click', () => {
      picker.open($('textColor'), hexOf(getComputedStyle(nodesOf(picked[0])[0]).color), 'Text color', (value) => set('color', value));
    });
    $('textReset').addEventListener('click', reset);
    $('textDone').addEventListener('click', () => select(null));
    for (const button of document.querySelectorAll('.reset-text')) button.addEventListener('click', resetAll);

    document.addEventListener('keydown', (event) => {
      if (!picked.length || document.querySelector('.picker:not([hidden])')) return;
      if (event.key === 'Escape') { select(null); return; }
      if (!(event.ctrlKey || event.metaKey) || event.target.matches('textarea, input[type="text"]')) return;
      const button = { b: 'textBold', i: 'textItalic' }[event.key.toLowerCase()];
      if (!button) return;
      event.preventDefault();
      $(button).click();
    });
  }

  return { apply, clearSizes, loadFonts, mark, nudge, refresh, setup, sizes };
})();
