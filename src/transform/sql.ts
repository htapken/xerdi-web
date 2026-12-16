import type { Domain } from '../model/types';
import type { Column, ForeignKey, Relation, Schema } from './er2rel';

/** delimited: alle Bezeichner in Anführungszeichen setzen */
export interface SqlOptions { delimited?: boolean }
/** Dezimalstellen einer vorzeichenbehafteten Ganzzahl mit p Bit */
export const digits = (p: number) => Math.ceil(Math.log(2 ** (p - 1)) / Math.log(10));

export type DialectId = 'postgresql' | 'mysql' | 'sqlite' | 'oracle' | 'mssql';

const RESERVED = new Set(`ACCESS ADD ALL ALTER ANALYSE ANALYZE AND ANY ARRAY AS ASC ASYMMETRIC AUDIT AUTHORIZATION AUTOINCREMENT BACKUP BEFORE BEGIN BETWEEN
BIGINT BINARY BLOB BOTH BREAK BROWSE BULK BY CALL CASCADE CASE CAST CHANGE CHAR CHARACTER CHECK CHECKPOINT CLOSE CLUSTER CLUSTERED COALESCE COLLATE COLUMN
COMMENT COMMIT COMPRESS COMPUTE CONDITION CONNECT CONSTRAINT CONTAINS CONTINUE CONVERT CREATE CROSS CUBE CURRENT CURRENT_DATE CURRENT_ROLE CURRENT_TIME
CURRENT_TIMESTAMP CURRENT_USER CURSOR DATABASE DATABASES DATE DBCC DEALLOCATE DEC DECIMAL DECLARE DEFAULT DEFERRABLE DELAYED DELETE DENY DESC DESCRIBE
DETERMINISTIC DISK DISTINCT DISTRIBUTED DIV DO DOUBLE DROP DUAL DUMP EACH ELSE ELSEIF EMPTY ENCLOSED END ERRLVL ESCAPE ESCAPED EXCEPT EXCLUSIVE EXEC EXECUTE
EXISTS EXIT EXPLAIN EXTERNAL FALSE FETCH FILE FILLFACTOR FIRST_VALUE FLOAT FOR FORCE FOREIGN FREETEXT FREEZE FROM FULL FULLTEXT FUNCTION GENERATED GET GLOB
GOTO GRANT GROUP GROUPING GROUPS HAVING HOLDLOCK IDENTIFIED IDENTITY IDENTITYCOL IF IGNORE ILIKE IMMEDIATE IN INCREMENT INDEX INDEXED INFILE INITIAL INITIALLY
INNER INOUT INSERT INSTEAD INT INTEGER INTERSECT INTERVAL INTO IS ISNULL ITERATE JOIN KEY KEYS KILL LAG LATERAL LEAD LEADING LEAVE LEFT LEVEL LIKE LIMIT LINEAR
LINENO LINES LOAD LOCALTIME LOCALTIMESTAMP LOCK LONG LONGBLOB LONGTEXT LOOP MATCH MAXEXTENTS MERGE MINUS MLSLABEL MOD MODE MODIFIES MODIFY NATIONAL NATURAL
NOAUDIT NOCHECK NOCOMPRESS NONCLUSTERED NOT NOTNULL NOWAIT NTILE NULL NULLIF NUMBER NUMERIC OF OFF OFFLINE OFFSET OFFSETS ON ONLINE ONLY OPEN OPTIMIZE OPTION
OR ORDER OUT OUTER OUTFILE OVER OVERLAPS PARTITION PCTFREE PERCENT PIVOT PLACING PLAN PRAGMA PRECISION PRIMARY PRINT PRIOR PROC PROCEDURE PUBLIC PURGE RAISE
RAISERROR RANGE RANK RAW READ READS READTEXT REAL RECONFIGURE RECURSIVE REFERENCES REGEXP RELEASE RENAME REPEAT REPLACE REPLICATION REQUIRE RESOURCE RESTORE
RESTRICT RETURN RETURNING REVERT REVOKE RIGHT RLIKE ROLLBACK ROW ROWCOUNT ROWGUIDCOL ROWID ROWNUM ROWS RULE SAVE SCHEMA SCHEMAS SELECT SENSITIVE SEPARATOR
SESSION SESSION_USER SET SETUSER SHARE SHOW SHUTDOWN SIGNAL SIMILAR SIZE SMALLINT SOME SPATIAL SPECIFIC SQL SSL START STARTING STATISTICS STORED STRAIGHT_JOIN
SUCCESSFUL SYMMETRIC SYNONYM SYSDATE SYSTEM SYSTEM_USER TABLE TABLESAMPLE TEMP TEMPORARY TERMINATED TEXTSIZE THEN TO TOP TRAILING TRAN TRANSACTION TRIGGER TRUE
TRUNCATE TRY_CONVERT UID UNDO UNION UNIQUE UNLOCK UNPIVOT UNSIGNED UPDATE UPDATETEXT USAGE USE USER USING VACUUM VALIDATE VALUES VARBINARY VARCHAR VARCHAR2
VARIADIC VARYING VERBOSE VIEW VIRTUAL WAITFOR WHEN WHENEVER WHERE WHILE WINDOW WITH WITHIN WRITE WRITETEXT XOR ZEROFILL`.split(/\s+/));

