# Planway Studio: manual QA

Use Chrome or Edge at desktop width unless a step says otherwise. Start with **Reset workspace**.

## Top bar
- [ ] Floor Plan, Seating Chart, Dance Floor switch by click and by Alt+1, Alt+2, Alt+3.
- [ ] Light / Dark, Dots and Print guides apply to all three tabs and survive a reload.
- [ ] The last open tab comes back after a reload.
- [ ] Reset workspace asks first, then empties every tool, uploaded fonts and pictures.

## Floor Plan
- [ ] Ground 80 × 50, 12 tables, 5 ft: tables are numbered and do not overlap.
- [ ] Add Couple, Band, Photography, Dance floor; drag, rotate and resize one.
- [ ] Drag the couple name and the ground plan; **Reset position** puts them back.
- [ ] Grid square size, thickness, strength and color change the preview.
- [ ] Ctrl+Z and Ctrl+Shift+Z step back and forward; arrows nudge the selection.
- [ ] Zoom in, hold Space and drag to pan; Shift+1 zooms to fit.
- [ ] PDF A4 and PDF A3 open with the right page size and no blue guide line.
- [ ] Reload: the plan is still there. **Reset / Clear All** empties it.

## Seating Chart
- [ ] Choose 24 × 36 in, **Load sample**: two boards appear.
- [ ] Paste a list, and drop a PDF or text file of names; names are found.
- [ ] Import CSV and Download CSV.
- [ ] Change heading and names fonts (include one Google font and one uploaded file).
- [ ] Add a texture picture; reload: list, sizes, fonts and texture come back.
- [ ] Print guides show a red cut line and blue safe line; turn on bleed and they move inward.
- [ ] Save as PDF at 150 dpi: page size matches the sign, fonts match the screen, no guide lines.
- [ ] Undo / Redo, and **Reset / Clear All**.

## Dance Floor
- [ ] Set 18 × 18 ft, **Checkerboard starter**, add a box and a circle (no strokes until switched on).
- [ ] Add an SVG logo and a PNG; reload: both are still there.
- [ ] Try a broken file: a message appears in the corner and work continues.
- [ ] Undo / Redo, Ctrl+D, arrows, Delete.
- [ ] Save as PDF: floor size is right and there are no guide lines.

## Narrow screen (375 px)
- [ ] No sideways scrolling in any tab.
- [ ] Floor Plan and Dance Floor say the canvas is view-only; **Edit anyway** enables it.
- [ ] With "reduce motion" on in the system, nothing animates.

## Vercel
- [ ] Licences for SF UI Display, Bralef and Wasted Vindey are settled (see README).
- [ ] Import the repository root. Leave build settings empty (`vercel.json` sets the folder).
- [ ] On the deployed address: all three tabs load, no 404s in the browser console.
- [ ] `/_archive/`, `/_design/` and `/README.md` return 404.
- [ ] Put the domain in front of the `og:image` paths, then test a shared link.
