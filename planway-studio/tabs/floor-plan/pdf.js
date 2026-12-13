'use strict';

/* Saves the planning sheet as a one-page A4 or A3 PDF. The sheet is drawn at
   300 dpi and stored without loss, so any language and font the browser can
   show is printed as it looks on screen. */
const planPdf = (() => {
  const PAPER = { a4: { w: 210, h: 297 }, a3: { w: 297, h: 420 } }; // mm, upright
  const DPI = 300;

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function build(state, paper) {
    // A sheet must never be saved in a stand-in face without saying so.
    const missing = await fontLibrary.ready([state.headFont, state.labelFont], planScene.textOf(state));
    if (missing.length) throw new Error(`Couldn’t load ${missing.join(', ')}. Check your internet connection, or choose another font.`);
    await document.fonts.ready;

    const sheet = planScene.build(state);
    const landscape = sheet.page.w > sheet.page.h;
    const mm = landscape ? { w: PAPER[paper].h, h: PAPER[paper].w } : PAPER[paper];
    const width = Math.round((mm.w / 25.4) * DPI);
    const height = Math.round((mm.h / 25.4) * DPI);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error('The browser could not draw a page that large.');
    ctx.scale(width / sheet.page.w, height / sheet.page.h);
    planScene.paint(ctx, sheet.shapes);

    const rgba = ctx.getImageData(0, 0, width, height).data;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
      rgb[j++] = rgba[i];
      rgb[j++] = rgba[i + 1];
      rgb[j++] = rgba[i + 2];
    }
    canvas.width = 0;
    const image = await deflate(rgb);

    const points = (value) => +((value / 25.4) * 72).toFixed(2);
    const [pw, ph] = [points(mm.w), points(mm.h)];
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [];
    let length = 0;
    const push = (chunk) => {
      const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
      parts.push(bytes);
      length += bytes.length;
    };
    const object = (dictionary, stream) => {
      offsets.push(length);
      push(`${offsets.length} 0 obj\n`);
      if (stream) {
        push(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`);
        push(stream);
        push('\nendstream');
      } else {
        push(`<< ${dictionary} >>`);
      }
      push('\nendobj\n');
    };

    push('%PDF-1.7\n%âãÏÓ\n');
    object('/Type /Catalog /Pages 2 0 R');
    object('/Type /Pages /Count 1 /Kids [3 0 R]');
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R`);
    object('', encoder.encode(`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`));
    object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, image);

    const start = length;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  return { build };
})();
