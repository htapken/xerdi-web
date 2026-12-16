/** 0 = Elmasri/Navathe, 1 = Chen, 2 = Krähenfuß */
export type Notation = 0 | 1 | 2;
export type KeyKind = 'none' | 'candidate' | 'primary';
export type Transform = 'auto' | '1' | '2' | '3' | '4';

export type DatatypeName =
  | 'char' | 'varchar' | 'integer' | 'decimal' | 'float' | 'date' | 'time' | 'timestamp'
  | 'yearMonthInterval' | 'dayTimeInterval' | 'boolean' | 'binary';

export interface Domain {
  datatype: DatatypeName;
  params: Record<string, number | boolean>;
  notNull: boolean;
  minimum?: string;
  maximum?: string;
  pattern?: string;
  enumeration: string[];
  default?: string;
}

interface NodeBase {
  id: number;
  /** linke obere Ecke in Pixeln bei 100 % Zoom (50 px = 1 XERDi-Einheit) */
  x: number;
  y: number;
  fg?: string;
  bg?: string;
}
export interface EntityNode extends NodeBase { kind: 'entity'; name: string; weak: boolean; description: string }
export interface RelationshipNode extends NodeBase { kind: 'relationship'; name: string; identifying: boolean; description: string }
export interface AttributeNode extends NodeBase {
  kind: 'attribute'; name: string; key: KeyKind; derived: boolean; multivalued: boolean; domain: Domain; description: string;
}
export interface GeneralizationNode extends NodeBase {
  kind: 'generalization'; disjoint: boolean; total: boolean; transform: Transform;
  /** definierendes Attribut der Superentität; die Prädikate der Subentitäten sind dann dessen Werte */
  attribute?: number;
}
/** Kategorie (Union-Typ): Teilmenge der Vereinigung mehrerer Superentitäten */
export interface CategoryNode extends NodeBase {
  kind: 'category'; total: boolean;
  /** Alle Superentitäten haben denselben Schlüssel; die Kategorie übernimmt ihn statt eines Surrogatschlüssels. */
  sharedKey: boolean;
}
export type DNode = EntityNode | RelationshipNode | AttributeNode | GeneralizationNode | CategoryNode;
export type NodeKind = DNode['kind'];

export type End = { node: number } | { x: number; y: number };
export type EndKey = 'from' | 'to';
interface EdgeBase { id: number; from: End; to: End }
/** from = Attribut, to = Besitzer */
export interface AttributeEdge extends EdgeBase { kind: 'attributeEdge' }
/** Enden: Beziehung und Entität in beliebiger Reihenfolge */
export interface RelationshipEdge extends EdgeBase {
  kind: 'relationshipEdge'; cardinality: string; total: boolean;
  role?: string;
  /**
   * (min,max) verfeinert Kardinalität und Totalität: So oft nimmt jede Entität mindestens und höchstens teil.
   * Widerspricht ein Wert der Kardinalität oder Totalität, gelten diese, siehe Index.range.
   */
  min?: number; max?: Max;
}
export type Max = number | 'n';
/** from = Generalisierungspunkt, to = Superentität */
export interface GeneralizationEdge extends EdgeBase { kind: 'generalizationEdge' }
/** from = Superentität oder Generalisierungspunkt, to = Subentität */
export interface SpecializationEdge extends EdgeBase { kind: 'specializationEdge'; transform: Transform; predicate?: string }
/** from = Kategoriepunkt, to = Kategorie (Subentität) */
export interface CategoryEdge extends EdgeBase { kind: 'categoryEdge' }
/** from = Kategoriepunkt, to = eine der Superentitäten */
export interface UnionEdge extends EdgeBase { kind: 'unionEdge'; predicate?: string }
export type DEdge = AttributeEdge | RelationshipEdge | GeneralizationEdge | SpecializationEdge | CategoryEdge | UnionEdge;
export type EdgeKind = DEdge['kind'];

export interface Rule { id: number; type: 'constraint' | 'derivation'; text: string; about?: number }

export interface Diagram {
  name: string;
  description: string;
  notation: Notation;
  /** Elmasri/Navathe: (min,max) an der Entität statt Kardinalität und Doppellinie */
  minmax?: boolean;
  nodes: DNode[];
  edges: DEdge[];
  rules: Rule[];
}

export const UNIT = 50;
