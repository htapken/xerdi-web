import type {
  AttributeEdge, AttributeNode, CategoryEdge, DEdge, Diagram, DNode, EdgeKind, End, EndKey, EntityNode, GeneralizationEdge,
  GeneralizationNode, Max, NodeKind, RelationshipEdge, RelationshipNode, SpecializationEdge, Transform, UnionEdge,
} from './types';
import { newDomain } from './datatypes';

export const emptyDiagram = (name: string): Diagram => ({ name, description: '', notation: 0, nodes: [], edges: [], rules: [] });

export const nodeOf = (e: End): number | undefined => ('node' in e ? e.node : undefined);
/** Attribute, Generalisierungs- und Kategoriepunkte besitzen genau eine eigene Kante (from), die mit ihnen entsteht und verschwindet. */
export const isOwnEdge = (e: DEdge) => e.kind === 'attributeEdge' || e.kind === 'generalizationEdge' || e.kind === 'categoryEdge';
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

  /** (min,max) einer Teilnahme, stets im Einklang mit Kardinalität und Totalität */
  range(e: RelationshipEdge): { min: number; max: Max } {
    const p = this.partner(e), least = e.total ? 1 : 0;
    // Bei binären Beziehungen legt die gegenüberliegende Kardinalität fest, ob das Maximum 1 ist.
    const most: Max = p ? (p.cardinality === '1' ? 1 : 'n') : e.max ?? 'n';
    const max = e.max !== undefined && (e.max === 1) === (most === 1) ? e.max : most;
    const min = e.min !== undefined && e.min > 0 === e.total ? e.min : least;
    return { min: max === 'n' ? min : Math.min(min, max), max };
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
  // ---- Kategorien
  categoryEdge(spot: number): CategoryEdge | undefined {
    return this.edgesAt(spot).find((e): e is CategoryEdge => e.kind === 'categoryEdge');
  }
  /** die Subentität eines Kategoriepunkts */
  categoryOf(spot: number) { const e = this.categoryEdge(spot); return e && nodeOf(e.to); }
  unionEdgesOf(spot: number): UnionEdge[] { return this.edgesAt(spot).filter((e): e is UnionEdge => e.kind === 'unionEdge'); }
  unionOf(spot: number): number[] { return this.unionEdgesOf(spot).flatMap((e) => nodeOf(e.to) ?? []); }
  /** der Kategoriepunkt, dessen Subentität `entity` ist */
  spotOf(entity: number): number | undefined {
    const e = this.edgesAt(entity).find((x) => x.kind === 'categoryEdge' && nodeOf(x.to) === entity);
    return e && nodeOf(e.from);
  }
  /** Primärschlüsselattribute der ersten Superentität, falls alle Superentitäten gleich aufgebaute Schlüssel haben */
  sharedKeyOf(spot: number): number[] | undefined {
    const sup = this.unionOf(spot);
    const shape = (a: number): unknown => (this.isComplex(a) ? this.attributesOf(a).map(shape) : [this.attribute(a).domain.datatype, this.attribute(a).domain.params]);
    const key = (e: number) => this.keyAttributesOf(e);
    if (!sup.length || sup.some((e) => !key(e).length || this.entity(e).weak || this.supersOf(e).length)) return undefined;
    const form = sup.map((e) => JSON.stringify(key(e).map(shape)));
    return form.every((f) => f === form[0]) ? key(sup[0]) : undefined;
  }
  keyAttributesOf(entity: number): number[] { return this.attributesOf(entity).filter((a) => this.attribute(a).key === 'primary' && !this.attribute(a).multivalued); }
  /** definierendes Attribut einer Generalisierung, sofern es zur Superentität gehört */
  definingAttribute(g: GeneralizationNode): AttributeNode | undefined {
    const sup = this.superOfSpot(g.id);
    return g.attribute !== undefined && sup !== undefined && this.kind(g.attribute) === 'attribute' && this.ownerOf(g.attribute) === sup ? this.attribute(g.attribute) : undefined;
  }

  /** true, wenn `sup` (transitiv) Superentität von `sub` ist oder beide gleich sind */
  isAncestor(sup: number, sub: number, seen = new Set<number>()): boolean {
    if (sup === sub) return true;
    if (seen.has(sub)) return false;
    seen.add(sub);
    const spot = this.spotOf(sub);
    return [...this.supersOf(sub), ...(spot === undefined ? [] : this.unionOf(spot))].some((s) => this.isAncestor(sup, s, seen));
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
    case 'categoryEdge':
      return end === 'to' && kind === 'entity' && ix.spotOf(target) === undefined && !ix.unionOf(far!).some((s) => ix.isAncestor(target, s));
    case 'unionEdge': {
      if (end === 'from' || kind !== 'entity' || ix.unionOf(far!).includes(target)) return false;
      const category = ix.categoryOf(far!);
      return category === undefined || !ix.isAncestor(category, target);
    }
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
    case 'category': return { id, kind, x, y, total: false, sharedKey: false };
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
  } else if ((isOwnEdge(e) || e.kind === 'unionEdge') && end === 'from') return false;
  e[end] = target;
  return true;
}

