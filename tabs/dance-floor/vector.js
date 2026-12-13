'use strict';

/* Turns the drawing in an Illustrator (.ai) or PDF logo into SVG, inside the
   browser. Paths, fills, strokes, clipping, gradients and placed pictures are
   kept. Live text is not: it has to be outlined first.
   Uses pdfObjects and pdfReader from pdf-read.js. */

const vectorImport = (() => {
  const IDENTITY = [1, 0, 0, 1, 0, 0];
  // The first matrix, then the second, as PDF multiplies them.
  const mul = (a, b) => [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
  const invert = ([a, b, c, d, e, f]) => {
    const det = a * d - b * c || 1e-9;
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
  };
  const r = (value) => +Number(value).toFixed(4);
  const matrix = (m) => `matrix(${m.map(r).join(' ')})`;
  const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
  const hex = (rgb) => `#${rgb.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('')}`;
  const nameOf = (value) => String(value ?? '').slice(1);

  const gray = ([g]) => [g, g, g];
  const rgb = (c) => c.slice(0, 3);
  const cmyk = ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

  // Illustrator often describes spot colours in Lab.
  function lab([L, a, b], white = [0.9642, 1, 0.8249]) {
    const fy = (L + 16) / 116;
    const curve = (t) => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
    const x = white[0] * curve(fy + a / 500);
    const y = white[1] * curve(fy);
    const z = white[2] * curve(fy - b / 200);
    const linear = [
      3.1339 * x - 1.6169 * y - 0.4906 * z,
      -0.9785 * x + 1.9161 * y + 0.0334 * z,
      0.0719 * x - 0.229 * y + 1.4052 * z,
    ];
    return linear.map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055));
  }

  /* ---------- PDF functions (used by spot colours and gradients) ---------- */
  function calculator(code, input) {
    const tokens = code.match(/[{}]|[^\s{}]+/g) || [];
    let at = 0;
    const block = () => {
      const out = [];
      while (at < tokens.length) {
        const token = tokens[at++];
        if (token === '}') break;
        out.push(token === '{' ? block() : Number.isNaN(Number(token)) ? token : Number(token));
      }
      return out;
    };
    at = 1;
    const program = block();
    const stack = [...input];
    const pop = () => stack.pop();
    const two = (f) => { const b = pop(); const a = pop(); stack.push(f(a, b)); };
    const one = (f) => stack.push(f(pop()));
    const ops = {
      add: () => two((a, b) => a + b), sub: () => two((a, b) => a - b), mul: () => two((a, b) => a * b),
      div: () => two((a, b) => a / b), idiv: () => two((a, b) => Math.trunc(a / b)), mod: () => two((a, b) => a % b),
      exp: () => two((a, b) => a ** b), atan: () => two((a, b) => ((Math.atan2(a, b) * 180) / Math.PI + 360) % 360),
      neg: () => one((a) => -a), abs: () => one(Math.abs), sqrt: () => one(Math.sqrt), ln: () => one(Math.log), log: () => one(Math.log10),
      sin: () => one((a) => Math.sin((a * Math.PI) / 180)), cos: () => one((a) => Math.cos((a * Math.PI) / 180)),
      floor: () => one(Math.floor), ceiling: () => one(Math.ceil), round: () => one(Math.round), truncate: () => one(Math.trunc),
      cvi: () => one(Math.trunc), cvr: () => {}, not: () => one((a) => !a),
      eq: () => two((a, b) => a === b), ne: () => two((a, b) => a !== b), gt: () => two((a, b) => a > b),
      ge: () => two((a, b) => a >= b), lt: () => two((a, b) => a < b), le: () => two((a, b) => a <= b),
      and: () => two((a, b) => a && b), or: () => two((a, b) => a || b), xor: () => two((a, b) => a ^ b),
      true: () => stack.push(true), false: () => stack.push(false),
      pop, exch: () => { const b = pop(); const a = pop(); stack.push(b, a); },
      dup: () => stack.push(stack[stack.length - 1]),
      copy: () => { const n = pop(); stack.push(...stack.slice(stack.length - n)); },
      index: () => { const n = pop(); stack.push(stack[stack.length - 1 - n]); },
      roll: () => {
        const turns = pop();
        const n = pop();
        if (n <= 0) return;
        const part = stack.splice(stack.length - n, n);
        const shift = ((turns % n) + n) % n;
        stack.push(...part.slice(n - shift), ...part.slice(0, n - shift));
      },
    };
    const run = (list) => {
      for (const token of list) {
        if (typeof token === 'number' || Array.isArray(token)) stack.push(token);
        else if (token === 'if') { const body = pop(); if (pop()) run(body); } else if (token === 'ifelse') { const no = pop(); const yes = pop(); run(pop() ? yes : no); } else ops[token]?.();
      }
    };
    run(program);
    return stack;
  }

  // Returns a JavaScript function that gives the PDF function's outputs.
  async function pdfFunction(doc, ref) {
    const value = doc.get(ref);
    if (Array.isArray(value)) {
      const all = await Promise.all(value.map((one) => pdfFunction(doc, one)));
      return (x) => all.map((f) => f(x)[0]);
    }
    if (!value) return (x) => [x];
    const domain = doc.get(value.Domain) || [0, 1];
    const range = doc.get(value.Range);
    const bounded = (out) => (range ? out.map((v, i) => clamp(v, range[i * 2], range[i * 2 + 1])) : out);
    if (value.FunctionType === 2) {
      const from = doc.get(value.C0) || [0];
      const to = doc.get(value.C1) || [1];
      const power = value.N ?? 1;
      return (x) => bounded(from.map((v, i) => v + clamp(x, domain[0], domain[1]) ** power * (to[i] - v)));
    }
    if (value.FunctionType === 3) {
      const parts = await Promise.all(doc.get(value.Functions).map((one) => pdfFunction(doc, one)));
      const bounds = doc.get(value.Bounds) || [];
      const encode = doc.get(value.Encode) || [];
      return (x) => {
        let i = 0;
        while (i < bounds.length && x >= bounds[i]) i++;
        const low = i ? bounds[i - 1] : domain[0];
        const high = i < bounds.length ? bounds[i] : domain[1];
        const t = encode[i * 2] + ((x - low) * (encode[i * 2 + 1] - encode[i * 2])) / (high - low || 1);
        return bounded(parts[i](t));
      };
    }
    const body = await doc.text(ref);
    if (value.FunctionType === 4) return (...x) => bounded(calculator(body, x));
    if (value.FunctionType === 0) {
      const size = doc.get(value.Size)[0];
      const bits = value.BitsPerSample;
      const outputs = range.length / 2;
      const decode = doc.get(value.Decode) || range;
      const top = 2 ** bits - 1;
      const sample = (index) => {
        let out = 0;
        for (let bit = index * bits; bit < (index + 1) * bits; bit++) out = out * 2 + ((body.charCodeAt(bit >> 3) >> (7 - (bit & 7))) & 1);
        return out / top;
      };
      return (x) => {
        const at = clamp((x - domain[0]) / (domain[1] - domain[0] || 1)) * (size - 1);
        const [low, high] = [Math.floor(at), Math.ceil(at)];
        return Array.from({ length: outputs }, (_, i) => {
          const v = sample(low * outputs + i) + (sample(high * outputs + i) - sample(low * outputs + i)) * (at - low);
          return decode[i * 2] + v * (decode[i * 2 + 1] - decode[i * 2]);
        });
      };
    }
    return (x) => [x];
  }

  /* ---------- Colour spaces ---------- */
  async function colourSpace(doc, spec, resources) {
    let value = doc.get(spec);
    if (typeof value === 'string') {
      const name = nameOf(value);
      if (name === 'DeviceGray' || name === 'G') return { n: 1, rgb: gray };
      if (name === 'DeviceRGB' || name === 'RGB') return { n: 3, rgb };
      if (name === 'DeviceCMYK' || name === 'CMYK') return { n: 4, rgb: cmyk };
      if (name === 'Pattern') return { n: 0, rgb: () => [0.5, 0.5, 0.5], pattern: true };
      const named = doc.get(resources.ColorSpace)?.[name];
      return named ? colourSpace(doc, named, resources) : { n: 3, rgb };
    }
    if (!Array.isArray(value)) return { n: 3, rgb };
    const kind = nameOf(value[0]);
    if (kind === 'ICCBased') {
      const n = doc.get(value[1])?.N || 3;
      return { n, rgb: n === 1 ? gray : n === 4 ? cmyk : rgb };
    }
    if (kind === 'CalGray') return { n: 1, rgb: gray };
    if (kind === 'CalRGB') return { n: 3, rgb };
    if (kind === 'Lab') return { n: 3, rgb: (c) => lab(c, doc.get(value[1])?.WhitePoint), initial: [0, 0, 0] };
    if (kind === 'Separation' || kind === 'DeviceN') {
      const base = await colourSpace(doc, value[2], resources);
      const tint = await pdfFunction(doc, value[3]);
      const n = kind === 'Separation' ? 1 : doc.get(value[1]).length;
      return { n, rgb: (c) => base.rgb(tint(...c)), initial: Array(n).fill(1) };
    }
    if (kind === 'Indexed' || kind === 'I') {
      const base = await colourSpace(doc, value[1], resources);
      const table = value[3]?.s ?? await doc.text(value[3]);
      return { n: 1, base, table, rgb: ([i]) => base.rgb(Array.from({ length: base.n }, (_, c) => (table.charCodeAt(i * base.n + c) || 0) / 255)) };
    }
    if (kind === 'Pattern') {
      const under = value[1] ? await colourSpace(doc, value[1], resources) : null;
      return { n: under?.n || 0, rgb: under?.rgb || (() => [0.5, 0.5, 0.5]), pattern: true };
    }
    return { n: 3, rgb };
  }

  /* ---------- Placed pictures ---------- */
  // Undoes the row-by-row prediction used to compress picture data.
  function unpredict(data, columns, colours) {
    const stride = columns * colours;
    const rows = Math.floor(data.length / (stride + 1));
    const out = new Uint8Array(rows * stride);
    for (let y = 0; y < rows; y++) {
      const type = data[y * (stride + 1)];
      for (let x = 0; x < stride; x++) {
        const raw = data[y * (stride + 1) + 1 + x];
        const left = x >= colours ? out[y * stride + x - colours] : 0;
        const up = y ? out[(y - 1) * stride + x] : 0;
        const corner = y && x >= colours ? out[(y - 1) * stride + x - colours] : 0;
        let guess = 0;
        if (type === 1) guess = left;
        else if (type === 2) guess = up;
        else if (type === 3) guess = (left + up) >> 1;
        else if (type === 4) {
          const p = left + up - corner;
          const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
          guess = a <= b && a <= c ? left : b <= c ? up : corner;
        }
        out[y * stride + x] = (raw + guess) & 255;
      }
    }
    return out;
  }

  async function samples(doc, ref, colours) {
    const { value, data } = doc.entry(ref);
    const filters = [].concat(doc.get(value.Filter) ?? []).map(nameOf);
    if (filters.at(-1) === 'DCTDecode') {
      const bytes = filters.length === 2 ? await inflate(data) : data;
      const image = new Image();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = value.Width;
      canvas.height = value.Height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, value.Width, value.Height);
      URL.revokeObjectURL(url);
      const rgba = ctx.getImageData(0, 0, value.Width, value.Height).data;
      return { rgba };
    }
    if (filters.length && !(filters.length === 1 && filters[0] === 'FlateDecode')) return null;
    let bytes = filters.length ? await inflate(data) : data;
    const parameters = [].concat(doc.get(value.DecodeParms) ?? [])[0];
    const settings = doc.get(parameters);
    if (settings?.Predictor >= 10) bytes = unpredict(bytes, settings.Columns ?? value.Width, settings.Colors ?? colours);
    return { bytes };
  }

  async function picture(doc, ref, resources) {
    const { value } = doc.entry(ref);
    const { Width: width, Height: height } = value;
    if (value.ImageMask || value.BitsPerComponent !== 8 || width * height > 120e6) return null;
    const space = await colourSpace(doc, value.ColorSpace, resources);
    const main = await samples(doc, ref, space.n);
    if (!main) return null;
    // Very large pictures (a flattened page, say) are thinned to keep memory down.
    const step = Math.max(1, Math.ceil(Math.sqrt((width * height) / 16e6)));
    const [w, h] = [Math.floor(width / step), Math.floor(height / step)];
    const source = (p) => Math.floor(p / w) * step * width + (p % w) * step;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const out = ctx.createImageData(w, h);
    if (main.rgba) {
      for (let p = 0; p < w * h; p++) out.data.set(main.rgba.subarray(source(p) * 4, source(p) * 4 + 4), p * 4);
    } else {
      const cache = new Map();
      for (let p = 0; p < w * h; p++) {
        const parts = [];
        let key = '';
        for (let c = 0; c < space.n; c++) {
          const v = main.bytes[source(p) * space.n + c];
          parts.push(space.base ? v : v / 255);
          key += `${v},`;
        }
        let colour = cache.get(key);
        if (!colour) cache.set(key, colour = space.rgb(parts).map((v) => clamp(v) * 255));
        out.data.set([colour[0], colour[1], colour[2], 255], p * 4);
      }
    }
    if (value.SMask) {
      const mask = doc.entry(value.SMask).value;
      const soft = await samples(doc, value.SMask, 1);
      if (soft) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const at = Math.floor((y * mask.Height) / h) * mask.Width + Math.floor((x * mask.Width) / w);
            out.data[(y * w + x) * 4 + 3] = soft.rgba ? soft.rgba[at * 4] : soft.bytes[at];
          }
        }
      }
    }
    ctx.putImageData(out, 0, 0);
    return canvas.toDataURL('image/png');
  }

  /* ---------- The page ---------- */
  async function firstPage(doc) {
    const all = doc.all();
    const catalog = all.find((o) => o?.Type === '/Catalog');
    let node = doc.get(catalog?.Pages);
    const inherited = {};
    for (let depth = 0; node && depth < 30; depth++) {
      for (const key of ['Resources', 'MediaBox', 'CropBox']) if (node[key] !== undefined) inherited[key] = node[key];
      if (node.Type !== '/Pages') break;
      node = doc.get(doc.get(node.Kids)?.[0]);
    }
    node ||= all.find((o) => o?.Type === '/Page');
    if (!node) throw new Error('no page');
    return { ...inherited, ...node };
  }

  async function convert(bytes) {
    const doc = await pdfObjects(bytes);
    const page = await firstPage(doc);
    const box = (doc.get(page.CropBox) || doc.get(page.MediaBox) || [0, 0, 612, 792]).map((v) => doc.get(v));
    const [x0, y0] = [Math.min(box[0], box[2]), Math.min(box[1], box[3])];
    const [width, height] = [Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])];

    const defs = [];
    const items = []; // { clip, markup }
    const notes = new Set();
    let ids = 0;
    const emit = (state, markup) => items.push({ clip: state.clip, markup });
    const blend = (state) => (state.blend ? ` style="mix-blend-mode:${state.blend}"` : '');

    async function gradient(shadingRef, resources, transform) {
      const shading = doc.get(shadingRef);
      const kind = shading?.ShadingType;
      if (kind !== 2 && kind !== 3) {
        notes.add('A mesh gradient was shown as a flat colour.');
        return null;
      }
      const space = await colourSpace(doc, shading.ColorSpace, resources);
      const f = await pdfFunction(doc, shading.Function);
      const domain = doc.get(shading.Domain) || [0, 1];
      const coords = doc.get(shading.Coords).map((v) => doc.get(v));
      let stops = '';
      for (let i = 0; i <= 32; i++) {
        const colour = hex(space.rgb(f(domain[0] + ((domain[1] - domain[0]) * i) / 32)));
        stops += `<stop offset="${r(i / 32)}" stop-color="${colour}"/>`;
      }
      const id = `g${ids++}`;
      const common = `id="${id}" gradientUnits="userSpaceOnUse" gradientTransform="${matrix(transform)}"`;
      if (kind === 2) {
        const [ax, ay, bx, by] = coords;
        defs.push(`<linearGradient ${common} x1="${r(ax)}" y1="${r(ay)}" x2="${r(bx)}" y2="${r(by)}">${stops}</linearGradient>`);
      } else {
        const [ax, ay, ar, bx, by, br] = coords;
        defs.push(`<radialGradient ${common} fx="${r(ax)}" fy="${r(ay)}" fr="${r(ar)}" cx="${r(bx)}" cy="${r(by)}" r="${r(br)}">${stops}</radialGradient>`);
      }
      return `url(#${id})`;
    }

    async function run(content, resources, state, depth) {
      const read = pdfReader(content);
      const stack = [];
      let operands = [];
      let d = '';
      let point = [0, 0];
      let start = [0, 0];
      let clipping = null;
      const lookup = (group, name) => doc.get(resources[group])?.[nameOf(name)];

      const move = (x, y) => { d += `M${r(x)} ${r(y)}`; point = [x, y]; start = [x, y]; };
      const line = (x, y) => { d += `L${r(x)} ${r(y)}`; point = [x, y]; };
      const curve = (x1, y1, x2, y2, x3, y3) => { d += `C${[x1, y1, x2, y2, x3, y3].map(r).join(' ')}`; point = [x3, y3]; };
      const close = () => { d += 'Z'; point = start; };

      async function fillPaint() {
        if (!state.fillPattern) return state.fill;
        const pattern = doc.get(state.fillPattern);
        if (pattern?.PatternType === 2) {
          // Gradient coordinates belong to the page, not to the shape being filled.
          const toPage = mul(doc.get(pattern.Matrix) || IDENTITY, state.base);
          return await gradient(pattern.Shading, resources, mul(toPage, invert(state.ctm))) || '#808080';
        }
        notes.add('A repeating pattern fill was shown as a flat colour.');
        return '#808080';
      }

      async function paint(fill, stroke, evenOdd) {
        if (d && (fill || stroke)) {
          let attributes = `d="${d}" transform="${matrix(state.ctm)}"`;
          attributes += fill ? ` fill="${await fillPaint()}"` : ' fill="none"';
          if (fill && evenOdd) attributes += ' fill-rule="evenodd"';
          if (fill && state.fillAlpha < 1) attributes += ` fill-opacity="${r(state.fillAlpha)}"`;
          if (stroke) {
            attributes += ` stroke="${state.stroke}" stroke-width="${r(state.width || 0.25)}" stroke-linecap="${['butt', 'round', 'square'][state.cap]}" stroke-linejoin="${['miter', 'round', 'bevel'][state.join]}" stroke-miterlimit="${r(state.miter)}"`;
            if (state.strokeAlpha < 1) attributes += ` stroke-opacity="${r(state.strokeAlpha)}"`;
            if (state.dash) attributes += ` stroke-dasharray="${state.dash}"`;
          }
          emit(state, `<path ${attributes}${blend(state)}/>`);
        }
        // A clip takes effect after the path that sets it has been painted.
        if (clipping && d) {
          const id = `c${ids++}`;
          defs.push(`<clipPath id="${id}"${state.clip ? ` clip-path="url(#${state.clip})"` : ''}><path d="${d}" transform="${matrix(state.ctm)}"${clipping === 'W*' ? ' clip-rule="evenodd"' : ''}/></clipPath>`);
          state.clip = id;
        }
        clipping = null;
        d = '';
      }

      async function setColour(which, values) {
        const space = state[`${which}Space`];
        if (space.pattern) {
          const name = values.find((v) => typeof v === 'string');
          const pattern = name ? lookup('Pattern', name) : null;
          if (which === 'fill') state.fillPattern = pattern;
          else state.stroke = '#808080';
          return;
        }
        const numbers = values.filter((v) => typeof v === 'number');
        state[which] = hex(space.rgb(numbers));
        if (which === 'fill') state.fillPattern = null;
      }

      const direct = (which, toRgb, values) => {
        state[which] = hex(toRgb(values));
        if (which === 'fill') state.fillPattern = null;
      };

      for (;;) {
        const token = read.next();
        if (token === undefined) break;
        if (token?.end) continue;
        if (!token || token.op === undefined) {
          operands.push(token);
          continue;
        }
        const v = operands;
        operands = [];
        switch (token.op) {
          case 'q': stack.push({ ...state }); break;
          case 'Q': if (stack.length) state = stack.pop(); break;
          case 'cm': state.ctm = mul(v, state.ctm); break;
          case 'w': state.width = v[0]; break;
          case 'J': state.cap = v[0]; break;
          case 'j': state.join = v[0]; break;
          case 'M': state.miter = v[0]; break;
          case 'd': state.dash = Array.isArray(v[0]) && v[0].length ? v[0].map(r).join(' ') : ''; break;
          case 'm': move(v[0], v[1]); break;
          case 'l': line(v[0], v[1]); break;
          case 'c': curve(...v); break;
          case 'v': curve(point[0], point[1], v[0], v[1], v[2], v[3]); break;
          case 'y': curve(v[0], v[1], v[2], v[3], v[2], v[3]); break;
          case 'h': close(); break;
          case 're': {
            const [x, y, w, h] = v;
            move(x, y); line(x + w, y); line(x + w, y + h); line(x, y + h); close();
            break;
          }
          case 'S': await paint(false, true); break;
          case 's': close(); await paint(false, true); break;
          case 'f': case 'F': await paint(true, false); break;
          case 'f*': await paint(true, false, true); break;
          case 'B': await paint(true, true); break;
          case 'B*': await paint(true, true, true); break;
          case 'b': close(); await paint(true, true); break;
          case 'b*': close(); await paint(true, true, true); break;
          case 'n': await paint(false, false); break;
          case 'W': case 'W*': clipping = token.op; break;
          case 'g': state.fillSpace = { n: 1, rgb: gray }; direct('fill', gray, v); break;
          case 'G': state.strokeSpace = { n: 1, rgb: gray }; direct('stroke', gray, v); break;
          case 'rg': state.fillSpace = { n: 3, rgb }; direct('fill', rgb, v); break;
          case 'RG': state.strokeSpace = { n: 3, rgb }; direct('stroke', rgb, v); break;
          case 'k': state.fillSpace = { n: 4, rgb: cmyk }; direct('fill', cmyk, v); break;
          case 'K': state.strokeSpace = { n: 4, rgb: cmyk }; direct('stroke', cmyk, v); break;
          case 'cs': case 'CS': {
            const which = token.op === 'cs' ? 'fill' : 'stroke';
            const space = await colourSpace(doc, v[0], resources);
            state[`${which}Space`] = space;
            if (!space.pattern) direct(which, space.rgb, space.initial || (space.n === 4 ? [0, 0, 0, 1] : Array(space.n).fill(0)));
            break;
          }
          case 'sc': case 'scn': await setColour('fill', v); break;
          case 'SC': case 'SCN': await setColour('stroke', v); break;
          case 'gs': {
            const settings = doc.get(lookup('ExtGState', v[0])) || {};
            if (settings.ca !== undefined) state.fillAlpha = settings.ca * state.groupAlpha;
            if (settings.CA !== undefined) state.strokeAlpha = settings.CA * state.groupAlpha;
            const mode = nameOf([].concat(settings.BM ?? [])[0]);
            if (mode) state.blend = mode === 'Normal' || mode === 'Compatible' ? '' : mode.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
            if (settings.SMask && nameOf(settings.SMask) !== 'None') notes.add('A soft mask or feather effect was left out.');
            break;
          }
          case 'sh': {
            const paintUrl = await gradient(lookup('Shading', v[0]), resources, state.ctm);
            if (paintUrl) {
              const alpha = state.fillAlpha < 1 ? ` fill-opacity="${r(state.fillAlpha)}"` : '';
              emit(state, `<rect x="${r(x0)}" y="${r(y0)}" width="${r(width)}" height="${r(height)}" fill="${paintUrl}"${alpha}${blend(state)}/>`);
            }
            break;
          }
          case 'Do': {
            const ref = doc.get(resources.XObject)?.[nameOf(v[0])];
            const object = ref && doc.entry(ref);
            if (!object) break;
            const kind = nameOf(object.value.Subtype);
            if (kind === 'Image') {
              const url = await picture(doc, ref, resources);
              if (!url) {
                notes.add('A picture placed inside the file was left out.');
                break;
              }
              const alpha = state.fillAlpha < 1 ? ` opacity="${r(state.fillAlpha)}"` : '';
              // The picture's first row is at the top of its square.
              emit(state, `<image href="${url}" width="1" height="1" preserveAspectRatio="none" transform="${matrix(mul([1, 0, 0, -1, 0, 1], state.ctm))}"${alpha}${blend(state)}/>`);
            } else if (kind === 'Form' && depth < 12) {
              const form = object.value;
              const ctm = mul(doc.get(form.Matrix) || IDENTITY, state.ctm);
              const inner = { ...state, ctm, base: ctm };
              if (form.Group) {
                // A group is faded as one piece.
                const alpha = state.fillAlpha;
                Object.assign(inner, { fillAlpha: 1, strokeAlpha: 1, groupAlpha: 1, blend: '' });
                const from = items.length;
                await run(await doc.text(ref), doc.get(form.Resources) || resources, inner, depth + 1);
                if (alpha < 1 || state.blend) {
                  const inside = group(items.splice(from));
                  emit(state, `<g opacity="${r(alpha)}"${blend(state)}>${inside}</g>`);
                }
              } else {
                await run(await doc.text(ref), doc.get(form.Resources) || resources, inner, depth + 1);
              }
            }
            break;
          }
          case 'Tj': case 'TJ': case "'": case '"':
            if (state.textMode !== 3) notes.add('Live text was left out. In Illustrator use Type › Create Outlines, or run the file through “Convert logo.cmd”.');
            break;
          case 'Tr': state.textMode = v[0]; break;
          case 'ID':
            read.skipImage();
            notes.add('A picture placed inside the file was left out.');
            break;
          default:
        }
      }
    }

    // Neighbouring pieces with the same clip share one group.
    function group(list) {
      let out = '';
      for (let i = 0; i < list.length;) {
        const { clip } = list[i];
        let inside = '';
        while (i < list.length && list[i].clip === clip) inside += list[i++].markup;
        out += clip ? `<g clip-path="url(#${clip})">${inside}</g>` : inside;
      }
      return out;
    }

    const contents = doc.get(page.Contents);
    const refs = Array.isArray(contents) ? contents : [page.Contents];
    const content = (await Promise.all(refs.map((ref) => doc.text(ref)))).join('\n');
    if (!content.trim()) throw new Error('empty page');

    const black = { n: 1, rgb: gray };
    await run(content, doc.get(page.Resources) || {}, {
      ctm: IDENTITY, base: IDENTITY, clip: '', fill: '#000000', stroke: '#000000', fillSpace: black, strokeSpace: black, fillPattern: null,
      width: 1, cap: 0, join: 0, miter: 10, dash: '', fillAlpha: 1, strokeAlpha: 1, groupAlpha: 1, blend: '', textMode: 0,
    }, 0);

    const size = 2000 / Math.max(width, height);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(width)} ${r(height)}" width="${r(width * size)}" height="${r(height * size)}">`
      + `<g transform="matrix(1 0 0 -1 ${r(-x0)} ${r(y0 + height)})"><defs>${defs.join('')}</defs>${group(items)}</g></svg>`;
    return { svg, width, height, notes: [...notes] };
  }

  // The empty space around the artwork is cut off, so the logo can be sized by itself.
  async function trim({ svg, width, height }) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = 1600 / Math.max(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let [left, top, right, bottom] = [canvas.width, canvas.height, -1, -1];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4 + 3] < 8) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) return null;
    // One pixel to spare, so soft edges are not shaved.
    const view = [(left - 1) / scale, (top - 1) / scale, (right - left + 3) / scale, (bottom - top + 3) / scale];
    const grow = 2000 / Math.max(view[2], view[3]);
    return svg
      .replace(/viewBox="[^"]*" width="[^"]*" height="[^"]*"/, `viewBox="${view.map(r).join(' ')}" width="${r(view[2] * grow)}" height="${r(view[3] * grow)}"`);
  }

  // Returns the artwork as SVG, with notes on anything that could not be kept.
  async function read(bytes) {
    const result = await convert(bytes);
    const svg = await trim(result);
    if (!svg) {
      const error = new Error(result.notes.some((note) => note.startsWith('Live text'))
        ? 'It holds only live text or has no PDF drawing. In Illustrator, outline the text (Type › Create Outlines) and save with “Create PDF Compatible File” ticked.'
        : 'No drawing was found. In Illustrator, save it again with “Create PDF Compatible File” ticked.');
      error.friendly = true;
      throw error;
    }
    return { svg, notes: result.notes };
  }

  return { read };
})();
