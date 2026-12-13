'use strict';

/* Tabs. Each tool is its own page in tabs/, loaded the first time its tab is
   opened and kept until the site is closed, so moving between tabs keeps the
   work. Opening or reloading the site starts every tool blank.
   Fonts uploaded in one tool are handed on to the others. */
(() => {
  const links = [...document.querySelectorAll('nav a')];
  const holder = document.getElementById('tools');
  const frames = new Map();
  const uploads = new Map(); // family -> what fonts.js sent

  let theme = 'dark';
  const pills = [...document.querySelectorAll('[data-theme-pick]')];
  const tell = (frame) => frame.contentWindow.postMessage({ type: 'planway:theme', theme }, '*');
  for (const pill of pills) {
    pill.addEventListener('click', () => {
      theme = pill.dataset.themePick;
      document.documentElement.dataset.theme = theme;
      for (const other of pills) other.setAttribute('aria-pressed', String(other === pill));
      for (const frame of frames.values()) tell(frame);
    });
  }

  function show() {
    const link = links.find((a) => a.hash === location.hash) || links[0];
    if (!frames.has(link)) {
      const frame = document.createElement('iframe');
      frame.title = link.textContent;
      frame.src = link.dataset.src;
      frame.addEventListener('load', () => tell(frame));
      holder.append(frame);
      frames.set(link, frame);
    }
    for (const a of links) {
      if (a === link) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    for (const [a, frame] of frames) frame.classList.toggle('active', a === link);
    document.title = `${link.textContent} · Planway Studio`;
  }

  window.addEventListener('message', (event) => {
    const tools = [...frames.values()].map((frame) => frame.contentWindow);
    if (!tools.includes(event.source)) return;
    const { type, font } = event.data || {};
    if (type === 'planway:hello') {
      for (const saved of uploads.values()) event.source.postMessage({ type: 'planway:font', font: saved }, '*');
    } else if (type === 'planway:font') {
      uploads.set(font.family, font);
      for (const tool of tools) if (tool !== event.source) tool.postMessage({ type, font }, '*');
    }
  });

  window.addEventListener('hashchange', show);
  // A file dropped on the header or footer must not replace the site.
  for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());
  show();
})();
