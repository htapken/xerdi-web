import type { Diagram } from '../model/types';
import { eliminateGeneralizations } from './eer2er';
import { toRelational, type MapOptions, type Schema } from './er2rel';
import { toSql, type DialectId, type SqlOptions } from './sql';

export type { DialectId } from './sql';
/** db: Kennung für den lokalen Datenbankdienst */
export interface Dialect { id: DialectId; label: string; db?: 'postgres' | 'mysql' | 'mssql' | 'oracle' }

export const DIALECTS: Dialect[] = [
  { id: 'postgresql', label: 'PostgreSQL', db: 'postgres' },
  { id: 'mysql', label: 'MySQL / MariaDB', db: 'mysql' },
  { id: 'oracle', label: 'Oracle Database', db: 'oracle' },
  { id: 'mssql', label: 'Microsoft SQL Server', db: 'mssql' },
  { id: 'sqlite', label: 'SQLite' },
];

/** Diagramm → relationales Schema → SQL in einem Schritt. Generalisierungen werden vorher aufgelöst. */
export function generate(d: Diagram, dialect: DialectId, map: MapOptions = { lastStep: 7, autoKeys: false, strict: false, skipDerived: false }, sql: SqlOptions = { delimited: false }): { schema: Schema; sql: string } {
  const schema = toRelational(eliminateGeneralizations(d), { ...map, foldCase: true, exactKeys: true });
  return { schema, sql: toSql(schema, dialect, sql) };
}
