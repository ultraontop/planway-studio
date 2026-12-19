'use strict';

/* The saved workspace, kept in this browser only. Each tool's work and the
   top bar's choices go in localStorage with a version number. Pictures and
   uploaded fonts are too big for that, so they go in IndexedDB. */
const store = (() => {
  // Raise this when the shape of saved data changes in a way merge() can't absorb.
  const SCHEMA = 1;
  const PREFIX = 'planway:';
  const DATABASE = 'planway-files';

  const plain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function load(name) {
    let raw = null;
    try { raw = localStorage.getItem(PREFIX + name); } catch { /* storage is blocked */ }
    if (!raw) return null;
    try {
      const saved = JSON.parse(raw);
      if (saved.schema === SCHEMA && plain(saved.data)) return saved.data;
    } catch { /* handled below */ }
    // Unreadable, or from another version: set it aside rather than lose it.
    try {
      localStorage.setItem(`${PREFIX}${name}:unread`, raw);
      localStorage.removeItem(PREFIX + name);
    } catch { /* nothing more to do */ }
    return null;
  }

  function save(name, data) {
    try {
      localStorage.setItem(PREFIX + name, JSON.stringify({ schema: SCHEMA, savedAt: new Date().toISOString(), data }));
      return true;
    } catch {
      return false;
    }
  }

  function clear(name) {
    try {
      localStorage.removeItem(PREFIX + name);
      localStorage.removeItem(`${PREFIX}${name}:unread`);
    } catch { /* storage is blocked */ }
  }

  // Saves shortly after the last change, and at once when the page is left.
  function autosave(name, read) {
    let timer = 0;
    let stopped = false;
    let warned = false;
    const write = () => {
      clearTimeout(timer);
      timer = 0;
      if (stopped || save(name, read()) || warned) return;
      warned = true;
      if (typeof toast === 'function') toast('This browser can’t save your work, so export it before closing.');
    };
    const flush = () => { if (timer) write(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return {
      later() {
        clearTimeout(timer);
        timer = setTimeout(write, 300);
      },
      cancel() {
        clearTimeout(timer);
        timer = 0;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
      },
    };
  }

  // Saved values laid over the defaults: anything missing or of the wrong
  // type keeps its default, so old or damaged data can't break a tool.
  function merge(defaults, saved) {
    if (saved === undefined) return defaults;
    if (defaults === null) return saved;
    if (Array.isArray(defaults)) return Array.isArray(saved) ? saved : defaults;
    if (plain(defaults)) {
      if (!plain(saved)) return defaults;
      // An empty object is a free list, such as styles by name.
      if (!Object.keys(defaults).length) return saved;
      return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, merge(value, saved[key])]));
    }
    return typeof saved === typeof defaults ? saved : defaults;
  }

  /* ---------- Files ---------- */
  let opening = null;

  function database() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: ['kind', 'id'] });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return opening;
  }

  async function run(mode, work) {
    const transaction = (await database()).transaction('files', mode);
    const request = work(transaction.objectStore('files'));
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }

  // Every [kind, id] key: an array sorts after any string.
  const all = (kind) => IDBKeyRange.bound([kind], [kind, []]);
  const files = {
    put: (kind, id, name, blob) => run('readwrite', (s) => s.put({ kind, id, name, blob })),
    all: (kind) => run('readonly', (s) => s.getAll(all(kind))).catch(() => []),
    remove: (kind, id) => run('readwrite', (s) => s.delete([kind, id])).catch(() => {}),
    clear: (kind) => run('readwrite', (s) => s.delete(all(kind))).catch(() => {}),
  };

  // Everything Planway has saved. Close the tools first, so nothing writes it back.
  async function forget() {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    } catch { /* storage is blocked */ }
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(DATABASE);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
  }

  return { load, save, clear, autosave, merge, files, forget };
})();
