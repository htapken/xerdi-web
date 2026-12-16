import { DATATYPES, DATATYPE_NAMES } from '../src/model/datatypes';
import { Index, canDock, makeEdge, nextId, setRange } from '../src/model/ops';
import type { Diagram, Domain, Max, Transform } from '../src/model/types';

/** Kleiner reproduzierbarer Zufallsgenerator (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Erzeugt ein zufälliges, gültiges (E)ER-Diagramm mit allen Modellelementen. */
export function randomDiagram(seed: number): Diagram {
  const r = rng(seed);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <T,>(a: readonly T[]) => a[int(0, a.length - 1)];
  const chance = (p: number) => r() < p;
  const d: Diagram = { name: `Zufall ${seed}`, description: '', notation: 0, nodes: [], edges: [], rules: [] };
  let id = 0;
  const pos = () => ({ x: int(0, 40) * 25, y: int(0, 30) * 25 });
  const words = ['Nr', 'Name', 'Titel', 'Datum', 'Ort', 'Größe', 'Preis pro Stück', 'Status', 'Code', 'Wert'];

  const domain = (): Domain => {
    const datatype = pick(DATATYPE_NAMES), params: Domain['params'] = {};
    for (const p of DATATYPES[datatype].params)
      params[p.name] = p.type === 'boolean' ? chance(0.3) : pick([p.min ?? 1, 3, 8, 16, 24, 32, 63, 70, 200, 255, 300, 2500, 9000, 70000].filter((v) => p.name === 'length' || p.name === 'size' ? true : v <= 200));
    const out: Domain = { datatype, params, notNull: chance(0.4), enumeration: [] };
    const f = DATATYPES[datatype].facets;
    if (f.includes('minimum') && chance(0.3)) out.minimum = String(int(0, 9));
    if (f.includes('maximum') && chance(0.3)) out.maximum = String(int(10, 99));
    if (f.includes('pattern') && chance(0.2)) out.pattern = "a%'b_";
    if (f.includes('enumeration') && chance(0.25)) out.enumeration = ['x', "O'Neill", 'ü'].slice(0, int(1, 3));
    if (chance(0.2)) out.default = String(int(0, 9));
    return out;
  };
  const attribute = (owner: number, key: boolean, depth = 0) => {
    const me = ++id;
    d.nodes.push({
      id: me, kind: 'attribute', ...pos(), name: pick(words), key: key ? 'primary' : chance(0.1) ? 'candidate' : 'none', derived: !key && chance(0.1),
      multivalued: !key && chance(0.2), domain: domain(), description: chance(0.15) ? `Beschreibung ${me}` : '',
    });
    d.edges.push({ id: 0, kind: 'attributeEdge', from: { node: me }, to: { node: owner } });
    if (depth < 2 && chance(0.2)) for (let i = int(1, 3); i--;) attribute(me, key && chance(0.3), depth + 1);
  };

  const entities: number[] = [];
  for (let i = int(3, 7); i--;) {
    const me = ++id; entities.push(me);
    d.nodes.push({ id: me, kind: 'entity', ...pos(), name: pick(['Person', 'Firma', 'Projekt', 'Teil', 'Lager', 'Kunde']), weak: entities.length > 1 && chance(0.25), description: chance(0.3) ? `Entität ${me}` : '' });
    if (chance(0.85)) attribute(me, true);
    for (let k = int(0, 3); k--;) attribute(me, chance(0.15));
  }
  const rel = (parts: { e: number; c: string; t: boolean }[], identifying = false) => {
    const me = ++id;
    d.nodes.push({ id: me, kind: 'relationship', ...pos(), name: pick(['hat', 'nutzt', 'liefert', 'arbeitet in']), identifying, description: chance(0.3) ? `Beziehung ${me}` : '' });
    for (const p of parts) d.edges.push({ id: 0, kind: 'relationshipEdge', from: { node: me }, to: { node: p.e }, cardinality: p.c, total: p.t });
    for (let k = int(0, 2); k--;) attribute(me, false);
  };
  const card = () => pick(['1', 'n', 'm']);
  const entity = (e: number) => d.nodes.find((n) => n.id === e)!;
  entities.forEach((e, i) => {
    const n = entity(e);
    if (n.kind !== 'entity' || !n.weak) return;
    // Meist gültig identifiziert, gelegentlich zyklisch oder unvollständig
    const owner = chance(0.85) ? entities[int(0, i - 1)] : pick(entities.filter((x) => x !== e));
    rel(chance(0.5) ? [{ e, c: 'n', t: chance(0.9) }, { e: owner, c: '1', t: chance(0.3) }] : [{ e: owner, c: '1', t: false }, { e, c: pick(['1', 'n']), t: true }], chance(0.9));
  });
  for (let i = int(2, 5); i--;) {
    const three = chance(0.25);
    const set = three ? [...new Set([pick(entities), pick(entities), pick(entities), pick(entities)])] : [pick(entities), pick(entities)];
    rel(set.map((e) => ({ e, c: card(), t: chance(0.4) })));
  }

  // Generalisierungen ohne Rauten (mehrere Wege zur selben Superentität), siehe docs/UEBERFUEHRUNG.md
  const top = new Map(entities.map((e) => [e, e]));
  const root = (e: number): number => (top.get(e) === e ? e : root(top.get(e)!));
  for (let i = int(0, 3); i--;) {
    const sup = pick(entities), subs = entities.filter((e) => root(e) !== root(sup) && chance(0.5)).filter((e, k, a) => a.findIndex((x) => root(x) === root(e)) === k);
    if (!subs.length) continue;
    subs.forEach((s) => top.set(root(s), root(sup)));
    const transform = pick<Transform>(['auto', '1', '2', '3', '4']);
    if (chance(0.3)) { d.edges.push({ id: ++id, kind: 'specializationEdge', from: { node: sup }, to: { node: subs[0] }, transform }); continue; }
    const g = ++id;
    d.nodes.push({ id: g, kind: 'generalization', ...pos(), disjoint: chance(0.5), total: chance(0.4), transform });
    d.edges.push({ id: 0, kind: 'generalizationEdge', from: { node: g }, to: { node: sup } });
    for (const s of subs) d.edges.push({ id: 0, kind: 'specializationEdge', from: { node: g }, to: { node: s }, transform: 'auto' });
  }
  for (const e of d.edges) if (!e.id) e.id = ++id;
  // Beschreibungen gehören im Original nur an einfache oder zusammengesetzte, aber vorhandene Objekte
  void new Index(d);
  return d;
}

