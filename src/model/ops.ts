import type {
  AttributeEdge, AttributeNode, DEdge, Diagram, DNode, EdgeKind, End, EndKey, EntityNode, GeneralizationEdge,
  GeneralizationNode, NodeKind, RelationshipEdge, RelationshipNode, SpecializationEdge, Transform,
} from './types';
import { newDomain } from './datatypes';

export const emptyDiagram = (name: string): Diagram => ({ name, description: '', notation: 0, nodes: [], edges: [], rules: [] });

export const nodeOf = (e: End): number | undefined => ('node' in e ? e.node : undefined);
export const other = (k: EndKey): EndKey => (k === 'from' ? 'to' : 'from');

export function nextId(d: Diagram): number {
  let m = 0;
  for (const n of d.nodes) m = Math.max(m, n.id);
  for (const e of d.edges) m = Math.max(m, e.id);
  for (const r of d.rules) m = Math.max(m, r.id);
  return m + 1;
}

/** Lesender Index über ein Diagramm. */
export class Index {
  readonly nodes = new Map<number, DNode>();
  private readonly at = new Map<number, DEdge[]>();
  constructor(readonly d: Diagram) {
    for (const n of d.nodes) this.nodes.set(n.id, n);
    for (const e of d.edges) {
      const a = nodeOf(e.from), b = nodeOf(e.to);
      if (a !== undefined) this.push(a, e);
      if (b !== undefined && b !== a) this.push(b, e);
    }
  }
  private push(id: number, e: DEdge) {
    const l = this.at.get(id);
    if (l) l.push(e); else this.at.set(id, [e]);
  }
  edgesAt(id: number): DEdge[] { return this.at.get(id) ?? []; }
  kind(id: number | undefined): NodeKind | undefined { return id === undefined ? undefined : this.nodes.get(id)?.kind; }
  entity(id: number) { return this.nodes.get(id) as EntityNode; }
  relationship(id: number) { return this.nodes.get(id) as RelationshipNode; }
  attribute(id: number) { return this.nodes.get(id) as AttributeNode; }

  attributeEdgesOf(owner: number): AttributeEdge[] {
    return this.edgesAt(owner).filter((e): e is AttributeEdge => e.kind === 'attributeEdge' && nodeOf(e.to) === owner);
  }
  /** direkte Kindattribute */
  attributesOf(owner: number): number[] { return this.attributeEdgesOf(owner).map((e) => nodeOf(e.from)!); }
  /** alle Attribute inkl. Komponenten: erst die direkten, dann deren Komponenten */
  allAttributesOf(owner: number): number[] {
    const c = this.attributesOf(owner);
    return [...c, ...c.flatMap((a) => this.allAttributesOf(a))];
  }
  isComplex(attr: number) { return this.attributeEdgesOf(attr).length > 0; }
  ownEdge(attr: number): AttributeEdge | undefined {
    return this.edgesAt(attr).find((e): e is AttributeEdge => e.kind === 'attributeEdge' && nodeOf(e.from) === attr);
  }
  parentOf(attr: number): number | undefined { const e = this.ownEdge(attr); return e && nodeOf(e.to); }
  /** Entität/Beziehung, zu der das Attribut (auch indirekt) gehört */
  ownerOf(attr: number): number | undefined {
    const p = this.parentOf(attr);
    return p !== undefined && this.kind(p) === 'attribute' ? this.ownerOf(p) : p;
  }
  isPartialKey(attr: number): boolean {
    const p = this.ownerOf(attr);
    return this.attribute(attr).key !== 'none' && this.kind(p) === 'entity' && this.entity(p!).weak;
  }

