// @vitest-environment node
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { splitSql } from '../server/split.mjs';
import { university } from '../src/examples';
import { generate } from '../src/transform';

describe('SQL zerlegen', () => {
  test('Zeichenketten, Bezeichner und Kommentare', () => {
    expect(splitSql(`-- a;b\nINSERT 'x;''y'; /* ; */ SELECT "a;b", [c;d];\n`)).toEqual([`INSERT 'x;''y'`, `SELECT "a;b", [c;d]`]);
    expect(splitSql(`A 'x\\';y'; B`, { backslash: true })).toEqual([`A 'x\\';y'`, 'B']);
  });
  test('PL/SQL-Blöcke bleiben zusammen', () => {
    expect(splitSql('CREATE TABLE a (x INT);\nCREATE OR REPLACE TRIGGER t BEFORE INSERT ON a BEGIN x := 1; y := 2; END;\n/\nSELECT 1;')).toEqual(['CREATE TABLE a (x INT)', 'CREATE OR REPLACE TRIGGER t BEFORE INSERT ON a BEGIN x := 1; y := 2; END;', 'SELECT 1']);
  });
  test('erzeugte Skripte', () => {
    for (const id of ['modern:postgresql', 'modern:mysql', 'modern:oracle', 'modern:mssql'] as const) {
      const parts = splitSql(generate(university(), id).sql, { backslash: id === 'modern:mysql' });
      expect(parts.length).toBeGreaterThan(5);
      for (const p of parts) expect(p).toMatch(/^(CREATE|ALTER|COMMENT)\b/);
    }
  });
});

describe('Lokaler Dienst', () => {
  let server: Server, port = 0;
  beforeAll(async () => { ({ server } = (await import('../server/local.mjs' as string)) as { server: Server }); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as AddressInfo).port; });
  afterAll(() => { server.close(); });
  const call = (path: string, headers: Record<string, string> = {}, body?: unknown) => new Promise<{ status: number; text: string }>((ok, no) => {
    const r = request({ port, host: '127.0.0.1', path, method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => { let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => ok({ status: res.statusCode!, text: t })); });
    r.on('error', no); r.end(body && JSON.stringify(body));
  });
  const good = { kind: 'postgres', host: '127.0.0.1', port: 1, user: 'x', password: '' };
  test('antwortet nur auf lokale Hostnamen', async () => {
    expect((await call('/api/health')).status).toBe(200);
    expect((await call('/api/health', { host: 'evil.example' })).status).toBe(403);
  });
  test('weist fremde Webseiten ab', async () => {
    expect((await call('/api/test', { origin: 'https://evil.example' }, good)).status).toBe(403);
    expect((await call('/api/test', {}, good)).status).toBe(403);
  });
  test('meldet ungültige Eingaben und lässt keine Pfade nach außen zu', async () => {
    const r = await call('/api/test', { origin: `http://127.0.0.1:${port}` }, { ...good, host: 'a b' });
    expect(JSON.parse(r.text)).toMatchObject({ ok: false, error: 'Ungültiger Hostname' });
    expect((await call('/..%2fpackage.json')).status).toBe(404);
  });
});
