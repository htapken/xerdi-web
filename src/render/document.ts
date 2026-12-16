import { tr } from '../i18n';
import { domainLabel } from '../model/datatypes';
import { Index, nodeOf } from '../model/ops';
import type { Diagram } from '../model/types';
import { kindName } from '../ui/texts';
import { frame, pageOps, placed, toSvg, writePdf, type PdfPage } from './export';
import { textWidth } from './metrics';
import type { Prim, Scene } from './scene';

/** Inhalt des Dokuments, unabhängig vom Ausgabeformat */
interface Section { title: string; head: string[]; rows: string[][]; widths: number[] }
function sections(d: Diagram): Section[] {
  const ix = new Index(d), name = (id?: number) => { const n = id === undefined ? undefined : ix.nodes.get(id); return n && 'name' in n ? n.name : ''; };
  const path = (a: number): string => { const p = ix.parentOf(a); return (p !== undefined && ix.kind(p) === 'attribute' ? path(p) + '.' : '') + ix.attribute(a).name; };
  const out: Section[] = [];
  const add = (title: string, head: string[], rows: string[][], widths: number[]) => { if (rows.length) out.push({ title, head, rows, widths }); };
  const N = tr('Name', 'Name'), D = tr('Beschreibung', 'Description');
  const attrs = (o: number) => ix.allAttributesOf(o).map((a) => path(a) + (ix.attribute(a).key !== 'none' ? ' *' : '')).join(', ');
  add(tr('Entitäten', 'Entities'), [N, tr('Attribute (* = Schlüssel)', 'Attributes (* = key)'), D], d.nodes.flatMap((n) => (n.kind === 'entity' ? [[n.name + (n.weak ? tr(' (schwach)', ' (weak)') : ''), attrs(n.id), n.description]] : [])), [0.22, 0.4, 0.38]);
  add(tr('Beziehungen', 'Relationships'), [N, tr('Teilnehmer', 'Participants'), tr('Attribute', 'Attributes'), D], d.nodes.flatMap((n) => (n.kind === 'relationship'
    ? [[n.name + (n.identifying ? tr(' (identifizierend)', ' (identifying)') : ''), ix.participants(n.id).map((p) => `${p.edge.role ? `${p.edge.role}: ` : ''}${name(p.entity)} (${d.minmax ? ((r) => `${r.min},${String(r.max).toUpperCase()}`)(ix.range(p.edge)) : p.cardinality.toUpperCase() + (p.total ? ', total' : '')})`).join(', '), attrs(n.id), n.description]] : [])), [0.2, 0.33, 0.2, 0.27]);
  add(tr('Attribute', 'Attributes'), [N, tr('Gehört zu', 'Belongs to'), tr('Domäne', 'Domain'), D], d.nodes.flatMap((n) => (n.kind === 'attribute'
    ? [[path(n.id), name(ix.ownerOf(n.id)), ix.isComplex(n.id) ? tr('zusammengesetzt', 'composite') : domainLabel(n.domain), n.description]] : [])), [0.25, 0.2, 0.22, 0.33]);
  const member = (id: number | undefined, p?: string) => name(id) + (p ? ` [${p}]` : '');
  const kinds = (a: string, total: boolean) => `${a}, ${total ? 'total' : tr('partiell', 'partial')}`;
  add(tr('Generalisierungen und Kategorien', 'Generalizations and categories'), [tr('Superentität', 'Super entity'), tr('Subentität', 'Sub entity'), tr('Art', 'Type')], [
    ...d.nodes.flatMap((n) => {
      if (n.kind === 'generalization') {
        const by = ix.definingAttribute(n)?.name;
        return [[name(ix.superOfSpot(n.id)), ix.specEdgesOf(n.id).map((e) => member(nodeOf(e.to), e.predicate && (by ? `${by} = ${e.predicate}` : e.predicate))).join(', '), kinds(n.disjoint ? tr('disjunkt', 'disjoint') : tr('überlappend', 'overlapping'), n.total)]];
      }
      if (n.kind === 'category') return [[ix.unionEdgesOf(n.id).map((e) => member(nodeOf(e.to), e.predicate)).join(', '), name(ix.categoryOf(n.id)), kinds(tr('Kategorie', 'category'), n.total)]];
      return [];
    }),
    ...d.edges.flatMap((e) => (e.kind === 'specializationEdge' && ix.isDirect(e) ? [[name(nodeOf(e.from)), member(nodeOf(e.to), e.predicate), tr('einzelne Subentität', 'single sub entity')]] : [])),
  ], [0.33, 0.42, 0.25]);
  const rules = (t: 'constraint' | 'derivation') => d.rules.filter((r) => r.type === t).map((r, i) => [String(i + 1), name(r.about) ? `${name(r.about)} (${kindName(ix.kind(r.about)!)})` : '', r.text]);
  add(tr('Einschränkungen', 'Constraints'), [tr('Nr.', 'No.'), tr('Betrifft', 'Concerns'), tr('Regel', 'Rule')], rules('constraint'), [0.07, 0.25, 0.68]);
  add(tr('Ableitungen', 'Derivations'), [tr('Nr.', 'No.'), tr('Betrifft', 'Concerns'), tr('Regel', 'Rule')], rules('derivation'), [0.07, 0.25, 0.68]);
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
export function toDocumentHtml(d: Diagram, scene: Scene): string {
  return `<!DOCTYPE html>
<html lang="${tr('de', 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(d.name)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;color:#16202b;max-width:1100px;margin:40px auto;padding:0 24px}h1{font-size:28px;margin:0 0 8px}h2{font-size:18px;margin:36px 0 10px}
figure{margin:24px 0;border:1px solid #cdd6de;overflow:auto}svg{display:block;max-width:100%;height:auto;margin:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:7px 12px 7px 0;border-bottom:1px solid #dde4ea}th{font-weight:600}
@media print{body{margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}</style></head>
<body><h1>${esc(d.name)}</h1>${d.description ? `<p>${esc(d.description)}</p>` : ''}
<figure>${toSvg(scene)}</figure>
${sections(d).map((s) => `<h2>${esc(s.title)}</h2>\n<table><thead><tr>${s.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>\n${s.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n')}\n</tbody></table>`).join('\n')}
</body></html>
`;
}

const A4 = { w: 595, h: 842, m: 48 };
function wrap(s: string, width: number, size: number): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (let word of para.split(' ')) {
      while (textWidth(word, size) > width) {
        let i = word.length; while (i > 1 && textWidth(word.slice(0, i), size) > width) i--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, i)); word = word.slice(i);
      }
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size) > width) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}
/** A4-Dokument mit Diagramm, Beschreibungen und Business-Rules */
export function toDocumentPdf(d: Diagram, scene: Scene): Uint8Array {
  const { w, h, m } = A4, pages: PdfPage[] = [];
  let prims: Prim[] = [], extra = '', y = m;
  const flush = () => { pages.push({ w, h, ops: pageOps(prims, h) + '\n' + extra }); prims = []; extra = ''; y = m; };
  const need = (v: number) => { if (y + v > h - m) flush(); };
  const put = (s: string, x: number, at: number, size: number, bold = false) => prims.push({ t: 'text', x, y: at, text: s, size, anchor: 'start', colour: 'ink', bold });
  const rule = () => prims.push({ t: 'path', d: [['M', m, y], ['L', w - m, y]], stroke: '#C5CED6', fill: 'none', width: 0.6 });

  for (const l of wrap(d.name, w - 2 * m, 19)) { y += 20; put(l, m, y, 18, true); }
  y += 10;
  if (d.description) for (const l of wrap(d.description, w - 2 * m, 10)) { need(14); y += 14; put(l, m, y, 10); }
  y += 14;
  const f = frame(scene), k = Math.min(0.75, (w - 2 * m) / f.w, (h - y - m) / f.h);
  extra = placed(scene, m + (w - 2 * m - f.w * k) / 2, h - y, k);
  y += f.h * k + 10;

  for (const s of sections(d)) {
    need(80); y += 28; put(s.title, m, y, 13, true); y += 8;
    const xs = s.widths.reduce<number[]>((a, v) => [...a, a.at(-1)! + v * (w - 2 * m)], [m]);
    const row = (cells: string[], bold: boolean) => {
      const lines = cells.map((c, i) => wrap(c, s.widths[i] * (w - 2 * m) - 8, bold ? 9.6 : 9)), count = Math.max(...lines.map((l) => l.length));
      need(Math.min(count, 50) * 12 + 8);
      for (let i = 0; i < count; i++) { if (y + 12 > h - m) flush(); y += 12; lines.forEach((l, c) => l[i] && put(l[i], xs[c], y, 9, bold)); }
      y += 5; rule();
    };
    row(s.head, true);
    s.rows.forEach((r) => row(r, false));
  }
  flush();
  return writePdf(pages, d.name);
}
