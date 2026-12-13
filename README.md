# Planway Studio

A static site: plain HTML, CSS and JavaScript. No build step, no server code.

## Run

Open `index.html` in Chrome or Edge.

## Deploy to Vercel

Import this folder as a project (or run `vercel` inside it). Framework preset: **Other**.
Leave the build command and output directory empty.

**Before publishing, check the font licences.** `shared/fonts/Bralef.otf` (ErmediaStudio) is used for
section titles and `shared/fonts/Wasted-Vindey.ttf` (Koplexs Studio) is a board font. Putting a font
file on a website usually needs a web licence. Montserrat is free to host (SIL Open Font License).

## Folders

| Path | What is in it |
| --- | --- |
| `index.html` | The frame: logo, tabs, footer |
| `shared/` | Theme, tab switching, font library, color picker |
| `tabs/seating-chart/` | Seating chart signs |
| `tabs/floor-plan/` | Floor plan and table layout, A4 and A3 PDF |
| `tabs/dance-floor/` | Dance floor designer |
| `assets/` | Logos and favicon |

To add a tool, make `tabs/<name>/index.html` and add one link to the `<nav>` in `index.html`.
Use lower-case names with no spaces.

## Good to know

- Nothing is saved. Every tab starts blank when the site is opened or reloaded; switching tabs keeps the work.
- Google Fonts need an internet connection. Built-in and uploaded fonts work offline.
- The font names in `shared/font-list.js` come from <https://fonts.google.com/metadata/fonts>.

© 2026 Mentract Labs. All rights reserved.
