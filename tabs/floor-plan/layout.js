'use strict';

/* Where things can go. No page or screen here, only geometry, in feet.
   An item is { x, y, w, h, shape, rotate } with x and y at its middle. */
const planLayout = (() => {
  // Half the width and height of the upright box around an item, turned or not.
  function half(item) {
    const a = ((item.rotate || 0) * Math.PI) / 180;
    const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
    return { x: (item.w * c + item.h * s) / 2, y: (item.w * s + item.h * c) / 2 };
  }

  const isCircle = (item) => item.shape === 'round' && Math.abs(item.w - item.h) < 1e-6;

  // Clear space between two items; below zero means they overlap.
  function gap(a, b) {
    if (isCircle(a) && isCircle(b)) return Math.hypot(a.x - b.x, a.y - b.y) - (a.w + b.w) / 2;
    if (isCircle(a) || isCircle(b)) {
      const [circle, box] = isCircle(a) ? [a, b] : [b, a];
      const size = half(box);
      const dx = Math.abs(circle.x - box.x) - size.x;
      const dy = Math.abs(circle.y - box.y) - size.y;
      const away = dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
      return away - circle.w / 2;
    }
    const [p, q] = [half(a), half(b)];
    const dx = Math.abs(a.x - b.x) - p.x - q.x;
    const dy = Math.abs(a.y - b.y) - p.y - q.y;
    return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
  }

  // Keeps an item inside the ground.
  function inside(item, W, H) {
    const size = half(item);
    const hold = (value, edge, total) => (edge * 2 >= total ? total / 2 : Math.min(total - edge, Math.max(edge, value)));
    return { x: hold(item.x, size.x, W), y: hold(item.y, size.y, H) };
  }

  // Takes `total` places out of the rows, trimming the fullest rows first.
  function share(rows, total) {
    const take = rows.map((row) => row.length);
    let sum = take.reduce((a, b) => a + b, 0);
    while (sum > total) {
      let most = 0;
      for (let i = 1; i < take.length; i++) if (take[i] >= take[most]) most = i;
      take[most]--;
      sum--;
    }
    return take;
  }

  // Rows and columns with even space between tables and walls, stepping round
  // anything already on the floor.
  function grid(W, H, count, table, blocks, clearance) {
    const maxColumns = Math.min(60, Math.floor(W / table.w + 1e-9), blocks.length ? Infinity : count);
    const maxRows = Math.min(60, Math.floor(H / table.h + 1e-9), blocks.length ? Infinity : count);
    let best = null;
    for (let columns = 1; columns <= maxColumns; columns++) {
      for (let rows = 1; rows <= maxRows; rows++) {
        if (columns * rows < count) continue;
        if (!blocks.length && rows !== Math.ceil(count / columns)) continue;
        const gx = (W - columns * table.w) / (columns + 1);
        const gy = (H - rows * table.h) / (rows + 1);
        const free = [];
        let open = 0;
        for (let r = 0; r < rows; r++) {
          const row = [];
          for (let c = 0; c < columns; c++) {
            const slot = { ...table, x: gx + table.w / 2 + c * (table.w + gx), y: gy + table.h / 2 + r * (table.h + gy) };
            if (blocks.every((block) => gap(slot, block) >= clearance)) row.push(slot);
          }
          open += row.length;
          free.push(row);
        }
        if (open < count) continue;
        const score = Math.min(gx, gy) * (1 - (0.3 * (open - count)) / open) - 0.01 * Math.abs(gx - gy);
        if (!best || score > best.score) best = { score, free, columns, gx };
      }
    }
    if (!best) return null;

    const take = share(best.free, count);
    const places = [];
    best.free.forEach((row, r) => {
      const m = take[r];
      for (let i = 0; i < m; i++) {
        if (row.length === best.columns) {
          // A short row sits in the middle, at the same spacing as the others.
          places.push({ x: W / 2 + (i - (m - 1) / 2) * (table.w + best.gx), y: row[0].y });
        } else {
          const at = m === 1 ? Math.floor((row.length - 1) / 2) : Math.round((i * (row.length - 1)) / (m - 1));
          places.push({ x: row[at].x, y: row[at].y });
        }
      }
    });
    // Centring a short row must not push it into something.
    const fine = places.every((place) => blocks.every((block) => gap({ ...table, ...place }, block) >= clearance - 1e-9));
    return fine ? places : best.free.flatMap((row, r) => row.slice(0, take[r]).map(({ x, y }) => ({ x, y })));
  }

  // When no tidy grid fits: put as many as will go, row by row.
  function pack(W, H, count, table, blocks) {
    const places = [];
    const taken = [...blocks];
    const step = Math.max(0.25, Math.min(table.w, table.h) / 10, Math.max(W, H) / 800);
    for (let y = table.h / 2; y <= H - table.h / 2 + 1e-9 && places.length < count; y += step) {
      for (let x = table.w / 2; x <= W - table.w / 2 + 1e-9 && places.length < count; x += step) {
        const slot = { ...table, x, y };
        if (taken.every((other) => gap(slot, other) >= 0.1)) {
          taken.push(slot);
          places.push({ x, y });
        }
      }
    }
    return places;
  }

  // Middles for up to `count` tables; fewer come back only when no more fit.
  function arrange(W, H, count, table, blocks = []) {
    if (!(count > 0) || table.w > W || table.h > H) return [];
    const shape = { w: table.w, h: table.h, shape: table.shape, rotate: 0 };
    for (const clearance of blocks.length ? [1.5, 0.5, 0.05] : [0]) {
      const places = grid(W, H, count, shape, blocks, clearance);
      if (places) return places;
    }
    return pack(W, H, count, shape, blocks);
  }

  // The free spot nearest to where a new item would like to be.
  function spot(W, H, item, others, wish) {
    const size = half(item);
    const step = Math.max(0.5, Math.max(W, H) / 200);
    let best = null;
    for (const clearance of [0.5, 0]) {
      for (let y = size.y; y <= H - size.y + 1e-9; y += step) {
        for (let x = size.x; x <= W - size.x + 1e-9; x += step) {
          const far = Math.hypot(x - wish.x, y - wish.y);
          if (best && far >= best.far) continue;
          if (others.every((other) => gap({ ...item, x, y }, other) >= clearance)) best = { x, y, far };
        }
      }
      if (best) return { x: best.x, y: best.y };
    }
    return inside({ ...item, ...wish }, W, H);
  }

  return { half, gap, inside, arrange, spot };
})();

if (typeof module === 'object') module.exports = planLayout;
