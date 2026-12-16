import { mkdirSync, writeFileSync } from 'node:fs';
import { strToU8, unzipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { supply, university } from '../src/examples';
import { setLang } from '../src/i18n';
import { EerFormatError, fromBytes, fromXml, toBytes, toXml } from '../src/io/xml';
import { Index, canDock, emptyDiagram, makeNode, nodeOf, remove } from '../src/model/ops';
import type { Diagram, Notation } from '../src/model/types';
import { validate } from '../src/model/validate';
import { toDocumentHtml, toDocumentPdf } from '../src/render/document';
import { toEps, toPdf, toSvg } from '../src/render/export';
import { anchors, buildScene } from '../src/render/scene';
import { DIALECTS, generate } from '../src/transform';
import { randomDiagram } from './random';

setLang('de');
const models: [string, () => Diagram][] = [['university', university], ['supply', supply]];
const binary = (d: Diagram) => { const ix = new Index(d); return d.nodes.every((n) => n.kind !== 'relationship' || ix.participants(n.id).length <= 2); };
/** IDs, Positionen und Reihenfolge bleiben erhalten; Kanten werden als Menge verglichen. Zusammengesetzte Attribute haben im Dateiformat keine Domäne, Kanten und Regeln keine feste ID. */
const norm = (d: Diagram) => { const ix = new Index(d); return { ...d, rules: d.rules.map((r) => ({ ...r, id: 0 })), nodes: [...d.nodes].sort((a, b) => a.id - b.id).map((n) => (n.kind === 'attribute' && ix.isComplex(n.id) ? { ...n, domain: undefined } : n)), edges: d.edges.map((e) => JSON.stringify({ ...e, id: 0 }, Object.keys({ ...e, node: 0, x: 0, y: 0 }).sort())).sort() }; };
const out = process.env.EXPORT_OUT;

describe('Dateiformat', () => {
  test.each(models)('%s: Speichern und Öffnen verändert nichts', (_, make) => {
    for (const notation of [0, 1, 2] as Notation[]) for (const compressed of [true, false]) {
      const d = { ...make(), notation };
      if (notation === 1 && !binary(d)) continue;
      expect(norm(fromBytes(toBytes(d, { compressed, anchor: anchors(d) })).diagram)).toEqual(norm(d));
    }
  });
  test('Zufallsdiagramme', () => {
    for (let seed = 1; seed <= 80; seed++) { const d = randomDiagram(seed); expect(norm(fromXml(toXml(d)).diagram)).toEqual(norm(d)); }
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
    if (notation === 1 && !binary(d)) return;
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