/** Setzt (min,max) einer Teilnahme und gleicht Totalität und gegenüberliegende Kardinalität an. */
export function setRange(d: Diagram, edgeId: number, min: number, max: Max) {
  const e = d.edges.find((x) => x.id === edgeId);
  if (e?.kind !== 'relationshipEdge') return;
  e.max = max === 'n' ? max : Math.max(1, Math.trunc(max));
  e.min = Math.max(0, Math.trunc(min));
  if (e.max !== 'n') e.min = Math.min(e.min, e.max);
  e.total = e.min > 0;
  const p = new Index(d).partner(e);
  if (p && (p.cardinality === '1') !== (e.max === 1)) p.cardinality = e.max === 1 ? '1' : e.cardinality === 'n' ? 'm' : 'n';
}

/** Vertauscht Super- und Subentität einer direkten Spezialisierungskante. */
export function switchDirection(d: Diagram, edgeId: number): boolean {
  const e = d.edges.find((x) => x.id === edgeId);
  if (e?.kind !== 'specializationEdge' || !new Index(d).isDirect(e)) return false;
  [e.from, e.to] = [e.to, e.from];
  return true;
}

/**
 * Löscht Knoten und Kanten. Eigene Kanten (siehe isOwnEdge) und ihr Knoten verschwinden gemeinsam. Andere Kanten gelöschter Knoten bleiben mit freiem Ende erhalten –
 * außer bei `cascade`, dann werden auch sie (samt Attributen) entfernt.
 */
export function remove(d: Diagram, ids: Iterable<number>, centerOf: (id: number) => { x: number; y: number }, cascade = true) {
  const ix = new Index(d);
  const gone = new Set(ids);
  for (const id of [...gone]) {
    const e = d.edges.find((x) => x.id === id);
    if (e && isOwnEdge(e)) gone.add(nodeOf(e.from)!);
  }
  if (cascade) for (const id of [...gone]) if (ix.nodes.has(id)) ix.allAttributesOf(id).forEach((a) => gone.add(a));
  for (const e of d.edges) {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if (f !== undefined && gone.has(f) && (cascade || isOwnEdge(e) || e.kind === 'unionEdge')) gone.add(e.id);
    if (cascade && t !== undefined && gone.has(t)) gone.add(e.id);
    // Die eigene Kante des Kreises bleibt mit freiem Ende, damit die übrigen Entitäten daran nicht verloren gehen.
    if ((e.kind === 'generalizationEdge' || e.kind === 'categoryEdge') && t !== undefined && gone.has(t) && !gone.has(f!)) gone.delete(e.id);
  }
  for (const e of d.edges) for (const k of ['from', 'to'] as const) {
    const n = nodeOf(e[k]);
    if (n !== undefined && gone.has(n) && !gone.has(e.id)) e[k] = centerOf(n);
  }
  d.nodes = d.nodes.filter((n) => !gone.has(n.id));
  d.edges = d.edges.filter((e) => !gone.has(e.id));
  for (const r of d.rules) if (r.about !== undefined && gone.has(r.about)) delete r.about;
  for (const n of d.nodes) if (n.kind === 'generalization' && n.attribute !== undefined && gone.has(n.attribute)) delete n.attribute;
}

/** Ausschnitt eines Diagramms für die Zwischenablage. */
export function extract(d: Diagram, ids: Set<number>, centerOf: (id: number) => { x: number; y: number }): Diagram {
  const nodes = d.nodes.filter((n) => ids.has(n.id));
  const has = new Set(nodes.map((n) => n.id));
  const edges = d.edges.filter((e) => {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if (isOwnEdge(e) || e.kind === 'unionEdge') return has.has(f!);
    return ids.has(e.id) || (f !== undefined && t !== undefined && has.has(f) && has.has(t));
  });
  const c = structuredClone({ ...d, nodes, edges, rules: [] });
  for (const e of c.edges) for (const k of ['from', 'to'] as const) {
    const n = nodeOf(e[k]);
    if (n !== undefined && !has.has(n)) e[k] = centerOf(n);
  }
  for (const n of c.nodes) if (n.kind === 'generalization' && n.attribute !== undefined && !has.has(n.attribute)) delete n.attribute;
  return c;
}

/** Fügt einen Ausschnitt mit neuen IDs ein und liefert diese. */
export function insert(d: Diagram, part: Diagram, dx: number, dy: number): number[] {
  let id = nextId(d);
  const map = new Map<number, number>();
  const c = structuredClone(part);
  for (const n of c.nodes) { map.set(n.id, id); n.id = id++; n.x += dx; n.y += dy; }
  for (const n of c.nodes) if (n.kind === 'generalization' && n.attribute !== undefined) n.attribute = map.get(n.attribute);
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

export type { GeneralizationNode };
