import { Index, nodeOf } from '../model/ops';
import type { AttributeNode, Diagram, DNode, GeneralizationNode, SpecializationEdge, Transform } from '../model/types';
import { UNIT } from '../model/types';

/** Eine Generalisierung: entweder ein Generalisierungspunkt oder eine direkte Spezialisierungskante. */
interface Gen { id: number; sup?: number; subs: number[]; disjoint: boolean; total: boolean; transform: Transform; direct: boolean }

function generalizations(d: Diagram): Gen[] {
  const ix = new Index(d);
  // Subentitäten in Dokumentreihenfolge der Entitäten, nicht der Kanten
  const order = (ids: number[]) => d.nodes.filter((n) => n.kind === 'entity' && ids.includes(n.id)).map((n) => n.id);
  const spots = d.nodes.filter((n): n is GeneralizationNode => n.kind === 'generalization').map((g) => ({
    id: g.id, sup: ix.superOfSpot(g.id), subs: order(ix.specEdgesOf(g.id).flatMap((e) => nodeOf(e.to) ?? [])),
    disjoint: g.disjoint, total: g.total, transform: g.transform, direct: false,
  }));
  const direct = d.edges.filter((e): e is SpecializationEdge => e.kind === 'specializationEdge' && ix.isDirect(e)).map((e) => ({
    id: e.id, sup: nodeOf(e.from), subs: order([nodeOf(e.to) ?? -1]), disjoint: false, total: false, transform: e.transform, direct: true,
  }));
  return [...spots, ...direct];
}

export const hasGeneralizations = (d: Diagram) => generalizations(d).length > 0;

/** Wandelt eine (id) oder alle Generalisierungen in Konstrukte des einfachen ER-Modells um. */
export function eliminateGeneralizations(source: Diagram, id?: number): Diagram {
  const d = structuredClone(source);
  if (id !== undefined) {
    const g = generalizations(d).find((x) => x.id === id);
    if (g) eliminate(d, g);
    return d;
  }
  for (let first = true; ; first = false) {
    const gens = generalizations(d);
    if (!gens.length) return d;
    // Nach dem ersten Durchlauf ist das Dokument nach IDs sortiert.
    if (!first) gens.sort((a, b) => a.id - b.id);
    eliminate(d, gens[0]);
  }
}

