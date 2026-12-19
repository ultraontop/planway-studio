'use strict';

/* Makes the PDF inside the page, so saving never opens a print window.
   The laid-out signs are redrawn on a canvas and stored as lossless images,
   one page per sign, at the exact sign size. */

const PDF_BAND_PIXELS = 12e6;  // drawn this much at a time, to keep memory use down
const PDF_MAX_WIDTH = 30000;   // widest canvas browsers handle reliably

// The resolution a sign of this size can really be saved at.
const exportDpi = (size, wanted) => Math.min(wanted, PDF_MAX_WIDTH / size.w);

// Computed colors from color-mix() come back as color(srgb r g b / a).
function canvasColor(value) {
  const m = value.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
  if (!m) return value;
  const [r, g, b] = [m[1], m[2], m[3]].map((n) => Math.round(Number(n) * 255));
  return `rgba(${r}, ${g}, ${b}, ${m[4] ?? 1})`;
}

// Note where every background, rule and word sits, in sheet pixels (96 per inch).
function readSheet(sheet) {
  const preview = sheet.style.transform;
  sheet.style.transform = 'none';
  const origin = sheet.getBoundingClientRect();
  const place = (r) => ({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
  const boxes = [];
  const rules = [];
  const words = [];

  for (const node of sheet.querySelectorAll('.board, .canvas, .texture')) {
    const box = place(node.getBoundingClientRect());
    if (node.classList.contains('texture')) {
      const { url, fit, blend } = node.dataset;
      const [tile, opacity, ratio] = [node.dataset.tile * 96, Number(node.dataset.opacity), Number(node.dataset.ratio)];
      boxes.push({ ...box, url, fit, blend, tile, opacity, ratio });
    } else {
      boxes.push({ ...box, color: canvasColor(getComputedStyle(node).backgroundColor) });
    }
  }

  for (const node of sheet.querySelectorAll('.head, .column, .leader')) {
    const style = getComputedStyle(node);
    const { x, y, w, h } = place(node.getBoundingClientRect());
    for (const side of ['Bottom', 'Left']) {
      const width = parseFloat(style[`border${side}Width`]);
      if (!width) continue;
      const line = side === 'Bottom'
        ? { x1: x, y1: y + h - width / 2, x2: x + w, y2: y + h - width / 2 }
        : { x1: x + width / 2, y1: y, x2: x + width / 2, y2: y + h };
      rules.push({ ...line, width, dotted: style[`border${side}Style`] === 'dotted', color: canvasColor(style[`border${side}Color`]) });
    }
  }

  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const style = getComputedStyle(node.parentElement);
    const caps = style.fontVariantCaps === 'small-caps' ? 'small-caps' : 'normal';
    const font = `${style.fontStyle} ${caps} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const upper = style.textTransform === 'uppercase';
    const spacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const color = canvasColor(style.color);
    const measure = (start, end) => {
      range.setStart(node, start);
      range.setEnd(node, end);
      return [...range.getClientRects()].filter((r) => r.width);
    };
    const add = (start, end, rect) => {
      const text = node.data.slice(start, end);
      words.push({ ...place(rect), text: upper ? text.toUpperCase() : text, font, color, spacing });
    };

    for (const match of node.data.matchAll(/\S+/g)) {
      const start = match.index;
      const end = start + match[0].length;
      const rects = measure(start, end);
      if (rects.length === 1) {
        add(start, end, rects[0]);
      } else {
        // The word broke across lines, so place it letter by letter.
        let at = start;
        for (const letter of match[0]) {
          const [rect] = measure(at, at + letter.length);
          if (rect) add(at, at + letter.length, rect);
          at += letter.length;
        }
      }
    }
  }

  sheet.style.transform = preview;
  return { boxes, rules, words };
}

// Fills one area with a texture, matching how the preview lays it out.
function paintTexture(ctx, box, image) {
  const tiled = box.fit === 'tile';
  const scale = Math.max(box.w / image.naturalWidth, box.h / (image.naturalWidth * box.ratio));
  const w = tiled ? box.tile : image.naturalWidth * scale;
  const h = w * box.ratio;
  const left = tiled ? box.x : box.x + (box.w - w) / 2;
  const top = tiled ? box.y : box.y + (box.h - h) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.globalAlpha = box.opacity;
  ctx.globalCompositeOperation = box.blend === 'multiply' ? 'multiply' : 'source-over';
  for (let y = top; y < box.y + box.h; y += h) {
    for (let x = left; x < box.x + box.w; x += w) {
      ctx.drawImage(image, x, y, w, h);
      if (!tiled) break;
    }
    if (!tiled) break;
  }
  ctx.restore();
}

function drawSheet(ctx, { boxes, rules, words }, pictures) {
  for (const box of boxes) {
    if (box.url) {
      paintTexture(ctx, box, pictures.get(box.url));
      continue;
    }
    ctx.fillStyle = box.color;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }

  for (const rule of rules) {
    ctx.strokeStyle = rule.color;
    ctx.lineWidth = rule.width;
    ctx.lineCap = rule.dotted ? 'round' : 'butt';
    ctx.setLineDash(rule.dotted ? [0, rule.width * 2] : []);
    ctx.beginPath();
    ctx.moveTo(rule.x1, rule.y1);
    ctx.lineTo(rule.x2, rule.y2);
    ctx.stroke();
  }

  ctx.textBaseline = 'alphabetic';
  for (const word of words) {
    ctx.font = word.font;
    ctx.letterSpacing = word.spacing;
    ctx.fillStyle = word.color;
    const metrics = ctx.measureText(word.text);
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    ctx.fillText(word.text, word.x, word.y + (word.h - ascent - descent) / 2 + ascent, word.w + 1);
  }
}

// Draws one sign in horizontal bands and compresses each as it goes.
async function renderPage(layout, size, pictures, dpi, progress) {
  const width = Math.round(size.w * dpi);
  const height = Math.round(size.h * dpi);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(1, Math.min(height, Math.floor(PDF_BAND_PIXELS / width)));
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('The browser could not create a canvas this large.');

  const stream = new CompressionStream('deflate');
  const result = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  for (let top = 0; top < height; top += canvas.height) {
    const rows = Math.min(canvas.height, height - top);
    ctx.setTransform(width / (size.w * 96), 0, 0, height / (size.h * 96), 0, -top);
    drawSheet(ctx, layout, pictures);
    const rgba = ctx.getImageData(0, 0, width, rows).data;
    const rgb = new Uint8Array(width * rows * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
      rgb[j++] = rgba[i];
      rgb[j++] = rgba[i + 1];
      rgb[j++] = rgba[i + 2];
    }
    await writer.write(rgb);
    progress((top + rows) / height);
  }
  await writer.close();
  canvas.width = 0; // release the memory before the next sign
  return { wPx: width, hPx: height, data: new Uint8Array(await result) };
}

function writePdf(pages) {
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (chunk) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id, dictionary, stream) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    if (stream) {
      push(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`);
      push(stream);
      push('\nendstream');
    } else {
      push(`<< ${dictionary} >>`);
    }
    push('\nendobj\n');
  };

  push('%PDF-1.7\n%âãÏÓ\n');
  const ids = pages.map((_, i) => 3 + i * 3);
  object(1, '/Type /Catalog /Pages 2 0 R');
  object(2, `/Type /Pages /Count ${pages.length} /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}]`);
  pages.forEach((page, i) => {
    const id = ids[i];
    object(id, `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.wPt} ${page.hPt}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R`);
    object(id + 1, '', encoder.encode(`q ${page.wPt} 0 0 ${page.hPt} 0 0 cm /Im0 Do Q`));
    object(id + 2, `/Type /XObject /Subtype /Image /Width ${page.wPx} /Height ${page.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, page.data);
  });

  const count = 3 + pages.length * 3;
  const start = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function createPdf() {
  clearTimeout(timer);
  // A sign must never be saved in a stand-in face without saying so.
  const missing = await textStyle.loadFonts();
  if (missing.length) throw Object.assign(new Error(`Couldn’t load ${missing.join(', ')}. Check your internet connection, or choose another font.`), { friendly: true });
  await render();
  await document.fonts.ready;
  const size = sheetSize();
  // Read every sign before the first pause, so an edit mid-save can't mix two layouts.
  const layouts = [...document.querySelectorAll('.sheet')].map(readSheet);
  const pictures = new Map();
  for (const { url } of layouts.flatMap((layout) => layout.boxes).filter((box) => box.url)) {
    if (pictures.has(url)) continue;
    const image = new Image();
    image.src = url;
    await image.decode();
    pictures.set(url, image);
  }

  const dpi = exportDpi(size, state.dpi);
  const pages = [];
  for (const [i, layout] of layouts.entries()) {
    const page = await renderPage(layout, size, pictures, dpi, (done) => {
      $('saveStatus').textContent = `Making your PDF… sign ${i + 1} of ${layouts.length}, ${Math.round(done * 100)}%`;
    });
    pages.push({ wPt: +(size.w * 72).toFixed(3), hPt: +(size.h * 72).toFixed(3), ...page });
  }
  return writePdf(pages);
}

async function savePdf() {
  const button = $('savePdf');
  const status = $('saveStatus');
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    const blob = await createPdf();
    const name = `Seating chart - ${sizeText()}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
    const link = el('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status.textContent = `Downloading “${name}” at ${Math.round(exportDpi(sheetSize(), state.dpi))} dpi.`;
  } catch (error) {
    console.error(error);
    status.textContent = error.friendly ? error.message : 'Couldn’t create the PDF. Try a lower print resolution, or open the app in Chrome or Edge.';
    toast(status.textContent);
  } finally {
    button.disabled = false;
    button.textContent = 'Save as PDF';
  }
}
