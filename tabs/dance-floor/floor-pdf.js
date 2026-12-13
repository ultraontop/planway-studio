'use strict';

/* The dance floor's shapes, shared by the preview and the PDF, and the PDF
   itself. Shapes are written to the PDF as shapes, not pixels, so edges stay
   sharp at any size. All measurements are in inches, from the top left. */

const floorShapes = (() => {
  const MARKS_ACROSS = 200; // keeps very fine patterns drawable

  // The pieces of a pattern, measured from the middle of the shape.
  function marks(layer) {
    const reach = Math.hypot(layer.w, layer.h) / 2; // far enough when turned
    const cell = Math.max(layer.cell, (reach * 2) / MARKS_ACROSS);
    const left = -layer.w / 2;
    const top = -layer.h / 2;
    const rects = [];
    const dots = [];
    const first = (edge) => Math.floor((-reach - edge) / cell);
    const last = (edge) => Math.ceil((reach - edge) / cell);

    // Counting from the shape's own corner gives whole squares along its edges.
    for (let i = first(left); i < last(left); i++) {
      if (layer.pattern === 'stripes') {
        if (i & 1) rects.push([left + i * cell, -reach, cell, reach * 2]);
        continue;
      }
      for (let j = first(top); j < last(top); j++) {
        if (layer.pattern === 'checker') {
          if ((i + j) & 1) rects.push([left + i * cell, top + j * cell, cell, cell]);
        } else if (layer.pattern === 'dots') {
          dots.push([left + (i + 0.5) * cell, top + (j + 0.5) * cell, cell * 0.28]);
        }
      }
    }
    return { rects, dots };
  }

  // The line's width and how far its centre sits outside the shape's edge.
  function line(layer) {
    const width = Math.min(layer.strokeWidth, Math.min(layer.w, layer.h) / 2);
    const grow = layer.strokeAt === 'inside' ? -width / 2 : layer.strokeAt === 'outside' ? width / 2 : 0;
    return { width, grow };
  }

  // Takes out white and lays a colour over a picture's own pixels.
  function restyle(rgba, { knockout, tint, tintColor, tintAmount }) {
    if (!knockout && !tint) return;
    const colour = tint ? [1, 3, 5].map((i) => parseInt(tintColor.slice(i, i + 2), 16)) : null;
    const amount = tint ? tintAmount / 100 : 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (knockout) {
        const white = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
        if (white > 225) rgba[i + 3] *= Math.max(0, (245 - white) / 20); // a soft edge
      }
      if (colour) {
        for (let c = 0; c < 3; c++) rgba[i + c] += (colour[c] - rgba[i + c]) * amount;
      }
    }
  }

  return { marks, line, restyle };
})();

