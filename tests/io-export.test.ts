import { mkdirSync, writeFileSync } from 'node:fs';
import { strToU8, unzipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { registration, supply, university } from '../src/examples';
import { setLang } from '../src/i18n';
import { EerFormatError, fromBytes, fromXml, toBytes, toXml } from '../src/io/xml';
import { Index, canDock, emptyDiagram, makeNode, nodeOf, remove } from '../src/model/ops';
import type { Diagram, Notation } from '../src/model/types';
import { validate } from '../src/model/validate';
import { toDocumentHtml, toDocumentPdf } from '../src/render/document';
import { toEps, toPdf, toSvg } from '../src/render/export';
import { anchors, buildScene } from '../src/render/scene';
import { DIALECTS, generate } from '../src/transform';
import { randomDiagram, richDiagram } from './random';

setLang('de');
const models: [string, () => Diagram][] = [['university', university], ['supply', supply], ['registration', registration]];
/** IDs, Positionen und Reihenfolge bleiben erhalten; Kanten werden als Menge verglichen. Zusammengesetzte Attribute haben im Dateiformat keine Domäne, Kanten und Regeln keine feste ID. */
const norm = (d: Diagram) => { const ix = new Index(d); return { ...d, rules: d.rules.map((r) => ({ ...r, id: 0 })), nodes: [...d.nodes].sort((a, b) => a.id - b.id).map((n) => (n.kind === 'attribute' && ix.isComplex(n.id) ? { ...n, domain: undefined } : n)), edges: d.edges.map((e) => JSON.stringify({ ...e, id: 0 }, Object.keys({ ...e, node: 0, x: 0, y: 0 }).sort())).sort() }; };
function pair(): Diagram {
  const d = emptyDiagram('x'), names = { entity: 'E', relationship: 'R', attribute: 'A' };
  d.nodes.push(makeNode('entity', 1, 0, 0, names), makeNode('entity', 2, 400, 0, names), makeNode('relationship', 3, 180, 0, names));
  for (const [i, to, cardinality] of [[4, 1, '1'], [5, 2, 'n']] as const) d.edges.push({ id: i, kind: 'relationshipEdge', from: { node: 3 }, to: { node: to }, cardinality, total: false });
  return d;
}
const out = process.env.EXPORT_OUT;

describe('Dateiformat', () => {
  test.each(models)('%s: Speichern und Öffnen verändert nichts', (_, make) => {
    for (const notation of [0, 1, 2] as Notation[]) for (const compressed of [true, false]) {
      const d = { ...make(), notation };
      expect(norm(fromBytes(toBytes(d, { compressed, anchor: anchors(d) })).diagram)).toEqual(norm(d));
    }
  });
  test('Zufallsdiagramme', () => {
    for (let seed = 1; seed <= 80; seed++) { for (const d of [randomDiagram(seed), richDiagram(seed)]) expect(norm(fromXml(toXml(d)).diagram)).toEqual(norm(d)); }
  });
  test('alte Kleuker-Dateien öffnen als Chen mit gleicher Bedeutung', () => {
    const xml = (a: string, b: string) => toXml(pair()).replace('notation="0"', 'notation="1"').replace('<text>1</text>', `<text>${a}</text>`).replace('<text>n</text>', `<text>${b}</text>`).replace('cardinality="1"', `cardinality="${a}"`).replace('cardinality="n"', `cardinality="${b}"`);
    const read = (a: string, b: string) => { const d = fromXml(xml(a, b)).diagram; return [d.notation, ...d.edges.map((e) => e.kind === 'relationshipEdge' && [e.cardinality, e.total])]; };
    // Das Minimum steht bei Kleuker an der gegenüberliegenden Seite.
    expect(read('1', 'X')).toEqual([1, ['1', false], ['n', true]]);
    expect(read('C', 'N')).toEqual([1, ['1', true], ['n', false]]);
  });
  test('fremde Dateien werden mit verständlichem Fehler abgelehnt', () => {
    expect(() => fromBytes(strToU8('kein xml'))).toThrow(EerFormatError);
    expect(() => fromXml('<a/>')).toThrow(EerFormatError);
  });
  test('komprimierte Dateien sind ZIP-Archive', () => { expect(Object.keys(unzipSync(toBytes(supply(), { compressed: true })))).toHaveLength(1); });
});

describe('Beispiele', () => {
  test.each(models)('%s ist strukturell in Ordnung und in jeden Dialekt überführbar', (_, make) => {
    expect(validate(make())).toEqual([]);
    for (const x of DIALECTS) expect(generate(make(), x.id).sql).toMatch(/CREATE TABLE/);
  });
});

describe('Modelloperationen', () => {
  test('nur erlaubte Verbindungen', () => {
    const d = university(), ix = new Index(d), id = (n: string) => d.nodes.find((x) => 'name' in x && x.name === n)!.id;
    const attr = d.edges.find((e) => e.kind === 'attributeEdge' && nodeOf(e.from) === id('Name'))!;
    expect(canDock(ix, attr, 'to', id('Student'))).toBe(true);
    expect(canDock(ix, attr, 'to', id('belegt'))).toBe(true);
    expect(canDock(ix, attr, 'to', id('Vorname')), 'kein Zyklus').toBe(false);
  });
  test('Entfernen löscht Attribute mit', () => {
    const d = university(), p = d.nodes.find((x) => 'name' in x && x.name === 'Person')!;
    remove(d, [p.id], () => ({ x: 0, y: 0 }));
    expect(d.nodes.some((x) => 'name' in x && ['Person', 'Vorname', 'Telefon'].includes(x.name))).toBe(false);
  });
  test('Prüfung meldet unvollständige Strukturen', () => {
    const d = emptyDiagram('x');
    d.nodes.push(makeNode('attribute', 1, 0, 0, { entity: 'E', relationship: 'R', attribute: 'A' }));
    expect(validate(d).length).toBeGreaterThan(0);
  });
});

describe('Exporte', () => {
  test.each(models.flatMap(([n, m]) => ([0, 1, 2] as Notation[]).map((k) => [n, k, m] as const)))('%s, Notation %i', (name, notation, make) => {
    const d = { ...make(), notation };
    const s = buildScene(d), svg = toSvg(s, { title: d.name }), eps = toEps(s, d.name), pdf = toPdf(s, d.name), html = toDocumentHtml(d, s), doc = toDocumentPdf(d, s);
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull();
    for (const t of [svg, eps, html]) expect(t).not.toMatch(/NaN|undefined/);
    expect(eps.startsWith('%!PS-Adobe-3.0 EPSF-3.0')).toBe(true);
    for (const p of [pdf, doc]) {
      const text = Buffer.from(p).toString('latin1');
      expect(text).not.toMatch(/NaN|undefined/);
      // Querverweistabelle muss auf die Objekte zeigen
      const start = Number(/startxref\s+(\d+)/.exec(text)![1]);
      expect(text.slice(start, start + 4)).toBe('xref');
      [...text.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
    }
    if (out) { mkdirSync(out, { recursive: true }); const f = `${out}/${name}-${notation}`; writeFileSync(`${f}.svg`, svg); writeFileSync(`${f}.eps`, eps); writeFileSync(`${f}.pdf`, pdf); writeFileSync(`${f}-doc.pdf`, doc); writeFileSync(`${f}.html`, html); writeFileSync(`${f}.eer`, toBytes(d, { compressed: true, anchor: anchors(d) })); writeFileSync(`${f}-plain.eer`, toXml(d, { anchor: anchors(d) })); }
  });
});

describe('Elmasri/Navathe-Notation', () => {
  test.each(models)('%s: Kardinalitäten stehen frei neben der Linie und nahe an der Raute', (_, make) => {
    const d = make(); delete d.minmax;
    const s = buildScene(d), ix = new Index(d), used: { x: number; y: number; w: number; h: number }[] = [];
    for (const e of d.edges) if (e.kind === 'relationshipEdge') {
      const i = s.edge.get(e.id)!, b = i.label!, end = nodeOf(e.from) === ix.relationshipOfEdge(e) ? i.a : i.b, c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      // Nur Linien und Text, keine Kreise; totale Teilnahme als Doppellinie
      expect(i.prims.filter((p) => p.t === 'path')).toHaveLength(e.total ? 2 : 1);
      expect(i.prims.flatMap((p) => (p.t === 'path' ? p.d.map((x) => x[0]) : []))).not.toContain('C');
      expect(i.prims.filter((p) => p.t === 'text').map((p) => p.t === 'text' && p.text)).toEqual([e.cardinality.toUpperCase(), ...(e.role ? [e.role] : [])]);
      expect(Math.hypot(c.x - end.x, c.y - end.y)).toBeLessThan(45);
      const m = s.node.get(ix.relationshipOfEdge(e)!)!.box, mx = m.x + m.w / 2, my = m.y + m.h / 2;
      const away = Math.max(0, b.x - mx, mx - b.x - b.w) / (m.w / 2) + Math.max(0, b.y - my, my - b.y - b.h) / (m.h / 2);
      expect(away, 'berührt die Raute nicht').toBeGreaterThanOrEqual(1);
      const hits = (o: typeof b) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h;
      expect(used.some(hits), 'keine Überdeckung').toBe(false);
      used.push(b);
    }
  });
});

describe('Chen-Notation', () => {
  test.each(models)('%s: Kardinalitäten an der Entität, einfache Linien, is-a-Dreieck', (_, make) => {
    const d = { ...make(), notation: 1 as Notation }, s = buildScene(d), ix = new Index(d);
    for (const e of d.edges) {
      const i = s.edge.get(e.id)!;
      if (e.kind !== 'attributeEdge' && e.kind !== 'categoryEdge') expect(i.prims.filter((p) => p.t === 'path')).toHaveLength(1);
      if (e.kind !== 'relationshipEdge') continue;
      const b = i.label!, c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }, start = nodeOf(e.from) === ix.entityOfEdge(e), [near, far] = start ? [i.a, i.b] : [i.b, i.a];
      expect(Math.hypot(c.x - near.x, c.y - near.y)).toBeLessThan(Math.hypot(c.x - far.x, c.y - far.y) + 1);
    }
    for (const n of d.nodes) if (n.kind === 'generalization') expect(s.node.get(n.id)!.prims.some((p) => p.t === 'text' && p.text === 'is-a')).toBe(true);
  });
});
