'use strict';

/* Reads a guest list from a PDF, a text file or pasted text, keeps the names and
   table numbers, and leaves everything else out. Nothing leaves this computer.
   Scanned or photographed pages hold no text, so they can't be read. */

/* ---------- Text from a PDF (the parsing is in pdf-read.js) ---------- */

// Turns a font into "bytes in, characters and widths out".
async function pdfFont(doc, ref) {
  const font = doc.get(ref) || {};
  const wide = font.Subtype === '/Type0';
  const unicode = new Map();
  const utf16 = (s) => {
    let out = '';
    for (let i = 0; i + 1 < s.length; i += 2) out += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    return out;
  };
  const code = (s) => [...s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0);

  if (font.ToUnicode) {
    const reader = pdfReader(await doc.text(font.ToUnicode));
    let stack = [];
    for (let token = reader.next(); token !== undefined; token = reader.next()) {
      if (token?.op === 'endbfchar') {
        for (let i = 0; i + 1 < stack.length; i += 2) unicode.set(code(stack[i].s), utf16(stack[i + 1].s));
      } else if (token?.op === 'endbfrange') {
        for (let i = 0; i + 2 < stack.length; i += 3) {
          const low = code(stack[i].s);
          const high = code(stack[i + 1].s);
          const target = stack[i + 2];
          for (let c = low; c <= high && c - low < 4096; c++) {
            if (Array.isArray(target)) {
              unicode.set(c, utf16(target[c - low]?.s || ''));
            } else {
              const text = utf16(target.s);
              unicode.set(c, text.slice(0, -1) + String.fromCharCode(text.charCodeAt(text.length - 1) + c - low));
            }
          }
        }
      }
      if (token?.op) stack = [];
      else stack.push(token);
    }
  }

  const widths = new Map();
  let fallback = 500;
  if (wide) {
    const descendant = doc.get(doc.get(font.DescendantFonts)?.[0]) || {};
    fallback = descendant.DW ?? 1000;
    const list = doc.get(descendant.W) || [];
    for (let i = 0; i < list.length;) {
      const second = doc.get(list[i + 1]);
      if (Array.isArray(second)) {
        second.forEach((w, n) => widths.set(list[i] + n, w));
        i += 2;
      } else {
        for (let c = list[i]; c <= second; c++) widths.set(c, list[i + 2]);
        i += 3;
      }
    }
  } else {
    (doc.get(font.Widths) || []).forEach((w, n) => widths.set((font.FirstChar || 0) + n, w));
  }

  const ansi = new TextDecoder('windows-1252');
  return (s) => {
    const glyphs = [];
    for (let i = 0; i < s.length; i += wide ? 2 : 1) {
      const c = wide ? (s.charCodeAt(i) << 8) | s.charCodeAt(i + 1) : s.charCodeAt(i);
      const text = unicode.get(c) ?? (wide ? '' : ansi.decode(Uint8Array.of(c)));
      glyphs.push({ text, width: (widths.get(c) ?? fallback) / 1000, isSpace: !wide && c === 32 });
    }
    return glyphs;
  };
}

// m then n, both as PDF's six-number matrices.
const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

