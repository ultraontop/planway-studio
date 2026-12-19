'use strict';

/* The top bar shared by every tool: tabs with Alt+1, 2, 3, the theme, dot grid
   and print guides, and Reset workspace. Each tool is its own page in tabs/,
   loaded the first time its tab is opened and kept until the site is closed.
   Uses store (store.js). */
(() => {
  const links = [...document.querySelectorAll('nav a')];
  const holder = document.getElementById('tools');
  const frames = new Map();
  const uploads = new Map(); // family -> the font fonts.js sent

  const prefs = store.merge({ theme: 'dark', dots: false, guides: false, tab: links[0].hash }, store.load('prefs') || {});
  const themes = [...document.querySelectorAll('[data-theme-pick]')];
  const switches = [...document.querySelectorAll('[data-pref]')];

  const tell = (frame) => frame.contentWindow.postMessage({ type: 'planway:prefs', prefs }, '*');

  function apply() {
    document.documentElement.dataset.theme = prefs.theme;
    for (const button of themes) button.setAttribute('aria-pressed', String(button.dataset.themePick === prefs.theme));
    for (const button of switches) button.setAttribute('aria-pressed', String(prefs[button.dataset.pref]));
    for (const frame of frames.values()) tell(frame);
  }

  function choose(change) {
    Object.assign(prefs, change);
    store.save('prefs', prefs);
    apply();
  }

  for (const button of themes) button.addEventListener('click', () => choose({ theme: button.dataset.themePick }));
  for (const button of switches) button.addEventListener('click', () => choose({ [button.dataset.pref]: !prefs[button.dataset.pref] }));

  // The placeholder shows until the tool on screen has loaded.
  const waiting = (frame) => holder.classList.toggle('loading', !frame.dataset.ready);

  function show() {
    const link = links.find((a) => a.hash === location.hash) || links.find((a) => a.hash === prefs.tab) || links[0];
    let frame = frames.get(link);
    if (!frame) {
      frame = document.createElement('iframe');
      frame.title = link.textContent;
      frame.addEventListener('load', () => {
        frame.dataset.ready = '1';
        tell(frame);
        if (frame.classList.contains('active')) waiting(frame);
      });
      frame.src = link.dataset.src;
      holder.append(frame);
      frames.set(link, frame);
    }
    for (const a of links) {
      if (a === link) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    for (const other of frames.values()) other.classList.toggle('active', other === frame);
    waiting(frame);
    link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.title = `${link.textContent} · Planway Studio`;
    if (prefs.tab !== link.hash) choose({ tab: link.hash });
  }

  // Alt+1, 2, 3, from here or from inside a tool.
  const quickSwitch = (number) => { if (links[number - 1]) location.hash = links[number - 1].hash; };
  window.addEventListener('keydown', (event) => {
    const number = event.altKey && /^Digit([1-9])$/.exec(event.code);
    if (!number) return;
    event.preventDefault();
    quickSwitch(Number(number[1]));
  });

  window.addEventListener('message', (event) => {
    const tools = [...frames.values()].map((frame) => frame.contentWindow);
    if (!tools.includes(event.source)) return;
    const { type, font, to } = event.data || {};
    if (type === 'planway:hello') {
      for (const saved of uploads.values()) event.source.postMessage({ type: 'planway:font', font: saved }, '*');
    } else if (type === 'planway:font') {
      uploads.set(font.family, font);
      for (const tool of tools) if (tool !== event.source) tool.postMessage({ type, font }, '*');
    } else if (type === 'planway:switch') {
      quickSwitch(to);
    }
  });

  document.getElementById('resetWorkspace').addEventListener('click', async () => {
    if (!window.confirm('Reset the whole workspace? Every saved guest list, layout, font, picture and setting in this browser is deleted. This can’t be undone.')) return;
    // The tools close first (saving as they go), so nothing is written back afterwards.
    for (const frame of frames.values()) frame.remove();
    await store.forget();
    window.location.reload();
  });

  window.addEventListener('hashchange', show);
  // A file dropped on the header or footer must not replace the site.
  for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());
  apply();
  show();
})();
