'use strict';

/* Fonts for everything that gets printed: a curated wedding library, any other
   Google Font by search, the tool's own built-in faces and uploaded files.
   Google Fonts need an internet connection; the rest work offline.
   Uploaded files are saved with the workspace.
   Uses store (store.js) and GOOGLE_FONTS (font-list.js, optional: without it,
   type the exact name). */
const fontLibrary = (() => {
  const CURATED = [
    ['Luxury Serif', ['Cormorant Garamond', 'Cormorant', 'Cormorant SC', 'Playfair Display', 'Cinzel', 'Cinzel Decorative', 'Libre Baskerville', 'Libre Caslon Display', 'Bodoni Moda', 'EB Garamond', 'Marcellus', 'Prata', 'Italiana', 'DM Serif Display', 'Gilda Display', 'Forum']],
    ['Calligraphy & Script', ['Great Vibes', 'Alex Brush', 'Pinyon Script', 'Allura', 'Tangerine', 'Parisienne', 'Sacramento', 'Dancing Script', 'Italianno', 'Petit Formal Script', 'Mr De Haviland', 'Rouge Script', 'Arizonia', 'Monsieur La Doulaise', 'Imperial Script', 'MonteCarlo', 'WindSong', 'Lovers Quarrel']],
    ['Modern Minimalist', ['Montserrat', 'Jost', 'Poppins', 'Raleway', 'Lato', 'Josefin Sans', 'Tenor Sans', 'Quicksand', 'Outfit', 'Questrial', 'Julius Sans One']],
  ];
  const curated = new Set(CURATED.flatMap(([, names]) => names));

  // Every Google Font: name -> { normal: [weights], italic: [weights] }.
  const google = new Map();
  if (typeof GOOGLE_FONTS === 'string') {
    for (const entry of GOOGLE_FONTS.split(';')) {
      const [name, normal = '', italic = ''] = entry.split('|');
      const weights = (digits) => [...digits].map((d) => Number(d) * 100);
      google.set(name, { normal: weights(normal), italic: weights(italic) });
    }
  }

  const builtIn = new Map(); // family -> { label, weights }
  const uploaded = new Map(); // family -> label
  const loading = new Map(); // family -> promise of true or false
  const listeners = [];

  const isLocal = (family) => builtIn.has(family) || uploaded.has(family);
  const labelOf = (family) => builtIn.get(family)?.label || uploaded.get(family) || family;

  /* ---------- Loading ---------- */
  function address(family) {
    const name = encodeURIComponent(family).replace(/%20/g, '+');
    const known = google.get(family);
    let axes = '';
    if (known?.italic.length) axes = `:ital,wght@${[...known.normal.map((w) => `0,${w}`), ...known.italic.map((w) => `1,${w}`)].join(';')}`;
    else if (known && known.normal.join() !== '400') axes = `:wght@${known.normal.join(';')}`;
    return `https://fonts.googleapis.com/css2?family=${name}${axes}&display=swap`;
  }

  const load = (family) => restored.then(() => fetchFace(family));

  // Adds the Google Fonts stylesheet. Resolves to false when it can't be had.
  function fetchFace(family) {
    if (!family || isLocal(family)) return Promise.resolve(true);
    if (!loading.has(family)) {
      loading.set(family, new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = address(family);
        const done = (ok) => {
          clearTimeout(timer);
          if (!ok) {
            loading.delete(family); // try again next time
            link.remove();
          }
          resolve(ok);
        };
        const timer = setTimeout(() => done(false), 10000);
        link.onload = () => done(true);
        link.onerror = () => done(false);
        document.head.append(link);
      }));
    }
    return loading.get(family);
  }

  // Waits until the face is really usable, including the letters in `text`.
  // Call before measuring or drawing. Resolves to the families that failed.
  async function ready(families, text = '') {
    const failed = [];
    const sample = `${text} ABCxyz0123`;
    await Promise.all([...new Set(families)].filter(Boolean).map(async (family) => {
      if (!(await load(family))) {
        failed.push(labelOf(family));
        return;
      }
      const faces = [];
      for (const weight of weights(family)) {
        for (const slant of ['', 'italic ']) faces.push(document.fonts.load(`${slant}${weight} 20px "${family}"`, sample));
      }
      const results = await Promise.allSettled(faces);
      if (results.some((r) => r.status === 'rejected')) failed.push(labelOf(family));
    }));
    await document.fonts.ready;
    return failed;
  }

  function weights(family) {
    if (builtIn.has(family)) return builtIn.get(family).weights;
    if (uploaded.has(family)) return [400, 700];
    return google.get(family)?.normal.length ? google.get(family).normal : [400, 700];
  }

  /* ---------- Built-in and uploaded faces ---------- */
  function addBuiltIn(list) {
    for (const [family, label, faces = [400, 700]] of list) builtIn.set(family, { label, weights: faces });
  }

  async function install({ family, label, buffer }) {
    const face = new FontFace(family, buffer.slice(0));
    await face.load(); // rejects files that aren't fonts
    document.fonts.add(face);
    uploaded.set(family, label);
    for (const listener of listeners) listener();
  }

  async function upload(files) {
    const added = [];
    const failed = [];
    for (const file of files) {
      const label = file.name.replace(/\.[^.]+$/, '');
      const font = { family: `Custom ${label.replace(/[^\w -]/g, '')}`, label, buffer: await file.arrayBuffer() };
      try {
        await install(font);
        added.push(font.family);
        store.files.put('font', font.family, label, new Blob([font.buffer])).catch(() => {
          if (typeof toast === 'function') toast(`${label} works for now, but this browser can’t save it.`);
        });
        // The frame around the tools hands it on to the other tabs.
        if (window.parent !== window) window.parent.postMessage({ type: 'planway:font', font }, '*');
      } catch {
        failed.push(file.name);
      }
    }
    return { added, failed };
  }

  // Fonts saved on an earlier visit come back before anything asks for them.
  const restored = store.files.all('font').then((saved) => Promise.all(saved.map(async (font) => {
    await install({ family: font.id, label: font.name, buffer: await font.blob.arrayBuffer() }).catch(() => {});
  })));

  if (window.parent !== window) {
    window.addEventListener('message', (event) => {
      if (event.source === window.parent && event.data?.type === 'planway:font') install(event.data.font).catch(() => {});
    });
    window.parent.postMessage({ type: 'planway:hello' }, '*');
  }

  /* ---------- The picker ---------- */
  let dialog = null;
  let search;
  let list;
  let status;
  let choice = null; // { current, defaultLabel, onPick }

  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className }, props);
  const stack = (family) => `"${family}", var(--ui)`;

  // Previews are fetched as their rows scroll into view.
  let watcher = null;

  function row(family, note = '') {
    const button = make('button', '', { type: 'button' });
    const name = make('span', '', { textContent: labelOf(family) });
    button.append(name);
    if (note) button.append(make('small', '', { textContent: note }));
    button.dataset.family = family;
    button.setAttribute('aria-current', String(family === choice.current));
    button.addEventListener('click', () => pick(family));
    watcher.observe(button);
    return button;
  }

  async function pick(family) {
    const asked = choice;
    status.textContent = family ? `Loading ${labelOf(family)}…` : '';
    if (!(await load(family))) {
      status.textContent = `Couldn’t load “${family}” from Google Fonts. Check the spelling and your internet connection.`;
      return;
    }
    if (choice !== asked || !dialog.open) return;
    dialog.close();
    asked.onPick(family);
  }

  function fill() {
    const typed = search.value.trim();
    const wanted = typed.toLowerCase();
    const match = (family) => !wanted || labelOf(family).toLowerCase().includes(wanted);
    watcher.disconnect();
    list.replaceChildren();

    const section = (title, rows) => {
      if (rows.length) list.append(make('h3', '', { textContent: title }), ...rows);
    };
    if (choice.defaultLabel && !wanted) {
      const button = make('button', '', { type: 'button' });
      button.append(make('span', '', { textContent: choice.defaultLabel }));
      button.setAttribute('aria-current', String(!choice.current));
      button.addEventListener('click', () => pick(''));
      list.append(button);
    }
    section('Your fonts', [...uploaded.keys()].filter(match).map((f) => row(f)));
    for (const [title, names] of CURATED) section(title, names.filter(match).map((f) => row(f)));
    section('Built in (work offline)', [...builtIn.keys()].filter(match).map((f) => row(f)));

    if (wanted.length >= 2) {
      const others = [...google.keys()].filter((f) => !curated.has(f) && f.toLowerCase().includes(wanted));
      // Names that start with what was typed come first.
      others.sort((a, b) => b.toLowerCase().startsWith(wanted) - a.toLowerCase().startsWith(wanted) || a.localeCompare(b));
      section(`More from Google Fonts${others.length > 40 ? ` (first 40 of ${others.length})` : ''}`, others.slice(0, 40).map((f) => row(f)));
      const exact = [...curated, ...google.keys()].some((f) => f.toLowerCase() === wanted);
      if (!exact) {
        const name = typed.replace(/\b\w/g, (c) => c.toUpperCase());
        const button = make('button', '', { type: 'button' });
        button.append(make('span', '', { textContent: `Load “${name}”` }), make('small', '', { textContent: 'from Google Fonts' }));
        button.addEventListener('click', () => pick(name));
        list.append(button);
      }
    }
  }

  function build() {
    dialog = make('dialog', 'font-modal');
    dialog.setAttribute('aria-label', 'Choose a font');
    const head = make('div', 'font-head');
    const top = make('div', 'row');
    const close = make('button', '', { type: 'button', textContent: 'Close' });
    close.addEventListener('click', () => dialog.close());
    top.append(make('h2', '', { textContent: 'Choose a font' }), close);
    search = make('input', '', { type: 'text', placeholder: 'Search fonts, including all of Google Fonts', autocomplete: 'off', spellcheck: false });
    search.setAttribute('aria-label', 'Search fonts');
    head.append(top, search);

    list = make('div', 'font-list');
    const foot = make('div', 'font-foot');
    const label = make('label', 'button', { textContent: 'Upload .ttf / .otf' });
    const file = make('input', '', { type: 'file', multiple: true, hidden: true, accept: '.ttf,.otf,.woff,.woff2' });
    label.append(file);
    status = make('p', 'hint');
    status.setAttribute('role', 'status');
    foot.append(label, status);
    dialog.append(head, list, foot);
    document.body.append(dialog);

    watcher = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        watcher.unobserve(target);
        const { family } = target.dataset;
        load(family).then((ok) => { if (ok) target.firstChild.style.fontFamily = stack(family); });
      }
    }, { root: list, rootMargin: '120px' });

    let waiting = 0;
    search.addEventListener('input', () => {
      clearTimeout(waiting);
      waiting = setTimeout(fill, 150);
    });
    search.addEventListener('keydown', (event) => {
      const first = list.querySelector('button');
      if (event.key === 'ArrowDown' && first) { event.preventDefault(); first.focus(); }
      if (event.key === 'Enter' && first) { event.preventDefault(); clearTimeout(waiting); fill(); list.querySelector('button')?.click(); }
    });
    list.addEventListener('keydown', (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const buttons = [...list.querySelectorAll('button')];
      (buttons[buttons.indexOf(document.activeElement) + step] || search).focus();
    });
    file.addEventListener('change', async () => {
      const { added, failed } = await upload([...file.files]);
      file.value = '';
      search.value = '';
      fill();
      list.scrollTop = 0;
      status.textContent = [added.length ? `Added ${added.length === 1 ? labelOf(added[0]) : `${added.length} fonts`}.` : '', failed.length ? `Couldn’t read ${failed.join(', ')} as a font.` : ''].join(' ').trim();
    });
    // Keys typed here must not move or delete things in the tool behind.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  }

  function open(options) {
    if (!dialog) build();
    choice = options;
    search.value = '';
    status.textContent = '';
    dialog.showModal();
    fill();
    list.scrollTop = 0;
    search.focus();
  }

  // Shows the chosen name on a button, in its own face.
  function show(button, family, defaultLabel = 'Default') {
    button.classList.add('font-button');
    let name = button.querySelector('span');
    if (!name) {
      button.replaceChildren();
      name = button.appendChild(make('span', ''));
    }
    name.textContent = family ? labelOf(family) : defaultLabel;
    name.style.fontFamily = family ? stack(family) : '';
    button.dataset.family = family;
    // A saved upload has its proper name only once it has come back.
    if (family) load(family).then(() => { if (button.dataset.family === family) name.textContent = labelOf(family); });
  }

  const preload = () => Promise.all([...curated].map(load));

  return { open, show, load, ready, upload, weights, addBuiltIn, preload, onUpload: (listener) => listeners.push(listener) };
})();

fontLibrary.preload();
