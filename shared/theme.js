'use strict';

/* Inside a tool: follow the Light / Dark pills of the frame around it. */
window.addEventListener('message', (event) => {
  if (event.source === window.parent && event.data?.type === 'planway:theme') {
    document.documentElement.dataset.theme = event.data.theme === 'light' ? 'light' : 'dark';
  }
});
