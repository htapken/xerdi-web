import type { Domain } from '../model/types';
import type { Action, Column, ForeignKey, Relation, Schema } from './er2rel';

/**
 * SQL-Dialekte des ursprünglichen XERDi. Die Ausgabe entspricht zeichengenau den XSLT-Stylesheets
 * des Originals (siehe tests/parity.test.ts), auch dort, wo heutige Systeme mehr könnten.
 * Für aktuelle Datenbanken gibt es die Dialekte in sqlModern.ts.
 */
export interface SqlOptions { delimited?: boolean }

interface Ctx { q: (id: string) => string; lit: (s: string) => string; schema: Schema }
interface Spec {
  type: (d: Domain) => string;
  /** Text anstelle der Auto-Nummerierung, inklusive führendem Leerzeichen */
  auto: string;
  onDelete: (a: Action) => string;
  onUpdate: (a: Action) => string;
  columnComment?: (c: Ctx, s: string) => string;
  afterTable?: (c: Ctx, r: Relation) => string;
  tableOptions?: (c: Ctx, r: Relation) => string;
  afterForeignKey?: (c: Ctx, cols: string) => string;
  footer?: (s: Schema) => string;
  post?: (sql: string) => string;
}

const N = (d: Domain, p: string) => Number(d.params[p] ?? 0);
const B = (d: Domain, p: string) => d.params[p] === true;
const clamp = (lo: number, v: number, hi = Infinity) => Math.max(lo, Math.min(hi, v));
/** Dezimalstellen, die eine vorzeichenbehaftete Ganzzahl mit p Bit benötigt */
export const digits = (p: number) => Math.ceil(Math.log(2 ** (p - 1)) / Math.log(10));
const nat = (d: Domain) => (B(d, 'national') ? 'N' : '');
const tz = (d: Domain) => (B(d, 'withTimezone') ? ' WITH TIME ZONE' : '');

const ACTION: Record<Action, string> = { cascade: 'CASCADE', setNull: 'SET NULL', noAction: 'NO ACTION' };
const onDel = (m: Partial<Record<Action, Action>> = {}) => (a: Action) => ` ON DELETE ${ACTION[m[a] ?? a]}`;
const onUpd = (m: Partial<Record<Action, Action>> = {}) => (a: Action) => ` ON UPDATE ${ACTION[m[a] ?? a]}`;

function iso(d: Domain): string {
  switch (d.datatype) {
    case 'char': return `${nat(d)}CHAR(${clamp(1, N(d, 'length'))})`;
    case 'varchar': return `${nat(d)}CHAR VARYING(${clamp(1, N(d, 'length'))})`;
    case 'integer': return 'INT';
    case 'decimal': return `DECIMAL(${clamp(1, N(d, 'totalDigits'))},${clamp(0, N(d, 'fractionDigits'), N(d, 'totalDigits'))})`;
    case 'float': return `FLOAT(${clamp(1, N(d, 'precision'))})`;
    case 'date': return 'DATE';
    case 'time': return `TIME(${clamp(0, N(d, 'fractionDigits'))})${tz(d)}`;
    case 'timestamp': return `TIMESTAMP(${clamp(0, N(d, 'fractionDigits'))})${tz(d)}`;
    case 'yearMonthInterval': return 'INTERVAL YEAR TO MONTH';
    case 'dayTimeInterval': return `INTERVAL DAY TO SECOND(${clamp(0, N(d, 'fractionDigits'))})`;
    case 'boolean': return 'BOOLEAN';
    case 'binary': return `BLOB(${clamp(1, N(d, 'size'))})`;
  }
}

const mysqlInt = (d: Domain, max: number) => {
  const p = N(d, 'precision');
  return p <= 8 ? 'TINYINT' : p <= 16 ? 'SMALLINT' : p <= 24 ? 'MEDIUMINT' : p <= 32 ? 'INT' : p <= 64 ? 'BIGINT' : `DECIMAL(${clamp(1, digits(p), max)})`;
};
const mysqlDecimal = (d: Domain, max: number) =>
  `DECIMAL(${clamp(1, N(d, 'totalDigits'), max)},${clamp(0, N(d, 'fractionDigits'), Math.min(30, N(d, 'totalDigits') - 1))})`;
const lob = (n: number, kind: string) => (n <= 65535 ? kind : n <= 16777215 ? `MEDIUM${kind}` : `LONG${kind}`);