// Collects each run of text on a page with its position.
async function runContent(doc, content, resources, matrix, out, depth) {
  const reader = pdfReader(content);
  const fonts = doc.get(resources?.Font) || {};
  const forms = doc.get(resources?.XObject) || {};
  const loaded = {};
  let ctm = matrix;
  const saved = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let line = tm;
  let state = { font: null, size: 1, charSpace: 0, wordSpace: 0, stretch: 1, leading: 0 };
  let args = [];

  const move = (x, y) => { line = multiply([1, 0, 0, 1, x, y], line); tm = line; };
  const shift = (x) => { tm = multiply([1, 0, 0, 1, x, 0], tm); };
  const show = (string) => {
    if (!state.font) return;
    const start = multiply(tm, ctm);
    let text = '';
    for (const glyph of state.font(string.s)) {
      text += glyph.text;
      shift((glyph.width * state.size + state.charSpace + (glyph.isSpace ? state.wordSpace : 0)) * state.stretch);
    }
    const end = multiply(tm, ctm);
    if (text) out.push({ text, x: start[4], end: end[4], y: start[5], size: Math.abs(state.size) * Math.hypot(start[2], start[3]) });
  };

  for (let token = reader.next(); token !== undefined; token = reader.next()) {
    if (!token?.op) { args.push(token); continue; }
    const [a, b] = args;
    switch (token.op) {
      case 'q': saved.push([ctm, { ...state }]); break;
      case 'Q': if (saved.length) [ctm, state] = saved.pop(); break;
      case 'cm': ctm = multiply(args, ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; line = tm; break;
      case 'Tf': {
        const name = String(a).slice(1);
        loaded[name] ??= await pdfFont(doc, fonts[name]);
        state.font = loaded[name];
        state.size = b;
        break;
      }
      case 'Tm': tm = args.slice(); line = tm; break;
      case 'Td': move(a, b); break;
      case 'TD': state.leading = -b; move(a, b); break;
      case 'T*': move(0, -state.leading); break;
      case 'TL': state.leading = a; break;
      case 'Tc': state.charSpace = a; break;
      case 'Tw': state.wordSpace = a; break;
      case 'Tz': state.stretch = a / 100; break;
      case 'Tj': show(a); break;
      case "'": move(0, -state.leading); show(a); break;
      case '"': state.wordSpace = a; state.charSpace = b; move(0, -state.leading); show(args[2]); break;
      case 'TJ':
        for (const item of a || []) {
          if (typeof item === 'number') shift((-item / 1000) * state.size * state.stretch);
          else show(item);
        }
        break;
      case 'ID': reader.skipImage(); break;
      case 'Do': {
        const ref = forms[String(a).slice(1)];
        const form = doc.get(ref);
        if (depth < 4 && form?.Subtype === '/Form') {
          await runContent(doc, await doc.text(ref), doc.get(form.Resources) || resources, multiply(doc.get(form.Matrix) || [1, 0, 0, 1, 0, 0], ctm), out, depth + 1);
        }
        break;
      }
      default: break;
    }
    args = [];
  }
}

// Text runs become table cells, then lines read column by column.
function pageLines(runs, width) {
  runs.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const run of runs) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - run.y) < run.size * 0.4) row.runs.push(run);
    else rows.push({ y: run.y, runs: [run] });
  }

  // A table column is a left edge that several separate pieces of text share. It
  // keeps two columns apart even where one nearly touches the next.
  const edges = [];
  for (const row of rows) {
    let end = -Infinity;
    for (const run of row.runs.sort((a, b) => a.x - b.x)) {
      if (!run.text.trim()) continue;
      if (run.x - end > run.size * 1.2) edges.push(run.x);
      end = Math.max(end, run.end);
    }
  }
  const isColumnEdge = (x) => edges.filter((edge) => Math.abs(edge - x) < 1.5).length >= 3;

  const cells = [];
  for (const row of rows) {
    let cell = null;
    for (const run of row.runs) {
      if (!run.text.trim()) continue;
      const gap = cell ? run.x - cell.end : Infinity;
      if (gap < run.size * 1.2 && !(gap > run.size * 0.2 && isColumnEdge(run.x))) {
        cell.text += (gap > run.size * 0.2 ? ' ' : '') + run.text;
        cell.end = Math.max(cell.end, run.end);
      } else {
        cell = { text: run.text, x: run.x, end: run.end, y: row.y };
        cells.push(cell);
      }
    }
  }

  const columns = [];
  for (const cell of cells.filter((c) => c.end - c.x < width * 0.6).sort((a, b) => a.x - b.x)) {
    const column = columns[columns.length - 1];
    if (column && cell.x <= column.end + 2) column.end = Math.max(column.end, cell.end);
    else columns.push({ x: cell.x, end: cell.end });
  }
  const columnOf = (cell) => {
    const found = columns.findIndex((c) => cell.x <= c.end + 2);
    return found < 0 ? columns.length - 1 : found;
  };
  return cells.sort((a, b) => columnOf(a) - columnOf(b) || b.y - a.y).map((c) => c.text);
}

