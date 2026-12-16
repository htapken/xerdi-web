import { describe, expect, test } from 'vitest';
import { registration, university } from '../src/examples';
import { setLang } from '../src/i18n';
import { Index, canDock, emptyDiagram, extract, insert, makeEdge, makeNode, nodeOf, remove, setRange } from '../src/model/ops';
import type { Diagram, RelationshipEdge } from '../src/model/types';
import { validate } from '../src/model/validate';
import { overlaps } from '../src/render/geometry';
import { buildScene } from '../src/render/scene';
import { generate } from '../src/transform';
import { eliminateGeneralizations } from '../src/transform/eer2er';
import { schemaLines, toRelational } from '../src/transform/er2rel';

setLang('de');
const idOf = (d: Diagram, n: string) => d.nodes.find((x) => 'name' in x && x.name === n)!.id;
const spotOf = (d: Diagram, k: 'category' | 'generalization') => d.nodes.find((n) => n.kind === k)!;
const part = (d: Diagram, r: string, e: string) => d.edges.filter((x): x is RelationshipEdge => x.kind === 'relationshipEdge' && nodeOf(x.from) === idOf(d, r) && nodeOf(x.to) === idOf(d, e));
const schema = (d: Diagram) => Object.fromEntries(schemaLines(toRelational(eliminateGeneralizations(d))).map((l) => [l.name, l.columns.map((c) => (c.key ? '*' : '') + c.name + (c.foreign ? `>${c.foreign}` : ''))]));

describe('(min,max)', () => {
  test('folgt aus Kardinalität und Totalität der binären Beziehung', () => {
    const d = university(), ix = new Index(d);
    // Dozent 1 — hält — N (total) Veranstaltung
    expect(ix.range(part(d, 'hält', 'Dozent')[0])).toEqual({ min: 0, max: 'n' });
    expect(ix.range(part(d, 'hält', 'Veranstaltung')[0])).toEqual({ min: 1, max: 1 });
  });
  test('Setzen gleicht Totalität und gegenüberliegende Kardinalität an', () => {
    const d = university(), v = part(d, 'hält', 'Veranstaltung')[0], l = part(d, 'hält', 'Dozent')[0];
    setRange(d, v.id, 0, 3);
    expect([v.total, l.cardinality, new Index(d).range(v)]).toEqual([false, 'm', { min: 0, max: 3 }]);
    setRange(d, v.id, 1, 1);
    expect([v.total, l.cardinality]).toEqual([true, '1']);
    setRange(d, l.id, 4, 2);
    expect(new Index(d).range(l), 'Minimum nie über dem Maximum').toEqual({ min: 2, max: 2 });
  });
  test('widersprüchliche Werte treten hinter Kardinalität und Totalität zurück', () => {
    const d = university(), v = part(d, 'hält', 'Veranstaltung')[0];
    Object.assign(v, { min: 0, max: 9 });
    expect(new Index(d).range(v)).toEqual({ min: 1, max: 1 });
  });
  test('steht an der Entität und ersetzt die Doppellinie', () => {
    const d = registration(), s = buildScene(d), e = part(d, 'zugelassen auf', 'Halter')[0], i = s.edge.get(e.id)!;
    expect(e.total).toBe(true);
    expect(i.prims.filter((p) => p.t === 'path')).toHaveLength(1);
    expect(i.prims.flatMap((p) => (p.t === 'text' ? [p.text] : []))).toEqual(['(1,N)']);
    const x = i.label!.x + i.label!.w / 2, near = nodeOf(e.from) === idOf(d, 'Halter') ? i.a : i.b, far = near === i.a ? i.b : i.a;
    expect(Math.abs(x - near.x)).toBeLessThan(Math.abs(x - far.x));
  });
  test('Höchstens-einmal-Teilnahme an n-stelliger Beziehung ergibt im strikten Modus UNIQUE', () => {
    const d = emptyDiagram('x'), n = { entity: 'E', relationship: 'R', attribute: 'k' };
    for (const i of [1, 2, 3]) {
      d.nodes.push({ ...makeNode('entity', i, 0, 0, { ...n, entity: `E${i}` }) }, { ...makeNode('attribute', i + 10, 0, 0, { ...n, attribute: `k${i}` }), key: 'primary' } as never);
      d.edges.push(makeEdge('attributeEdge', i + 20, { node: i + 10 }, { node: i }), { ...makeEdge('relationshipEdge', i + 30, { node: 4 }, { node: i }), cardinality: 'n' } as never);
    }
    d.nodes.push(makeNode('relationship', 4, 0, 0, n));
    setRange(d, 31, 0, 1);
    expect(generate(d, 'postgresql', { strict: true }).sql).toContain('UNIQUE (k1)');
    expect(generate(d, 'postgresql', {}).sql).not.toContain('UNIQUE');
  });
});