function mysql50(d: Domain): string {
  switch (d.datatype) {
    case 'char': case 'varchar': {
      const l = N(d, 'length');
      return l <= 255 ? `${nat(d)}CHAR${d.datatype === 'varchar' ? ' VARYING' : ''}(${clamp(0, l)})` : lob(l, 'TEXT');
    }
    case 'integer': return mysqlInt(d, 64);
    case 'decimal': return mysqlDecimal(d, 64);
    case 'float': return N(d, 'precision') <= 24 ? 'FLOAT' : 'DOUBLE';
    case 'date': return 'DATE';
    case 'time': return 'TIME';
    case 'timestamp': return 'DATETIME';
    case 'yearMonthInterval': return 'INT';
    case 'dayTimeInterval': return 'TIME';
    case 'boolean': return 'BOOLEAN';
    case 'binary': return N(d, 'size') <= 255 ? `VARBINARY(${clamp(0, N(d, 'size'))})` : lob(N(d, 'size'), 'BLOB');
  }
}
const mysql41 = (d: Domain) =>
  d.datatype === 'integer' ? mysqlInt(d, 254) : d.datatype === 'decimal' ? mysqlDecimal(d, 253) : d.datatype === 'binary' ? lob(N(d, 'size'), 'BLOB') : mysql50(d);

function oracle(d: Domain): string {
  switch (d.datatype) {
    case 'char': return nat(d) + (N(d, 'length') <= 1000 ? `CHAR(${clamp(1, N(d, 'length'))} CHAR)` : 'CLOB');
    case 'varchar': return nat(d) + (N(d, 'length') <= 2000 ? `VARCHAR2(${clamp(1, N(d, 'length'))} CHAR)` : 'CLOB');
    case 'integer': return `NUMBER(${clamp(1, digits(N(d, 'precision')), 38)})`;
    case 'decimal': return `NUMBER(${clamp(1, N(d, 'totalDigits'), 38)},${clamp(-84, N(d, 'fractionDigits'), 127)})`;
    case 'float': return `FLOAT(${clamp(1, N(d, 'precision'), 126)})`;
    case 'date': return 'DATE';
    case 'time': case 'timestamp': return `TIMESTAMP(${clamp(0, N(d, 'fractionDigits'), 9)})${tz(d)}`;
    case 'yearMonthInterval': return 'INTERVAL YEAR TO MONTH';
    case 'dayTimeInterval': return `INTERVAL DAY TO SECOND(${clamp(0, N(d, 'fractionDigits'), 9)})`;
    case 'boolean': return 'NUMBER(1)';
    case 'binary': return N(d, 'size') <= 2000 ? `RAW(${clamp(1, N(d, 'size'))})` : 'BLOB';
  }
}

function db2(d: Domain): string {
  const l = N(d, 'length');
  const big = (type: string, max: number, logged: number) => `${type}(${Math.min(max, l)})${l > logged ? ' NOT LOGGED' : ''}`;
  const chars = (type: string, max: number, gType: string, gMax: number) => (B(d, 'national')
    ? (l <= gMax ? `${gType}(${clamp(1, l)})` : big('DBCLOB', 1073741823, 536870912))
    : (l <= max ? `${type}(${clamp(1, l)})` : big('CLOB', 2147483647, 1073741824)));
  switch (d.datatype) {
    case 'char': return chars('CHAR', 254, 'GRAPHIC', 127);
    case 'varchar': return chars('VARCHAR', 32672, 'VARGRAPHIC', 16336);
    case 'integer': { const p = N(d, 'precision'); return p <= 16 ? 'SMALLINT' : p <= 32 ? 'INTEGER' : p <= 64 ? 'BIGINT' : `DECIMAL(${clamp(1, digits(p), 31)})`; }
    case 'decimal': return `DECIMAL(${clamp(1, N(d, 'totalDigits'), 31)},${clamp(0, N(d, 'fractionDigits'), Math.min(31, N(d, 'totalDigits')))})`;
    case 'float': return N(d, 'precision') <= 24 ? 'REAL' : 'DOUBLE';
    case 'date': return 'DATE';
    case 'time': return 'TIME';
    case 'timestamp': return 'TIMESTAMP';
    case 'yearMonthInterval': case 'dayTimeInterval': return 'INTEGER';
    case 'boolean': return 'DECIMAL(1)';
    // Das Original wertet hier einen nicht vorhandenen Parameter aus und landet stets beim Maximum.
    case 'binary': return 'BLOB(2147483647)';
  }
}

