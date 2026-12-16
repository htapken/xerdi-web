import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from 'vitest';
import { toXml } from '../src/io/xml';
import { randomDiagram } from './random';

// Nur zum Erzeugen neuer Vergleichsfälle: siehe docs/UEBERFUEHRUNG.md
test('write', () => {
  const out = process.env.GEN_OUT!;
  mkdirSync(out, { recursive: true });
  for (let i = 1; i <= Number(process.env.GEN_N ?? 40); i++) writeFileSync(`${out}/r${String(i).padStart(3, '0')}.xml`, toXml(randomDiagram(i)));
});