  entityEnd(e: RelationshipEdge): EndKey | undefined {
    return (['from', 'to'] as const).find((k) => this.kind(nodeOf(e[k])) === 'entity');
  }
  relationshipEnd(e: RelationshipEdge): EndKey | undefined {
    return (['from', 'to'] as const).find((k) => this.kind(nodeOf(e[k])) === 'relationship');
  }
  entityOfEdge(e: RelationshipEdge) { const k = this.entityEnd(e); return k && nodeOf(e[k]); }
  relationshipOfEdge(e: RelationshipEdge) { const k = this.relationshipEnd(e); return k && nodeOf(e[k]); }
  relationshipEdgesOf(id: number): RelationshipEdge[] {
    return this.edgesAt(id).filter((e): e is RelationshipEdge => e.kind === 'relationshipEdge');
  }
  /** Teilnahmen mit angeschlossener Entität */
  participants(rel: number) {
    return this.relationshipEdgesOf(rel).flatMap((edge) => {
      const entity = this.entityOfEdge(edge);
      return entity === undefined ? [] : [{ edge, entity, cardinality: edge.cardinality, total: edge.total }];
    });
  }
  /** die gegenüberliegende Kante einer binären Beziehung */
  partner(e: RelationshipEdge): RelationshipEdge | undefined {
    const r = this.relationshipOfEdge(e);
    if (r === undefined) return undefined;
    const all = this.relationshipEdgesOf(r);
    return all.length === 2 ? all.find((x) => x.id !== e.id) : undefined;
  }

  superEdge(spot: number): GeneralizationEdge | undefined {
    return this.edgesAt(spot).find((e): e is GeneralizationEdge => e.kind === 'generalizationEdge');
  }
  superOfSpot(spot: number) { const e = this.superEdge(spot); return e && nodeOf(e.to); }
  specEdgesOf(spot: number): SpecializationEdge[] {
    return this.edgesAt(spot).filter((e): e is SpecializationEdge => e.kind === 'specializationEdge' && nodeOf(e.from) === spot);
  }
  isDirect(e: SpecializationEdge) { return this.kind(nodeOf(e.from)) !== 'generalization'; }
  superOfSpec(e: SpecializationEdge): number | undefined {
    const f = nodeOf(e.from);
    return this.kind(f) === 'generalization' ? this.superOfSpot(f!) : f;
  }
  supersOf(entity: number): number[] {
    return this.edgesAt(entity).flatMap((e) => {
      if (e.kind !== 'specializationEdge' || nodeOf(e.to) !== entity) return [];
      const s = this.superOfSpec(e);
      return s === undefined ? [] : [s];
    });
  }
  /** true, wenn `sup` (transitiv) Superentität von `sub` ist oder beide gleich sind */
  isAncestor(sup: number, sub: number, seen = new Set<number>()): boolean {
    if (sup === sub) return true;
    if (seen.has(sub)) return false;
    seen.add(sub);
    return this.supersOf(sub).some((s) => this.isAncestor(sup, s, seen));
  }
  /** true, wenn Attribut `a` das Attribut `b` (transitiv) als Komponente enthält */
  contains(a: number, b: number): boolean { return a === b || this.attributesOf(a).some((c) => this.contains(c, b)); }
}

/**
 * Prüft, ob ein Kantenende an einen Knoten andocken darf. Es sind nur Verbindungen
 * möglich, die mit dem (E)ER-Modell konform sind.
 */
export function canDock(ix: Index, e: DEdge, end: EndKey, target: number): boolean {
  const kind = ix.kind(target);
  if (nodeOf(e[end]) === target) return true;
  const far = nodeOf(e[other(end)]);
  switch (e.kind) {
    case 'attributeEdge':
      if (end === 'from') return false;
      if (kind === 'attribute') return !ix.contains(far!, target);
      return kind === 'entity' || kind === 'relationship';
    case 'relationshipEdge':
      if (kind !== 'entity' && kind !== 'relationship') return false;
      return ix.kind(far) !== kind;
    case 'generalizationEdge':
      return end === 'to' && kind === 'entity' &&
        !ix.specEdgesOf(far!).some((s) => { const sub = nodeOf(s.to); return sub !== undefined && ix.isAncestor(sub, target); });
    case 'specializationEdge': {
      if (end === 'from') {
        if (kind !== 'entity' && kind !== 'generalization') return false;
        if (far === undefined) return true;
        if (kind === 'generalization') {
          if (ix.specEdgesOf(target).some((s) => s.id !== e.id && nodeOf(s.to) === far)) return false;
          const sup = ix.superOfSpot(target);
          return sup === undefined || !ix.isAncestor(far, sup);
        }
        return !ix.isAncestor(far, target) && !ix.supersOf(far).includes(target);
      }
      if (kind !== 'entity') return false;
      if (far !== undefined && ix.kind(far) === 'generalization' &&
        ix.specEdgesOf(far).some((s) => s.id !== e.id && nodeOf(s.to) === target)) return false;
      const sup = ix.superOfSpec(e);
      return sup === undefined || (!ix.isAncestor(target, sup) && !ix.supersOf(target).includes(sup));
    }
  }
}