const mssql = (is2000: boolean) => (d: Domain): string => {
  const l = N(d, 'length'), n = nat(d);
  switch (d.datatype) {
    case 'char': return l <= (n ? 4000 : 8000) ? `${n}CHAR(${clamp(1, l)})` : is2000 ? `${n}TEXT` : `${n}VARCHAR(MAX)`;
    case 'varchar': return l <= 8000 ? `${n}VARCHAR(${clamp(1, l)})` : is2000 ? `${n}TEXT` : `${n}VARCHAR(MAX)`;
    case 'integer': { const p = N(d, 'precision'); return p <= 16 ? 'SMALLINT' : p <= 32 ? 'INT' : p <= 64 ? 'BIGINT' : `DECIMAL(${clamp(1, digits(p), 38)})`; }
    case 'decimal': return `DECIMAL(${clamp(1, N(d, 'totalDigits'), 38)},${clamp(0, N(d, 'fractionDigits'), Math.min(38, N(d, 'totalDigits')))})`;
    case 'float': return N(d, 'precision') <= 24 ? 'REAL' : 'DOUBLE';
    case 'date': return 'SMALLDATETIME';
    case 'time': case 'timestamp': return 'DATETIME';
    case 'yearMonthInterval': case 'dayTimeInterval': return 'INT';
    case 'boolean': return 'BIT';
    case 'binary': return is2000 ? 'IMAGE' : 'VARBINARY(MAX)';
  }
};

const IDENTITY = ' GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1)';
const commentsOn = ({ q, lit }: Ctx, r: Relation) => {
  const c = [
    ...(r.comment ? [`COMMENT ON TABLE ${q(r.name)} IS ${lit(r.comment)};`] : []),
    ...r.columns.filter((x) => x.comment).map((x) => `COMMENT ON COLUMN ${q(r.name)}.${q(x.name)} IS ${lit(x.comment!)};`),
  ];
  return c.length ? '\n\n' + c.join('\n') : '';
};
const byteNote = (s: Schema) =>
  s.relations.some((r) => r.columns.some((c) => (c.domain.datatype === 'char' || c.domain.datatype === 'varchar') && !B(c.domain, 'national')))
    ? '\n\n-- The length of character string columns are specified as the maximum number of bytes in the string.\n-- Depending on the character set this can differ from the number of characters.'
    : '';

