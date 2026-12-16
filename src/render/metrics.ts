// Breiten der Schrift Helvetica in 1/1000 em für die Zeichen 32–126 (Adobe Font Metrics)
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

function charWidth(ch: string): number {
  const c = ch.codePointAt(0)!;
  if (c >= 32 && c < 127) return W[c - 32];
  if (c === 0xdf) return 611;
  const base = ch.normalize('NFD').codePointAt(0)!;
  if (base >= 32 && base < 127) return W[base - 32];
  return c >= 0x1100 ? 1000 : c >= 0x0400 && c < 0x0530 ? 640 : 600;
}
/** Textbreite in Pixeln, unabhängig vom Browser – Bildschirm und Export sehen dadurch gleich aus. */
export function textWidth(s: string, size = FONT): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return (w * size) / 1000;
}
export const FONT = 12;
export const FONT_FAMILY = 'Helvetica, Arial, "Liberation Sans", sans-serif';
