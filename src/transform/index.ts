import type { Diagram } from '../model/types';
import { eliminateGeneralizations } from './eer2er';
import { toRelational, type MapOptions, type Schema } from './er2rel';
import { legacySql, type LegacyDialect, type SqlOptions } from './sql';
import { modernSql, type ModernDialect } from './sqlModern';

export type DialectId = `modern:${ModernDialect}` | `legacy:${LegacyDialect}`;
export interface Dialect { id: DialectId; label: string; modern: boolean; db?: 'postgres' | 'mysql' | 'mssql' | 'oracle' }

export const DIALECTS: Dialect[] = [
  { id: 'modern:postgresql', label: 'PostgreSQL', modern: true, db: 'postgres' },
  { id: 'modern:mysql', label: 'MySQL 8 / MariaDB', modern: true, db: 'mysql' },
  { id: 'modern:sqlite', label: 'SQLite', modern: true },
  { id: 'modern:oracle', label: 'Oracle 12c+', modern: true, db: 'oracle' },
  { id: 'modern:mssql', label: 'SQL Server 2017+', modern: true, db: 'mssql' },
  { id: 'legacy:sql-1999', label: 'ISO SQL:1999', modern: false },
  { id: 'legacy:sql-2003', label: 'ISO SQL:2003', modern: false },
  { id: 'legacy:mysql-4.1', label: 'MySQL 4.1', modern: false, db: 'mysql' },
  { id: 'legacy:mysql-5.0', label: 'MySQL 5.7', modern: false, db: 'mysql' },
  { id: 'legacy:oracle-9i', label: 'Oracle 9i – 12c', modern: false, db: 'oracle' },
  { id: 'legacy:db2-8', label: 'IBM DB2 UDB 8', modern: false },
  { id: 'legacy:mssql-2000', label: 'SQL Server 2000', modern: false, db: 'mssql' },
  { id: 'legacy:mssql-2005', label: 'SQL Server 2005 – 2014', modern: false, db: 'mssql' },
  { id: 'legacy:postgres-9.4', label: 'PostgreSQL 9.4', modern: false, db: 'postgres' },
];

/** Diagramm → relationales Schema → SQL in einem Schritt. Generalisierungen werden vorher aufgelöst. */
export function generate(d: Diagram, dialect: DialectId, map: MapOptions = { lastStep: 7, autoKeys: false, strict: false, skipDerived: false }, sql: SqlOptions = { delimited: false }): { schema: Schema; sql: string } {
  const [family, id] = dialect.split(':') as ['modern' | 'legacy', string];
  const schema = toRelational(eliminateGeneralizations(d), { ...map, foldCase: family === 'modern', exactKeys: family === 'modern' });
  return { schema, sql: family === 'modern' ? modernSql(schema, id as ModernDialect, sql) : legacySql(schema, id as LegacyDialect, sql) };
}