describe('Rollennamen', () => {
  test('benennen die Fremdschlüssel', () => {
    expect(schema(university())['setzt voraus']).toEqual(['*Aufbau_Kürzel>Veranstaltung', '*Grundlage_Kürzel>Veranstaltung']);
    expect(schema(registration()).Person).toContain('Mentor_AusweisNr>Person');
  });
});

describe('Prädikate', () => {
  test('das definierende Attribut ersetzt das Typ-Attribut', () => {
    const d = registration(), er = eliminateGeneralizations(d);
    expect(er.nodes.some((n) => 'name' in n && n.name === 'type')).toBe(false);
    expect(er.rules.map((r) => r.text)).toEqual(["PKW: Art = 'PKW'", "LKW: Art = 'LKW'"]);
  });
  test('ohne definierendes Attribut entsteht es wie bisher', () => {
    const d = registration(), g = spotOf(d, 'generalization');
    if (g.kind === 'generalization') delete g.attribute;
    expect(schema(d).Fahrzeug).toContain('type');
  });
  test('Löschen, Kopieren und Prüfen des definierenden Attributs', () => {
    const d = registration(), ids = new Set(d.nodes.map((n) => n.id)), at = () => ({ x: 0, y: 0 }), copy = emptyDiagram('y');
    copy.nodes.push(makeNode('entity', 900, 0, 0, { entity: 'E', relationship: 'R', attribute: 'A' }));
    insert(copy, extract(d, ids, at), 0, 0);
    const g = spotOf(copy, 'generalization');
    expect(g.kind === 'generalization' && new Index(copy).definingAttribute(g)?.name).toBe('Art');
    remove(d, [idOf(d, 'Art')], at);
    expect(spotOf(d, 'generalization')).not.toHaveProperty('attribute');
    const x = registration(), gx = spotOf(x, 'generalization');
    if (gx.kind === 'generalization') { gx.attribute = idOf(x, 'BIC'); expect(validate(x).map((p) => p.code)).toEqual(['ForeignDefiningAttribute']); gx.attribute = idOf(x, 'Art'); gx.disjoint = false; }
    expect(validate(x).map((p) => p.code)).toEqual(['OverlappingByAttribute']);
  });
  test('Option 2 vererbt das definierende Attribut an verschachtelte Generalisierungen', () => {
    const d = registration(), g = spotOf(d, 'generalization');
    if (g.kind === 'generalization') g.transform = '2';
    const s = schema(d);
    expect(s.PKW).toEqual(expect.arrayContaining(['*FIN', 'Art', 'Sitze']));
    expect(s).not.toHaveProperty('Fahrzeug');
  });
});

