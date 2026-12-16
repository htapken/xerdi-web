/**
 * Zerlegt ein SQL-Skript in einzelne Anweisungen. Berücksichtigt Zeichenketten, Bezeichner in Anführungszeichen,
 * Kommentare und – für Oracle – PL/SQL-Blöcke, die mit „/“ in einer eigenen Zeile enden.
 * @param {string} sql
 * @param {{backslash?: boolean}} [options] backslash: „\“ maskiert in Zeichenketten (MySQL)
 * @returns {string[]}
 */
export function splitSql(sql, { backslash = false } = {}) {
  const out = [];
  let buf = '', i = 0;
  const push = () => { const s = buf.trim(); if (s) out.push(s); buf = ''; };
  const inBlock = () => /^\s*(CREATE\s+(OR\s+REPLACE\s+)?(TRIGGER|PROCEDURE|FUNCTION|PACKAGE)|DECLARE|BEGIN)\b/i.test(buf);
  while (i < sql.length) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') { const e = sql.indexOf('\n', i); i = e < 0 ? sql.length : e; continue; }
    if (c === '/' && sql[i + 1] === '*') { const e = sql.indexOf('*/', i + 2); i = e < 0 ? sql.length : e + 2; buf += ' '; continue; }
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const end = c === '[' ? ']' : c;
      let j = i + 1;
      for (; j < sql.length; j++) {
        if (backslash && c === "'" && sql[j] === '\\') { j++; continue; }
        if (sql[j] === end) { if (sql[j + 1] === end) j++; else break; }
      }
      buf += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === '/' && /(^|\n)[ \t]*$/.test(sql.slice(Math.max(0, i - 200), i)) && /^\/[ \t]*(\r?\n|$)/.test(sql.slice(i, i + 200))) { push(); i++; continue; }
    if (c === ';' && !inBlock()) { push(); i++; continue; }
    buf += c; i++;
  }
  push();
  return out;
}
