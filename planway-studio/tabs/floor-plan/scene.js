'use strict';

/* The planning sheet, described once and drawn twice: as SVG for the screen
   and on a canvas for the PDF, so the two always match. The sheet is measured
   in A4 millimetres; A3 is the same sheet made larger.
   Uses BRAND (shared/brand.js). */
const planScene = (() => {
  const DEFAULT_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
  const MARGIN = 12;
  const COPYRIGHT = '© 2026 Mentract Labs. All rights reserved.';
  const GREY = '#6e6e73';
  const ruler = document.createElement('canvas').getContext('2d');

  const stack = (family) => (family ? `"${family}", ${DEFAULT_FONT}` : DEFAULT_FONT);

  // Text is made smaller, never cut, when it is wider than its room.
  function words(text, x, y, size, maxWidth, more) {
    const weight = more.weight || 400;
    const font = more.font || DEFAULT_FONT;
    ruler.font = `${weight} 100px ${font}`;
    const wide = (ruler.measureText(text).width * size) / 100;
    return { type: 'text', text, x, y, size: wide > maxWidth ? (size * maxWidth) / wide : size, weight, font, anchor: 'middle', color: '#1d1d1f', ...more };
  }

  const feet = (value) => +value.toFixed(2);

  function page(state) {
    const wide = state.orientation === 'auto' ? Boolean(state.ground && state.ground.w > state.ground.h) : state.orientation === 'landscape';
    return wide ? { w: 297, h: 210 } : { w: 210, h: 297 };
  }

  function build(state) {
    const size = page(state);
    const shapes = [{ type: 'rect', x: 0, y: 0, w: size.w, h: size.h, fill: state.colors.page }];
    const room = size.w - MARGIN * 2;
    const middle = size.w / 2;
    const head = stack(state.headFont);
    const labels = stack(state.labelFont);

    let top = MARGIN;
    if (state.couple) {
      shapes.push(words(state.couple, middle, top + 5.5, 10, room, { weight: state.headFont ? 400 : 600, font: head, color: state.colors.title }));
      top += 13;
    }
    if (state.heading) {
      shapes.push(words(state.heading, middle, top + 2.5, 4.6, room, { font: head, color: state.colors.title }));
      top += 7;
    }

    // The bottom lines are stacked from the foot of the page upwards.
    let bottom = size.h - MARGIN + 3;
    const tables = state.items.filter((item) => item.kind === 'table' && !item.hidden).length;
    const facts = state.ground ? `Ground ${feet(state.ground.w)} × ${feet(state.ground.h)} ft · ${tables} table${tables === 1 ? '' : 's'}` : '';
    const mark = 5.5; // height of the wordmark's box
    shapes.push({ type: 'logo', x: MARGIN, y: bottom - mark / 2, h: mark, color: '#1d1d1f' });
    if (facts) shapes.push(words(facts, middle, bottom, 2.5, room * 0.3, { color: GREY }));
    shapes.push(words(COPYRIGHT, size.w - MARGIN, bottom, 2.5, room * 0.34, { anchor: 'end', color: GREY }));
    bottom -= 8;
    if (state.note) {
      shapes.push(words(state.note, middle, bottom, 3.4, room, { font: head, color: GREY }));
      bottom -= 6;
    }
    const where = [state.venue, state.date].filter(Boolean).join('  ·  ');
    if (where) {
      // A chosen face, often a script, needs a little more size to read well.
      shapes.push(words(where, middle, bottom, state.headFont ? 6 : 4.8, room, { weight: state.headFont ? 400 : 600, font: head, color: state.colors.title }));
      bottom -= 6.5;
    }

    if (!state.ground) return { page: size, shapes, ground: null };

    // The ground fills the space left, with its measurements above and to the left.
    const { w: W, h: H } = state.ground;
    const label = 6;
    const areaTop = top + 2 + label;
    const areaW = room - label;
    const areaH = bottom - 2 - areaTop;
    const scale = Math.min(areaW / W, areaH / H); // millimetres for each foot
    const ground = { x: MARGIN + label + (areaW - W * scale) / 2, y: areaTop + (areaH - H * scale) / 2, w: W * scale, h: H * scale, scale };

    shapes.push({ type: 'rect', ...pick(ground), fill: state.colors.ground });
    if (state.grid) {
      const every = Math.max(W, H) > 300 ? 25 : 5;
      for (let x = every; x < W; x += every) shapes.push({ type: 'line', x1: ground.x + x * scale, y1: ground.y, x2: ground.x + x * scale, y2: ground.y + ground.h });
      for (let y = every; y < H; y += every) shapes.push({ type: 'line', x1: ground.x, y1: ground.y + y * scale, x2: ground.x + ground.w, y2: ground.y + y * scale });
    }
    shapes.push({ type: 'rect', ...pick(ground), stroke: '#1d1d1f', line: 0.5 });
    shapes.push(words(`${feet(W)} ft`, ground.x + ground.w / 2, ground.y - 3.5, 3, ground.w, { color: GREY }));
    shapes.push(words(`${feet(H)} ft`, ground.x - 3.5, ground.y + ground.h / 2, 3, ground.h, { color: GREY, rotate: -90 }));

    for (const item of state.items) {
      if (item.hidden) continue;
      const look = colorsOf(state, item);
      const [w, h] = [item.w * scale, item.h * scale];
      const [cx, cy] = [ground.x + item.x * scale, ground.y + item.y * scale];
      shapes.push({ type: item.shape === 'round' ? 'ellipse' : 'rect', x: cx - w / 2, y: cy - h / 2, w, h, fill: look.fill, stroke: look.line, line: 0.35, rotate: item.rotate, id: item.id });
      if (item.label) {
        const tall = Math.min(item.kind === 'table' ? 6 : 5, Math.min(w, h) * (item.kind === 'table' ? 0.46 : 0.5));
        shapes.push(words(item.label, cx, cy, tall, Math.max(w, h * 0.8) * 0.84, { weight: 600, font: labels, color: look.ink, id: item.id }));
      }
    }
    return { page: size, shapes, ground };
  }

  const pick = ({ x, y, w, h }) => ({ x, y, w, h });

  // An item's own colors win over the standard ones for its kind.
  const KINDS = {
    couple: { fill: '#4a321f', line: '#4a321f', ink: '#ffffff' },
    band: { fill: '#dde3ee', line: '#44546f', ink: '#1f2a3d' },
    photo: { fill: '#f1e6cd', line: '#8a6d2f', ink: '#4a3a14' },
    entrance: { fill: '#ffffff', line: '#1d1d1f', ink: '#1d1d1f' },
    buffet: { fill: '#e4eadc', line: '#5f7048', ink: '#2f3a20' },
    bar: { fill: '#eadfe4', line: '#8a4a62', ink: '#47202f' },
    dance: { fill: '#f4eee6', line: '#a08a6a', ink: '#5a4730' },
    custom: { fill: '#e8e8ec', line: '#6e6e73', ink: '#1d1d1f' },
  };

  function colorsOf(state, item) {
    const standard = KINDS[item.kind] || { fill: state.colors.table, line: state.colors.line, ink: state.colors.ink };
    return { fill: item.fill || standard.fill, line: item.line || standard.line, ink: item.ink || standard.ink };
  }

  /* ---------- On screen ---------- */
  const r = (value) => +value.toFixed(3);
  const safe = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function element(s) {
    const owner = s.id ? ` data-id="${s.id}"` : '';
    if (s.type === 'logo') return `<path d="${BRAND.wordmark}" fill="${s.color}" transform="translate(${r(s.x)} ${r(s.y)}) scale(${s.h / BRAND.height})"/>`;
    if (s.type === 'line') return `<line x1="${r(s.x1)}" y1="${r(s.y1)}" x2="${r(s.x2)}" y2="${r(s.y2)}" stroke="#000" stroke-opacity=".1" stroke-width="0.2"/>`;
    if (s.type === 'text') {
      const turn = s.rotate ? ` transform="rotate(${s.rotate} ${r(s.x)} ${r(s.y)})"` : '';
      return `<text x="${r(s.x)}" y="${r(s.y)}" font-size="${r(s.size)}" font-weight="${s.weight}" text-anchor="${s.anchor}" dominant-baseline="central" fill="${s.color}" font-family="${safe(s.font)}"${turn}${owner}>${safe(s.text)}</text>`;
    }
    const turn = s.rotate ? ` transform="rotate(${s.rotate} ${r(s.x + s.w / 2)} ${r(s.y + s.h / 2)})"` : '';
    const paint = `fill="${s.fill || 'none'}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.line}"` : ''}${turn}${owner}`;
    if (s.type === 'ellipse') return `<ellipse cx="${r(s.x + s.w / 2)}" cy="${r(s.y + s.h / 2)}" rx="${r(s.w / 2)}" ry="${r(s.h / 2)}" ${paint}/>`;
    return `<rect x="${r(s.x)}" y="${r(s.y)}" width="${r(s.w)}" height="${r(s.h)}" ${paint}/>`;
  }

  /* ---------- For the PDF ---------- */
  function paint(ctx, shapes) {
    for (const s of shapes) {
      ctx.save();
      if (s.type === 'logo') {
        ctx.translate(s.x, s.y);
        ctx.scale(s.h / BRAND.height, s.h / BRAND.height);
        ctx.fillStyle = s.color;
        ctx.fill(new Path2D(BRAND.wordmark));
      } else if (s.type === 'line') {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
        ctx.lineWidth = 0.2;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      } else if (s.type === 'text') {
        ctx.translate(s.x, s.y);
        if (s.rotate) ctx.rotate((s.rotate * Math.PI) / 180);
        ctx.font = `${s.weight} ${s.size}px ${s.font}`;
        ctx.textAlign = { start: 'left', middle: 'center', end: 'right' }[s.anchor];
        ctx.textBaseline = 'middle';
        ctx.fillStyle = s.color;
        ctx.fillText(s.text, 0, 0);
      } else {
        ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
        if (s.rotate) ctx.rotate((s.rotate * Math.PI) / 180);
        ctx.beginPath();
        if (s.type === 'ellipse') ctx.ellipse(0, 0, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
        else ctx.rect(-s.w / 2, -s.h / 2, s.w, s.h);
        if (s.fill) {
          ctx.fillStyle = s.fill;
          ctx.fill();
        }
        if (s.stroke) {
          ctx.strokeStyle = s.stroke;
          ctx.lineWidth = s.line;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // Everything written on the sheet, so its fonts can fetch every letter used.
  const textOf = (state) => [state.couple, state.heading, state.venue, state.date, state.note, ...state.items.map((i) => i.label)].join(' ');

  return { build, element, paint, colorsOf, textOf };
})();