/** Ergänzt ein Zufallsdiagramm um Rollen, (min,max), Prädikate, definierende Attribute und Kategorien. */
export function richDiagram(seed: number): Diagram {
  const d = randomDiagram(seed), r = rng(seed + 5000), chance = (p: number) => r() < p;
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  if (chance(0.5)) d.minmax = true;
  for (const e of d.edges) {
    if (e.kind === 'relationshipEdge') {
      if (chance(0.4)) e.role = pick(['Chef', 'Vertretung von', "O'Rolle", 'ü<&>"']);
      if (chance(0.5)) setRange(d, e.id, pick([0, 1, 3]), pick<Max>([1, 'n', 7]));
    }
    if (e.kind === 'specializationEdge' && chance(0.5)) e.predicate = pick(["'x'", 'Wert > 5 & a < "b"']);
  }
  for (const n of d.nodes) if (n.kind === 'generalization' && chance(0.6)) {
    const ix = new Index(d), a = ix.allAttributesOf(ix.superOfSpot(n.id)!).filter((x) => !ix.isComplex(x));
    if (a.length) n.attribute = pick(a);
  }
  for (let k = 0; k < 2; k++) {
    let id = nextId(d);
    const entities = d.nodes.filter((n) => n.kind === 'entity').map((n) => n.id), spot = id++;
    d.nodes.push({ id: spot, kind: 'category', x: 0, y: 0, total: chance(0.5), sharedKey: chance(0.4) });
    const connect = (kind: 'categoryEdge' | 'unionEdge', wanted: number) => {
      for (const t of [...entities].sort(() => r() - 0.5)) {
        const e = makeEdge(kind, id, { node: spot }, { x: 0, y: 0 });
        if (!wanted || !canDock(new Index(d), e, 'to', t)) continue;
        e.to = { node: t }; wanted--; id++;
        if (e.kind === 'unionEdge' && chance(0.3)) e.predicate = 'p = 1';
        d.edges.push(e);
      }
    };
    connect('categoryEdge', 1); connect('unionEdge', 3);
    if (!new Index(d).categoryEdge(spot)) { d.nodes = d.nodes.filter((n) => n.id !== spot); d.edges = d.edges.filter((e) => !('node' in e.from) || e.from.node !== spot); }
  }
  return d;
}
