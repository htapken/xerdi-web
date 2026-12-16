#!/usr/bin/env node
/**
 * Lokaler XERDi-Server: liefert die gebaute Oberfläche aus und schreibt SQL-Skripte in eine Datenbank.
 * Browser dürfen keine Datenbankverbindungen öffnen, deshalb braucht nur diese Funktion einen lokalen Dienst.
 * Er ist ausschließlich über die Loopback-Adresse dieses Rechners erreichbar und speichert keine Zugangsdaten.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitSql } from './split.mjs';

const ROOT = fileURLToPath(new URL('../dist', import.meta.url));
const PORT = Number(process.env.PORT ?? 4173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.eer': 'application/xml' };
const DRIVER = { postgres: 'pg', mysql: 'mysql2', mssql: 'mssql', oracle: 'oracledb' };

async function driver(kind) {
  try { const m = await import(kind === 'mysql' ? 'mysql2/promise' : DRIVER[kind]); return m.default ?? m; } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') throw Object.assign(new Error(`Treiber fehlt. Bitte ausführen: npm install --no-save ${DRIVER[kind]}`), { hint: true });
    throw e;
  }
}

/** Öffnet eine Verbindung und liefert { run(sql), close() }. */
async function connect({ kind, host, port, database, sid, user, password }) {
  const timeout = 10000;
  switch (kind) {
    case 'postgres': {
      const c = new (await driver(kind)).Client({ host, port, database: database || undefined, user, password, connectionTimeoutMillis: timeout });
      await c.connect();
      return { run: (s) => c.query(s), begin: () => c.query('BEGIN'), commit: () => c.query('COMMIT'), rollback: () => c.query('ROLLBACK'), close: () => c.end() };
    }
    case 'mysql': {
      const c = await (await driver(kind)).createConnection({ host, port, database: database || undefined, user, password, connectTimeout: timeout });
      return { run: (s) => c.query(s), close: () => c.end() };
    }
    case 'mssql': {
      const m = await driver(kind), p = await new m.ConnectionPool({ server: host, port, database: database || undefined, user, password, connectionTimeout: timeout, options: { encrypt: true, trustServerCertificate: true } }).connect();
      return { run: (s) => p.request().batch(s), close: () => p.close() };
    }
    case 'oracle': {
      const c = await (await driver(kind)).getConnection({ user, password, connectString: sid ? `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))(CONNECT_DATA=(SID=${sid})))` : `${host}:${port}/${database}` });
      return {
        run: async (s) => {
          await c.execute(s);
          // Wie im Original werden unter Oracle angelegte Tabellen gekennzeichnet.
          const t = /^\s*CREATE\s+TABLE\s+("(?:[^"]|"")+"|[\w$#]+)/i.exec(s);
          if (t) await c.execute(`COMMENT ON TABLE ${t[1]} IS 'Erstellt mit Xerdi'`);
        },
        close: () => c.close(),
      };
    }
    default: throw Object.assign(new Error('Unbekannter Datenbanktyp'), { hint: true });
  }
}

function checked(b) {
  const text = (v, max = 255) => (typeof v === 'string' && v.length <= max ? v.trim() : '');
  const host = text(b.host), port = Number(b.port), sid = text(b.sid), database = text(b.database);
  if (!(b.kind in DRIVER)) throw Object.assign(new Error('Unbekannter Datenbanktyp'), { hint: true });
  if (!/^[\w.:-]+$/.test(host)) throw Object.assign(new Error('Ungültiger Hostname'), { hint: true });
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Object.assign(new Error('Ungültiger Port'), { hint: true });
  if (sid && !/^[\w.$#-]+$/.test(sid)) throw Object.assign(new Error('Ungültige SID'), { hint: true });
  if (b.kind === 'oracle' && database && !/^[\w.$#-]+$/.test(database)) throw Object.assign(new Error('Ungültiger Service-Name'), { hint: true });
  return { kind: b.kind, host, port, sid, database, user: text(b.user), password: typeof b.password === 'string' ? b.password : '' };
}

async function api(path, body) {
  const db = await connect(checked(body));
  try {
    if (path === '/api/test') return { ok: true };
    const statements = splitSql(String(body.sql ?? ''), { backslash: body.kind === 'mysql' });
    if (db.begin) await db.begin();
    for (let i = 0; i < statements.length; i++) {
      try { await db.run(statements[i]); } catch (e) {
        if (db.rollback) await db.rollback();
        return { ok: false, done: db.rollback ? 0 : i, total: statements.length, error: e.message, statement: statements[i] };
      }
    }
    if (db.commit) await db.commit();
    return { ok: true, done: statements.length, total: statements.length };
  } finally { await Promise.resolve(db.close()).catch(() => {}); }
}

export const server = createServer(async (req, res) => {
  const host = req.headers.host ?? '', local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
  // Schutz vor DNS-Rebinding und fremden Webseiten
  if (!local) return send(403, { ok: false, error: 'forbidden' });
  const url = new URL(req.url, `http://${host}`);
  if (url.pathname === '/api/health') return send(200, { app: 'xerdi', drivers: Object.keys(DRIVER) });
  if (url.pathname === '/api/test' || url.pathname === '/api/write') {
    const origin = req.headers.origin;
    if (req.method !== 'POST' || origin !== `http://${host}` || !String(req.headers['content-type']).startsWith('application/json')) return send(403, { ok: false, error: 'forbidden' });
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 5_000_000) return send(413, { ok: false, error: 'too large' }); }
    try { return send(200, await api(url.pathname, JSON.parse(raw))); } catch (e) { return send(200, { ok: false, error: e.message || String(e.code ?? e) }); }
  }
  let file;
  try { file = normalize(join(ROOT, decodeURIComponent(url.pathname))); } catch { res.writeHead(400).end(); return; }
  if (file !== ROOT && !file.startsWith(ROOT + sep)) { res.writeHead(404).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' });
    res.end(await readFile(file));
  } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, '127.0.0.1', () => console.log(`XERDi läuft unter http://localhost:${PORT}\nBeenden mit Strg+C`));
}
