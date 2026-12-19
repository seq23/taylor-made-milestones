// The invoice as a one-page PDF, built with pdf-lib (https://pdf-lib.js.org/docs/api/) from the SAME rows the pay page shows (invoiceView),
// so the PDF and the page cannot disagree. Standard Helvetica only (no font files); a character it cannot draw becomes "?" instead of failing.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { money } from './util.js';

const safe = (font, s) => Array.from(String(s ?? '')).map((ch) => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');
function wrap(font, text, size, max) {
  const words = safe(font, text).split(/\s+/).filter(Boolean); const out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(t, size) <= max || !cur) cur = t; else { out.push(cur); cur = w; } }
  if (cur) out.push(cur); return out.length ? out : [''];
}

// v = invoiceView(...), meta = { store, orderId, name, dateText, paid }
export async function invoicePdf(v, meta) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Invoice ${meta.orderId}`); doc.setProducer('pdf-lib');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]); const L = 54, R = 558, ink = rgb(0.13, 0.13, 0.13), grey = rgb(0.4, 0.4, 0.4);
  let y = 730;
  const put = (t, x, size, f = font, color = ink) => page.drawText(safe(f, t), { x, y, size, font: f, color });
  put(meta.store, L, 20, bold); y -= 26;
  put(`Invoice ${meta.orderId}`, L, 13, bold); y -= 16;
  put(meta.dateText, L, 10, font, grey); y -= 14;
  if (meta.name) { put(`For: ${meta.name}`, L, 10, font, grey); y -= 14; }
  if (meta.paid) { put('PAID', R - bold.widthOfTextAtSize('PAID', 14), 14, bold, rgb(0.1, 0.45, 0.2)); }
  y -= 18; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.7, color: grey }); y -= 22;
  for (const r of v.rows) {
    const amt = safe(font, money(r.cents)); const lines = wrap(font, r.text, 11, R - L - 90);
    lines.forEach((ln, i) => { put(ln, L, 11); if (i === 0) put(amt, R - font.widthOfTextAtSize(amt, 11), 11); y -= 15; });
    y -= 4;
  }
  y -= 4; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.7, color: grey }); y -= 22;
  const tot = safe(bold, money(v.total_cents));
  put('Total', L, 13, bold); put(tot, R - bold.widthOfTextAtSize(tot, 13), 13, bold); y -= 40;
  for (const ln of wrap(font, meta.footer || '', 9, R - L)) { put(ln, L, 9, font, grey); y -= 12; }
  return doc.save();
}
