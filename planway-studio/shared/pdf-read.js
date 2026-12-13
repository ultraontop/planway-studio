'use strict';

/* A small PDF parser, used to read guest lists and to open logo files. */

// Parses PDF values and operators from a string with one character per byte.
function pdfReader(source) {
  let at = 0;
  const space = /[\x00\t\n\f\r ]/;
  const stop = /[\x00\t\n\f\r ()<>[\]{}/%]/;

  function literal() {
    let depth = 1;
    let out = '';
    const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
    while (at < source.length) {
      let c = source[at++];
      if (c === '\\') {
        c = source[at++];
        const octal = /^[0-7]{1,3}/.exec(source.slice(at - 1, at + 2));
        if (octal) { out += String.fromCharCode(parseInt(octal[0], 8)); at += octal[0].length - 1; } else if (c === '\r' || c === '\n') { if (c === '\r' && source[at] === '\n') at++; } else out += escapes[c] ?? c;
        continue;
      }
      if (c === '(') depth++;
      if (c === ')' && --depth === 0) break;
      out += c;
    }
    return { s: out };
  }

  function container(end) {
    const items = [];
    for (;;) {
      const value = next();
      if (value === undefined || value?.end === end) return items;
      if (value?.op === 'R' && items.length >= 2) {
        items.pop();
        items.push({ ref: items.pop() });
      } else items.push(value);
    }
  }

  function next() {
    for (;;) {
      while (at < source.length && space.test(source[at])) at++;
      if (source[at] !== '%') break;
      while (at < source.length && source[at] !== '\n' && source[at] !== '\r') at++;
    }
    if (at >= source.length) return undefined;
    const c = source[at];
    if (c === '<' && source[at + 1] === '<') {
      at += 2;
      const items = container('>>');
      const dictionary = {};
      for (let i = 0; i + 1 < items.length; i += 2) dictionary[String(items[i]).slice(1)] = items[i + 1];
      return dictionary;
    }
    if (c === '>' && source[at + 1] === '>') { at += 2; return { end: '>>' }; }
    if (c === '<') {
      const close = source.indexOf('>', at);
      let hex = source.slice(at + 1, close).replace(/\s+/g, '');
      if (hex.length % 2) hex += '0';
      at = close + 1;
      return { s: String.fromCharCode(...(hex.match(/../g) || []).map((h) => parseInt(h, 16))) };
    }
    if (c === '(') { at++; return literal(); }
    if (c === '[') { at++; return container(']'); }
    if (c === ']') { at++; return { end: ']' }; }
    let end = at + 1;
    while (end < source.length && !stop.test(source[end])) end++;
    const word = source.slice(at, end);
    at = end;
    if (word[0] === '/') return word.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return Number(word);
    return { op: word };
  }

  return {
    next,
    // Skips the binary data of an inline image.
    skipImage() {
      const end = /[\s]EI(?=\s|$)/g;
      end.lastIndex = at;
      const found = end.exec(source);
      at = found ? found.index + 3 : source.length;
    },
  };
}

const latin1 = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return out;
};

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function pdfObjects(bytes) {
  const file = latin1(bytes);
  if (!file.startsWith('%PDF')) throw new Error('This is not a PDF file.');
  if (/\/Encrypt\s/.test(file)) throw new Error('This PDF is password protected.');
  const objects = new Map();
  const header = /(\d+)\s+\d+\s+obj\b/g;
  for (let match = header.exec(file); match; match = header.exec(file)) {
    const from = header.lastIndex;
    let end = file.indexOf('endobj', from);
    if (end < 0) end = file.length;
    const begin = /stream(\r\n|\n|\r)/g;
    begin.lastIndex = from;
    const stream = begin.exec(file);
    const object = { value: undefined, data: null };
    if (stream && stream.index < end) {
      object.value = pdfReader(file.slice(from, stream.index)).next();
      const start = stream.index + stream[0].length;
      let length = object.value?.Length;
      if (typeof length !== 'number' || !/^\s*endstream/.test(file.substr(start + length, 20))) {
        length = file.indexOf('endstream', start) - start;
        while (length > 0 && /[\r\n]/.test(file[start + length - 1])) length--;
      }
      object.data = bytes.subarray(start, start + length);
      header.lastIndex = file.indexOf('endstream', start + length) + 9;
    } else {
      object.value = pdfReader(file.slice(from, end)).next();
      header.lastIndex = end;
    }
    objects.set(Number(match[1]), object);
  }

  const doc = {
    get: (value) => (value?.ref !== undefined ? objects.get(value.ref)?.value : value),
    async text(ref) {
      const object = objects.get(ref?.ref);
      if (!object?.data) return '';
      const filters = [].concat(doc.get(object.value.Filter) ?? []);
      if (!filters.length) return latin1(object.data);
      if (filters.length === 1 && filters[0] === '/FlateDecode') return latin1(await inflate(object.data));
      return '';
    },
    entry: (ref) => objects.get(ref?.ref),
    all: () => [...objects.values()].map((o) => o.value),
  };

  // Newer PDFs pack many objects into one compressed stream.
  for (const [number, object] of [...objects]) {
    if (object.value?.Type !== '/ObjStm') continue;
    const body = await doc.text({ ref: number });
    const numbers = body.slice(0, object.value.First).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      const value = pdfReader(body.slice(object.value.First + numbers[i + 1])).next();
      if (!objects.has(numbers[i])) objects.set(numbers[i], { value, data: null });
    }
  }
  return doc;
}
