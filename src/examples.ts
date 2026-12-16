import { tr } from './i18n';
import { changeDatatype, newDomain } from './model/datatypes';
import type { DatatypeName, Diagram, Domain, Transform } from './model/types';
import { classicSize } from './render/scene';
import { fit } from './state/actions';
import { newDoc, openDoc } from './state/store';

type Opt = { key?: boolean; multi?: boolean; derived?: boolean; notNull?: boolean; type?: [DatatypeName, Domain['params']?]; on?: string };
/** Kleine Beschreibungssprache für Beispieldiagramme; Koordinaten sind Mittelpunkte. */
function builder(name: string, description = '') {
  const d: Diagram = { name, description, notation: 0, nodes: [], edges: [], rules: [] };
  const ids = new Map<string, number>();
  let id = 0;
  const at = (k: string) => { const i = ids.get(k); if (!i) throw new Error(k); return i; };
  const add = (key: string, n: Record<string, unknown>, x: number, y: number) => {
    const node = { id: ++id, x: 0, y: 0, ...n } as Diagram['nodes'][number], s = classicSize(node);
    node.x = Math.round(x - s.w / 2); node.y = Math.round(y - s.h / 2);
    d.nodes.push(node); ids.set(key, node.id);
    return node.id;
  };
  const b = {
    entity: (n: string, x: number, y: number, weak = false, desc = '') => { add(n, { kind: 'entity', name: n, weak, description: desc }, x, y); return b; },
    rel: (n: string, x: number, y: number, parts: [string, string, boolean?][], identifying = false) => {
      const r = add(n, { kind: 'relationship', name: n, identifying, description: '' }, x, y);
      for (const [e, cardinality, total = false] of parts) d.edges.push({ id: ++id, kind: 'relationshipEdge', from: { node: r }, to: { node: at(e) }, cardinality, total });
      return b;
    },
    attr: (owner: string, n: string, x: number, y: number, o: Opt = {}) => {
      const [t, p] = o.type ?? ['varchar', { length: 60 }];
      const base = changeDatatype(newDomain(), t);
      const a = add(`${owner}.${n}`, { kind: 'attribute', name: n, key: o.key ? 'primary' : 'none', derived: !!o.derived, multivalued: !!o.multi, description: '', domain: { ...base, params: { ...base.params, ...p }, notNull: !!o.notNull || !!o.key } }, x, y);
      d.edges.push({ id: ++id, kind: 'attributeEdge', from: { node: a }, to: { node: at(owner) } });
      return b;
    },
    gen: (sup: string, subs: string[], x: number, y: number, disjoint: boolean, total: boolean, transform: Transform) => {
      const g = add(`${sup}>`, { kind: 'generalization', disjoint, total, transform }, x, y);
      d.edges.push({ id: ++id, kind: 'generalizationEdge', from: { node: g }, to: { node: at(sup) } });
      for (const s of subs) d.edges.push({ id: ++id, kind: 'specializationEdge', from: { node: g }, to: { node: at(s) }, transform: 'auto' });
      return b;
    },
    rule: (type: 'constraint' | 'derivation', text: string, about?: string) => { d.rules.push({ id: ++id, type, text, ...(about ? { about: at(about) } : {}) }); return b; },
    /** Schafft Platz für die größeren Kästen der Krähenfuß-Notation. */
    below: (y: number, by: number) => { for (const n of d.nodes) if (n.y > y) n.y += by; return b; },
    done: () => d,
  };
  return b;
}
const INT = (precision = 32): Opt['type'] => ['integer', { precision }];
const TEXT = (length: number): Opt['type'] => ['varchar', { length }];
const DATE: Opt['type'] = ['date'];