const ISO1999: Spec = {
  type: iso, auto: ' /* AUTO KEY */', onDelete: onDel(), onUpdate: onUpd(),
  footer: (s) => (s.relations.some((r) => r.columns.some((c) => c.autoNumber))
    ? '\n\n-- There should be some auto key columns created. Unfortunately auto key columns are not supported by SQL:1999.' : ''),
};
const MYSQL50: Spec = {
  type: mysql50, auto: ' AUTO_INCREMENT', onDelete: onDel(), onUpdate: onUpd(),
  columnComment: ({ lit }, s) => ` COMMENT ${lit(s)}`,
  tableOptions: ({ lit }, r) => ' ENGINE = InnoDB' + (r.comment ? ` COMMENT = ${lit(r.comment)}` : ''),
  footer: (s) => (s.relations.some((r) => r.columns.some((c) => checks(c.domain)))
    ? '\n\n-- There were some check constraints created. Unfortunately check constraints are ignored by this version of MySQL.' : ''),
  post: (sql) => sql.replace(/"/g, '`'),
};

const SPECS = {
  'sql-1999': ISO1999,
  'sql-2003': { ...ISO1999, auto: IDENTITY, footer: undefined },
  'mysql-4.1': { ...MYSQL50, type: mysql41, afterForeignKey: (_: Ctx, cols: string) => `,\n    ADD INDEX (${cols})` },
  'mysql-5.0': MYSQL50,
  'oracle-9i': {
    type: oracle, auto: ' ',
    onDelete: (a: Action) => (a === 'noAction' ? ' ' : ` ON DELETE ${ACTION[a]}`), onUpdate: () => '',
    afterTable: (c: Ctx, r: Relation) => r.columns.filter((x) => x.autoNumber).map((x) => {
      const seq = c.q(`${r.name}_Sequence`);
      return `\n\n-- Create an auto key generator for column ${c.q(x.name)}\nCREATE SEQUENCE ${seq} START WITH 1 INCREMENT BY 1;\n` +
        `CREATE TRIGGER ${c.q(`${r.name}_Trigger`)} BEFORE INSERT ON ${c.q(r.name)} FOR EACH ROW\nBEGIN\n` +
        `    SELECT ${seq}.NEXTVAL INTO :new.${c.q(x.name)} FROM DUAL;\nEND;\n/`;
    }).join('') + commentsOn(c, r),
  },
  'db2-8': { type: db2, auto: IDENTITY, onDelete: onDel(), onUpdate: onUpd({ cascade: 'noAction', setNull: 'noAction' }), afterTable: commentsOn, footer: byteNote },
  'mssql-2000': { type: mssql(true), auto: ' IDENTITY(1,1)', onDelete: onDel({ setNull: 'noAction' }), onUpdate: onUpd({ setNull: 'noAction' }), footer: byteNote },
  'mssql-2005': { type: mssql(false), auto: ' IDENTITY(1,1)', onDelete: onDel(), onUpdate: onUpd(), footer: byteNote },
  'postgres-9.4': ISO1999,
} satisfies Record<string, Spec>;

export type LegacyDialect = keyof typeof SPECS;

function checks(d: Domain) { return d.minimum !== undefined || d.maximum !== undefined || d.pattern !== undefined || d.enumeration.length > 0; }

export function checkText(d: Domain, name: string, lit: (s: string) => string): string {
  const a = [
    ...(d.minimum !== undefined ? [`${name} >= ${lit(d.minimum)}`] : []),
    ...(d.maximum !== undefined ? [`${name} <= ${lit(d.maximum)}`] : []),
    ...(d.pattern !== undefined ? [`${name} LIKE ${lit(d.pattern)}`] : []),
  ];
  if (d.enumeration.length) {
    const e = d.enumeration.map((v) => `${name} = ${lit(v)}`).join(' OR ');
    a.push(a.length && d.enumeration.length > 1 ? `(${e})` : e);
  }
  return a.join(' AND ');
}

export function legacySql(schema: Schema, dialect: LegacyDialect, { delimited = false }: SqlOptions = {}): string {
  const spec: Spec = SPECS[dialect];
  const q = (s: string) => (delimited || s.includes(' ') ? `"${s}"` : s);
  const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const ctx: Ctx = { q, lit, schema };
  const relById = new Map(schema.relations.map((r) => [r.id, r]));
  const names = (r: Relation, ids: number[]) => ids.map((i) => q(r.columns.find((c) => c.id === i)!.name)).join(', ');

  const col = (c: Column) => {
    const check = checks(c.domain) ? ` CHECK (${checkText(c.domain, q(c.name), lit)})` : '';
    return q(c.name) + ' ' + spec.type(c.domain) + (c.domain.default !== undefined ? ` DEFAULT ${lit(c.domain.default)}` : '') +
      (c.autoNumber ? spec.auto : '') + (c.comment && spec.columnComment ? spec.columnComment(ctx, c.comment) : '') +
      (c.domain.notNull ? ' NOT NULL' : '') + check;
  };
  const table = (r: Relation) => {
    const lines = [
      ...r.columns.map(col),
      r.primaryKey.length ? `PRIMARY KEY (${names(r, r.primaryKey)})` : '/* PRIMARY KEY is needed for this table */',
      ...r.unique.map((u) => `UNIQUE (${names(r, u)})`),
    ];
    return `\n\nCREATE TABLE ${q(r.name)} (\n${lines.map((l) => '    ' + l).join(',\n')}\n)` + (spec.tableOptions?.(ctx, r) ?? '') + ';' + (spec.afterTable?.(ctx, r) ?? '');
  };
  const foreign = (r: Relation, f: ForeignKey) => {
    const ref = relById.get(f.references)!, cols = names(r, f.columns);
    return '\n\n' + (f.columns.length
      ? `ALTER TABLE ${q(r.name)}\n    ADD FOREIGN KEY (${cols}) REFERENCES ${q(ref.name)} (${names(ref, ref.primaryKey)})${spec.onDelete(f.onDelete)}${spec.onUpdate(f.onUpdate)}`
      : `-- FOREIGN KEY for table ${q(r.name)} could not be created because referenced table ${q(ref.name)} has no primary key`) +
      (spec.afterForeignKey?.(ctx, cols) ?? '') + ';';
  };
  const sql = `-- SQL script for ${q(schema.name)}` + schema.relations.map(table).join('') +
    schema.relations.flatMap((r) => r.foreignKeys.map((f) => foreign(r, f))).join('') + (spec.footer?.(schema) ?? '');
  return spec.post ? spec.post(sql) : sql;
}
