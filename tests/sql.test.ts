import { PGlite } from '@electric-sql/pglite';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { DIALECTS, generate } from '../src/transform';
import { randomDiagram, richDiagram } from './random';

const N = Number(process.env.SQL_CASES ?? 60);
const seeds = Array.from({ length: 2 * N }, (_, i) => i + 1);

/** Zufallsdomänen enthalten bewusst unpassende Grenzwerte; für echte Datenbanken werden sie bereinigt. */
function executable(seed: number) {
  // Die zweite Hälfte enthält zusätzlich Rollen, (min,max), Prädikate und Kategorien.
  const d = seed > N ? richDiagram(seed - N) : randomDiagram(seed);
  for (const n of d.nodes) if (n.kind === 'attribute') {
    const m = n.domain, numeric = ['integer', 'decimal', 'float'].includes(m.datatype);
    if (!numeric) { delete m.minimum; delete m.maximum; delete m.default; if (!['char', 'varchar'].includes(m.datatype)) m.enumeration = []; }
    else m.enumeration = m.enumeration.map((_, i) => String(i));
  }
  return d;
}

describe('SQL läuft auf echten Datenbanken', () => {
  let pg: PGlite;
  beforeAll(async () => { pg = new PGlite(); await pg.waitReady; }, 60000);
  afterAll(() => pg.close());

  for (const strict of [false, true]) for (const autoKeys of [false, true]) {
    test(`PostgreSQL strict=${strict} autoKeys=${autoKeys}`, async () => {
      for (const s of seeds) {
        const { sql, schema } = generate(executable(s), 'postgresql', { strict, autoKeys }, { delimited: s % 2 === 0 });
        await pg.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
        try { await pg.exec(sql); } catch (e) { throw new Error(`Fall ${s}: ${(e as Error).message}\n${sql}`); }
        const r = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'");
        expect(r.rows[0].n).toBe(schema.relations.filter((x) => x.columns.length).length);
        const f = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f'");
        expect(f.rows[0].n).toBe(schema.relations.flatMap((x) => x.foreignKeys).filter((x) => x.columns.length).length);
      }
    }, 120000);

    test(`SQLite strict=${strict} autoKeys=${autoKeys}`, () => {
      for (const s of seeds) {
        const { sql, schema } = generate(executable(s), 'sqlite', { strict, autoKeys }, {});
        const db = new DatabaseSync(':memory:');
        try { db.exec(sql); } catch (e) { throw new Error(`Fall ${s}: ${(e as Error).message}\n${sql}`); }
        // Deckt Fremdschlüssel auf, deren Zieltabelle oder -spalten nicht passen
        for (const r of schema.relations) if (r.columns.length) db.exec(`DELETE FROM "${r.name.replace(/"/g, '""')}"`);
        db.close();
      }
    });
  }
});

test('alle Dialekte erzeugen für jedes Diagramm ein Skript', () => {
  for (const s of seeds) for (const d of DIALECTS) expect(generate(executable(s), d.id, { autoKeys: true }, {}).sql).toMatch(/CREATE TABLE/);
});
