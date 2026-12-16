import { zlibSync } from 'fflate';
import { grow, type Box } from './geometry';
import { FONT_FAMILY, textWidth } from './metrics';
import { allPrims, type Colour, type Prim, type Scene, type Seg } from './scene';

const COLOURS: Record<string, string> = { ink: '#000000', paper: '#FFFFFF', muted: '#555555' };
const hex = (c: Colour) => COLOURS[c] ?? c;
const n = (v: number) => String(Math.round(v * 100) / 100);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const pathData = (d: Seg[]) => d.map((s) => s[0] + s.slice(1).map((v) => n(v as number)).join(' ')).join('');

export const MARGIN = 20;
export const frame = (s: Scene): Box => grow(s.bounds ?? { x: 0, y: 0, w: 60, h: 40 }, MARGIN);

/** Zerlegt Unterstreichungen in eigene Linien, damit alle Formate dieselbe Darstellung liefern. */
export function flat(prims: Prim[]): Prim[] {
  return prims.flatMap((p) => {
    if (p.t !== 'text' || !p.underline) return [p];
    const w = textWidth(p.text, p.size), x = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x, y = p.y + 2.5;
    return [p, { t: 'path', d: [['M', x, y], ['L', x + w, y]], stroke: p.colour, fill: 'none', width: 1, ...(p.underline === 'dashed' ? { dash: [3, 2] } : {}) }];
  });
}

// ---------------------------------------------------------------- SVG
export function toSvg(scene: Scene, { scale = 1, background = true, title = '' } = {}): string {
  const b = frame(scene);
  const body = flat(allPrims(scene)).map((p) => (p.t === 'path'
    ? `<path d="${pathData(p.d)}" fill="${hex(p.fill)}" stroke="${hex(p.stroke)}" stroke-width="${n(p.width)}"${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}/>`
    : `<text x="${n(p.x)}" y="${n(p.y)}" font-size="${p.size}" text-anchor="${p.anchor}" fill="${hex(p.colour)}"${p.bold ? ' font-weight="bold"' : ''} xml:space="preserve">${esc(p.text)}</text>`));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(b.w * scale)}" height="${n(b.h * scale)}" viewBox="${[b.x, b.y, b.w, b.h].map(n).join(' ')}" font-family='${FONT_FAMILY}'>` +
    (title ? `<title>${esc(title)}</title>` : '') + (background ? `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="#FFFFFF"/>` : '') + body.join('') + '</svg>';
}

// ---------------------------------------------------------------- PNG/JPEG
const MAX_PIXELS = 120_000_000;
export async function toRaster(scene: Scene, type: 'image/png' | 'image/jpeg', scale = 2): Promise<Blob> {
  const b = frame(scene), s = Math.min(scale, Math.sqrt(MAX_PIXELS / (b.w * b.h)), 16000 / Math.max(b.w, b.h));
  const url = URL.createObjectURL(new Blob([toSvg(scene, { scale: s })], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error('svg')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.ceil(b.w * s); c.height = Math.ceil(b.h * s);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, fail) => c.toBlob((x) => (x ? ok(x) : fail(new Error('canvas'))), type, 0.93));
  } finally { URL.revokeObjectURL(url); }
}

// ---------------------------------------------------------------- PostScript und PDF
const CP1252: Record<string, number> = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
/** Text als maskierte Zeichenkette in WinAnsi; nicht darstellbare Zeichen werden auf ihren Grundbuchstaben zurückgeführt. */
function pdfString(s: string): string {
  let out = '(';
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c > 255 || (c > 126 && c < 160)) c = CP1252[ch] ?? ch.normalize('NFD').codePointAt(0)!;
    if (c > 255 || c < 32) c = 63;
    out += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 127 ? String.fromCharCode(c) : '\\' + c.toString(8).padStart(3, '0');
  }
  return out + ')';
}
const rgb = (c: Colour) => [1, 3, 5].map((i) => n(parseInt(hex(c).slice(i, i + 2), 16) / 255)).join(' ');