const floorPdf = (() => {
  const MAX_IMAGE_SIDE = 8000;
  const CURVE = 0.5522847498; // control point distance for a quarter circle

  const n = (value) => String(+value.toFixed(4));
  const colour = (hex) => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function ellipse(cx, cy, rx, ry) {
    const kx = rx * CURVE;
    const ky = ry * CURVE;
    return `${n(cx + rx)} ${n(cy)} m
${n(cx + rx)} ${n(cy + ky)} ${n(cx + kx)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} c
${n(cx - kx)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ky)} ${n(cx - rx)} ${n(cy)} c
${n(cx - rx)} ${n(cy - ky)} ${n(cx - kx)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} c
${n(cx + kx)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ky)} ${n(cx + rx)} ${n(cy)} c h`;
  }

  function outline(layer, grow = 0) {
    const w = layer.w + grow * 2;
    const h = layer.h + grow * 2;
    if (layer.type === 'circle') return ellipse(layer.x + layer.w / 2, layer.y + layer.h / 2, w / 2, h / 2);
    return `${n(layer.x - grow)} ${n(layer.y - grow)} ${n(w)} ${n(h)} re`;
  }

  // Turns what follows about the layer's middle, the same way as the preview.
  function turning(layer) {
    if (!layer.rotate) return '';
    const angle = (layer.rotate * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const cx = layer.x + layer.w / 2;
    const cy = layer.y + layer.h / 2;
    return `${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(cx - cos * cx + sin * cy)} ${n(cy - sin * cx - cos * cy)} cm`;
  }

  function shape(layer) {
    const out = [];
    if (layer.fill) {
      out.push(`${colour(layer.color)} rg`, outline(layer), 'f');
      if (layer.pattern !== 'solid') {
        const { rects, dots } = floorShapes.marks(layer);
        const turn = (layer.angle * Math.PI) / 180;
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        out.push('q', outline(layer), 'W n');
        out.push(`1 0 0 1 ${n(layer.x + layer.w / 2)} ${n(layer.y + layer.h / 2)} cm`);
        out.push(`${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} 0 0 cm`);
        out.push(`${colour(layer.color2)} rg`);
        for (const [x, y, w, h] of rects) out.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re`);
        for (const [x, y, r] of dots) out.push(ellipse(x, y, r, r));
        out.push('f', 'Q');
      }
    }
    if (layer.stroke) {
      const { width, grow } = floorShapes.line(layer);
      out.push(`${colour(layer.strokeColor)} RG`, `${n(width)} w`, outline(layer, grow), 'S');
    }
    return out.join('\n');
  }

  // A picture's colours and, where it has see-through parts, its transparency.
  async function pixels(image, width, height, style) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('The browser could not draw a picture that large.');
    ctx.drawImage(image, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    floorShapes.restyle(rgba, style);
    const rgb = new Uint8Array(width * height * 3);
    const alpha = new Uint8Array(width * height);
    let seeThrough = false;
    for (let i = 0, p = 0; p < alpha.length; i += 4, p++) {
      rgb[p * 3] = rgba[i];
      rgb[p * 3 + 1] = rgba[i + 1];
      rgb[p * 3 + 2] = rgba[i + 2];
      alpha[p] = rgba[i + 3];
      if (rgba[i + 3] < 255) seeThrough = true;
    }
    return { rgb: await deflate(rgb), alpha: seeThrough ? await deflate(alpha) : null };
  }

  async function build(floor, assets) {
    const encoder = new TextEncoder();
    const objects = []; // object number is the index plus one
    const add = (dictionary, stream) => objects.push({ dictionary, stream });
    for (let i = 0; i < 4; i++) add(''); // catalogue, page list, page, drawing

    const shown = floor.layers.filter((layer) => !layer.hidden && layer.opacity > 0);

    // Each picture goes in once for each colouring, at the finest size any layer needs.
    const styleOf = (l) => [l.asset, l.knockout ? 'cut' : '', l.tint ? `${l.tintColor} ${l.tintAmount}` : ''].join('|');
    const needed = new Map();
    for (const layer of shown.filter((l) => l.type === 'logo')) {
      const asset = assets.get(layer.asset);
      if (!asset) throw new Error(`The picture for “${layer.name}” is missing. Replace it or delete that layer.`);
      const key = styleOf(layer);
      needed.set(key, { layer, inches: Math.max(needed.get(key)?.inches || 0, layer.w, layer.h) });
    }
    const pictures = new Map();
    for (const [key, { layer, inches }] of needed) {
      const asset = assets.get(layer.asset);
      const longest = Math.max(asset.width, asset.height);
      // A drawn logo is made to the chosen resolution; a photo is never enlarged.
      const wanted = inches * floor.dpi;
      const target = Math.min(MAX_IMAGE_SIDE, asset.vector ? Math.max(500, wanted) : Math.min(longest, wanted));
      const width = Math.max(1, Math.round((asset.width * target) / longest));
      const height = Math.max(1, Math.round((asset.height * target) / longest));
      const { rgb, alpha } = await pixels(asset.image, width, height, layer);
      const common = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /Filter /FlateDecode`;
      const mask = alpha ? ` /SMask ${add(`${common} /ColorSpace /DeviceGray`, alpha)} 0 R` : '';
      pictures.set(key, add(`${common} /ColorSpace /DeviceRGB${mask}`, rgb));
    }

    const content = [];
    const forms = [];
    const states = [];
    const images = [...pictures.values()].map((id) => `/Im${id} ${id} 0 R`).join(' ');

    for (const layer of shown) {
      const body = layer.type === 'logo'
        ? `q ${n(layer.w)} 0 0 ${n(-layer.h)} ${n(layer.x)} ${n(layer.y + layer.h)} cm /Im${pictures.get(styleOf(layer))} Do Q`
        : shape(layer);
      const drawn = layer.rotate ? `q\n${turning(layer)}\n${body}\nQ` : body;
      if (layer.opacity >= 100) {
        content.push('q', drawn, 'Q');
        continue;
      }
      // Faded as one piece, so a line does not show the fill through it.
      const reach = Math.max(floor.w, floor.h) * 4;
      const form = add(`/Type /XObject /Subtype /Form /BBox [${-reach} ${-reach} ${reach} ${reach}] /Group << /S /Transparency >> /Resources << /XObject << ${images} >> >>`, encoder.encode(drawn));
      const alpha = n(layer.opacity / 100);
      forms.push(`/Fm${form} ${form} 0 R`);
      states.push(`/Gs${form} << /ca ${alpha} /CA ${alpha} >>`);
      content.push(`q /Gs${form} gs /Fm${form} Do Q`);
    }

    // PDF pages stop at 200 inches unless each unit is made larger.
    const unit = Math.max(1, Math.ceil((Math.max(floor.w, floor.h) * 72) / 14400));
    const scale = 72 / unit;
    const width = n(floor.w * scale);
    const height = n(floor.h * scale);
    const drawing = [
      `q ${n(scale)} 0 0 ${n(-scale)} 0 ${height} cm`,
      `${colour(floor.color)} rg 0 0 ${n(floor.w)} ${n(floor.h)} re f`,
      ...content,
      'Q',
    ].join('\n');

    objects[0].dictionary = '/Type /Catalog /Pages 2 0 R';
    objects[1].dictionary = '/Type /Pages /Count 1 /Kids [3 0 R]';
    objects[2].dictionary = `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}]${unit > 1 ? ` /UserUnit ${unit}` : ''} /Group << /S /Transparency /CS /DeviceRGB >> /Resources << /XObject << ${images} ${forms.join(' ')} >> /ExtGState << ${states.join(' ')} >> >> /Contents 4 0 R`;
    objects[3] = { dictionary: '/Filter /FlateDecode', stream: await deflate(encoder.encode(drawing)) };

    const parts = [];
    const offsets = [];
    let length = 0;
    const push = (chunk) => {
      const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
      parts.push(bytes);
      length += bytes.length;
    };
    push('%PDF-1.7\n%âãÏÓ\n');
    objects.forEach(({ dictionary, stream }, i) => {
      offsets.push(length);
      push(`${i + 1} 0 obj\n`);
      if (stream) {
        push(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`);
        push(stream);
        push('\nendstream');
      } else {
        push(`<< ${dictionary} >>`);
      }
      push('\nendobj\n');
    });
    const start = length;
    push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
    for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  return { build };
})();