function eliminate(d: Diagram, g: Gen) {
  const ix = new Index(d);
  // Die neue-ID-Folge zählt ab der höchsten Objekt-ID; Kanten teilen sich bei uns denselben Nummernkreis.
  let last = 0;
  for (const o of [...d.nodes, ...d.edges, ...d.rules]) last = Math.max(last, o.id);
  const newId = () => ++last;
  const node = (i: number) => ix.nodes.get(i)!;

  const dropGen = () => {
    d.nodes = d.nodes.filter((n) => n.id !== g.id);
    d.edges = d.edges.filter((e) => e.id !== g.id && nodeOf(e.from) !== g.id);
  };
  const dropRules = (gone: Set<number>) => { d.rules = d.rules.filter((r) => r.about === undefined || !gone.has(r.about)); };
  const finish = () => { d.nodes.sort((a, b) => a.id - b.id); };

  const sup = g.sup, subs = g.subs;
  if (sup === undefined || !subs.length || subs.includes(sup)) { dropGen(); finish(); return; }
  const option = g.transform !== 'auto' ? g.transform : g.disjoint ? '3' : '4';
  const keepsTotal = g.total && subs.length === 1;
  const demoteKeys = () => {
    for (const s of subs) for (const a of ix.allAttributesOf(s)) { const n = ix.attribute(a); if (n.key === 'primary') n.key = 'candidate'; }
  };
  const S = node(sup);

  if (option === '1') {
    // Option A: Subentitäten werden schwach und über „is“ identifiziert.
    for (const s of subs) {
      const E = ix.entity(s);
      E.weak = true;
      const r = newId();
      d.nodes.push({ id: r, kind: 'relationship', name: 'is', identifying: true, description: '', x: (S.x + E.x) / 2, y: (S.y + E.y) / 2 });
      d.edges.push(
        { id: newId(), kind: 'relationshipEdge', from: { node: r }, to: { node: sup }, cardinality: '1', total: keepsTotal },
        { id: newId(), kind: 'relationshipEdge', from: { node: r }, to: { node: s }, cardinality: '1', total: true },
      );
    }
    dropGen();
  } else if (option === '2') {
    // Option B: Superentität entfällt, alles an ihr wird je Subentität vervielfältigt.
    demoteKeys();
    const superAttrs = ix.allAttributesOf(sup);
    const gone = new Set<number>([sup, ...superAttrs]);
    const goneEdges = new Set<number>(superAttrs.map((a) => ix.ownEdge(a)!.id));

    /** Kopiert Knoten samt der angegebenen Kanten; `sup` wird dabei durch `s` ersetzt. */
    const copy = (ids: number[], edges: number[], s: number, dx: number, dy: number) => {
      const map = new Map<number, number>([[sup, s]]);
      for (const i of [...ids].sort((a, b) => a - b)) {
        const n = structuredClone(node(i)) as DNode;
        map.set(i, n.id = newId()); n.x += dx; n.y += dy;
        if ('description' in n) n.description = '';
        d.nodes.push(n);
      }
      const set = new Set(edges);
      for (const e of d.edges.filter((x) => set.has(x.id))) {
        const c = structuredClone(e); c.id = newId();
        for (const k of ['from', 'to'] as const) { const n = nodeOf(c[k]); if (n !== undefined) c[k] = { node: map.get(n) ?? n }; }
        d.edges.push(c);
      }
    };

    for (const s of subs) copy(superAttrs, [...goneEdges], s, node(s).x - S.x, node(s).y - S.y);
    const rels = d.nodes.filter((n) => n.kind === 'relationship' && ix.participants(n.id).some((p) => p.entity === sup));
    for (const r of rels) {
      const ids = [r.id, ...ix.allAttributesOf(r.id)];
      const edges = [...ix.allAttributesOf(r.id).map((a) => ix.ownEdge(a)!.id), ...ix.relationshipEdgesOf(r.id).map((e) => e.id)];
      subs.forEach((s, i) => copy(ids, edges, s, UNIT * i, UNIT * i));
      ids.forEach((x) => gone.add(x)); edges.forEach((x) => goneEdges.add(x));
    }
    for (const o of generalizations(d)) {
      if (o.id === g.id) continue;
      const edges = o.direct ? [o.id] : ix.edgesAt(o.id).map((e) => e.id);
      if (o.sup === sup || (o.direct && o.subs.includes(sup))) {
        subs.forEach((s, i) => copy(o.direct ? [] : [o.id], edges, s, 0.5 * UNIT * i, 0.5 * UNIT * i));
        if (!o.direct) gone.add(o.id);
        edges.forEach((x) => goneEdges.add(x));
      } else if (o.subs.includes(sup)) {
        const e = ix.specEdgesOf(o.id).find((x) => nodeOf(x.to) === sup)!;
        const already = new Set(o.subs);
        for (const s of subs) if (!already.has(s)) d.edges.push({ id: newId(), kind: 'specializationEdge', from: { node: o.id }, to: { node: s }, transform: e.transform });
        goneEdges.add(e.id);
      }
    }
    dropGen();
    d.nodes = d.nodes.filter((n) => !gone.has(n.id));
    d.edges = d.edges.filter((e) => !goneEdges.has(e.id) && nodeOf(e.from) !== sup && nodeOf(e.to) !== sup);
    dropRules(gone);
  } else {
    // Option C/D: Subentitäten gehen in der Superentität auf, Typ-Attribut(e) kommen hinzu.
    demoteKeys();
    for (const s of subs) {
      const E = node(s);
      for (const a of ix.allAttributesOf(s)) {
        const n = ix.attribute(a);
        n.x += S.x - E.x; n.y += S.y - E.y;
        if (!keepsTotal) n.domain.notNull = false;
      }
    }
    dropGen();
    const isSub = (i: number | undefined) => i !== undefined && subs.includes(i);
    // Attributreihenfolge: erst die eigenen der Superentität, dann je Subentität
    const moved = subs.flatMap((s) => ix.attributeEdgesOf(s));
    d.edges = [...d.edges.filter((e) => !moved.includes(e as never)), ...moved];
    const others = generalizations(d);
    const viaSub = new Set(others.filter((o) => o.subs.some(isSub)).map((o) => o.id));
    for (const e of d.edges) {
      if (e.kind === 'relationshipEdge' && (isSub(nodeOf(e.from)) || isSub(nodeOf(e.to)))) e.total &&= keepsTotal;
      for (const k of ['from', 'to'] as const) if (isSub(nodeOf(e[k]))) e[k] = { node: sup };
    }
    // Mehrere Subentitäten derselben anderen Generalisierung fallen zusammen; Selbstbezüge entfallen.
    const seen = new Set<string>();
    d.edges = d.edges.filter((e) => {
      if (e.kind !== 'specializationEdge') return true;
      const f = nodeOf(e.from), t = nodeOf(e.to);
      if (t === undefined || f === undefined) return true;
      const j = new Index(d), up = j.superOfSpec(e);
      if (up === t) return false;
      const key = `${f}>${t}`;
      if (!j.isDirect(e) && viaSub.has(f) && seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const typeAttr = (name: string, boolean: boolean, i: number) => {
      const a: AttributeNode = {
        id: newId(), kind: 'attribute', name, key: 'none', derived: false, multivalued: false, description: '',
        x: S.x + UNIT * i, y: S.y + 1.5 * UNIT,
        domain: boolean
          ? { datatype: 'boolean', params: {}, notNull: true, enumeration: [] }
          : { datatype: 'integer', params: { precision: 32 }, notNull: g.total, enumeration: [] },
      };
      d.nodes.push(a);
      d.edges.push({ id: newId(), kind: 'attributeEdge', from: { node: a.id }, to: { node: sup } });
    };
    if (option === '3') typeAttr('type', false, 0);
    else subs.forEach((_, i) => typeAttr(`type${i + 1}`, true, i));
    const gone = new Set(subs);
    d.nodes = d.nodes.filter((n) => !gone.has(n.id));
    dropRules(gone);
  }
  finish();
}