const N = (d: Domain, p: string) => Number(d.params[p] ?? 0);
const B = (d: Domain, p: string) => d.params[p] === true;
const clamp = (lo: number, v: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sized = (t: string, n: number, max: number, big: string) => (n <= max ? `${t}(${Math.max(1, n)})` : big);
const decimal = (t: string, d: Domain, maxP: number, maxS = maxP) => {
  const p = clamp(1, N(d, 'totalDigits'), maxP);
  return `${t}(${p},${clamp(0, N(d, 'fractionDigits'), Math.min(maxS, p))})`;
};
const ints = (d: Domain, names: [number, string][], wide: string, max: number) => {
  const p = N(d, 'precision');
  return names.find(([b]) => p <= b)?.[1] ?? `${wide}(${clamp(1, digits(p), max)})`;
};

const TYPES: Record<DialectId, (d: Domain) => string> = {
  postgresql(d) {
    const f = Math.min(6, N(d, 'fractionDigits')), tz = B(d, 'withTimezone') ? ' WITH TIME ZONE' : '';
    switch (d.datatype) {
      case 'char': return sized('CHAR', N(d, 'length'), 10485760, 'TEXT');
      case 'varchar': return sized('VARCHAR', N(d, 'length'), 10485760, 'TEXT');
      case 'integer': return ints(d, [[16, 'SMALLINT'], [32, 'INTEGER'], [64, 'BIGINT']], 'NUMERIC', 1000);
      case 'decimal': return decimal('NUMERIC', d, 1000);
      case 'float': return N(d, 'precision') <= 24 ? 'REAL' : 'DOUBLE PRECISION';
      case 'date': return 'DATE';
      case 'time': return `TIME(${f})${tz}`;
      case 'timestamp': return `TIMESTAMP(${f})${tz}`;
      case 'yearMonthInterval': return 'INTERVAL YEAR TO MONTH';
      case 'dayTimeInterval': return `INTERVAL DAY TO SECOND(${f})`;
      case 'boolean': return 'BOOLEAN';
      case 'binary': return 'BYTEA';
    }
  },
  mysql(d) {
    const f = Math.min(6, N(d, 'fractionDigits')), n = N(d, 'length'), s = N(d, 'size');
    // 4 Byte je Zeichen (utf8mb4)
    const text = n <= 16383 ? 'TEXT' : n <= 4194303 ? 'MEDIUMTEXT' : 'LONGTEXT';
    switch (d.datatype) {
      case 'char': return n <= 255 ? `CHAR(${Math.max(1, n)})` : sized('VARCHAR', n, 4000, text);
      case 'varchar': return sized('VARCHAR', n, 4000, text);
      case 'integer': return ints(d, [[8, 'TINYINT'], [16, 'SMALLINT'], [24, 'MEDIUMINT'], [32, 'INT'], [64, 'BIGINT']], 'DECIMAL', 65);
      case 'decimal': return decimal('DECIMAL', d, 65, 30);
      case 'float': return N(d, 'precision') <= 24 ? 'FLOAT' : 'DOUBLE';
      case 'date': return 'DATE';
      case 'time': case 'dayTimeInterval': return `TIME(${f})`;
      case 'timestamp': return `${B(d, 'withTimezone') ? 'TIMESTAMP' : 'DATETIME'}(${f})`;
      case 'yearMonthInterval': return 'INT';
      case 'boolean': return 'BOOLEAN';
      case 'binary': return sized('VARBINARY', s, 8000, s <= 65535 ? 'BLOB' : s <= 16777215 ? 'MEDIUMBLOB' : 'LONGBLOB');
    }
  },
  sqlite(d) {
    switch (d.datatype) {
      case 'char': return `CHAR(${Math.max(1, N(d, 'length'))})`;
      case 'varchar': return `VARCHAR(${Math.max(1, N(d, 'length'))})`;
      case 'integer': case 'boolean': case 'yearMonthInterval': return 'INTEGER';
      case 'decimal': return decimal('DECIMAL', d, 1000);
      case 'float': return 'REAL';
      case 'binary': return 'BLOB';
      default: return 'TEXT';
    }
  },
  oracle(d) {
    const f = Math.min(9, N(d, 'fractionDigits')), nat = B(d, 'national'), n = N(d, 'length');
    switch (d.datatype) {
      case 'char': return nat ? sized('NCHAR', n, 1000, 'NCLOB') : n <= 2000 ? `CHAR(${Math.max(1, n)} CHAR)` : 'CLOB';
      case 'varchar': return nat ? sized('NVARCHAR2', n, 2000, 'NCLOB') : n <= 4000 ? `VARCHAR2(${Math.max(1, n)} CHAR)` : 'CLOB';
      case 'integer': return `NUMBER(${clamp(1, digits(N(d, 'precision')), 38)})`;
      case 'decimal': return decimal('NUMBER', d, 38);
      case 'float': return `FLOAT(${clamp(1, N(d, 'precision'), 126)})`;
      case 'date': return 'DATE';
      case 'time': case 'timestamp': return `TIMESTAMP(${f})${B(d, 'withTimezone') ? ' WITH TIME ZONE' : ''}`;
      case 'yearMonthInterval': return 'INTERVAL YEAR TO MONTH';
      case 'dayTimeInterval': return `INTERVAL DAY TO SECOND(${f})`;
      case 'boolean': return 'NUMBER(1)';
      case 'binary': return sized('RAW', N(d, 'size'), 2000, 'BLOB');
    }
  },
  mssql(d) {
    const f = Math.min(7, N(d, 'fractionDigits')), nat = B(d, 'national') ? 'N' : '', max = nat ? 4000 : 8000;
    switch (d.datatype) {
      case 'char': return sized(`${nat}CHAR`, N(d, 'length'), max, `${nat}VARCHAR(MAX)`);
      case 'varchar': return sized(`${nat}VARCHAR`, N(d, 'length'), max, `${nat}VARCHAR(MAX)`);
      case 'integer': return ints(d, [[16, 'SMALLINT'], [32, 'INT'], [64, 'BIGINT']], 'DECIMAL', 38);
      case 'decimal': return decimal('DECIMAL', d, 38);
      case 'float': return N(d, 'precision') <= 24 ? 'REAL' : 'FLOAT(53)';
      case 'date': return 'DATE';
      case 'time': return `TIME(${f})`;
      case 'timestamp': return B(d, 'withTimezone') ? `DATETIMEOFFSET(${f})` : `DATETIME2(${f})`;
      case 'yearMonthInterval': case 'dayTimeInterval': return 'INT';
      case 'boolean': return 'BIT';
      case 'binary': return sized('VARBINARY', N(d, 'size'), 8000, 'VARBINARY(MAX)');
    }
  },
};

const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

export function toSql(schema: Schema, dialect: DialectId, { delimited = false }: SqlOptions = {}): string {
  const type = TYPES[dialect];
  const [open, close] = dialect === 'mysql' ? ['`', '`'] : dialect === 'mssql' ? ['[', ']'] : ['"', '"'];
  const q = (s: string) => {
    const name = s.trim() || 'unnamed';
    return !delimited && /^[A-Za-z][A-Za-z0-9_]*$/.test(name) && !RESERVED.has(name.toUpperCase()) ? name : open + name.split(close).join(close + close) + close;
  };
  const str = (s: string) => `'${(dialect === 'mysql' ? s.replace(/\\/g, '\\\\') : s).replace(/'/g, "''")}'`;
  const line = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ');

  /** Literal passend zum Datentyp der Spalte */
  const lit = (d: Domain, v: string): string => {
    const t = v.trim(), unquoted = t.replace(/^'(.*)'$/, '$1');
    switch (d.datatype) {
      case 'integer': case 'decimal': case 'float': return NUMERIC.test(unquoted) ? unquoted : str(v);
      case 'boolean': {
        const on = /^(true|t|1|yes|y|ja|j|wahr)$/i.test(unquoted), off = /^(false|f|0|no|n|nein|falsch)$/i.test(unquoted);
        if (!on && !off) return str(v);
        return dialect === 'postgresql' || dialect === 'mysql' ? String(on).toUpperCase() : on ? '1' : '0';
      }
      case 'date': case 'time': case 'timestamp':
        if (/^(current_date|current_timestamp|current_time|localtimestamp|sysdate)$/i.test(t)) {
          const k = t.toUpperCase();
          if (dialect === 'mssql') return d.datatype === 'timestamp' ? 'SYSDATETIME()' : `CAST(SYSDATETIME() AS ${type(d)})`;
          if (dialect === 'mysql') return d.datatype === 'timestamp' ? `CURRENT_TIMESTAMP(${Math.min(6, N(d, 'fractionDigits'))})` : `(${d.datatype === 'date' ? 'CURRENT_DATE' : 'CURRENT_TIME'})`;
          return k === 'SYSDATE' && dialect !== 'oracle' ? 'CURRENT_TIMESTAMP' : k;
        }
        if (dialect === 'oracle') {
          if (d.datatype === 'date' && /^\d{4}-\d\d-\d\d$/.test(unquoted)) return `DATE '${unquoted}'`;
          if (/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?/.test(unquoted)) return `TIMESTAMP '${unquoted.replace('T', ' ')}'`;
        }
        return str(unquoted);
      case 'yearMonthInterval': case 'dayTimeInterval':
        if (NUMERIC.test(unquoted) && (type(d) === 'INT' || type(d) === 'INTEGER')) return unquoted;
        return str(v);
      default: return str(v);
    }
  };
  const isLob = (d: Domain) => /TEXT|BLOB/.test(type(d));
  const dflt = (d: Domain, v: string) => (dialect === 'mysql' && isLob(d) ? `(${lit(d, v)})` : lit(d, v));

  const check = (c: Column): string => {
    const d = c.domain, n = q(c.name), a: string[] = [];
    if (d.minimum !== undefined) a.push(`${n} >= ${lit(d, d.minimum)}`);
    if (d.maximum !== undefined) a.push(`${n} <= ${lit(d, d.maximum)}`);
    if (d.pattern !== undefined) a.push(`${n} LIKE ${str(d.pattern)}`);
    if (d.enumeration.length) a.push(`${n} IN (${d.enumeration.map((v) => lit(d, v)).join(', ')})`);
    if (d.datatype === 'boolean' && (dialect === 'sqlite' || dialect === 'oracle')) a.push(`${n} IN (0, 1)`);
    return a.length ? ` CHECK (${a.join(' AND ')})` : '';
  };

  const byId = new Map(schema.relations.map((r) => [r.id, r]));
  const names = (r: Relation, ids: number[]) => ids.map((i) => q(r.columns.find((c) => c.id === i)!.name)).join(', ');
  const rowid = (r: Relation) => dialect === 'sqlite' && r.primaryKey.length === 1 && !!r.columns.find((c) => c.id === r.primaryKey[0])?.autoNumber;

  const column = (r: Relation, c: Column) => {
    const head = `${q(c.name)} ${type(c.domain)}`;
    if (c.autoNumber) {
      if (rowid(r)) return `${q(c.name)} INTEGER PRIMARY KEY AUTOINCREMENT`;
      return head + { postgresql: ' GENERATED ALWAYS AS IDENTITY', oracle: ' GENERATED ALWAYS AS IDENTITY', mysql: ' NOT NULL AUTO_INCREMENT', mssql: ' IDENTITY(1,1) NOT NULL', sqlite: ' NOT NULL' }[dialect] +
        (dialect === 'mysql' && c.comment ? ` COMMENT ${str(c.comment)}` : '');
    }
    return head + (c.domain.default !== undefined ? ` DEFAULT ${dflt(c.domain, c.domain.default)}` : '') +
      (c.domain.notNull || r.primaryKey.includes(c.id) ? ' NOT NULL' : '') +
      (dialect === 'mysql' && c.comment ? ` COMMENT ${str(c.comment)}` : '') + check(c);
  };

  // ---- SQL Server erlaubt je Tabelle nur einen Kaskadenpfad; überzählige werden zu NO ACTION.
  const children = new Map<number, Set<number>>();
  const reach = (from: number, next: (n: number) => Iterable<number>) => {
    const seen = new Set([from]), todo = [from];
    while (todo.length) for (const n of next(todo.pop()!)) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    return seen;
  };
  const down = (n: number) => reach(n, (x) => children.get(x) ?? []);
  const mayCascade = (parent: number, child: number) => {
    if (dialect !== 'mssql') return true;
    if (down(child).has(parent)) return false;
    const below = down(child);
    const above = reach(parent, (x) => [...children].filter(([, c]) => c.has(x)).map(([p]) => p));
    if ([...above].some((a) => [...down(a)].some((x) => below.has(x)))) return false;
    children.set(parent, (children.get(parent) ?? new Set()).add(child));
    return true;
  };

  const reference = (r: Relation, f: ForeignKey): { sql?: string; note?: string } => {
    const ref = byId.get(f.references)!;
    if (!f.columns.length) return { note: `-- No foreign key from ${line(q(r.name))} to ${line(q(ref.name))}: the referenced table has no primary key.` };
    let s = `FOREIGN KEY (${names(r, f.columns)}) REFERENCES ${q(ref.name)} (${names(ref, ref.primaryKey)})`, note: string | undefined;
    if (f.onDelete !== 'noAction') {
      const act = f.onDelete === 'cascade' ? 'CASCADE' : 'SET NULL';
      if (mayCascade(ref.id, r.id)) s += ` ON DELETE ${act}`;
      else note = `-- ON DELETE ${act} is not possible here: SQL Server does not allow cycles or multiple cascade paths.`;
    }
    if (dialect === 'postgresql' || dialect === 'mysql' || dialect === 'sqlite') s += ' ON UPDATE CASCADE';
    return { sql: s, note };
  };

  const out: string[] = [`-- SQL script for ${line(schema.name)}`];
  if (dialect === 'sqlite') out.push('PRAGMA foreign_keys = ON;');
  const later: string[] = [], comments: string[] = [];
  for (const r of schema.relations) {
    if (!r.columns.length) { out.push(`-- Table ${line(q(r.name))} was not created because it has no columns.`); continue; }
    const body = r.columns.map((c) => column(r, c));
    if (r.primaryKey.length && !rowid(r)) body.push(`PRIMARY KEY (${names(r, r.primaryKey)})`);
    r.unique.forEach((u, i) => {
      const open = u.filter((x) => !r.primaryKey.includes(x) && !r.columns.find((c) => c.id === x)!.domain.notNull);
      // SQL Server behandelt NULL in UNIQUE-Bedingungen wie einen Wert; erst ein gefilterter Index lässt mehrere zu.
      if (dialect === 'mssql' && open.length) later.push(`CREATE UNIQUE INDEX ${q(`UX_${r.name.slice(0, 110)}_${i + 1}`)} ON ${q(r.name)} (${names(r, u)})\n    WHERE ${open.map((x) => `${names(r, [x])} IS NOT NULL`).join(' AND ')};`);
      else body.push(`UNIQUE (${names(r, u)})`);
    });
    const notes: string[] = [];
    if (!r.primaryKey.length) notes.push(`-- Note: ${line(q(r.name))} has no primary key.`);
    for (const f of r.foreignKeys) {
      const { sql, note } = reference(r, f);
      if (dialect === 'sqlite') { if (sql) body.push(sql); if (note) notes.push(note); } else later.push((note ? note + '\n' : '') + (sql ? `ALTER TABLE ${q(r.name)}\n    ADD ${sql};` : ''));
    }
    const options = dialect === 'mysql' && r.comment ? ` COMMENT = ${str(r.comment)}` : '';
    out.push((notes.length ? notes.join('\n') + '\n' : '') + `CREATE TABLE ${q(r.name)} (\n${body.map((b) => '    ' + b).join(',\n')}\n)${options};`);
    const described = r.columns.filter((c) => c.comment);
    if (dialect === 'postgresql' || dialect === 'oracle') {
      if (r.comment) comments.push(`COMMENT ON TABLE ${q(r.name)} IS ${str(r.comment)};`);
      for (const c of described) comments.push(`COMMENT ON COLUMN ${q(r.name)}.${q(c.name)} IS ${str(c.comment!)};`);
    } else if (dialect === 'mssql') {
      const prop = (text: string, col?: string) => comments.push(`EXEC sys.sp_addextendedproperty N'MS_Description', N${str(text)}, N'SCHEMA', N'dbo', N'TABLE', N${str(r.name)}${col === undefined ? '' : `, N'COLUMN', N${str(col)}`};`);
      if (r.comment) prop(r.comment);
      for (const c of described) prop(c.comment!, c.name);
    }
  }
  out.push(...later.map((s) => s.trim()).filter(Boolean));
  if (comments.length) out.push(comments.join('\n'));
  return out.join('\n\n') + '\n';
}