/** Zeichenoperatoren; PDF und PostScript unterscheiden sich nur in den Befehlsnamen. */
function operators(prims: Prim[], map: (x: number, y: number) => [number, number], k: number, ps: boolean): string {
  const out: string[] = [];
  const pt = (x: number, y: number) => map(x, y).map(n).join(' ');
  for (const p of flat(prims)) {
    if (p.t === 'path') {
      const d = p.d.map((s) => (s[0] === 'Z' ? (ps ? 'closepath' : 'h') : s[0] === 'C' ? `${pt(s[1], s[2])} ${pt(s[3], s[4])} ${pt(s[5], s[6])} ${ps ? 'curveto' : 'c'}`
        : `${pt(s[1], s[2])} ${s[0] === 'M' ? (ps ? 'moveto' : 'm') : ps ? 'lineto' : 'l'}`)).join('\n');
      const dash = `[${(p.dash ?? []).map((v) => n(v * k)).join(' ')}] 0`;
      const fill = p.fill !== 'none', stroke = p.stroke !== 'none';
      if (ps) {
        out.push(`newpath\n${d}`);
        if (fill) out.push(`gsave ${rgb(p.fill)} setrgbcolor fill grestore`);
        if (stroke) out.push(`${rgb(p.stroke)} setrgbcolor ${n(p.width * k)} setlinewidth ${dash} setdash stroke`);
      } else {
        out.push(`${fill ? rgb(p.fill) + ' rg ' : ''}${stroke ? rgb(p.stroke) + ' RG ' : ''}${n(p.width * k)} w ${dash} d`, d, fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n');
      }
    } else {
      const w = textWidth(p.text, p.size), x = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x, size = n(p.size * k);
      out.push(ps ? `${rgb(p.colour)} setrgbcolor /${p.bold ? 'XB' : 'XR'} findfont ${size} scalefont setfont ${pt(x, p.y)} moveto ${pdfString(p.text)} show`
        : `BT ${rgb(p.colour)} rg /${p.bold ? 'F2' : 'F1'} ${size} Tf ${pt(x, p.y)} Td ${pdfString(p.text)} Tj ET`);
    }
  }
  return out.join('\n');
}

const PX = 0.75; // Pixel → Punkt
export function toEps(scene: Scene, title: string): string {
  const b = frame(scene), w = b.w * PX, h = b.h * PX;
  const enc = (name: string, as: string) => `/${name} findfont dup length dict begin {1 index /FID ne {def} {pop pop} ifelse} forall /Encoding WinAnsi def currentdict end /${as} exch definefont pop`;
  const extra: [number, string][] = [[128, 'Euro'], [130, 'quotesinglbase'], [132, 'quotedblbase'], [133, 'ellipsis'], [138, 'Scaron'], [142, 'Zcaron'], [145, 'quoteleft'], [146, 'quoteright'], [147, 'quotedblleft'], [148, 'quotedblright'], [149, 'bullet'], [150, 'endash'], [151, 'emdash'], [153, 'trademark'], [154, 'scaron'], [158, 'zcaron'], [39, 'quotesingle'], [45, 'hyphen']];
  return `%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(w)} ${Math.ceil(h)}\n%%HiResBoundingBox: 0 0 ${n(w)} ${n(h)}\n%%Title: ${pdfString(title)}\n%%Creator: XERDi Web\n%%LanguageLevel: 2\n%%EndComments\n` +
    `/WinAnsi ISOLatin1Encoding 256 array copy def\n${extra.map(([c, g]) => `WinAnsi ${c} /${g} put`).join('\n')}\n${enc('Helvetica', 'XR')}\n${enc('Helvetica-Bold', 'XB')}\n` +
    `gsave\n${operators(allPrims(scene), (x, y) => [(x - b.x) * PX, h - (y - b.y) * PX], PX, true)}\ngrestore\nshowpage\n%%EOF\n`;
}

export interface PdfPage { w: number; h: number; ops: string }
export function writePdf(pages: PdfPage[], title: string): Uint8Array {
  const chunks: Uint8Array[] = [], offsets: number[] = [];
  let size = 0;
  const bin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
  const put = (x: string | Uint8Array) => { const u = typeof x === 'string' ? bin(x) : x; chunks.push(u); size += u.length; };
  const obj = (i: number, body: () => void) => { offsets[i] = size; put(`${i} 0 obj\n`); body(); put('\nendobj\n'); };
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + 2 * i} 0 R`).join(' ')}] >>`));
  obj(3, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  obj(4, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
  obj(5, () => put(`<< /Title ${pdfString(title)} /Creator (XERDi Web) >>`));
  pages.forEach((p, i) => {
    obj(6 + 2 * i, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w)} ${n(p.h)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + 2 * i} 0 R >>`));
    const z = zlibSync(bin(p.ops));
    obj(7 + 2 * i, () => { put(`<< /Length ${z.length} /Filter /FlateDecode >>\nstream\n`); put(z); put('\nendstream'); });
  });
  const start = size, count = 6 + 2 * pages.length;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
export function toPdf(scene: Scene, title: string): Uint8Array {
  const b = frame(scene), h = b.h * PX;
  return writePdf([{ w: b.w * PX, h, ops: operators(allPrims(scene), (x, y) => [(x - b.x) * PX, h - (y - b.y) * PX], PX, false) }], title);
}
/** Prims an eine Stelle einer PDF-Seite setzen (für das Dokument) */
export const placed = (scene: Scene, x0: number, top: number, k: number): string => {
  const b = frame(scene);
  return operators(allPrims(scene), (x, y) => [x0 + (x - b.x) * k, top - (y - b.y) * k], k, false);
};
export const pageOps = (prims: Prim[], h: number) => operators(prims, (x, y) => [x, h - y], 1, false);
