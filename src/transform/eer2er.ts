import { Index, nodeOf } from '../model/ops';
import type { AttributeNode, CategoryNode, Diagram, DNode, GeneralizationNode, SpecializationEdge, Transform } from '../model/types';
import { UNIT } from '../model/types';

/** Eine Generalisierung: entweder ein Generalisierungspunkt oder eine direkte Spezialisierungskante. */
interface Gen { id: number; sup?: number; subs: number[]; disjoint: boolean; total: boolean; transform: Transform; direct: boolean; attribute?: number }

function generalizations(d: Diagram): Gen[] {
  const ix = new Index(d);
  // Subentitäten in Dokumentreihenfolge der Entitäten, nicht der Kanten
  const order = (ids: number[]) => d.nodes.filter((n) => n.kind === 'entity' && ids.includes(n.id)).map((n) => n.id);
  const spots = d.nodes.filter((n): n is GeneralizationNode => n.kind === 'generalization').map((g) => ({
    id: g.id, sup: ix.superOfSpot(g.id), subs: order(ix.specEdgesOf(g.id).flatMap((e) => nodeOf(e.to) ?? [])),
    disjoint: g.disjoint, total: g.total, transform: g.transform, direct: false, attribute: ix.definingAttribute(g)?.id,
  }));
  const direct = d.edges.filter((e): e is SpecializationEdge => e.kind === 'specializationEdge' && ix.isDirect(e)).map((e) => ({
    id: e.id, sup: nodeOf(e.from), subs: order([nodeOf(e.to) ?? -1]), disjoint: false, total: false, transform: e.transform, direct: true,
  }));
  return [...spots, ...direct];
}

export const hasGeneralizations = (d: Diagram) => generalizations(d).length > 0 || d.nodes.some((n) => n.kind === 'category');

/** Wandelt eine (id) oder alle Generalisierungen und Kategorien in Konstrukte des einfachen ER-Modells um. */
export function eliminateGeneralizations(source: Diagram, id?: number): Diagram {
  const d = structuredClone(source);
  if (id !== undefined) {
    const c = d.nodes.find((n) => n.id === id);
    if (c?.kind === 'category') { eliminateCategory(d, c); return d; }
    const g = generalizations(d).find((x) => x.id === id);
    if (g) eliminate(d, g);
    return d;
  }
  // Kategorien zuerst: Danach sind sie Beziehungen, mit denen alle vier Optionen umgehen können.
  for (const n of source.nodes) if (n.kind === 'category') eliminateCategory(d, n);
  for (let first = true; ; first = false) {
    const gens = generalizations(d);
    if (!gens.length) return d;
    // Nach dem ersten Durchlauf ist das Dokument nach IDs sortiert.
    if (!first) gens.sort((a, b) => a.id - b.id);
    eliminate(d, gens[0]);
  }
}

const counter = (d: Diagram) => {
  let last = 0;
  for (const o of [...d.nodes, ...d.edges, ...d.rules]) last = Math.max(last, o.id);
  return () => ++last;
};

/**
 * Schritt 9 nach Elmasri/Navathe. Regelfall: Die Kategorie erhält einen Surrogatschlüssel, den jede Superentität
 * als Fremdschlüssel aufnimmt (hier als 1:1-Beziehung „is“). Haben alle Superentitäten denselben Schlüssel,
 * übernimmt ihn die Kategorie stattdessen; diese Abhängigkeit kann nur als Regel festgehalten werden.
 */
function eliminateCategory(d: Diagram, spot: CategoryNode) {
  const ix = new Index(d), newId = counter(d);
  const category = ix.categoryOf(spot.id), sups = ix.unionEdgesOf(spot.id).flatMap((e) => { const s = nodeOf(e.to); return s === undefined ? [] : [{ s, predicate: e.predicate }]; });
  const shared = spot.sharedKey ? ix.sharedKeyOf(spot.id) : undefined;
  d.nodes = d.nodes.filter((n) => n.id !== spot.id);
  d.edges = d.edges.filter((e) => nodeOf(e.from) !== spot.id);
  if (category === undefined || !sups.length) return;
  const C = ix.entity(category), hasKey = ix.allAttributesOf(category).some((a) => ix.attribute(a).key === 'primary');
  const attach = (a: AttributeNode, owner: number) => { d.nodes.push(a); d.edges.push({ id: newId(), kind: 'attributeEdge', from: { node: a.id }, to: { node: owner } }); };
  const copyKey = (a: number, owner: number) => {
    const n = structuredClone(ix.attribute(a)), from = ix.entity(sups[0].s);
    n.id = newId(); n.x += C.x - from.x; n.y += C.y - from.y;
    attach(n, owner);
    for (const c of ix.attributesOf(a)) copyKey(c, n.id);
  };
  if (shared) {
    if (!hasKey) for (const a of shared) copyKey(a, category);
    const key = (e: number) => `${ix.entity(e).name}.${ix.keyAttributesOf(e).map((a) => ix.attribute(a).name).join('+')}`;
    const own = hasKey ? key(category) : `${C.name}.${shared.map((a) => ix.attribute(a).name).join('+')}`;
    d.rules.push({ id: newId(), type: 'constraint', about: category, text: `${own} ${spot.total ? '=' : 'IN'} (${sups.map((x) => key(x.s)).join(', ')})` });
  } else {
    // Geerbte und partielle Schlüssel genügen ebenfalls.
    if (!hasKey && !C.weak && !ix.supersOf(category).length) {
      attach({ id: newId(), kind: 'attribute', name: `${C.name}_ID`, key: 'primary', derived: false, multivalued: false, description: '', x: C.x, y: C.y + 1.5 * UNIT,
        domain: { datatype: 'integer', params: { precision: 32 }, notNull: true, enumeration: [] } }, category);
    }
    for (const { s } of sups) {
      const S = ix.entity(s), r = newId();
      d.nodes.push({ id: r, kind: 'relationship', name: 'is', identifying: false, description: '', x: (S.x + C.x) / 2, y: (S.y + C.y) / 2 });
      // Reihenfolge und Totalität sorgen dafür, dass der Fremdschlüssel bei der Superentität landet.
      d.edges.push({ id: newId(), kind: 'relationshipEdge', from: { node: r }, to: { node: category }, cardinality: '1', total: false },
        { id: newId(), kind: 'relationshipEdge', from: { node: r }, to: { node: s }, cardinality: '1', total: spot.total });
    }
  }
  for (const { s, predicate } of sups) if (predicate) d.rules.push({ id: newId(), type: 'constraint', about: s, text: `${C.name}: ${predicate}` });
}

