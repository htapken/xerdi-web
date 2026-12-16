import { ArrowDown, ArrowUp, Copy, Database, Download, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { download } from '../io/files';
import { toLink } from '../io/link';
import { safeName } from '../io/xml';
import { tr } from '../i18n';
import { Index, nextId } from '../model/ops';
import type { DNode, Rule, Transform } from '../model/types';
import { validate } from '../model/validate';
import * as act from '../state/actions';
import { edit, endGesture, set, setSettings, toast, useDoc, useStore } from '../state/store';
import { DIALECTS, generate, type DialectId } from '../transform';
import { schemaLines } from '../transform/er2rel';
import { Help, Shortcuts } from './Help';
import { Check, Field, Segments } from './Inspector';
import { Imprint, Privacy } from './Legal';
import { kindName, stepName, transformName } from './texts';

export function Dialog({ title, children, onClose, wide, medium, foot }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; medium?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} className={wide ? 'wide' : medium ? 'medium' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="sheet"><header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label={tr('Schließen', 'Close')} onClick={onClose}><X size={18} /></button></header>
      <div className="body">{children}</div>{foot && <footer>{foot}</footer>}</div>
  </dialog>;
}
const closeDialog = () => set({ dialog: undefined });

// ---------------------------------------------------------------- SQL
const KEYWORDS = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*')|("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])|\b(CREATE|TABLE|ALTER|ADD|PRIMARY|FOREIGN|KEY|REFERENCES|NOT|NULL|UNIQUE|CHECK|DEFAULT|ON|DELETE|UPDATE|CASCADE|SET|NO|ACTION|COMMENT|IS|COLUMN|GENERATED|ALWAYS|AS|IDENTITY|START|WITH|INCREMENT|BY|AND|OR|IN|LIKE|AUTO_INCREMENT|AUTOINCREMENT|ENGINE|INDEX|SEQUENCE|TRIGGER|BEFORE|INSERT|FOR|EACH|ROW|BEGIN|END|SELECT|INTO|FROM|PRAGMA|EXEC)\b/g;
function Highlight({ sql }: { sql: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of sql.matchAll(KEYWORDS)) {
    if (m.index > last) out.push(sql.slice(last, m.index));
    out.push(<span key={m.index} className={m[1] ? 'c' : m[2] ? 's' : m[3] ? 'i' : 'k'}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(sql.slice(last));
  return <>{out}</>;
}

function SqlDialog() {
  const diagram = useDoc((d) => d.diagram), o = useStore((s) => s.settings.sql), [step, setStep] = useState(7), [tab, setTab] = useState<'sql' | 'schema'>('sql');
  const put = (p: Partial<typeof o>) => setSettings({ sql: { ...o, ...p } });
  const result = useMemo(() => { try { return generate(diagram, o.dialect, { lastStep: step, autoKeys: o.autoKeys, strict: o.strict, skipDerived: o.skipDerived }, { delimited: o.delimited }); } catch (e) { console.error(e); return undefined; } }, [diagram, o, step]);
  const problems = useMemo(() => validate(diagram).filter((p) => p.severity > 1).length, [diagram]);
  const dialect = DIALECTS.find((d) => d.id === o.dialect)!, sql = result?.sql ?? '', lines = useMemo(() => (result ? schemaLines(result.schema) : []), [result]);
  const missing = result?.schema.relations.filter((r) => !r.primaryKey.length).length ?? 0;
  const schemaText = lines.map((l) => `${l.name}(${l.columns.map((c) => (c.key ? `_${c.name}_` : c.name) + (c.foreign ? ` ↑${c.foreign}` : '')).join(', ')})`).join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(tab === 'sql' ? sql : schemaText); toast(tr('In die Zwischenablage kopiert.', 'Copied to the clipboard.')); } catch { toast(tr('Kopieren ist hier nicht erlaubt.', 'Copying is not allowed here.'), 'error'); } };
  return <Dialog wide title={tr('SQL-Skript erzeugen', 'Generate SQL script')} onClose={closeDialog} foot={<>
    <button type="button" className="button" disabled={!dialect.db} title={dialect.db ? undefined : tr('Für diesen Dialekt gibt es keine Datenbankverbindung.', 'There is no database connection for this dialect.')} onClick={() => set({ dialog: 'db', sqlText: sql })}><Database size={16} />{tr('In Datenbank schreiben …', 'Write to database…')}</button><span className="grow" />
    <button type="button" className="button" onClick={copy}><Copy size={16} />{tr('Kopieren', 'Copy')}</button>
    <button type="button" className="button primary" onClick={() => download(sql, `${safeName(diagram.name)}.sql`, 'application/sql')}><Download size={16} />{tr('Als .sql speichern', 'Save as .sql')}</button></>}>
    <div className="sql"><div className="options">
      <Field label={tr('SQL-Dialekt', 'SQL dialect')}>{(id) => <select id={id} value={o.dialect} onChange={(e) => put({ dialect: e.target.value as DialectId })}>
        {DIALECTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>}</Field>
      <fieldset><legend>{tr('Überführung bis Schritt', 'Map up to step')}</legend><ol className="steps">{[1, 2, 3, 4, 5, 6, 7].map((s) => <li key={s}><button type="button" className={s <= step ? 'on' : ''} aria-pressed={s === step} onClick={() => setStep(s)}>{stepName(s)}</button></li>)}</ol></fieldset>
      <fieldset><legend>{tr('Optionen', 'Options')}</legend>
        <Check label={tr('Künstliche Schlüssel erzeugen', 'Generate surrogate keys')} hint={tr('Spalte „ID“ für Entitäten ohne Primärschlüssel', 'Column “ID” for entities without a primary key')} value={o.autoKeys} onChange={(v) => put({ autoKeys: v })} />
        <Check label={tr('Bezeichner immer in Anführungszeichen', 'Always quote identifiers')} value={o.delimited} onChange={(v) => put({ delimited: v })} />
        <Check label={tr('Strikte Integrität', 'Strict integrity')} hint={tr('UNIQUE für 1:1-Beziehungen und Schlüsselkandidaten, NOT NULL nur bei totaler Teilnahme der Fremdschlüsselseite', 'UNIQUE for 1:1 relationships and candidate keys, NOT NULL only if the foreign key side participates totally')} value={o.strict} onChange={(v) => put({ strict: v })} />
        <Check label={tr('Abgeleitete Attribute weglassen', 'Omit derived attributes')} value={o.skipDerived} onChange={(v) => put({ skipDerived: v })} /></fieldset>
    </div><div className="result">
      <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={tab === 'sql'} onClick={() => setTab('sql')}>SQL</button><button type="button" role="tab" aria-selected={tab === 'schema'} onClick={() => setTab('schema')}>{tr('Relationenschema', 'Relational schema')}</button></div>
      {(problems > 0 || missing > 0) && <p className="notice">{problems > 0 && tr(`Die Prüfung meldet ${problems} Problem(e) im Diagramm. Das Schema kann dadurch unvollständig sein. `, `Validation reports ${problems} problem(s) in the diagram, so the schema may be incomplete. `)}{missing > 0 && tr(`${missing} Relation(en) ohne Primärschlüssel. Künstliche Schlüssel beheben das.`, `${missing} relation(s) without a primary key. Surrogate keys fix this.`)}</p>}
      {!result ? <p className="notice">{tr('Das Schema konnte nicht erzeugt werden.', 'The schema could not be generated.')}</p>
        : tab === 'sql' ? <pre tabIndex={0}><code><Highlight sql={sql} /></code></pre>
          : <div className="schema" tabIndex={0}>{lines.map((l, i) => <p key={i}><b>{l.name}</b>(<span>{l.columns.map((c, j) => <span key={j}>{j > 0 && ', '}<span className={c.key ? 'key' : ''}>{c.name}</span>{c.foreign && <em title={tr('Fremdschlüssel', 'Foreign key')}> ↑{c.foreign}</em>}</span>)}</span>)</p>)}
            {lines.length > 0 && <small>{tr('Unterstrichen: Primärschlüssel. Pfeil: Fremdschlüssel auf die genannte Relation.', 'Underlined: primary key. Arrow: foreign key to the named relation.')}</small>}</div>}
    </div></div>
  </Dialog>;
}

// ---------------------------------------------------------------- In Datenbank schreiben
const PORTS = { postgres: 5432, mysql: 3306, mssql: 1433, oracle: 1521 };
interface DbReply { ok: boolean; done?: number; total?: number; error?: string; statement?: string }
function DbDialog() {
  const sql = useStore((s) => s.sqlText) ?? '', dialect = useStore((s) => DIALECTS.find((d) => d.id === s.settings.sql.dialect)!), kind = dialect.db ?? 'postgres';
  const [server, setServer] = useState<boolean>(), [f, setF] = useState({ host: 'localhost', port: String(PORTS[kind]), database: '', sid: '', user: '', password: '' }), [state, setState] = useState<{ busy?: string; reply?: DbReply; tested?: boolean }>({});
  useEffect(() => { fetch('api/health').then((r) => (r.ok ? r.json() : undefined)).then((j) => setServer(j?.app === 'xerdi'), () => setServer(false)); }, []);
  const field = (k: keyof typeof f, label: string, type = 'text', hint?: string) => <Field label={label} hint={hint}>{(id) => <input id={id} type={type} value={f[k]} autoComplete="off" onChange={(e) => { setF({ ...f, [k]: e.target.value }); setState({}); }} />}</Field>;
  const send = async (what: 'test' | 'write') => {
    setState({ busy: what });
    try {
      const r = await fetch(`api/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, ...f, port: Number(f.port), ...(what === 'write' ? { sql } : {}) }) });
      setState({ reply: (await r.json()) as DbReply, tested: what === 'test' });
    } catch { setState({ reply: { ok: false, error: tr('Der lokale Dienst antwortet nicht.', 'The local service does not respond.') } }); }
  };
  const r = state.reply;
  return <Dialog title={`${tr('In Datenbank schreiben', 'Write to database')}: ${dialect.label}`} onClose={() => set({ dialog: 'sql' })} foot={server && <>
    <button type="button" className="button" disabled={!!state.busy} onClick={() => send('test')}>{state.busy === 'test' ? tr('Wird getestet …', 'Testing…') : tr('Verbindung testen', 'Test connection')}</button><span className="grow" />
    <button type="button" className="button primary" disabled={!!state.busy || !f.user} onClick={() => send('write')}>{state.busy === 'write' ? tr('Wird ausgeführt …', 'Running…') : tr('Skript ausführen', 'Run script')}</button></>}>
    {server === undefined && <p>{tr('Lokaler Dienst wird gesucht …', 'Looking for the local service…')}</p>}
    {server === false && <div className="prose"><p>{tr('Webseiten dürfen keine Datenbankverbindungen öffnen. Starten Sie XERDi dafür auf Ihrem Rechner:', 'Web pages cannot open database connections. Run XERDi on your own computer instead:')}</p>
      <pre><code>{`npm install\nnpm install --no-save ${{ postgres: 'pg', mysql: 'mysql2', mssql: 'mssql', oracle: 'oracledb' }[kind]}\nnpm run local`}</code></pre>
      <p>{tr('Öffnen Sie danach http://localhost:4173. Alternativ speichern Sie das Skript und führen es in Ihrem Datenbankwerkzeug aus.', 'Then open http://localhost:4173. Alternatively, save the script and run it in your database tool.')}</p></div>}
    {server && <>
      <div className="cols wide-left">{field('host', tr('Hostname', 'Host name'))}{field('port', 'Port', 'number')}</div>
      {kind === 'oracle' ? <div className="cols">{field('sid', 'SID')}{field('database', tr('oder Service-Name', 'or service name'))}</div> : field('database', tr('Datenbank', 'Database'))}
      <div className="cols">{field('user', tr('Benutzername', 'User name'))}{field('password', tr('Kennwort', 'Password'), 'password')}</div>
      <p className="muted">{tr('Die Zugangsdaten gehen nur an den Dienst auf diesem Rechner und werden nicht gespeichert.', 'Credentials are only sent to the service on this computer and are not stored.')}</p>
      {r && <div className={`notice ${r.ok ? 'good' : 'bad'}`} role="status">{r.ok ? (state.tested ? tr('Verbindung erfolgreich.', 'Connection successful.') : tr(`${r.total} Anweisungen ausgeführt.`, `${r.total} statements executed.`))
        : <><b>{r.error}</b>{r.statement && <><pre><code>{r.statement}</code></pre><p>{r.done ? tr(`${r.done} von ${r.total} Anweisungen wurden vorher ausgeführt und bleiben bestehen.`, `${r.done} of ${r.total} statements ran before this and remain in place.`) : tr('Es wurde nichts geändert.', 'Nothing was changed.')}</p></>}</>}</div>}</>}
  </Dialog>;
}

// ---------------------------------------------------------------- Teilen
function ShareDialog() {
  const diagram = useDoc((d) => d.diagram), link = useMemo(() => toLink(diagram, location.href), [diagram]);
  const local = /^(localhost|127\.|\[::1\]|.*\.localhost$)/.test(location.hostname);
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast(tr('Link kopiert.', 'Link copied.')); closeDialog(); } catch { toast(tr('Kopieren ist hier nicht erlaubt. Bitte den Link markieren und selbst kopieren.', 'Copying is not allowed here. Please select the link and copy it yourself.'), 'error'); } };
  return <Dialog title={tr('Per Link teilen', 'Share by link')} onClose={closeDialog} foot={<><span className="grow" /><button type="button" className="button primary" onClick={copy}><Copy size={16} />{tr('Link kopieren', 'Copy link')}</button></>}>
    <p>{tr('Wer den Link öffnet, erhält eine eigene Kopie des jetzigen Stands. Spätere Änderungen werden nicht übertragen, auf keiner Seite.', 'Anyone who opens the link gets their own copy of the current state. Later changes are not transferred in either direction.')}</p>
    {local && <p className="notice">{tr('XERDi läuft gerade nur auf diesem Rechner. Der Link funktioniert deshalb nur hier, bis das Programm veröffentlicht ist.', 'XERDi is currently running on this computer only. The link will only work here until the program is published.')}</p>}
    {link.length > 8000 && <p className="notice">{tr(`Der Link ist mit ${link.length.toLocaleString('de')} Zeichen sehr lang. Manche Mail- und Chatprogramme schneiden ihn ab. Die .eer-Datei ist dann der sichere Weg.`, `At ${link.length.toLocaleString('en')} characters the link is very long. Some mail and chat programs cut it off; the .eer file is safer.`)}</p>}
    <textarea readOnly rows={4} className="link-text" aria-label="Link" value={link} onFocus={(e) => e.target.select()} />
    <p className="muted">{tr('Das ganze Diagramm steckt im Link selbst, einschließlich Beschreibungen und Business-Rules. Es wird nicht an einen Server gesendet. Wer den Link hat, kann es lesen.', 'The whole diagram is contained in the link itself, including descriptions and business rules. It is not sent to a server. Anyone who has the link can read it.')}</p>
  </Dialog>;
}

// ---------------------------------------------------------------- Business-Rules
function RulesDialog() {
  const d = useDoc((x) => x.diagram), [tab, setTab] = useState<'desc' | Rule['type']>('desc'), ix = useMemo(() => new Index(d), [d]);
  const named = d.nodes.filter((n): n is Extract<DNode, { name: string }> => 'name' in n);
  const label = (n: (typeof named)[number]) => { const o = n.kind === 'attribute' ? ix.parentOf(n.id) : undefined, p = o !== undefined ? ix.nodes.get(o) : undefined; return p && 'name' in p ? `${p.name}.${n.name}` : n.name; };
  const list = d.rules.filter((r) => r.type === tab);
  const swap = (a: Rule, b: Rule) => edit((g) => { const i = g.rules.findIndex((r) => r.id === a.id), j = g.rules.findIndex((r) => r.id === b.id); [g.rules[i], g.rules[j]] = [g.rules[j], g.rules[i]]; });
  return <Dialog wide title="Business-Rules" onClose={closeDialog} foot={<><span className="grow" /><button type="button" className="button primary" onClick={closeDialog}>{tr('Fertig', 'Done')}</button></>}>
    <div className="tabs" role="tablist">{([['desc', tr('Beschreibungen', 'Descriptions')], ['constraint', tr('Einschränkungen', 'Constraints')], ['derivation', tr('Ableitungen', 'Derivations')]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}{k !== 'desc' && d.rules.some((r) => r.type === k) && <b>{d.rules.filter((r) => r.type === k).length}</b>}</button>)}</div>
    {tab === 'desc' ? (named.length ? <table className="rules"><thead><tr><th>{tr('Element', 'Element')}</th><th>{tr('Typ', 'Type')}</th><th>{tr('Beschreibung', 'Description')}</th></tr></thead><tbody>
      {['entity', 'relationship', 'attribute'].flatMap((k) => named.filter((n) => n.kind === k)).map((n) => <tr key={n.id}><td>{label(n)}</td><td>{kindName(n.kind)}</td><td><textarea rows={1} aria-label={`${tr('Beschreibung', 'Description')} ${label(n)}`} value={n.description} onBlur={endGesture} onChange={(e) => act.editNode(n.id, (x) => { if ('description' in x) x.description = e.target.value; }, `desc${n.id}`)} /></td></tr>)}</tbody></table>
      : <p className="muted">{tr('Das Diagramm enthält noch keine Elemente.', 'The diagram contains no elements yet.')}</p>)
      : <><p className="muted">{tab === 'constraint' ? tr('Regeln, die sich im Diagramm nicht ausdrücken lassen, zum Beispiel „Das Gehalt darf das der Leitung nicht übersteigen“.', 'Rules the diagram cannot express, such as “a salary must not exceed the manager’s”.') : tr('Berechnungsvorschriften für abgeleitete Attribute, zum Beispiel „Alter = heute − Geburtsdatum“.', 'How derived attributes are calculated, such as “age = today − date of birth”.')}</p>
        {list.map((r, i) => <div key={r.id} className="rule"><span>{i + 1}</span>
          <div><textarea rows={2} aria-label={`${tr('Regel', 'Rule')} ${i + 1}`} value={r.text} onBlur={endGesture} onChange={(e) => edit((g) => { g.rules.find((x) => x.id === r.id)!.text = e.target.value; }, `rule${r.id}`)} />
            <select aria-label={tr('Betrifft', 'Concerns')} value={r.about ?? ''} onChange={(e) => edit((g) => { const x = g.rules.find((y) => y.id === r.id)!; if (e.target.value) x.about = Number(e.target.value); else delete x.about; })}><option value="">{tr('Betrifft: ganzes Diagramm', 'Concerns: whole diagram')}</option>{named.map((n) => <option key={n.id} value={n.id}>{label(n)} ({kindName(n.kind)})</option>)}</select></div>
          <button type="button" className="icon" disabled={!i} aria-label={tr('Nach oben', 'Move up')} onClick={() => swap(r, list[i - 1])}><ArrowUp size={16} /></button><button type="button" className="icon" disabled={i === list.length - 1} aria-label={tr('Nach unten', 'Move down')} onClick={() => swap(r, list[i + 1])}><ArrowDown size={16} /></button>
          <button type="button" className="icon" aria-label={tr('Regel entfernen', 'Delete rule')} onClick={() => edit((g) => { g.rules = g.rules.filter((x) => x.id !== r.id); })}><Trash2 size={16} /></button></div>)}
        <button type="button" className="quiet" onClick={() => edit((g) => { g.rules.push({ id: nextId(g), type: tab, text: '' }); })}><Plus size={15} />{tab === 'constraint' ? tr('Einschränkung hinzufügen', 'Add constraint') : tr('Ableitung hinzufügen', 'Add derivation')}</button></>}
  </Dialog>;
}

function SettingsDialog() {
  const s = useStore((x) => x.settings);
  return <Dialog title={tr('Einstellungen', 'Settings')} onClose={closeDialog}>
    <Field label={tr('Sprache', 'Language')}>{() => <Segments label={tr('Sprache', 'Language')} value={s.lang} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} onChange={(lang) => setSettings({ lang })} />}</Field>
    <Field label={tr('Farbschema', 'Colour scheme')}>{() => <Segments label={tr('Farbschema', 'Colour scheme')} value={s.theme} options={[{ value: 'system', label: 'System' }, { value: 'light', label: tr('Hell', 'Light') }, { value: 'dark', label: tr('Dunkel', 'Dark') }]} onChange={(theme) => setSettings({ theme })} />}</Field>
    <Field label={tr('Umwandlungsoption für neue Generalisierungen', 'Conversion option for new generalizations')}>{(id) => <select id={id} value={s.transform} onChange={(e) => setSettings({ transform: e.target.value as Transform })}>{(['auto', '1', '2', '3', '4'] as Transform[]).map((t) => <option key={t} value={t}>{transformName(t)}</option>)}</select>}</Field>
    <Check label={tr('Automatisch in geöffnete Dateien speichern', 'Automatically save to opened files')} hint={tr('Funktioniert in Chrome und Edge. Unabhängig davon merkt sich der Browser alle offenen Diagramme.', 'Works in Chrome and Edge. Independently of this, the browser remembers all open diagrams.')} value={s.autosave} onChange={(v) => setSettings({ autosave: v })} />
    <Check label={tr('Diagramm automatisch prüfen', 'Validate diagram automatically')} value={s.autoValidate} onChange={(v) => setSettings({ autoValidate: v })} />
    <Check label={tr('Beim Ziehen an Nachbarn ausrichten', 'Snap to neighbours while dragging')} value={s.snap} onChange={(v) => setSettings({ snap: v })} />
  </Dialog>;
}

const About = () => <Dialog title={tr('Über XERDi', 'About XERDi')} onClose={closeDialog}><div className="prose">
  <p>{tr('XERDi modelliert Datenbanken mit (erweiterten) Entity-Relationship-Diagrammen und überführt sie nach dem Algorithmus von Elmasri und Navathe in relationale Schemata und SQL.', 'XERDi models databases with (enhanced) entity–relationship diagrams and maps them to relational schemas and SQL using the algorithm by Elmasri and Navathe.')}</p>
  <h3>{tr('Ursprüngliches Programm', 'Original program')}</h3>
  <dl className="credits"><dt>Prof. Dr.-Ing. Heiko Tapken ({tr('Hochschule Osnabrück', 'Osnabrück University of Applied Sciences')})</dt><dd>{tr('Projektleitung', 'Project lead')}</dd><dt>Dr. Marco Grawunder ({tr('Uni Oldenburg', 'University of Oldenburg')})</dt><dd>{tr('Projektleitung', 'Project lead')}</dd><dt>Christian Burmeister ({tr('Uni Oldenburg', 'University of Oldenburg')})</dt><dd>{tr('Transformationen, XML', 'Transformations, XML')}</dd><dt>Kiril Schroeder, Maik Fruhner ({tr('Hochschule Osnabrück', 'Osnabrück University of Applied Sciences')})</dt><dd>{tr('Anzeige, Bedienung, Modell', 'Display, user interface, model')}</dd><dt>Fabian Schipp ({tr('Uni Oldenburg', 'University of Oldenburg')})</dt><dd>{tr('Krähenfuß-Notation, Darstellung', 'Crow’s foot notation, rendering')}</dd><dt>Timo Schröder ({tr('Hochschule Osnabrück', 'Osnabrück University of Applied Sciences')})</dt><dd>{tr('Überarbeitungen', 'Revisions')}</dd></dl>
  <p className="muted">{tr('Diese Webversion ist eine Neuentwicklung. Die Überführungsregeln wurden gegen die Ausgaben des ursprünglichen Programms getestet.', 'This web version is a rewrite. Its mapping rules are tested against the output of the original program.')}</p>
  <p className="muted">XERDi Web {__VERSION__} · <a href="./lizenzen.md" target="_blank" rel="noreferrer">{tr('Lizenzen der verwendeten Bibliotheken', 'Licences of the libraries used')}</a></p></div></Dialog>;
declare const __VERSION__: string;

export function Dialogs() {
  const dialog = useStore((s) => s.dialog), c = useStore((s) => s.confirm);
  return <>
    {dialog === 'sql' && <SqlDialog />}{dialog === 'db' && <DbDialog />}{dialog === 'rules' && <RulesDialog />}{dialog === 'settings' && <SettingsDialog />}{dialog === 'about' && <About />}{dialog === 'share' && <ShareDialog />}
    {dialog === 'imprint' && <Dialog title={tr('Impressum', 'Imprint')} onClose={closeDialog}><Imprint /></Dialog>}
    {dialog === 'privacy' && <Dialog medium title={tr('Datenschutzerklärung', 'Privacy policy')} onClose={closeDialog}><Privacy /></Dialog>}
    {dialog === 'help' && <Dialog medium title={tr('Handbuch', 'Manual')} onClose={closeDialog}><Help /></Dialog>}
    {dialog === 'shortcuts' && <Dialog title={tr('Tastenkürzel', 'Keyboard shortcuts')} onClose={closeDialog}><Shortcuts /></Dialog>}
    {c && <Dialog title={c.text} onClose={() => c.done('cancel')} foot={<><span className="grow" />{[...c.buttons].reverse().map((b) => <button key={b.value} type="button" autoFocus={b.primary} className={`button${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`} onClick={() => c.done(b.value)}>{b.label}</button>)}</>}>{c.detail && <p>{c.detail}</p>}</Dialog>}
  </>;
}
