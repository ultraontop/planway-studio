# Planway Studio

A static site: plain HTML, CSS and JavaScript. No build step, no server code.

## Layout

| Path | What is in it |
| --- | --- |
| `planway-studio/` | **The website.** Only this folder is published. |
| `planway-studio/index.html` | The top bar: logo, tabs, dots, print guides, theme, reset, footer |
| `planway-studio/shared/` | Theme and styles, saving, Undo/Redo, messages, canvas keys, fonts, color picker |
| `planway-studio/tabs/` | `floor-plan/`, `seating-chart/`, `dance-floor/` |
| `planway-studio/assets/` | Logos, favicon, link-preview image |
| `_archive/` | The earlier version of the site and the original font folders (not published) |
| `_design/` | Illustrator sources, original SVG logos, print PDF (not published) |

## Run

Open `planway-studio/index.html` in Chrome or Edge.

## Deploy to Vercel

Import this folder as a project (or run `vercel` inside it). `vercel.json` already points at
`planway-studio/`, so leave the build settings empty.

**Before publishing, check the font licences.** The `SFUIDisplay-*` files (website text) are Apple's,
whose licence does not allow web hosting. `Bralef` (ErmediaStudio) and `Wasted-Vindey` (Koplexs Studio)
need web licences. Montserrat is free to host (SIL Open Font License).

After the site has a domain, put it in front of the `og:image` paths so link previews show the picture.

## Saved work

Each tool saves to this browser only: settings in `localStorage` (with a schema version),
pictures and uploaded fonts in `IndexedDB`. **Reset / Clear All** empties one tool;
**Reset workspace** in the top bar deletes everything. Guest names are stored unencrypted,
so reset after working on a shared computer.

## Adding a tool

Make `planway-studio/tabs/<name>/index.html` and add one link to the `<nav>` in `planway-studio/index.html`.
Load `shared/store.js`, `toast.js`, `frame.js` and `undo.js` before the tool's own script and `canvas.js`
after it. Use lower-case names with no spaces.

© 2026 Mentract Labs. All rights reserved.