// ---------------------------------------------------------------- Änderungen

export const change = (d: Diagram, fn: (draft: Diagram) => void): Diagram => { const c = structuredClone(d); fn(c); return c; };

export interface Names { entity: string; relationship: string; attribute: string }

export function makeNode(kind: NodeKind, id: number, x: number, y: number, names: Names, transform: Transform = '3'): DNode {
  switch (kind) {
    case 'entity': return { id, kind, x, y, name: names.entity, weak: false, description: '' };
    case 'relationship': return { id, kind, x, y, name: names.relationship, identifying: false, description: '' };
    case 'attribute': return { id, kind, x, y, name: names.attribute, key: 'none', derived: false, multivalued: false, domain: newDomain(), description: '' };
    case 'generalization': return { id, kind, x, y, disjoint: true, total: false, transform };
  }
}

export function makeEdge(kind: EdgeKind, id: number, from: End, to: End, transform: Transform = '3'): DEdge {
  switch (kind) {
    case 'relationshipEdge': return { id, kind, from, to, cardinality: '1', total: false };
    case 'specializationEdge': return { id, kind, from, to, transform };
    default: return { id, kind, from, to } as DEdge;
  }
}

/** Dreht Enden so, dass das Modell konsistent bleibt (nur Beziehungskanten sind richtungsfrei). */
export function dock(d: Diagram, edgeId: number, end: EndKey, target: End): boolean {
  const e = d.edges.find((x) => x.id === edgeId);
  if (!e) return false;
  if ('node' in target) {
    if (!canDock(new Index(d), e, end, target.node)) return false;
    // Reihenfolge am neuen Besitzer: ans Ende, wie beim Andocken im Original
    if (nodeOf(e[end]) !== target.node) d.edges = [...d.edges.filter((x) => x !== e), e];
  } else if ((e.kind === 'attributeEdge' || e.kind === 'generalizationEdge') && end === 'from') return false;
  e[end] = target;
  return true;
}

/** Vertauscht Super- und Subentität einer direkten Spezialisierungskante. */
export function switchDirection(d: Diagram, edgeId: number): boolean {
  const e = d.edges.find((x) => x.id === edgeId);
  if (e?.kind !== 'specializationEdge' || !new Index(d).isDirect(e)) return false;
  [e.from, e.to] = [e.to, e.from];
  return true;
}

/**
 * Löscht Knoten und Kanten. Attribute und Generalisierungspunkte besitzen genau eine eigene Kante;
 * beide verschwinden gemeinsam. Andere Kanten gelöschter Knoten bleiben mit freiem Ende erhalten –
 * außer bei `cascade`, dann werden auch sie (samt Attributen) entfernt.
 */