function eliminate(d: Diagram, g: Gen) {
  const ix = new Index(d);
  // Die neue-ID-Folge zählt ab der höchsten Objekt-ID; Kanten teilen sich bei uns denselben Nummernkreis.
  const newId = counter(d);
  const node = (i: number) => ix.nodes.get(i)!;

  const dropGen = () => {
    d.nodes = d.nodes.filter((n) => n.id !== g.id);
    d.edges = d.edges.filter((e) => e.id !== g.id && nodeOf(e.from) !== g.id);
  };
  const dropRules = (gone: Set<number>) => { d.rules = d.rules.filter((r) => r.about === undefined || !gone.has(r.about)); };
  // Prädikate lassen sich im ER-Modell nicht ausdrücken und bleiben als Regeln erhalten.
  const defining = g.attribute !== undefined ? ix.attribute(g.attribute) : undefined;
  const predicates = (g.direct ? ix.d.edges.filter((e): e is SpecializationEdge => e.id === g.id && e.kind === 'specializationEdge') : ix.specEdgesOf(g.id))
    .flatMap((e) => { const s = nodeOf(e.to); return e.predicate && s !== undefined ? [`${ix.entity(s).name}: ${defining ? `${defining.name} = ` : ''}${e.predicate}`] : []; });
  const finish = () => {
    const about = d.nodes.some((n) => n.id === g.sup) ? { about: g.sup } : {};
    for (const text of predicates) d.rules.push({ id: newId(), type: 'constraint', text, ...about });
    d.nodes.sort((a, b) => a.id - b.id);
  };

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
      return map;
    };

    const copies = new Map(subs.map((s) => [s, copy(superAttrs, [...goneEdges], s, node(s).x - S.x, node(s).y - S.y)]));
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
        subs.forEach((s, i) => {
          const spot = copy(o.direct ? [] : [o.id], edges, s, 0.5 * UNIT * i, 0.5 * UNIT * i).get(o.id), n = d.nodes.find((x) => x.id === spot);
          if (n?.kind === 'generalization' && n.attribute !== undefined) n.attribute = copies.get(s)!.get(n.attribute);
        });
        if (!o.direct) gone.add(o.id);
        edges.forEach((x) => goneEdges.add(x));
      } else if (o.subs.includes(sup)) {
        const e = ix.specEdgesOf(o.id).find((x) => nodeOf(x.to) === sup)!;
        const already = new Set(o.subs);
        for (const s of subs) if (!already.has(s)) d.edges.push({ id: newId(), kind: 'specializationEdge', from: { node: o.id }, to: { node: s }, transform: e.transform, ...(e.predicate ? { predicate: e.predicate } : {}) });
        goneEdges.add(e.id);
      }
    }
    for (const c of d.nodes.filter((n) => n.kind === 'category')) {
      const edges = ix.edgesAt(c.id), own = ix.unionEdgesOf(c.id).find((e) => nodeOf(e.to) === sup);
      if (ix.categoryOf(c.id) === sup) {
        subs.forEach((s, i) => copy([c.id], edges.map((e) => e.id), s, 0.5 * UNIT * i, 0.5 * UNIT * i));
        gone.add(c.id); edges.forEach((e) => goneEdges.add(e.id));
      } else if (own) {
        const already = new Set(ix.unionOf(c.id));
        for (const s of subs) if (!already.has(s)) d.edges.push({ ...structuredClone(own), id: newId(), to: { node: s } });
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
      if (e.kind === 'unionEdge') {
        const f = nodeOf(e.from)!, t = nodeOf(e.to), key = `${f}>${t}`;
        if (t === undefined) return true;
        if (seen.has(key) || new Index(d).categoryOf(f) === t) return false;
        seen.add(key);
        return true;
      }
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
    // Ein einfaches definierendes Attribut unterscheidet die Subentitäten bereits.
    if (option === '3' && defining && !defining.multivalued && !ix.isComplex(defining.id) && ix.parentOf(defining.id) === sup) defining.domain.notNull ||= g.total;
    else if (option === '3') typeAttr('type', false, 0);
    else subs.forEach((_, i) => typeAttr(`type${i + 1}`, true, i));
    const gone = new Set(subs);
    d.nodes = d.nodes.filter((n) => !gone.has(n.id));
    dropRules(gone);
  }
  finish();
}
