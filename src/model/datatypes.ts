import type { DatatypeName, Domain } from './types';

export interface ParamSpec { name: string; type: 'integer' | 'boolean'; default: number | boolean; min?: number }
type Facet = 'minimum' | 'maximum' | 'pattern' | 'enumeration';
interface Spec { params: ParamSpec[]; facets: Facet[] }

const int = (name: string, def: number, min = 1): ParamSpec => ({ name, type: 'integer', default: def, min });
const bool = (name: string): ParamSpec => ({ name, type: 'boolean', default: false });
const RANGE: Facet[] = ['minimum', 'maximum', 'enumeration'];
const TEXT: Facet[] = ['pattern', 'enumeration'];

/** Datentypen, Parameter und Einschränkungen gemäß Datatypes.xsd des Originals. */
export const DATATYPES: Record<DatatypeName, Spec> = {
  char: { params: [int('length', 1), bool('national')], facets: TEXT },
  varchar: { params: [int('length', 1), bool('national')], facets: TEXT },
  integer: { params: [int('precision', 32)], facets: RANGE },
  decimal: { params: [int('totalDigits', 10), int('fractionDigits', 2, 0)], facets: RANGE },
  float: { params: [int('precision', 24)], facets: RANGE },
  date: { params: [], facets: RANGE },
  time: { params: [int('fractionDigits', 0, 0), bool('withTimezone')], facets: RANGE },
  timestamp: { params: [int('fractionDigits', 6, 0), bool('withTimezone')], facets: RANGE },
  yearMonthInterval: { params: [], facets: RANGE },
  dayTimeInterval: { params: [int('fractionDigits', 0, 0)], facets: RANGE },
  boolean: { params: [], facets: [] },
  binary: { params: [int('size', 1)], facets: [] },
};
export const DATATYPE_NAMES = Object.keys(DATATYPES) as DatatypeName[];

export function defaultParams(t: DatatypeName): Domain['params'] {
  return Object.fromEntries(DATATYPES[t].params.map((p) => [p.name, p.default]));
}
/** Standarddomäne neuer Attribute, wie im Original: char(1). */
export function newDomain(datatype: DatatypeName = 'char'): Domain {
  return { datatype, params: defaultParams(datatype), notNull: false, enumeration: [] };
}
/** Wechselt den Datentyp und verwirft alles, was dort nicht erlaubt ist. */
export function changeDatatype(d: Domain, datatype: DatatypeName): Domain {
  const { params, facets } = DATATYPES[datatype];
  const next: Domain = { datatype, notNull: d.notNull, default: d.default, enumeration: [], params: {} };
  for (const p of params) next.params[p.name] = d.params[p.name] ?? p.default;
  if (facets.includes('minimum')) next.minimum = d.minimum;
  if (facets.includes('maximum')) next.maximum = d.maximum;
  if (facets.includes('pattern')) next.pattern = d.pattern;
  if (facets.includes('enumeration')) next.enumeration = d.enumeration;
  return next;
}
/** Kurzform zur Anzeige, z. B. varchar(40) */
export function domainLabel(d: Domain): string {
  const nums = DATATYPES[d.datatype].params.filter((p) => p.type === 'integer').map((p) => d.params[p.name]);
  return d.datatype + (nums.length ? `(${nums.join(',')})` : '') + (d.notNull ? ' NOT NULL' : '');
}
