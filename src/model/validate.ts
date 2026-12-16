import { Index, nodeOf } from './ops';
import type { Diagram } from './types';

export type ProblemCode =
  | 'NoAttributes' | 'NoIdentifyingRelationship' | 'TooManyIdentifyingRelationships' | 'IdentifyingEdgeNotTotal' | 'InvalidCardinality'
  | 'NotBetweenTwoEntities' | 'TooManyConnections' | 'OneStrongEntityNeeded' | 'OneWeakEntityNeeded' | 'NotDocked'
  | 'IncompleteCategory' | 'NoSharedKey' | 'ForeignDefiningAttribute' | 'OverlappingByAttribute'
  | 'IncompleteGeneralization' | 'MissingEntity' | 'MissingRelationship' | 'IncompleteSpecialization';
/** 1 = nicht sinnvoll, 2 = fehlende Verbindung, 3 = fehlerhafte Struktur */
export interface Problem { id: number; code: ProblemCode; severity: 1 | 2 | 3 }

const SEVERITY: Record<ProblemCode, 1 | 2 | 3> = {
  NoAttributes: 1, OverlappingByAttribute: 1, IncompleteCategory: 2, NoSharedKey: 3, ForeignDefiningAttribute: 3, NotBetweenTwoEntities: 2, NotDocked: 2, IncompleteGeneralization: 2, MissingEntity: 2, MissingRelationship: 2, IncompleteSpecialization: 2,
  NoIdentifyingRelationship: 3, TooManyIdentifyingRelationships: 3, IdentifyingEdgeNotTotal: 3, InvalidCardinality: 3, TooManyConnections: 3,
  OneStrongEntityNeeded: 3, OneWeakEntityNeeded: 3,
};
const LIMIT = 500;

/** Modellprüfung: die Regeln des Originals, ergänzt um definierende Attribute und Kategorien. */
export function validate(d: Diagram): Problem[] {
  const ix = new Index(d), out: Problem[] = [];
  const add = (id: number, code: ProblemCode) => out.push({ id, code, severity: SEVERITY[code] });
  for (const n of d.nodes) switch (n.kind) {
    case 'entity': {
      if (!n.weak) { if (!ix.attributesOf(n.id).length && !ix.supersOf(n.id).length && ix.spotOf(n.id) === undefined) add(n.id, 'NoAttributes'); break; }
      const own = ix.relationshipEdgesOf(n.id).filter((e) => { const r = ix.relationshipOfEdge(e); return r !== undefined && ix.relationship(r).identifying; });
      if (!own.length) add(n.id, 'NoIdentifyingRelationship');
      else if (own.length > 1) add(n.id, 'TooManyIdentifyingRelationships');
      else {
        if (!own[0].total) add(n.id, 'IdentifyingEdgeNotTotal');
        const p = ix.partner(own[0]);
        if (p && p.cardinality !== '1') add(n.id, 'InvalidCardinality');
      }
      break;
    }
    case 'relationship': {
      const p = ix.participants(n.id);
      if (p.length < 2) { add(n.id, 'NotBetweenTwoEntities'); break; }
      if (!n.identifying) break;
      if (p.length > 2) add(n.id, 'TooManyConnections');
      const weak = p.filter((x) => ix.entity(x.entity).weak);
      // Auch eine schwache Entität darf Eigentümerin sein, wenn sie hier nicht selbst identifiziert wird.
      if (!weak.length) add(n.id, 'OneWeakEntityNeeded');
      if (weak.length === p.length && !p.some((x) => ix.relationshipEdgesOf(x.entity).some((e) => {
        const r = ix.relationshipOfEdge(e);
        return r !== undefined && r !== n.id && ix.relationship(r).identifying;
      }))) add(n.id, 'OneStrongEntityNeeded');
      break;
    }
    case 'attribute': if (ix.parentOf(n.id) === undefined) add(n.id, 'NotDocked'); break;
    case 'generalization': {
      if (ix.superOfSpot(n.id) === undefined || !ix.specEdgesOf(n.id).some((e) => nodeOf(e.to) !== undefined)) { add(n.id, 'IncompleteGeneralization'); break; }
      if (n.attribute === undefined) break;
      const a = ix.definingAttribute(n);
      if (!a) add(n.id, 'ForeignDefiningAttribute');
      // Ein einwertiges Attribut kann nur einen Wert haben und damit nur eine Subentität bestimmen.
      else if (!n.disjoint && !a.multivalued) add(n.id, 'OverlappingByAttribute');
      break;
    }
    case 'category':
      if (ix.categoryOf(n.id) === undefined || ix.unionOf(n.id).length < 2) add(n.id, 'IncompleteCategory');
      else if (n.sharedKey && !ix.sharedKeyOf(n.id)) add(n.id, 'NoSharedKey');
  }
  for (const e of d.edges) {
    if (e.kind === 'relationshipEdge') {
      if (ix.entityOfEdge(e) === undefined) add(e.id, 'MissingEntity');
      if (ix.relationshipOfEdge(e) === undefined) add(e.id, 'MissingRelationship');
    } else if (e.kind === 'specializationEdge' && (nodeOf(e.from) === undefined || nodeOf(e.to) === undefined)) add(e.id, 'IncompleteSpecialization');
    else if (e.kind === 'unionEdge' && nodeOf(e.to) === undefined) add(e.id, 'MissingEntity');
  }
  return out.sort((a, b) => b.severity - a.severity).slice(0, LIMIT);
}
