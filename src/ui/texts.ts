import { tr } from '../i18n';
import type { DatatypeName, EdgeKind, NodeKind, Notation, Transform } from '../model/types';
import type { ProblemCode } from '../model/validate';

export const kindName = (k: NodeKind | EdgeKind): string => ({
  entity: tr('Entität', 'Entity'), relationship: tr('Beziehung', 'Relationship'), attribute: tr('Attribut', 'Attribute'), generalization: tr('Generalisierung', 'Generalization'), category: tr('Kategorie (Union-Typ)', 'Category (union type)'),
  attributeEdge: tr('Attributkante', 'Attribute edge'), relationshipEdge: tr('Beziehungskante', 'Relationship edge'),
  generalizationEdge: tr('Generalisierungskante', 'Generalization edge'), specializationEdge: tr('Spezialisierungskante', 'Specialization edge'),
  categoryEdge: tr('Kategoriekante', 'Category edge'), unionEdge: tr('Kante zur Superentität', 'Edge to super entity'),
}[k]);
export const notationName = (n: Notation) => [tr('Elmasri/Navathe', 'Elmasri/Navathe'), 'Chen', tr('Krähenfuß', 'Crow’s foot')][n];
export const datatypeName = (t: DatatypeName): string => ({
  char: tr('Zeichenkette fester Länge', 'Fixed-length string'), varchar: tr('Zeichenkette variabler Länge', 'Variable-length string'), integer: tr('Ganzzahl', 'Integer'),
  decimal: tr('Festkommazahl', 'Fixed-point number'), float: tr('Gleitkommazahl', 'Floating-point number'), date: tr('Datum', 'Date'), time: tr('Uhrzeit', 'Time'),
  timestamp: tr('Zeitstempel', 'Timestamp'), yearMonthInterval: tr('Jahr/Monat-Intervall', 'Year–month interval'), dayTimeInterval: tr('Tag/Zeit-Intervall', 'Day–time interval'),
  boolean: tr('Boolescher Wert', 'Boolean'), binary: tr('Binärdaten', 'Binary data'),
}[t]);
export const paramName = (p: string): string => ({
  length: tr('Länge', 'Length'), national: tr('Nationaler Zeichensatz', 'National character set'), precision: tr('Größe in Bit', 'Size in bits'),
  totalDigits: tr('Gesamtstellen', 'Total digits'), fractionDigits: tr('Nachkommastellen', 'Fraction digits'), withTimezone: tr('Mit Zeitzone', 'With time zone'), size: tr('Größe in Byte', 'Size in bytes'),
}[p] ?? p);
export const transformName = (t: Transform): string => ({
  auto: tr('Automatisch', 'Automatic'), 1: tr('1 · Super- und Subentitäten', '1 · Super and sub entities'), 2: tr('2 · Nur Subentitäten', '2 · Sub entities only'),
  3: tr('3 · Nur Superentität, ein Typ-Attribut', '3 · Super entity, one type attribute'), 4: tr('4 · Nur Superentität, boolesche Attribute', '4 · Super entity, Boolean flags'),
}[t]);
export const transformHelp = (t: Transform): string => ({
  auto: tr('Disjunkte Generalisierungen werden nach Option 3 aufgelöst, überlappende nach Option 4.', 'Disjoint generalizations use option 3, overlapping ones option 4.'),
  1: tr('Jede Subentität wird schwach und über die Beziehung „is“ von der Superentität identifiziert.', 'Each sub entity becomes weak and is identified by the super entity through “is”.'),
  2: tr('Die Superentität entfällt. Ihre Attribute und Beziehungen erhält jede Subentität. Nur für totale Generalisierungen verlustfrei.', 'The super entity is removed. Each sub entity receives its attributes and relationships. Lossless only for total generalizations.'),
  3: tr('Die Subentitäten gehen in der Superentität auf. „type“ nennt die Subentität. Nur für disjunkte Generalisierungen geeignet.', 'Sub entities are merged into the super entity; “type” names the sub entity. Suitable for disjoint generalizations only.'),
  4: tr('Die Subentitäten gehen in der Superentität auf. Je Subentität entsteht ein boolesches Attribut.', 'Sub entities are merged into the super entity, with one Boolean attribute per sub entity.'),
}[t]);
export const problemText = (c: ProblemCode): string => ({
  NoAttributes: tr('Keine Attribute vorhanden.', 'No attributes in place.'),
  NoIdentifyingRelationship: tr('Keine identifizierende Beziehung vorhanden.', 'No identifying relationship in place.'),
  TooManyIdentifyingRelationships: tr('Mehr als eine identifizierende Beziehung vorhanden.', 'More than one identifying relationship in place.'),
  IdentifyingEdgeNotTotal: tr('Die Kante zur identifizierenden Beziehung ist nicht total.', 'The edge to the identifying relationship is not total.'),
  InvalidCardinality: tr('Ungültige Kardinalität für eine identifizierende Beziehung: Auf der Seite der starken Entität muss 1 stehen.', 'Invalid cardinality for an identifying relationship: the strong entity’s side must be 1.'),
  NotBetweenTwoEntities: tr('Eine Beziehung muss mindestens mit zwei Entitäten verbunden sein.', 'A relationship must connect at least two entities.'),
  TooManyConnections: tr('Zu viele Verbindungen für eine identifizierende Beziehung, es müssen genau zwei sein.', 'Too many connections for an identifying relationship, exactly two are required.'),
  OneStrongEntityNeeded: tr('Es wird eine Verbindung zu einer starken Entität benötigt.', 'A connection to a strong entity is required.'),
  OneWeakEntityNeeded: tr('Es wird eine Verbindung zu einer schwachen Entität benötigt.', 'A connection to a weak entity is required.'),
  NotDocked: tr('Das Attribut gehört zu keiner Entität, keiner Beziehung und keinem anderen Attribut.', 'The attribute belongs to no entity, relationship or other attribute.'),
  IncompleteGeneralization: tr('Unvollständige Generalisierung: Superentität oder Subentität fehlt.', 'Incomplete generalization: super or sub entity is missing.'),
  IncompleteCategory: tr('Unvollständige Kategorie: Sie braucht eine Subentität und mindestens zwei Superentitäten.', 'Incomplete category: it needs a sub entity and at least two super entities.'),
  NoSharedKey: tr('Die Superentitäten haben keinen gleich aufgebauten Primärschlüssel. Bei der Überführung entsteht ein Surrogatschlüssel.', 'The super entities do not have primary keys of the same structure. The mapping will use a surrogate key.'),
  ForeignDefiningAttribute: tr('Das definierende Attribut gehört nicht zur Superentität.', 'The defining attribute does not belong to the super entity.'),
  OverlappingByAttribute: tr('Ein einwertiges definierendes Attribut ergibt immer disjunkte Subentitäten.', 'A single-valued defining attribute always yields disjoint sub entities.'),
  MissingEntity: tr('Eine Verbindung zu einer Entität fehlt.', 'A connection to an entity is missing.'),
  MissingRelationship: tr('Eine Verbindung zu einer Beziehung fehlt.', 'A connection to a relationship is missing.'),
  IncompleteSpecialization: tr('Unvollständige Spezialisierung.', 'Incomplete specialization.'),
}[c]);
/** Überführungsschritte in der Reihenfolge der Ausführung; die Nummern folgen dem Lehrbuch. */
export const stepName = (s: number): string => [
  tr('1: Starke Entitäten', '1: Strong entities'), tr('2: Schwache Entitäten', '2: Weak entities'), tr('3: 1:1-Beziehungen', '3: 1:1 relationships'), tr('4: 1:N-Beziehungen', '4: 1:N relationships'),
  tr('5: M:N-Beziehungen', '5: M:N relationships'), tr('7: n-stellige Beziehungen', '7: n-ary relationships'), tr('6: Mehrwertige Attribute', '6: Multivalued attributes'),
][s - 1];