async function pdfLines(buffer) {
  const doc = await pdfObjects(new Uint8Array(buffer));
  const catalog = doc.all().find((o) => o?.Type === '/Catalog');
  const lines = [];
  const walk = async (ref, inherited, depth) => {
    const node = doc.get(ref);
    if (!node || depth > 40) return;
    const own = { resources: node.Resources ?? inherited.resources, box: node.MediaBox ?? inherited.box };
    if (node.Kids || node.Type === '/Pages') {
      for (const kid of doc.get(node.Kids) || []) await walk(kid, own, depth + 1);
      return;
    }
    const contents = doc.get(node.Contents);
    const parts = Array.isArray(contents) ? contents : [node.Contents];
    let content = '';
    for (const part of parts) content += `${await doc.text(part)}\n`;
    const runs = [];
    await runContent(doc, content, doc.get(own.resources), [1, 0, 0, 1, 0, 0], runs, 0);
    const box = doc.get(own.box) || [0, 0, 612, 792];
    lines.push(...pageLines(runs, box[2] - box[0]));
  };
  await walk(catalog?.Pages, {}, 0);
  return lines;
}

/* ---------- Finding names and table numbers ---------- */

const TABLE_HEADING = /^(?:table|tbl)\b\s*(?:no\b\.?|number\b|#)?\s*[:\-–]?\s*0*(\d{1,3})(?!\d)/i;
const NAMED_TABLE = /^((?:head|family|vip|bridal|sweetheart|couple|kids)(?:'s)?)\s+table$/i;
const NOT_A_NAME = /\bpax\b|table\s+(allocation|plan|list)|guests?\s*list|seating|find\s+your\s+seat|^(total|page)\b|^(bride|groom)(['’]?s|z)?(\s+side)?$|^(name|guest)(\s*[,\t]\s*table.*)?$/i;

function analyzeList(lines) {
  const rows = [];
  const skipped = [];
  let table = '';
  let sawHeading = false;
  const early = [];
  let side = '';

  for (const raw of lines) {
    let line = raw.replace(/ /g, ' ').replace(/[ \t]+/g, (m) => (m.includes('\t') ? '\t' : ' ')).trim();
    if (!line) continue;
    if (!side && /groom/i.test(line)) side = 'Groom';
    else if (!side && /bride/i.test(line)) side = 'Bride';

    const heading = TABLE_HEADING.exec(line);
    const named = NAMED_TABLE.exec(line);
    if (heading || named) {
      table = heading ? heading[1] : named[1];
      sawHeading = true;
      skipped.push(...early.splice(0).map((row) => row.name));
      continue;
    }

    // "1. Name" and "• Name" lose their markers.
    line = line.replace(/^(?:\d{1,3}\s*[.)]|[•·▪●*\-–—])\s*/, '');
    if (!/\p{L}/u.test(line) || NOT_A_NAME.test(line)) { skipped.push(raw.trim()); continue; }

    let rowTable = table;
    let rowSide = '';
    const columns = /^(.+?)\s*[,;\t]\s*(?:table\s*#?\s*)?0*(\d{1,3})\s*(?:[,;\t]\s*(bride|groom|both)\b.*)?$/i.exec(line);
    const trailing = /^(.+?)\s*(?:[-–—:|]\s*|\()table\s*#?\s*0*(\d{1,3})\)?$/i.exec(line);
    if (columns || trailing) {
      const found = columns || trailing;
      line = found[1];
      rowTable = found[2];
      rowSide = columns?.[3] || '';
    }

    const name = line.replace(/\b(mr|mrs|ms|miss|dr|rev)\.\s*/gi, '$1 ').replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
    const row = { name, table: rowTable, side: rowSide };
    // Anything above the first table heading is a title, not a guest.
    if (!sawHeading && !rowTable) early.push(row);
    else rows.push(row);
  }

  if (sawHeading) skipped.push(...early.map((row) => row.name));
  else rows.push(...early);
  return { rows, skipped, side };
}

/* ---------- The "read a list" box ---------- */

let found = [];

const csvCell = (value) => (/[",\n\t]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const csvList = (rows) => ['Name, Table, Side', ...rows.map((r) => [r.name, r.table, r.side || 'Both'].map(csvCell).join(', '))].join('\n');

// Undo covers every change to the list, so nothing needs an "are you sure" window.
function replaceList(text, message) {
  state.guests = text;
  $('guests').value = text;
  $('readerStatus').textContent = message;
  update();
}

function showFound(results, problems) {
  found = results;
  const rows = results.flatMap((r) => r.rows);
  const tables = new Set(rows.map((r) => r.table).filter(Boolean));
  const unplaced = rows.filter((r) => !r.table).length;
  $('readerStatus').textContent = problems.join(' ');
  for (const problem of problems) toast(problem);
  $('found').hidden = !rows.length;
  if (!rows.length) {
    if (!problems.length) $('readerStatus').textContent = 'No names found. Put “Table 1” above each group of names.';
    return;
  }
  $('foundSummary').textContent = `Found ${plural(rows.length, 'name')} at ${plural(tables.size, 'table')}.`
    + (unplaced ? ` ${plural(unplaced, 'name')} had no table number.` : '')
    + results.map((r) => ` ${r.source}: ${r.rows.length}${r.side ? `, ${r.side.toLowerCase()}’s side` : ''}.`).join('');
  const skipped = results.flatMap((r) => r.skipped);
  $('skippedBox').hidden = !skipped.length;
  $('skippedCount').textContent = `Left out ${plural(skipped.length, 'line')}`;
  $('foundSkipped').replaceChildren(...skipped.map((line) => el('li', '', line)));
  $('foundSide').value = results.every((r) => r.side) ? 'auto' : 'Bride';
}

async function readFiles(files) {
  const results = [];
  const problems = [];
  $('found').hidden = true;
  $('readerStatus').textContent = 'Reading…';
  for (const file of files) {
    try {
      const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
      const lines = isPdf ? await pdfLines(await file.arrayBuffer()) : (await file.text()).replace(/^﻿/, '').split(/\r?\n/);
      const result = analyzeList(lines);
      const fromName = /groom/i.test(file.name) ? 'Groom' : /bride/i.test(file.name) ? 'Bride' : '';
      results.push({ ...result, side: fromName || result.side, source: isPdf ? 'PDF' : 'Text file' });
      if (!result.rows.length) problems.push(`No text names found in ${file.name}. A scanned page can’t be read, so paste the names instead.`);
    } catch (error) {
      console.error(error);
      problems.push(`Couldn’t read ${file.name}. Copy its text and paste it instead.`);
    }
  }
  showFound(results, problems);
}

function useFound(replaceSide) {
  const choice = $('foundSide').value;
  const added = found.flatMap((r) => r.rows.map((row) => ({
    ...row,
    side: row.side || (choice === 'auto' ? r.side : choice),
  })));
  const sides = new Set(added.map((r) => (/^g/i.test(r.side) ? 1 : /^bride|^b$/i.test(r.side) ? 0 : null)));
  const { guests } = parseGuests(state.guests);
  const keep = guests
    .filter((g) => !replaceSide || !sides.has(g.side))
    .map((g) => ({ name: g.name, table: g.table, side: ['Bride', 'Groom'][g.side] || 'Both' }));
  replaceList(csvList([...keep, ...added]), `${replaceSide ? 'Replaced with' : 'Added'} ${plural(added.length, 'name')}.`);
  $('found').hidden = true;
}

function setupReader() {
  const drop = $('drop');
  $('listFile').addEventListener('change', async (event) => {
    await readFiles([...event.target.files]);
    event.target.value = '';
  });
  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, (event) => { event.preventDefault(); drop.classList.add('over'); });
  }
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    readFiles([...event.dataTransfer.files]);
  });
  // A file dropped just outside the box must not replace the app.
  for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());

  $('readPaste').addEventListener('click', () => {
    const result = analyzeList($('pasteList').value.split(/\r?\n/));
    showFound(result.rows.length ? [{ ...result, source: 'Pasted text' }] : [], []);
  });
  $('useReplace').addEventListener('click', () => useFound(true));
  $('useAdd').addEventListener('click', () => useFound(false));
  $('clearList').addEventListener('click', () => replaceList('', 'List cleared.'));
}

setupReader();
