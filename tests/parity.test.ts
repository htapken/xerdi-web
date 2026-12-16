import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { fromXml } from '../src/io/xml';
import { Index, nodeOf } from '../src/model/ops';
import type { Diagram } from '../src/model/types';
import { eliminateGeneralizations } from '../src/transform/eer2er';
import { toRelational } from '../src/transform/er2rel';
import { legacySql, type LegacyDialect } from '../src/transform/sql';

/**
 * Vergleich mit dem Original: Für jedes Diagramm wurde mit den Java-Klassen und XSLT-Stylesheets
 * von XERDi das vereinfachte ER-Diagramm und das SQL-Skript aller Dialekte erzeugt.
 */
interface Case { name: string; xml: string; er: string; sql: Record<string, string> }
const cases: Case[] = JSON.parse(gunzipSync(readFileSync('tests/fixtures/xerdi-original.json.gz')).toString('utf8'));

const DIALECT: Record<string, LegacyDialect> = {
  'SQL-1999': 'sql-1999', 'SQL-2003': 'sql-2003', 'MySQL-4,1': 'mysql-4.1', 'MySQL-5,0': 'mysql-5.0', 'Oracle-9i': 'oracle-9i',
  'DB2-UDB-LUW-8': 'db2-8', 'SQL-Server-2000': 'mssql-2000', 'SQL-Server-2005': 'mssql-2005',
};

/** Struktur ohne konkrete ID-Werte (neue IDs sind nur in ihrer Reihenfolge vergleichbar) */
function shape(d: Diagram) {
  const ix = new Index(d);
  const nodes = [...d.nodes].sort((a, b) => a.id - b.id);
  const rank = new Map(nodes.map((n, i) => [n.id, i]));
  return nodes.map((n) => ({
    ...n, id: undefined, x: Math.round(n.x * 100) / 100, y: Math.round(n.y * 100) / 100,
    attributes: ix.attributesOf(n.id).map((a) => rank.get(a)).sort(),
    parts: n.kind === 'relationship' ? ix.participants(n.id).map((p) => [rank.get(p.entity), p.cardinality, p.total]) : undefined,
    dangling: ix.edgesAt(n.id).filter((e) => nodeOf(e.from) === undefined || nodeOf(e.to) === undefined).length,
  }));
}

/**
 * Einzige bewusste Abweichung: Nimmt dieselbe Entität mehrfach an einer n-stelligen Beziehung teil, nennt das Original
 * Schlüsselspalten doppelt („PRIMARY KEY (a, b, a, b)“), was jede Datenbank ablehnt. Hier steht jede Spalte einmal.
 */
const dedupe = (sql: string) =>
  sql.replace(/^( {4}PRIMARY KEY|.* REFERENCES .*?) \((.*?)\)/gm, (_, head: string, cols: string) => `${head} (${[...new Set(cols.split(', '))].join(', ')})`);

describe.each(cases)('$name', ({ xml, er: goldenEr, sql }) => {
  const er = eliminateGeneralizations(fromXml(xml).diagram);
  test('(E)ER → ER', () => expect(shape(er)).toEqual(shape(fromXml(goldenEr).diagram)));
  for (const [key, golden] of Object.entries(sql)) {
    const [, name, step, auto, q] = /^(.+?)__s(\d)(_auto)?(_q)?$/.exec(key)!;
    test(key, () => {
      const schema = toRelational(er, { lastStep: Number(step), autoKeys: !!auto });
      expect(legacySql(schema, DIALECT[name], { delimited: !!q })).toBe(dedupe(golden));
    });
  }
});
