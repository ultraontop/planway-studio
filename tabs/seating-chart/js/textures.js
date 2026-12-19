'use strict';

/* Textures behind the boards: built-in paper grains, or the user's own images,
   on the canvas, the background or both. state.textures holds one choice per
   sign and layer. Imported pictures are saved with the workspace.
   Uses state, $, el, update, store and toast. */

const textures = (() => {
  const BUILT_IN = [
    ['paper', 'Paper grain'],
    ['linen', 'Linen weave'],
    ['speckle', 'Handmade speckle'],
  ];
  const images = new Map(); // id -> { name, url, width, height }
  let layer = 'canvas';

  /* ---------- Built-in grains, drawn once so nothing has to be downloaded ---------- */
  function grain(kind) {
    const size = 600;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    // A fixed seed, so the grain is the same every time the app opens.
    let seed = 7;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size, size);
    const shade = (alpha) => `rgb(90 70 50 / ${alpha})`;
    // Shapes near an edge are repeated on the far side, so tiles join cleanly.
    const wrapped = (draw, x, y) => {
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy);
    };

    if (kind === 'linen') {
      for (let i = 0; i < size; i += 3) {
        ctx.fillStyle = shade(0.05 + random() * 0.22);
        ctx.fillRect(0, i, size, 1.5);
        ctx.fillStyle = shade(0.05 + random() * 0.18);
        ctx.fillRect(i, 0, 1.5, size);
      }
    } else {
      for (let i = 0; i < (kind === 'paper' ? 26000 : 5000); i++) {
        ctx.fillStyle = shade(0.06 + random() * 0.16);
        ctx.fillRect(random() * (size - 2), random() * (size - 2), 2, 2);
      }
      const fibres = kind === 'paper' ? 700 : 260;
      for (let i = 0; i < fibres; i++) {
        const x = random() * size;
        const y = random() * size;
        const angle = random() * Math.PI;
        const length = 6 + random() * 18;
        ctx.strokeStyle = shade(0.08 + random() * 0.18);
        ctx.lineWidth = 0.6 + random();
        wrapped((px, py) => {
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(angle) * length, py + Math.sin(angle) * length);
          ctx.stroke();
        }, x, y);
      }
      if (kind === 'speckle') {
        for (let i = 0; i < 260; i++) {
          const x = random() * size;
          const y = random() * size;
          const radius = 0.8 + random() * 2.6;
          ctx.fillStyle = shade(0.25 + random() * 0.5);
          wrapped((px, py) => { ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill(); }, x, y);
        }
      }
    }
    return { name: BUILT_IN.find(([id]) => id === kind)[1], url: canvas.toDataURL('image/png'), width: size, height: size };
  }

  const imageOf = (id) => {
    if (!images.has(id) && BUILT_IN.some(([key]) => key === id)) images.set(id, grain(id));
    return images.get(id);
  };

  /* ---------- Imported pictures ---------- */
  // Loading the picture first rejects files that aren't images.
  async function remember(id, name, blob) {
    const url = URL.createObjectURL(blob);
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    images.set(id, { name, url, width: picture.naturalWidth || 1000, height: picture.naturalHeight || 1000, mine: true });
  }

  /* ---------- On the boards ---------- */
  // Called while a board is built, for its background and its canvas.
  function apply(node, sign, where) {
    const choice = state.textures[sign]?.[where];
    const image = choice && imageOf(choice.id);
    if (!image) return;
    const sheet = el('div', 'texture');
    sheet.style.backgroundImage = `url("${image.url}")`;
    sheet.style.opacity = choice.opacity / 100;
    sheet.style.mixBlendMode = choice.blend;
    // What the PDF writer needs to draw the same thing.
    Object.assign(sheet.dataset, { url: image.url, fit: choice.fit, tile: choice.tile, blend: choice.blend, opacity: choice.opacity / 100, ratio: image.height / image.width });
    if (choice.fit === 'tile') {
      sheet.style.backgroundSize = `${choice.tile}in auto`;
      sheet.style.backgroundRepeat = 'repeat';
    } else {
      sheet.style.backgroundSize = 'cover';
      sheet.style.backgroundPosition = 'center';
    }
    node.prepend(sheet);
  }

  /* ---------- The controls ---------- */
  const signs = () => ($('texBoard').value === 'all' ? [0, 1] : [Number($('texBoard').value)]);
  const layers = () => (layer === 'both' ? ['bg', 'canvas'] : [layer]);
  const targets = () => signs().flatMap((sign) => layers().map((where) => [sign, where]));
  const current = () => targets().map(([sign, where]) => state.textures[sign]?.[where]).find(Boolean);

  // A picture stretched over a big sign can turn soft.
  function sharpness(choice) {
    const image = choice && imageOf(choice.id);
    if (!image?.mine) return '';
    const size = sheetSize();
    const dpi = choice.fit === 'tile' ? image.width / choice.tile : Math.min(image.width / size.w, image.height / size.h);
    return dpi < 40 ? `This picture will look soft at this size (about ${Math.round(dpi)} dpi). Use a larger one or Repeat it.` : '';
  }

  function sync() {
    const names = state.mode === 'split' ? [state.side0, state.side1] : ['Sign 1', 'Sign 2'];
    const board = $('texBoard');
    const kept = board.value || 'all';
    board.replaceChildren(new Option('All boards', 'all'), new Option(names[0] || 'First side', '0'), new Option(names[1] || 'Second side', '1'));
    board.value = kept;
    for (const button of $('texLayer').children) button.setAttribute('aria-pressed', String(button.dataset.layer === layer));

    const mine = [...images].filter(([, image]) => image.mine).map(([id, image]) => [id, image.name]);
    $('texChoice').replaceChildren(...[['', 'None'], ...BUILT_IN, ...mine].map(([id, name]) => new Option(name, id)));
    const choice = current();
    $('texChoice').value = choice?.id || '';
    $('texOptions').hidden = !choice;
    $('texRemove').hidden = !(choice && images.get(choice.id)?.mine);
    if (!choice) return;
    if (document.activeElement !== $('texOpacity')) $('texOpacity').value = choice.opacity;
    $('texOpacityValue').textContent = `${choice.opacity}%`;
    $('texFit').value = choice.fit;
    $('texTileRow').hidden = choice.fit !== 'tile';
    if (document.activeElement !== $('texTile')) $('texTile').value = choice.tile;
    $('texTileValue').textContent = `${choice.tile} in`;
    $('texBlend').value = choice.blend;
    $('texStatus').textContent = sharpness(choice);
  }

  // Built-in grains repeat and tint; the user's pictures fill the area as they are.
  const starting = (id) => (BUILT_IN.some(([key]) => key === id)
    ? { id, opacity: 70, fit: 'tile', tile: 12, blend: 'multiply' }
    : { id, opacity: 100, fit: 'cover', tile: 12, blend: 'normal' });

  function choose(id) {
    for (const [sign, where] of targets()) {
      if (!id) delete state.textures[sign][where];
      else state.textures[sign][where] = starting(id);
    }
    sync();
    update();
  }

  function adjust(prop, value) {
    for (const [sign, where] of targets()) {
      const choice = state.textures[sign][where];
      if (choice) choice[prop] = value;
    }
    sync();
    update(80);
  }

  async function add(files) {
    let last = null;
    const failed = [];
    for (const file of files) {
      const id = `mine:${file.name}:${file.size}`;
      const name = file.name.replace(/\.[^.]+$/, '');
      try {
        await remember(id, name, file);
        last = id;
      } catch {
        failed.push(file.name);
        continue;
      }
      store.files.put('texture', id, name, file).catch(() => toast(`This browser can’t save ${name}; add it again next time.`));
    }
    if (last) choose(last);
    if (failed.length) toast(`Couldn’t open ${failed.join(', ')}. Use a PNG, JPG or WebP picture.`);
  }

  function remove() {
    const id = current()?.id;
    if (!id || !images.get(id)?.mine) return;
    for (const board of state.textures) for (const where of Object.keys(board)) if (board[where].id === id) delete board[where];
    URL.revokeObjectURL(images.get(id).url);
    images.delete(id);
    store.files.remove('texture', id);
    sync();
    update();
  }

  // Brings back the saved pictures. Resolves to true when there were any.
  async function restore() {
    const saved = await store.files.all('texture');
    for (const picture of saved) await remember(picture.id, picture.name, picture.blob).catch(() => toast(`Couldn’t reopen ${picture.name}.`));
    if (saved.length) sync();
    return saved.length > 0;
  }

  function setup() {
    for (const button of $('texLayer').children) {
      button.addEventListener('click', () => { layer = button.dataset.layer; sync(); });
    }
    $('texBoard').addEventListener('change', sync);
    $('texChoice').addEventListener('change', () => choose($('texChoice').value));
    $('texFile').addEventListener('change', async (event) => {
      await add([...event.target.files]);
      event.target.value = '';
    });
    $('texOpacity').addEventListener('input', () => adjust('opacity', Number($('texOpacity').value)));
    $('texTile').addEventListener('input', () => adjust('tile', Number($('texTile').value)));
    $('texFit').addEventListener('change', () => adjust('fit', $('texFit').value));
    $('texBlend').addEventListener('change', () => adjust('blend', $('texBlend').value));
    $('texRemove').addEventListener('click', remove);
    sync();
  }

  return { apply, restore, setup, sync };
})();