describe('Kategorien', () => {
  test('Surrogatschlüssel in der Kategorie, Fremdschlüssel in jeder Superentität', () => {
    const s = schema(registration());
    expect(s.Halter).toEqual(['*Halter_ID']);
    for (const n of ['Person', 'Bank', 'Firma']) expect(s[n]).toContain('Halter_ID>Halter');
    expect(s.Fahrzeug).toContain('Halter_ID>Halter');
  });
  test('total: Fremdschlüssel ist Pflicht', () => {
    const d = registration(), c = spotOf(d, 'category');
    if (c.kind === 'category') c.total = true;
    const r = toRelational(eliminateGeneralizations(d), { strict: true }).relations.find((x) => x.name === 'Bank')!;
    expect(r.columns.find((x) => x.name === 'Halter_ID')!.domain.notNull).toBe(true);
    expect(r.unique).toHaveLength(1);
  });
  test('gemeinsamer Schlüssel nur bei gleich aufgebauten Schlüsseln', () => {
    const d = registration(), c = spotOf(d, 'category');
    if (c.kind === 'category') c.sharedKey = true;
    expect(validate(d).map((p) => p.code)).toEqual(['NoSharedKey']);
    expect(schema(d).Halter).toEqual(['*Halter_ID']);
    for (const n of d.nodes) if (n.kind === 'attribute' && ['AusweisNr', 'BIC', 'HRNr'].includes(n.name)) { n.name = 'SteuerNr'; n.domain.params = { ...n.domain.params, length: 13 }; }
    expect(validate(d)).toEqual([]);
    expect(schema(d).Halter).toEqual(['*SteuerNr']);
    expect(schema(d).Bank).toEqual(['*SteuerNr', 'Sitz']);
    expect(eliminateGeneralizations(d).rules[0].text).toBe('Halter.SteuerNr IN (Person.SteuerNr, Bank.SteuerNr, Firma.SteuerNr)');
  });
  test('verhindert Zyklen und doppelte Verbindungen', () => {
    const d = registration(), c = spotOf(d, 'category').id, ix = new Index(d), u = makeEdge('unionEdge', -1, { node: c }, { x: 0, y: 0 });
    expect(canDock(ix, u, 'to', idOf(d, 'Halter'))).toBe(false);
    expect(canDock(ix, u, 'to', idOf(d, 'Bank'))).toBe(false);
    expect(canDock(ix, u, 'to', idOf(d, 'Fahrzeug'))).toBe(true);
    expect(canDock(ix, u, 'to', idOf(d, 'betreut'))).toBe(false);
    const spec = makeEdge('specializationEdge', -1, { node: idOf(d, 'Halter') }, { x: 0, y: 0 });
    expect(canDock(ix, spec, 'to', idOf(d, 'Bank')), 'Kategorie als Superentität ihrer Superentität').toBe(false);
  });
  test('Löschen der Kategorie behält die Superentitäten, unvollständige werden gemeldet', () => {
    const d = registration();
    remove(d, [idOf(d, 'Halter')], () => ({ x: 0, y: 0 }));
    expect(d.edges.filter((e) => e.kind === 'unionEdge')).toHaveLength(3);
    expect(validate(d).map((p) => p.code)).toContain('IncompleteCategory');
    remove(d, [spotOf(d, 'category').id], () => ({ x: 0, y: 0 }));
    expect(d.edges.some((e) => e.kind === 'unionEdge' || e.kind === 'categoryEdge')).toBe(false);
    expect(d.nodes.some((n) => 'name' in n && n.name === 'Bank')).toBe(true);
  });
  test('SQL Server: mehrere Superentitäten ohne Kategorie bleiben im strikten Modus möglich', () => {
    const sql = generate(registration(), 'mssql', { strict: true }).sql;
    expect(sql).toMatch(/CREATE UNIQUE INDEX UX_Person_1 ON Person \(Halter_ID\)\s+WHERE Halter_ID IS NOT NULL;/);
  });
});

test('Kardinalität und (min,max) bleiben auch an sehr kurzen Kanten lesbar', () => {
  for (const gap of [75, 85, 100]) for (const minmax of [true, false]) for (const notation of [0, 1] as const) {
    const d = emptyDiagram('x'), n = { entity: 'E', relationship: 'R', attribute: 'A' };
    d.nodes.push(makeNode('entity', 1, 0, 6, n), makeNode('relationship', 2, gap, 0, n), makeNode('entity', 3, 2 * gap + 30, 6, n));
    d.edges.push(makeEdge('relationshipEdge', 4, { node: 2 }, { node: 1 }), makeEdge('relationshipEdge', 5, { node: 2 }, { node: 3 }));
    for (const e of d.edges) if (e.kind === 'relationshipEdge') e.role = 'Chef';
    const s = buildScene({ ...d, notation, minmax });
    for (const e of s.edges) for (const x of s.nodes) if (x.kind === 'entity') for (const b of [e.label!, ...e.notes!]) expect(overlaps(b, x.box)).toBe(false);
  }
});

test('Rollen, Prädikate und (min,max) überdecken keine anderen Elemente', () => {
  for (const make of [registration, university]) for (const notation of [0, 1, 2] as const) for (const minmax of [true, false]) {
    const s = buildScene({ ...make(), notation, minmax }), notes = s.edges.flatMap((e) => e.notes ?? []), labels = s.edges.flatMap((e) => e.label ?? []);
    expect(notes.length).toBeGreaterThan(1);
    for (const [i, b] of notes.entries()) {
      for (const n of s.nodes) expect(overlaps(n.box, b)).toBe(false);
      for (const o of [...labels, ...notes.slice(i + 1)]) expect(overlaps(o, b)).toBe(false);
    }
  }
});