export function university(): Diagram {
  return builder(tr('Hochschule', 'University'), tr('Studierende, Lehrende und Veranstaltungen mit Generalisierung und schwacher Entität.', 'Students, lecturers and courses, with a generalization and a weak entity.'))
    .entity('Person', 520, 150).attr('Person', 'PersNr', 360, 60, { key: true, type: INT() }).attr('Person', 'Name', 520, 40)
    .attr('Person.Name', tr('Vorname', 'FirstName'), 440, -35, { type: TEXT(50) }).attr('Person.Name', tr('Nachname', 'LastName'), 590, -35, { type: TEXT(50), notNull: true })
    .attr('Person', tr('Telefon', 'Phone'), 690, 70, { multi: true, type: TEXT(20) }).attr('Person', tr('GebDatum', 'BirthDate'), 350, 150, { type: DATE }).attr('Person', tr('Alter', 'Age'), 690, 150, { derived: true, type: INT(16) })
    .entity(tr('Student', 'Student'), 300, 370).attr('Student', 'MatrNr', 140, 310, { type: INT(), notNull: true }).attr('Student', 'Semester', 130, 380, { type: INT(16) })
    .entity(tr('Dozent', 'Lecturer'), 740, 370).attr(tr('Dozent', 'Lecturer'), tr('Fachgebiet', 'Field'), 900, 310).attr(tr('Dozent', 'Lecturer'), tr('Büro', 'Office'), 900, 380, { type: TEXT(10) })
    .gen('Person', ['Student', tr('Dozent', 'Lecturer')], 520, 265, false, true, '1')
    .entity(tr('Veranstaltung', 'Course'), 520, 590).attr(tr('Veranstaltung', 'Course'), tr('Kürzel', 'Code'), 330, 660, { key: true, type: TEXT(8) }).attr(tr('Veranstaltung', 'Course'), tr('Titel', 'Title'), 470, 690, { type: TEXT(100), notNull: true }).attr(tr('Veranstaltung', 'Course'), 'ECTS', 610, 680, { type: ['decimal', { totalDigits: 3, fractionDigits: 1 }] })
    .rel(tr('belegt', 'attends'), 350, 490, [['Student', 'm'], [tr('Veranstaltung', 'Course'), 'n']]).attr(tr('belegt', 'attends'), 'Note', 190, 490, { type: ['decimal', { totalDigits: 2, fractionDigits: 1 }] })
    .rel(tr('hält', 'teaches'), 690, 490, [[tr('Dozent', 'Lecturer'), '1'], [tr('Veranstaltung', 'Course'), 'n', true]])
    .rel(tr('setzt voraus', 'requires'), 250, 590, [[tr('Veranstaltung', 'Course'), 'm'], [tr('Veranstaltung', 'Course'), 'n']])
    .entity(tr('Termin', 'Session'), 960, 590, true).attr(tr('Termin', 'Session'), tr('LfdNr', 'SeqNo'), 900, 680, { key: true, type: INT(16) }).attr(tr('Termin', 'Session'), tr('Raum', 'Room'), 1030, 680, { type: TEXT(10) }).attr(tr('Termin', 'Session'), tr('Beginn', 'Start'), 1080, 510, { type: ['timestamp', { fractionDigits: 0 }] })
    .rel(tr('umfasst', 'comprises'), 760, 590, [[tr('Veranstaltung', 'Course'), '1'], [tr('Termin', 'Session'), 'n', true]], true)
    .rule('constraint', tr('Eine Veranstaltung darf sich nicht selbst voraussetzen.', 'A course must not require itself.'), tr('setzt voraus', 'requires'))
    .rule('derivation', tr('Alter = Jahre zwischen GebDatum und heute', 'Age = years between BirthDate and today'), `Person.${tr('Alter', 'Age')}`)
    .below(200, 75).done();
}
export function supply(): Diagram {
  const L = tr('Lieferant', 'Supplier'), P = tr('Projekt', 'Project'), T = tr('Teil', 'Part'), M = tr('Mitarbeiter', 'Employee'), A = tr('Abteilung', 'Department');
  return builder(tr('Firma', 'Company'), tr('Abteilungen und Projekte mit dreistelliger Beziehung.', 'Departments and projects with a ternary relationship.'))
    .entity(M, 260, 120).attr(M, 'PersNr', 110, 50, { key: true, type: INT() }).attr(M, 'Name', 260, 30, { notNull: true }).attr(M, tr('Gehalt', 'Salary'), 100, 130, { type: ['decimal', { totalDigits: 8, fractionDigits: 2 }] })
    .entity(A, 720, 120).attr(A, tr('AbtNr', 'DeptNo'), 720, 30, { key: true, type: INT(16) }).attr(A, tr('Bezeichnung', 'Label'), 880, 60, { notNull: true }).attr(A, tr('Standort', 'Site'), 890, 140, { multi: true })
    .rel(tr('arbeitet in', 'works in'), 490, 80, [[M, 'n', true], [A, '1']]).rel(tr('leitet', 'manages'), 490, 165, [[M, '1'], [A, '1', true]]).attr(tr('leitet', 'manages'), tr('seit', 'since'), 490, 240, { type: DATE })
    .entity(P, 260, 380).attr(P, tr('ProjNr', 'ProjNo'), 110, 350, { key: true, type: INT() }).attr(P, tr('Titel', 'Title'), 110, 420, { notNull: true })
    .rel(tr('bearbeitet', 'works on'), 260, 250, [[M, 'm'], [P, 'n']]).attr(tr('bearbeitet', 'works on'), tr('Stunden', 'Hours'), 110, 230, { type: ['decimal', { totalDigits: 5, fractionDigits: 1 }] })
    .entity(L, 720, 380).attr(L, tr('LiefNr', 'SuppNo'), 880, 340, { key: true, type: INT() }).attr(L, tr('Firmenname', 'Name'), 890, 410, { notNull: true })
    .entity(T, 490, 540).attr(T, tr('TeilNr', 'PartNo'), 380, 620, { key: true, type: INT() }).attr(T, tr('Farbe', 'Colour'), 590, 620, { type: TEXT(20) })
    .rel(tr('liefert', 'supplies'), 490, 400, [[L, 'm'], [P, 'n'], [T, 'n']]).attr(tr('liefert', 'supplies'), tr('Menge', 'Quantity'), 490, 320, { type: INT(), notNull: true })
    .done();
}
const open = (d: Diagram) => { openDoc(newDoc(d)); requestAnimationFrame(() => fit(true)); };
export const EXAMPLES = [
  { title: () => tr('Hochschule (Generalisierung, schwache Entität)', 'University (generalization, weak entity)'), open: () => open(university()) },
  { title: () => tr('Firma (dreistellige Beziehung)', 'Company (ternary relationship)'), open: () => open(supply()) },
];
