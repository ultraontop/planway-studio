'use strict';

/* Dance floor designer: boxes, circles, patterns, strokes and the wedding
   logo in layers, at the floor's real size. Everything is kept in inches.
   Uses picker.js for colours and floor-pdf.js for shapes and saving. */

(() => {
  const SIZES = [[12, 12], [14, 14], [16, 16], [18, 18], [20, 20], [24, 24], [12, 16], [16, 20]];
  const MIN = 1; // smallest width or height, inches

  const $ = (id) => document.getElementById(id);
  const limit = (value, low, high) => Math.min(high, Math.max(low, value));
  const half = (value) => Math.round(value * 2) / 2; // dragging moves in half inches

  const BASE = {
    hidden: false, opacity: 100, lock: false, fill: true, color: '#ffffff', pattern: 'solid', color2: '#111111',
    cell: 12, angle: 0, rotate: 0, tint: false, tintColor: '#b8924a', tintAmount: 100, knockout: false, stroke: false, strokeColor: '#b8924a', strokeWidth: 2, strokeAt: 'inside',
  };

  function starting() {
    return { w: 0, h: 0, color: '#ffffff', next: 1, dpi: 150, layers: [] };
  }

  // The saved floor, with anything damaged or unknown left out.
  function restore() {
    const next = store.merge(starting(), store.load('dance-floor') || undefined);
    const sound = (l) => l && ['id', 'x', 'y', 'w', 'h'].every((key) => Number.isFinite(l[key])) && ['box', 'circle', 'logo'].includes(l.type);
    next.layers = next.layers.filter(sound).map((l) => ({ ...BASE, ...l }));
    return next;
  }

  let floor = restore();

  let selected = null;
  let scale = 1; // screen pixels per inch
  let zoom = 1;  // 1 fits the window
  let guides = [];

  const find = (id) => floor.layers.find((l) => l.id === id);
  const current = () => find(selected);
  const hasFloor = () => floor.w > 0 && floor.h > 0;

  /* ---------- Pictures, kept apart from the design because they are large ---------- */
  const assets = new Map(); // id -> { url, image, width, height, vector }

  // A copy of the picture with its white made see-through, made once when first asked for.
  function cutOut(asset) {
    if (asset.cut) return asset.cut;
    if (!asset.cutting) {
      const grow = Math.min(1, 3000 / Math.max(asset.width, asset.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(asset.width * grow);
      canvas.height = Math.round(asset.height * grow);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(asset.image, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      floorShapes.restyle(data.data, { knockout: true });
      ctx.putImageData(data, 0, 0);
      asset.cutting = true;
      canvas.toBlob((blob) => {
        asset.cut = URL.createObjectURL(blob);
        draw();
      });
    }
    return asset.url;
  }

  const isSvg = (blob, name) => blob.type === 'image/svg+xml' || /\.svg$/i.test(name);

  // An SVG with no width and height has no size of its own, so take it from the viewBox.
  async function sizedSvg(blob) {
    const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.nodeName !== 'svg') throw new Error('not an SVG');
    const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    let width = parseFloat(svg.getAttribute('width'));
    let height = parseFloat(svg.getAttribute('height'));
    const relative = /%/.test(`${svg.getAttribute('width')}${svg.getAttribute('height')}`);
    if (box.length === 4 && box[2] > 0 && box[3] > 0) {
      [width, height] = [box[2], box[3]];
    } else if (relative || !(width > 0 && height > 0)) {
      [width, height] = [1000, 1000];
    } else {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }
    // Large enough to stay sharp when the browser draws it.
    const grow = 2000 / Math.max(width, height);
    svg.setAttribute('width', width * grow);
    svg.setAttribute('height', height * grow);
    return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
  }

  const friendly = (message) => Object.assign(new Error(message), { friendly: true });
  const EPS = 'EPS can’t be opened in the browser. Save it as SVG, AI or PDF first, then import that.';

  // Loading the picture first rejects files the browser can not show.
  async function remember(id, name, blob) {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const magic = String.fromCharCode(...head);
    const drawing = magic === '%PDF' ? vectorImport.read(new Uint8Array(await blob.arrayBuffer())) : null;
    // PostScript, plain or with the preview header some programs add.
    if (!drawing && (magic.startsWith('%!') || (head[0] === 0xc5 && head[1] === 0xd0) || /\.eps$/i.test(name))) throw friendly(EPS);
    const converted = drawing && await drawing;
    const vector = Boolean(converted) || isSvg(blob, name);
    const source = converted ? new Blob([converted.svg], { type: 'image/svg+xml' }) : vector ? await sizedSvg(blob) : blob;
    const url = URL.createObjectURL(source);
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty picture');
    assets.set(id, { url, image, width: image.naturalWidth, height: image.naturalHeight, vector });
    return converted?.notes || [];
  }

  async function importPicture(file) {
    const id = `${file.name}:${file.size}:${file.lastModified}`;
    let notes;
    $('fileStatus').textContent = `Opening ${file.name}…`;
    try {
      notes = await remember(id, file.name, file);
    } catch (error) {
      console.warn(error);
      toast(`Couldn’t open ${file.name}.`);
      $('fileStatus').textContent = `Couldn’t open ${file.name}. ${error.friendly ? error.message : 'Use SVG, AI, PDF, PNG or JPG; PSD and TIFF files can’t be read here.'}`;
      return null;
    }
    $('fileStatus').textContent = [`Added ${file.name}.`, ...notes].join(' ');
    store.files.put('dance', id, file.name, file).catch(() => toast(`This browser can’t save ${file.name}; add it again next time.`));
    return { id, name: file.name.replace(/\.[^.]+$/, ''), ...assets.get(id) };
  }

  /* ---------- History and saving ---------- */
  const autosave = store.autosave('dance-floor', () => floor);
  const timeline = createHistory({
    read: () => JSON.stringify(floor),
    write: (snapshot) => {
      floor = JSON.parse(snapshot);
      if (!current()) selected = null;
      picker.close();
      refresh();
    },
    changed: () => autosave.later(),
    delay: 400,
    undoButton: $('undoButton'),
    redoButton: $('redoButton'),
  });
  const commit = () => timeline.commit();

  // Dragging a slider or typing makes one step, not hundreds.
  function changed() {
    timeline.note();
    autosave.later();
    refresh();
  }

  /* ---------- Drawing the floor ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const r = (value) => +value.toFixed(4);

  function outline(layer, grow = 0, extra = '') {
    if (layer.type === 'circle') {
      return `<ellipse cx="${r(layer.x + layer.w / 2)}" cy="${r(layer.y + layer.h / 2)}" rx="${r(layer.w / 2 + grow)}" ry="${r(layer.h / 2 + grow)}" ${extra}/>`;
    }
    return `<rect x="${r(layer.x - grow)}" y="${r(layer.y - grow)}" width="${r(layer.w + grow * 2)}" height="${r(layer.h + grow * 2)}" ${extra}/>`;
  }

  function markup(layer) {
    if (layer.type === 'logo') {
      const asset = assets.get(layer.asset);
      const box = `x="${r(layer.x)}" y="${r(layer.y)}" width="${r(layer.w)}" height="${r(layer.h)}"`;
      if (!asset) return `<rect ${box} fill="#d1d1d6"/>`;
      const href = layer.knockout ? cutOut(asset) : asset.url;
      if (!layer.tint) return `<image href="${href}" ${box} preserveAspectRatio="none"/>`;
      // The colour is laid over the logo only where the logo has something.
      return `<filter id="tint${layer.id}" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">`
        + `<feFlood flood-color="${layer.tintColor}" flood-opacity="${layer.tintAmount / 100}" result="colour"/><feComposite in="colour" in2="SourceGraphic" operator="atop"/></filter>`
        + `<image href="${href}" ${box} preserveAspectRatio="none" filter="url(#tint${layer.id})"/>`;
    }
    let out = '';
    if (layer.fill) {
      out += outline(layer, 0, `fill="${layer.color}"`);
      if (layer.pattern !== 'solid') {
        const { rects, dots } = floorShapes.marks(layer);
        let d = '';
        for (const [x, y, w, h] of rects) d += `M${r(x)} ${r(y)}h${r(w)}v${r(h)}h${r(-w)}z`;
        for (const [x, y, radius] of dots) d += `M${r(x - radius)} ${r(y)}a${r(radius)} ${r(radius)} 0 1 0 ${r(radius * 2)} 0a${r(radius)} ${r(radius)} 0 1 0 ${r(-radius * 2)} 0z`;
        out += `<clipPath id="clip${layer.id}">${outline(layer)}</clipPath>`
          + `<g clip-path="url(#clip${layer.id})"><path d="${d}" fill="${layer.color2}" transform="translate(${r(layer.x + layer.w / 2)} ${r(layer.y + layer.h / 2)}) rotate(${layer.angle})"/></g>`;
      }
    }
    if (layer.stroke) {
      const { width, grow } = floorShapes.line(layer);
      out += outline(layer, grow, `fill="none" stroke="${layer.strokeColor}" stroke-width="${r(width)}"`);
    }
    return out;
  }

  const turn = (layer) => (layer.rotate ? `rotate(${layer.rotate} ${r(layer.x + layer.w / 2)} ${r(layer.y + layer.h / 2)})` : '');

  // The upright box around a turned layer.
  function spread(layer) {
    const a = (layer.rotate * Math.PI) / 180;
    const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
    return { w: layer.w * c + layer.h * s, h: layer.w * s + layer.h * c };
  }

  function turned(x, y, degrees) {
    const a = (degrees * Math.PI) / 180;
    return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
  }

  // The resize arrows that point the way a turned handle really pulls.
  function pointer(hx, hy, rotate) {
    const way = Math.round((((Math.atan2(hy, hx) * 180) / Math.PI + rotate + 360) % 180) / 45) % 4;
    return ['ew', 'nwse', 'ns', 'nesw'][way];
  }

  const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

  function fit() {
    if (!hasFloor()) return 1;
    const stage = $('stage');
    const style = getComputedStyle(stage);
    const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return Math.max(0.2, Math.min((width - 64) / floor.w, (height - 64) / floor.h));
  }

  function draw() {
    if (!hasFloor()) {
      $('board').innerHTML = '<div class="empty-state"><strong>No floor yet</strong><p>Enter the floor width and height to begin.</p></div>';
      $('zoomValue').textContent = '–';
      return;
    }
    scale = fit() * zoom;
    const margin = 32 / scale; // room for the handles
    const parts = floor.layers.filter((l) => !l.hidden).map((l) => `<g data-id="${l.id}" opacity="${l.opacity / 100}"><g transform="${turn(l)}">${markup(l)}</g></g>`);
    let over = '';
    for (const guide of guides) {
      over += guide.x !== undefined
        ? `<line class="guide" x1="${guide.x}" x2="${guide.x}" y1="0" y2="${floor.h}"/>`
        : `<line class="guide" y1="${guide.y}" y2="${guide.y}" x1="0" x2="${floor.w}"/>`;
    }
    const layer = current();
    if (layer && !layer.hidden) {
      const size = 9 / scale;
      const cx = layer.x + layer.w / 2;
      over += `<g transform="${turn(layer)}"><rect class="selection" x="${r(layer.x)}" y="${r(layer.y)}" width="${r(layer.w)}" height="${r(layer.h)}"/>`
        + `<line class="selection" x1="${r(cx)}" y1="${r(layer.y)}" x2="${r(cx)}" y2="${r(layer.y - 22 / scale)}"/>`
        + `<circle class="handle spin" data-spin="1" cx="${r(cx)}" cy="${r(layer.y - 22 / scale)}" r="${r(6 / scale)}"><title>Drag to rotate</title></circle>`;
      for (const [hx, hy] of HANDLES) {
        const x = layer.x + (layer.w * (hx + 1)) / 2;
        const y = layer.y + (layer.h * (hy + 1)) / 2;
        const cursor = pointer(hx, hy, layer.rotate);
        over += `<rect class="handle" data-hx="${hx}" data-hy="${hy}" style="cursor:${cursor}-resize" x="${r(x - size / 2)}" y="${r(y - size / 2)}" width="${r(size)}" height="${r(size)}"/>`;
      }
      over += '</g>';
    }
    $('board').innerHTML = `<svg xmlns="${NS}" width="${r((floor.w + margin * 2) * scale)}" height="${r((floor.h + margin * 2) * scale)}" viewBox="${r(-margin)} ${r(-margin)} ${r(floor.w + margin * 2)} ${r(floor.h + margin * 2)}">`
      + `<clipPath id="floorClip"><rect width="${floor.w}" height="${floor.h}"/></clipPath>`
      + `<rect width="${floor.w}" height="${floor.h}" fill="${floor.color}"/>`
      + `<g clip-path="url(#floorClip)">${parts.join('')}</g>`
      + `<rect class="floor-edge" width="${floor.w}" height="${floor.h}"/>`
      // The edge is the trim; keep lettering 3 in inside it.
      + `<g class="guides"><rect class="trim" width="${floor.w}" height="${floor.h}"/><rect class="safe" x="3" y="3" width="${floor.w - 6}" height="${floor.h - 6}"/></g>${over}</svg>`;
    $('zoom').value = Math.round((Math.log(zoom / 0.5) / Math.log(32)) * 1000);
    $('zoomValue').textContent = `${Math.round(zoom * 100)}%`;
  }

  /* ---------- Panels ---------- */
  function sizeText(inches) {
    const feet = Math.floor(inches / 12);
    const rest = +(inches - feet * 12).toFixed(2);
    return rest ? `${feet} ft ${rest} in` : `${feet} ft`;
  }
  const floorText = () => (!hasFloor() ? '–' : floor.w % 12 || floor.h % 12 ? `${sizeText(floor.w)} × ${sizeText(floor.h)}` : `${floor.w / 12} × ${floor.h / 12} ft`);

  const EYE = '<svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M1 6s2.5-4.5 7-4.5S15 6 15 6s-2.5 4.5-7 4.5S1 6 1 6z"/><circle cx="8" cy="6" r="2"/></svg>';
  const EYE_OFF = '<svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".5"><path d="M1 4.5s2.5 4 7 4 7-4 7-4M4 8l-1 2.5M8 8.5V11M12 8l1 2.5"/></svg>';

  function iconButton(html, label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = html;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      action();
    });
    return button;
  }

  // The top of the list is the front of the floor.
  function listLayers() {
    $('layers').replaceChildren(...[...floor.layers].reverse().map((layer) => {
      const row = document.createElement('li');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(layer.id === selected));
      row.tabIndex = 0;
      row.classList.toggle('hidden-layer', layer.hidden);

      const chip = document.createElement('span');
      chip.className = `layer-chip${layer.type === 'circle' ? ' round' : ''}`;
      if (layer.type === 'logo') {
        const asset = assets.get(layer.asset);
        if (asset) chip.style.backgroundImage = `url("${asset.url}")`;
      } else if (!layer.fill) {
        chip.style.boxShadow = `inset 0 0 0 3px ${layer.strokeColor}`;
      } else {
        chip.style.background = layer.pattern === 'solid' ? layer.color
          : `conic-gradient(${layer.color2} 25%, ${layer.color} 0 50%, ${layer.color2} 0 75%, ${layer.color} 0)`;
      }

      const name = document.createElement('span');
      name.className = 'layer-name';
      name.textContent = layer.name;

      row.append(
        iconButton(layer.hidden ? EYE_OFF : EYE, layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`, () => {
          layer.hidden = !layer.hidden;
          refresh();
          commit();
        }),
        chip,
        name,
        iconButton('✕', `Delete ${layer.name}`, () => remove(layer.id)),
      );
      row.addEventListener('click', () => select(layer.id));
      row.addEventListener('keydown', (event) => {
        if (event.target === row && event.key === 'Enter') select(layer.id);
      });
      return row;
    }));
  }

  const fill = (field, value) => { if (field !== document.activeElement) field.value = value; };

  function valueOf(prop) {
    if (prop === 'floorW') return floor.w;
    if (prop === 'floorH') return floor.h;
    return current()?.[prop];
  }

  function sync() {
    const layer = current();
    $('statSize').textContent = floorText();
    $('statLayers').textContent = floor.layers.length;
    showDpi();
    const size = SIZES.findIndex(([w, h]) => w * 12 === floor.w && h * 12 === floor.h);
    $('preset').value = floor.w || floor.h ? size : '';
    for (const id of ['addBox', 'addCircle', 'addStarter', 'logoFile', 'savePdf']) $(id).disabled = !hasFloor() || (id === 'savePdf' && saving);
    $('logoFile').parentElement.classList.toggle('off', !hasFloor());

    for (const row of document.querySelectorAll('.measure')) {
      const value = valueOf(row.dataset.prop);
      if (value === undefined) continue;
      // A side that has not been given yet stays empty.
      if (!value && row.dataset.prop.startsWith('floor')) {
        fill(row.querySelector('[data-unit="ft"]'), '');
        fill(row.querySelector('[data-unit="in"]'), '');
        continue;
      }
      const feet = Math.trunc(value / 12);
      fill(row.querySelector('[data-unit="ft"]'), feet);
      fill(row.querySelector('[data-unit="in"]'), +(value - feet * 12).toFixed(2));
    }

    $('props').hidden = !layer;
    $('nothing').hidden = Boolean(layer);
    const index = floor.layers.indexOf(layer);
    $('layerUp').disabled = !layer || index === floor.layers.length - 1;
    $('layerDown').disabled = !layer || index === 0;
    $('layerCopy').disabled = !layer;
    $('layerDelete').disabled = !layer;

    for (const swatch of document.querySelectorAll('[data-color]')) {
      const value = swatch.dataset.color === 'floor' ? floor.color : layer?.[swatch.dataset.color];
      if (value) swatch.style.setProperty('--swatch', value);
    }
    if (!layer) return;

    fill($('layerName'), layer.name);
    $('lock').checked = layer.lock;
    $('replaceRow').hidden = layer.type !== 'logo';
    $('pictureInfo').hidden = layer.type !== 'logo';
    if (layer.type === 'logo') $('pictureInfo').textContent = pictureNote(layer);
    for (const card of document.querySelectorAll('[data-shapes]')) card.hidden = layer.type === 'logo';
    for (const card of document.querySelectorAll('[data-logo]')) card.hidden = layer.type !== 'logo';
    $('tint').checked = layer.tint;
    $('tintOptions').hidden = !layer.tint;
    $('knockout').checked = layer.knockout;
    for (const box of document.querySelectorAll('[data-num]')) {
      for (const input of box.querySelectorAll('input')) fill(input, layer[box.dataset.num]);
    }
    $('fill').checked = layer.fill;
    $('fillOptions').hidden = !layer.fill;
    $('pattern').value = layer.pattern;
    $('patternOptions').hidden = layer.pattern === 'solid';
    $('stroke').checked = layer.stroke;
    $('strokeOptions').hidden = !layer.stroke;
    for (const button of $('strokeAt').children) button.setAttribute('aria-pressed', String(button.dataset.at === layer.strokeAt));
  }

  function refresh() {
    listLayers();
    sync();
    draw();
  }

  /* ---------- Changing things ---------- */
  function select(id) {
    commit();
    if (selected !== id) picker.close();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    selected = id;
    refresh();
  }

  function addLayer(layer) {
    layer.id = floor.next++;
    floor.layers.push(layer);
    selected = layer.id;
    refresh();
    commit();
  }

  const centred = (w, h) => ({ x: (floor.w - w) / 2, y: (floor.h - h) / 2, w, h });

  function addShape(type) {
    const side = half(Math.min(floor.w, floor.h) / 4);
    const count = floor.layers.filter((l) => l.type === type).length + 1;
    addLayer({ ...BASE, type, name: `${type === 'box' ? 'Box' : 'Circle'} ${count}`, ...centred(side, side), color: '#e7dcc6', lock: type === 'circle' });
  }

  async function addLogo(file) {
    if (!hasFloor()) {
      $('fileStatus').textContent = 'Enter the floor size first.';
      return;
    }
    const asset = await importPicture(file);
    if (!asset) return;
    const room = Math.min(floor.w, floor.h) * 0.4;
    const grow = room / Math.max(asset.width, asset.height);
    addLayer({ ...BASE, type: 'logo', name: asset.name, asset: asset.id, lock: true, ...centred(asset.width * grow, asset.height * grow) });
  }

  // A ready-made look to begin from: a checkerboard with a circle in the middle.
  function addStarter() {
    const across = half(Math.min(floor.w, floor.h) / 2);
    floor.layers.push(
      { ...BASE, id: floor.next++, type: 'box', name: 'Checkerboard', x: 0, y: 0, w: floor.w, h: floor.h, pattern: 'checker', cell: 24, strokeWidth: 3 },
      { ...BASE, id: floor.next++, type: 'circle', name: 'Center circle', ...centred(across, across), lock: true, strokeWidth: 3, strokeAt: 'middle' },
    );
    selected = null;
    refresh();
    commit();
  }

  function remove(id) {
    commit();
    floor.layers = floor.layers.filter((l) => l.id !== id);
    if (selected === id) selected = null;
    picker.close();
    refresh();
    commit();
  }

  function duplicate() {
    const layer = current();
    if (!layer) return;
    const index = floor.layers.indexOf(layer);
    const copy = { ...layer, id: floor.next++, name: `${layer.name} copy`, x: layer.x + 6, y: layer.y + 6 };
    floor.layers.splice(index + 1, 0, copy);
    selected = copy.id;
    refresh();
    commit();
  }

  function reorder(step) {
    const index = floor.layers.indexOf(current());
    const to = index + step;
    if (index < 0 || to < 0 || to >= floor.layers.length) return;
    const [layer] = floor.layers.splice(index, 1);
    floor.layers.splice(to, 0, layer);
    refresh();
    commit();
  }

  // Layers that cover the floor keep covering it; the others stay around the middle.
  function resizeFloor(w, h) {
    w = w ? limit(w, 12, 2400) : 0;
    h = h ? limit(h, 12, 2400) : 0;
    for (const layer of floor.layers) {
      if (layer.x === 0 && layer.y === 0 && layer.w === floor.w && layer.h === floor.h) {
        layer.w = w;
        layer.h = h;
      } else {
        layer.x += (w - floor.w) / 2;
        layer.y += (h - floor.h) / 2;
      }
    }
    floor.w = w;
    floor.h = h;
  }

  // A new width or height keeps the middle where it is.
  function resizeLayer(layer, prop, value) {
    const other = prop === 'w' ? 'h' : 'w';
    const size = Math.max(MIN, value);
    const next = { w: layer.w, h: layer.h, [prop]: size };
    if (layer.lock) next[other] = layer[other] * (size / layer[prop]);
    layer.x += (layer.w - next.w) / 2;
    layer.y += (layer.h - next.h) / 2;
    Object.assign(layer, next);
  }

  function setMeasure(prop, value) {
    if (prop === 'floorW') resizeFloor(value, floor.h);
    else if (prop === 'floorH') resizeFloor(floor.w, value);
    else if (!current()) return;
    else if (prop === 'w' || prop === 'h') resizeLayer(current(), prop, value);
    else current()[prop] = value;
    changed();
  }

  /* ---------- Numbers: type them, or drag their name or box sideways ---------- */
  function scrub(handle, read, give, step) {
    let drag = null;
    handle.addEventListener('pointerdown', (event) => {
      // A number already being typed in keeps its usual text selection.
      if (event.button !== 0 || document.activeElement === handle) return;
      event.preventDefault();
      drag = { x: event.clientX, from: read(), moved: false };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const across = event.clientX - drag.x;
      if (!drag.moved && Math.abs(across) < 3) return;
      drag.moved = true;
      give(drag.from + across * step * (event.shiftKey ? 6 : 1));
    });
    handle.addEventListener('pointerup', () => {
      if (!drag) return;
      if (drag.moved) commit();
      // A click without a drag is for typing.
      else if (handle instanceof HTMLInputElement) handle.select();
      drag = null;
    });
    handle.addEventListener('pointercancel', () => { drag = null; });
  }

  function setupMeasures() {
    for (const row of document.querySelectorAll('.measure')) {
      const prop = row.dataset.prop;
      const feet = row.querySelector('[data-unit="ft"]');
      const inches = row.querySelector('[data-unit="in"]');
      const typed = () => {
        if (feet.value === '' && inches.value === '') return;
        const value = Number(feet.value) * 12 + Number(inches.value);
        const needsSize = prop !== 'x' && prop !== 'y';
        if (needsSize && value < MIN) return;
        setMeasure(prop, value);
      };
      for (const field of [feet, inches]) {
        // The floor waits for the whole number; layers follow as you type.
        field.addEventListener(prop.startsWith('floor') ? 'change' : 'input', typed);
        field.addEventListener('change', () => { commit(); field.blur(); sync(); });
        field.addEventListener('keydown', (event) => { if (event.key === 'Enter') field.blur(); });
      }
      for (const handle of [row.querySelector('.scrub-label'), feet, inches]) {
        scrub(handle, () => valueOf(prop), (value) => setMeasure(prop, Math.round(value)), 1);
      }
    }

    for (const box of document.querySelectorAll('[data-num]')) {
      const prop = box.dataset.num;
      const number = box.querySelector('input[type="number"]');
      const slider = box.querySelector('input[type="range"]');
      const [low, high, step] = [Number(number.min), Number(number.max), Number(number.step)];
      const give = (value) => {
        const layer = current();
        if (!layer) return;
        layer[prop] = limit(Math.round(value / step) * step, low, high);
        changed();
      };
      slider.addEventListener('input', () => { give(Number(slider.value)); number.value = current()?.[prop]; });
      number.addEventListener('input', () => {
        const value = Number(number.value);
        if (number.value !== '' && value >= low && value <= high) give(value);
      });
      number.addEventListener('change', () => { number.blur(); commit(); sync(); });
      number.addEventListener('keydown', (event) => { if (event.key === 'Enter') number.blur(); });
      for (const handle of [number, box.querySelector('.scrub-label')]) {
        scrub(handle, () => current()[prop], (value) => { give(value); number.value = current()[prop]; }, step);
      }
    }
  }

  /* ---------- Moving and resizing on the floor ---------- */
  function setupPointer() {
    const board = $('board');
    let drag = null;

    const at = (event) => {
      const box = board.querySelector('svg').getBoundingClientRect();
      const margin = 32 / scale;
      return { x: (event.clientX - box.left) / scale - margin, y: (event.clientY - box.top) / scale - margin };
    };

    // Pull towards the floor's edges and middle.
    function snap(start, size, total, axis) {
      const reach = 6 / scale;
      for (const [offset, target] of [[size / 2, total / 2], [0, 0], [size, total]]) {
        if (Math.abs(start + offset - target) < reach) {
          guides.push({ [axis]: target });
          return target - offset;
        }
      }
      return start;
    }

    board.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const spin = event.target.closest('[data-spin]');
      const handle = event.target.closest('.handle');
      const shape = event.target.closest('[data-id]');
      if (!handle && !shape) {
        select(null);
        return;
      }
      event.preventDefault();
      if (shape && !handle) select(Number(shape.dataset.id));
      const layer = current();
      drag = {
        from: at(event),
        start: { x: layer.x, y: layer.y, w: layer.w, h: layer.h },
        hx: handle ? Number(handle.dataset.hx) : 0,
        hy: handle ? Number(handle.dataset.hy) : 0,
        resize: Boolean(handle),
        spin: Boolean(spin),
        rotate: layer.rotate,
        moved: false,
      };
      board.setPointerCapture(event.pointerId);
    });

    board.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const layer = current();
      const now = at(event);
      let dx = now.x - drag.from.x;
      let dy = now.y - drag.from.y;
      if (!drag.moved && Math.hypot(dx, dy) * scale < 3) return;
      drag.moved = true;
      const s = drag.start;
      guides = [];
      if (drag.spin) {
        const angle = (Math.atan2(now.y - (s.y + s.h / 2), now.x - (s.x + s.w / 2)) * 180) / Math.PI + 90;
        let next = ((Math.round(angle) + 540) % 360) - 180;
        // Shift turns in steps; otherwise it catches on the straight angles.
        const near = Math.round(next / 45) * 45;
        if (event.shiftKey) next = Math.round(next / 15) * 15;
        else if (Math.abs(next - near) <= 3) next = near;
        layer.rotate = next;
      } else if (!drag.resize) {
        // Snap what is seen, which for a turned shape is the box around it.
        const around = spread(layer);
        const left = snap(half(s.x + dx) + (s.w - around.w) / 2, around.w, floor.w, 'x');
        const top = snap(half(s.y + dy) + (s.h - around.h) / 2, around.h, floor.h, 'y');
        layer.x = left - (s.w - around.w) / 2;
        layer.y = top - (s.h - around.h) / 2;
      } else {
        const { hx, hy } = drag;
        // Measure the drag along the shape's own sides.
        const local = turned(dx, dy, -drag.rotate);
        let w = Math.max(MIN, half(s.w + hx * local.x));
        let h = Math.max(MIN, half(s.h + hy * local.y));
        if (layer.lock !== event.shiftKey) {
          const ratio = !hx ? h / s.h : !hy ? w / s.w : Math.max(w / s.w, h / s.h);
          w = Math.max(MIN, s.w * ratio);
          h = Math.max(MIN, s.h * ratio);
        }
        // The opposite side stays put; a side handle grows evenly the other way.
        const held = turned((-hx * s.w) / 2, (-hy * s.h) / 2, drag.rotate);
        const grown = turned((-hx * w) / 2, (-hy * h) / 2, drag.rotate);
        layer.x = s.x + s.w / 2 + held.x - grown.x - w / 2;
        layer.y = s.y + s.h / 2 + held.y - grown.y - h / 2;
        layer.w = w;
        layer.h = h;
      }
      sync();
      draw();
    });

    const end = () => {
      if (!drag) return;
      drag = null;
      guides = [];
      commit();
      refresh();
    };
    board.addEventListener('pointerup', end);
    board.addEventListener('pointercancel', end);

    // Clicking the grey around the floor lets go of the layer.
    $('stage').addEventListener('pointerdown', (event) => { if (event.target === $('stage')) select(null); });
  }

  /* ---------- Resolution ---------- */
  let showDpi = () => {};

  const dpiNote = () => 'Shapes, patterns and strokes stay sharp at any size. This sets how finely logos and pictures are saved.';

  // How sharp a placed picture will print.
  function pictureNote(layer) {
    const asset = assets.get(layer.asset);
    if (!asset) return 'This picture is missing. Replace it or delete the layer.';
    if (asset.vector) return `Drawn logo: saved at ${floor.dpi} dpi, up to 8000 pixels.`;
    const own = asset.width / layer.w;
    return own < 40
      ? `This picture is only ${Math.round(own)} dpi at this size and will look soft. Use a larger file or an SVG.`
      : `This picture prints at ${Math.round(Math.min(own, floor.dpi))} dpi.`;
  }

  /* ---------- Colours, switches and buttons ---------- */
  function setLayer(prop, value) {
    if (!current()) return;
    current()[prop] = value;
    changed();
  }

  function setupControls() {
    showDpi = dpiControl($('dpiBox'), {
      get: () => floor.dpi,
      set: (value) => { floor.dpi = value; changed(); },
      note: dpiNote,
    });
    for (const swatch of document.querySelectorAll('[data-color]')) {
      const key = swatch.dataset.color;
      swatch.addEventListener('click', () => {
        // The picker stays tied to the layer it was opened for.
        const target = key === 'floor' ? floor : current();
        const id = target.id;
        picker.open(swatch, key === 'floor' ? floor.color : target[key], 'Choose a color', (value) => {
          const owner = key === 'floor' ? floor : find(id);
          if (!owner) return;
          owner[key === 'floor' ? 'color' : key] = value;
          changed();
        });
      });
    }

    $('preset').replaceChildren(new Option('Choose a size…', ''), new Option('Custom', -1), ...SIZES.map(([w, h], i) => new Option(`${w} × ${h} ft`, i)));
    $('preset').addEventListener('change', () => {
      const size = SIZES[$('preset').value];
      if (!size) return;
      resizeFloor(size[0] * 12, size[1] * 12);
      zoom = 1;
      refresh();
      commit();
    });

    $('addStarter').addEventListener('click', addStarter);
    $('addBox').addEventListener('click', () => addShape('box'));
    $('addCircle').addEventListener('click', () => addShape('circle'));
    $('logoFile').addEventListener('change', async (event) => {
      const [file] = event.target.files;
      if (file) await addLogo(file);
      event.target.value = '';
    });
    $('replaceFile').addEventListener('change', async (event) => {
      const [file] = event.target.files;
      const id = selected;
      const asset = file && await importPicture(file);
      event.target.value = '';
      const layer = find(id);
      if (!asset || !layer) return;
      // The new picture takes the same space, in its own proportions.
      const grow = Math.min(layer.w / asset.width, layer.h / asset.height);
      const [w, h] = [asset.width * grow, asset.height * grow];
      Object.assign(layer, { asset: asset.id, x: layer.x + (layer.w - w) / 2, y: layer.y + (layer.h - h) / 2, w, h });
      refresh();
      commit();
    });

    const stage = $('stage');
    stage.addEventListener('dragover', (event) => { event.preventDefault(); stage.classList.add('over'); });
    stage.addEventListener('dragleave', (event) => { if (!stage.contains(event.relatedTarget)) stage.classList.remove('over'); });
    stage.addEventListener('drop', async (event) => {
      event.preventDefault();
      stage.classList.remove('over');
      for (const file of event.dataTransfer.files) await addLogo(file);
    });

    $('layerUp').addEventListener('click', () => reorder(1));
    $('layerDown').addEventListener('click', () => reorder(-1));
    $('layerCopy').addEventListener('click', duplicate);
    $('layerDelete').addEventListener('click', () => remove(selected));

    $('layerName').addEventListener('input', () => setLayer('name', $('layerName').value));
    $('lock').addEventListener('change', () => setLayer('lock', $('lock').checked));
    $('tint').addEventListener('change', () => setLayer('tint', $('tint').checked));
    $('knockout').addEventListener('change', () => setLayer('knockout', $('knockout').checked));
    for (const button of document.querySelectorAll('[data-tint]')) button.addEventListener('click', () => setLayer('tintColor', button.dataset.tint));
    for (const button of document.querySelectorAll('[data-turn]')) button.addEventListener('click', () => setLayer('rotate', Number(button.dataset.turn)));
    $('fill').addEventListener('change', () => setLayer('fill', $('fill').checked));
    $('stroke').addEventListener('change', () => setLayer('stroke', $('stroke').checked));
    $('pattern').addEventListener('change', () => setLayer('pattern', $('pattern').value));
    for (const button of $('strokeAt').children) button.addEventListener('click', () => setLayer('strokeAt', button.dataset.at));
    $('swapColors').addEventListener('click', () => {
      const layer = current();
      [layer.color, layer.color2] = [layer.color2, layer.color];
      changed();
    });
    $('center').addEventListener('click', () => {
      Object.assign(current(), centred(current().w, current().h));
      refresh();
      commit();
    });
    $('fillFloor').addEventListener('click', () => {
      const layer = current();
      if (layer.type === 'logo') {
        // A picture fits inside the floor without being stretched.
        const grow = Math.min(floor.w / layer.w, floor.h / layer.h);
        Object.assign(layer, { rotate: 0, ...centred(layer.w * grow, layer.h * grow) });
      } else {
        Object.assign(layer, { x: 0, y: 0, w: floor.w, h: floor.h, rotate: 0, lock: false });
      }
      refresh();
      commit();
    });

    $('savePdf').addEventListener('click', savePdf);
  }

  /* ---------- Zoom ---------- */
  function zoomTo(next) {
    const stage = $('stage');
    // Keep the middle of the view in the middle.
    const x = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
    const y = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
    zoom = limit(next, 0.5, 16);
    draw();
    stage.scrollLeft = x * stage.scrollWidth - stage.clientWidth / 2;
    stage.scrollTop = y * stage.scrollHeight - stage.clientHeight / 2;
  }

  function setupZoom() {
    $('zoom').addEventListener('input', () => zoomTo(0.5 * 32 ** (Number($('zoom').value) / 1000)));
    $('zoomIn').addEventListener('click', () => zoomTo(zoom * 1.25));
    $('zoomOut').addEventListener('click', () => zoomTo(zoom / 1.25));
    $('zoomFit').addEventListener('click', () => zoomTo(1));
    $('stage').addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    new ResizeObserver(draw).observe($('stage'));
  }

  /* ---------- Saving ---------- */
  let saving = false;

  async function savePdf() {
    if (saving || !hasFloor()) return;
    saving = true;
    commit();
    $('savePdf').disabled = true;
    $('saveStatus').textContent = 'Making your PDF…';
    try {
      const blob = await floorPdf.build(JSON.parse(timeline.present), assets);
      const name = `Dance floor - ${floorText()}.pdf`;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      $('saveStatus').textContent = `Downloading “${name}”.`;
    } catch (error) {
      console.error(error);
      $('saveStatus').textContent = `The PDF couldn’t be made. ${error.message}`;
      toast(`The PDF couldn’t be made. ${error.message}`);
    }
    $('savePdf').disabled = false;
    saving = false;
  }

  /* ---------- Keyboard ---------- */
  function shortcut(event) {
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    const typing = event.target.matches('textarea, input[type="text"], input[type="number"], select');
    if (command) {
      let action = null;
      if (key === 's') action = savePdf;
      else if (key === '=' || key === '+') action = () => zoomTo(zoom * 1.25);
      else if (key === '-') action = () => zoomTo(zoom / 1.25);
      else if (key === '0') action = () => zoomTo(1);
      else if (typing) return;
      else if (key === 'd') action = duplicate;
      if (!action) return;
      event.preventDefault();
      action();
      return;
    }
    if (typing || event.altKey || document.querySelector('.picker:not([hidden])')) return;
    if (key === 'escape') select(null);
    const layer = current();
    if (!layer || event.target.matches('input')) return;
    if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      remove(layer.id);
      return;
    }
    const move = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (!move) return;
    event.preventDefault();
    const step = event.shiftKey ? 12 : 1;
    layer.x += move[0] * step;
    layer.y += move[1] * step;
    changed();
  }

  setupControls();
  setupMeasures();
  setupPointer();
  setupZoom();
  document.addEventListener('keydown', shortcut);
  refresh();
  // Saved pictures arrive a moment after the first drawing.
  store.files.all('dance').then(async (saved) => {
    const used = new Set(floor.layers.map((l) => l.asset));
    for (const picture of saved) {
      if (used.has(picture.id)) await remember(picture.id, picture.name, picture.blob).catch(() => toast(`Couldn’t reopen ${picture.name}.`));
    }
    if (used.size) refresh();
  });
  $('resetAll').addEventListener('click', async () => {
    if ((floor.w || floor.h || floor.layers.length) && !window.confirm('Clear the whole dance floor? This can’t be undone.')) return;
    autosave.stop();
    store.clear('dance-floor');
    await store.files.clear('dance');
    window.location.reload();
  });
})();