export function remove(d: Diagram, ids: Iterable<number>, centerOf: (id: number) => { x: number; y: number }, cascade = true) {
  const ix = new Index(d);
  const gone = new Set(ids);
  for (const id of [...gone]) {
    const e = d.edges.find((x) => x.id === id);
    if (e && (e.kind === 'attributeEdge' || e.kind === 'generalizationEdge')) gone.add(nodeOf(e.from)!);
  }
  if (cascade) for (const id of [...gone]) if (ix.nodes.has(id)) ix.allAttributesOf(id).forEach((a) => gone.add(a));
  for (const e of d.edges) {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if (f !== undefined && gone.has(f) && (cascade || e.kind === 'attributeEdge' || e.kind === 'generalizationEdge')) gone.add(e.id);
    if (cascade && t !== undefined && gone.has(t)) gone.add(e.id);
    // Die eigene Generalisierungskante bleibt mit freiem Ende, damit die übrigen Subentitäten nicht verloren gehen.
    if (e.kind === 'generalizationEdge' && t !== undefined && gone.has(t) && !gone.has(f!)) gone.delete(e.id);
  }
  for (const e of d.edges) for (const k of ['from', 'to'] as const) {
    const n = nodeOf(e[k]);
    if (n !== undefined && gone.has(n) && !gone.has(e.id)) e[k] = centerOf(n);
  }
  d.nodes = d.nodes.filter((n) => !gone.has(n.id));
  d.edges = d.edges.filter((e) => !gone.has(e.id));
  for (const r of d.rules) if (r.about !== undefined && gone.has(r.about)) delete r.about;
}

/** Ausschnitt eines Diagramms für die Zwischenablage. */
export function extract(d: Diagram, ids: Set<number>, centerOf: (id: number) => { x: number; y: number }): Diagram {
  const nodes = d.nodes.filter((n) => ids.has(n.id));
  const has = new Set(nodes.map((n) => n.id));
  const edges = d.edges.filter((e) => {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if (e.kind === 'attributeEdge' || e.kind === 'generalizationEdge') return has.has(f!);
    return ids.has(e.id) || (f !== undefined && t !== undefined && has.has(f) && has.has(t));
  });
  const c = structuredClone({ ...d, nodes, edges, rules: [] });
  for (const e of c.edges) for (const k of ['from', 'to'] as const) {
    const n = nodeOf(e[k]);
    if (n !== undefined && !has.has(n)) e[k] = centerOf(n);
  }
  return c;
}

/** Fügt einen Ausschnitt mit neuen IDs ein und liefert diese. */
export function insert(d: Diagram, part: Diagram, dx: number, dy: number): number[] {
  let id = nextId(d);
  const map = new Map<number, number>();
  const c = structuredClone(part);
  for (const n of c.nodes) { map.set(n.id, id); n.id = id++; n.x += dx; n.y += dy; }
  for (const e of c.edges) {
    e.id = id++;
    for (const k of ['from', 'to'] as const) {
      const end = e[k];
      e[k] = 'node' in end ? { node: map.get(end.node)! } : { x: end.x + dx, y: end.y + dy };
    }
  }
  d.nodes.push(...c.nodes);
  d.edges.push(...c.edges);
  return [...c.nodes.map((n) => n.id), ...c.edges.map((e) => e.id)];
}

// ---------------------------------------------------------------- Kleuker-Notation
// Das Modell speichert immer Elmasri/Navathe-Semantik. Kleuker notiert je Kante Maximum und
// Minimum zusammen: 1 (genau eins), C (höchstens eins), N (mindestens eins), NC (beliebig viele).
// Das Minimum ergibt sich aus der Totalität der gegenüberliegenden Kante.

export function kleukerLabel(ix: Index, e: RelationshipEdge): '1' | 'C' | 'N' | 'NC' {
  const total = ix.partner(e)?.total ?? true;
  return e.cardinality === '1' ? (total ? '1' : 'C') : total ? 'N' : 'NC';
}
export function setKleuker(d: Diagram, edgeId: number, label: '1' | 'C' | 'N' | 'NC') {
  const ix = new Index(d);
  const e = d.edges.find((x) => x.id === edgeId) as RelationshipEdge;
  const many = label[0] === 'N';
  if (many !== (e.cardinality !== '1')) e.cardinality = many ? 'n' : '1';
  const p = ix.partner(e);
  if (p) p.total = label === '1' || label === 'N';
}
/** Beziehungen, die in Kleuker-Notation nicht darstellbar sind */
export function nonBinary(d: Diagram): RelationshipNode[] {
  const ix = new Index(d);
  return d.nodes.filter((n): n is RelationshipNode => n.kind === 'relationship' && ix.relationshipEdgesOf(n.id).length !== 2);
}

export type { GeneralizationNode };
