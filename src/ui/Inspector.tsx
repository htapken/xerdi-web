import { ArrowLeftRight, CircleCheck, Eye, EyeOff, Plus, RotateCcw, X } from 'lucide-react';
import { useId, useMemo, type ReactNode } from 'react';
import { tr } from '../i18n';
import { DATATYPES, DATATYPE_NAMES, changeDatatype } from '../model/datatypes';
import { Index, canDock, dock, kleukerLabel, nodeOf, setKleuker } from '../model/ops';
import type { AttributeNode, DNode, Domain, Notation, RelationshipEdge, Transform } from '../model/types';
import { validate } from '../model/validate';
import * as act from '../state/actions';
import { edit, endGesture, patchDoc, set, setSettings, useDoc, useStore } from '../state/store';
import { datatypeName, kindName, notationName, paramName, problemText, transformHelp, transformName } from './texts';

// ---------------------------------------------------------------- Formularbausteine
export const Field = ({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) => {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
};
export const Check = ({ label, value, onChange, disabled, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) =>
  <label className="check"><input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;
export function Segments<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="segments" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
const Text = ({ value, onChange, area, id, placeholder }: { value: string; onChange: (v: string) => void; area?: boolean; id?: string; placeholder?: string }) => (area
  ? <textarea id={id} rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={endGesture} />
  : <input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={endGesture} />);

const PAPER = ['#FFFFFF', '#FFF4C9', '#FFE1CC', '#FAD7DF', '#E6DCF7', '#D5E6FB', '#D2F0EA', '#DDF0CF', '#E3E8ED'];
const INK = ['#000000', '#8C2F2F', '#8A4B08', '#1F6B3A', '#0F5D73', '#1B49A8', '#5B36A0', '#5A6672'];
function Colours({ ids, fg, bg }: { ids: number[]; fg?: string; bg?: string }) {
  const put = (k: 'fg' | 'bg', v?: string) => edit((d) => { for (const n of d.nodes) if (ids.includes(n.id)) { if (v) n[k] = v; else delete n[k]; } }, `col${k}`);
  const row = (k: 'fg' | 'bg', label: string, list: string[], value?: string) => <div className="colours" role="group" aria-label={label}><span>{label}</span><div>
    <button type="button" className="swatch none" aria-pressed={!value} title={tr('Standard', 'Default')} onClick={() => put(k)} />
    {list.map((c) => <button key={c} type="button" className="swatch" style={{ background: c }} aria-label={c} aria-pressed={value === c} onClick={() => put(k, c)} />)}
    <input type="color" aria-label={tr('Eigene Farbe', 'Custom colour')} value={value ?? (k === 'fg' ? '#000000' : '#ffffff')} onChange={(e) => put(k, e.target.value.toUpperCase())} onBlur={endGesture} />
  </div></div>;
  return <>{row('bg', tr('Füllung', 'Fill'), PAPER, bg)}{row('fg', tr('Linie und Text', 'Line and text'), INK, fg)}</>;
}

// ---------------------------------------------------------------- Einzelne Elemente
const Cardinality = ({ e, ix, notation }: { e: RelationshipEdge; ix: Index; notation: Notation }) => {
  const set = (fn: (x: RelationshipEdge) => void) => edit((d) => { const x = d.edges.find((y) => y.id === e.id); if (x?.kind === 'relationshipEdge') fn(x); });
  if (notation === 1) return <Segments label={tr('Kardinalität', 'Cardinality')} value={kleukerLabel(ix, e)} options={(['1', 'C', 'N', 'NC'] as const).map((v) => ({ value: v, label: v }))} onChange={(v) => edit((d) => setKleuker(d, e.id, v))} />;
  return <div className="inline"><Segments label={tr('Kardinalität', 'Cardinality')} value={e.cardinality} options={['1', 'n', 'm'].map((v) => ({ value: v, label: v.toUpperCase() }))} onChange={(v) => set((x) => { x.cardinality = v; })} />
    <Check label="total" value={e.total} onChange={(v) => set((x) => { x.total = v; })} /></div>;
};
const TransformField = ({ value, onChange }: { value: Transform; onChange: (t: Transform) => void }) => <Field label={tr('Umwandlung ins ER-Modell', 'Conversion to the ER model')} hint={transformHelp(value)}>{(id) =>
  <select id={id} value={value} onChange={(e) => onChange(e.target.value as Transform)}>{(['auto', '1', '2', '3', '4'] as Transform[]).map((t) => <option key={t} value={t}>{transformName(t)}</option>)}</select>}</Field>;

function DomainEditor({ n }: { n: AttributeNode }) {
  const d = n.domain, { params, facets } = DATATYPES[d.datatype];
  const put = (fn: (x: Domain) => Domain | void, merge?: string) => edit((g) => { const a = g.nodes.find((x) => x.id === n.id); if (a?.kind === 'attribute') a.domain = fn(a.domain) ?? a.domain; }, merge && `${merge}${n.id}`);
  const opt = (k: 'minimum' | 'maximum' | 'pattern' | 'default', label: string, hint?: string) => <Field label={label} hint={hint}>{(id) => <Text id={id} value={d[k] ?? ''} onChange={(v) => put((x) => { if (v === '') delete x[k]; else x[k] = v; }, k)} />}</Field>;
  return <section><h3>{tr('Domäne', 'Domain')}</h3>
    <Field label={tr('Datentyp', 'Data type')}>{(id) => <select id={id} value={d.datatype} onChange={(e) => put((x) => changeDatatype(x, e.target.value as Domain['datatype']))}>{DATATYPE_NAMES.map((t) => <option key={t} value={t}>{t}: {datatypeName(t)}</option>)}</select>}</Field>
    {params.some((p) => p.type === 'integer') && <div className="cols">{params.filter((p) => p.type === 'integer').map((p) => <Field key={p.name} label={paramName(p.name)}>{(id) =>
      <input id={id} type="number" min={p.min} value={String(d.params[p.name])} onChange={(e) => { const v = e.target.valueAsNumber; if (Number.isFinite(v)) put((x) => { x.params[p.name] = Math.max(p.min ?? 0, Math.trunc(v)); }, p.name); }} onBlur={endGesture} />}</Field>)}</div>}
    {params.filter((p) => p.type === 'boolean').map((p) => <Check key={p.name} label={paramName(p.name)} value={d.params[p.name] === true} onChange={(v) => put((x) => { x.params[p.name] = v; })} />)}
    <Check label={tr('Pflichtangabe (NOT NULL)', 'Required (NOT NULL)')} value={d.notNull} onChange={(v) => put((x) => { x.notNull = v; })} />
    {opt('default', tr('Default-Wert', 'Default value'))}
    {facets.includes('minimum') && <div className="cols">{opt('minimum', 'Minimum')}{opt('maximum', 'Maximum')}</div>}
    {facets.includes('pattern') && opt('pattern', tr('Muster', 'Pattern'), tr('SQL-LIKE: % für beliebig viele, _ für ein Zeichen', 'SQL LIKE: % for any number of characters, _ for one'))}
    {facets.includes('enumeration') && <div className="field"><span className="label">{tr('Erlaubte Werte', 'Allowed values')}</span>
      {d.enumeration.map((v, i) => <div className="inline" key={i}><input value={v} aria-label={`${tr('Wert', 'Value')} ${i + 1}`} onChange={(e) => put((x) => { x.enumeration[i] = e.target.value; }, `enum${i}-`)} onBlur={endGesture} />
        <button type="button" className="icon" aria-label={tr('Wert entfernen', 'Remove value')} onClick={() => put((x) => { x.enumeration.splice(i, 1); })}><X size={15} /></button></div>)}
      <button type="button" className="quiet" onClick={() => put((x) => { x.enumeration.push(''); })}><Plus size={15} />{tr('Wert hinzufügen', 'Add value')}</button></div>}
  </section>;
}

function NodeProps({ n, ix }: { n: DNode; ix: Index }) {
  const hidden = useDoc((d) => d.hidden), notation = useDoc((d) => d.diagram.notation);
  const put = (fn: (x: DNode) => void, merge?: string) => act.editNode(n.id, fn, merge && `${merge}${n.id}`);
  const attrs = ix.attributesOf(n.id), off = ix.allAttributesOf(n.id).some((a) => hidden.includes(a));
  const list = (title: string, kind: 'entity' | 'relationship' | 'attribute') => <section><div className="head"><h3>{title}</h3>
    {kind !== 'attribute' && attrs.length > 0 && <button type="button" className="icon" title={off ? tr('Attribute anzeigen', 'Show attributes') : tr('Attribute ausblenden', 'Hide attributes')} aria-label={off ? tr('Attribute anzeigen', 'Show attributes') : tr('Attribute ausblenden', 'Hide attributes')} onClick={() => act.hideAttributes([n.id], !off)}>{off ? <EyeOff size={15} /> : <Eye size={15} />}</button>}</div>
    {attrs.map((a) => { const x = ix.attribute(a); return <button key={a} type="button" className="item" onClick={() => patchDoc({ selection: [a] })}><span className={x.key !== 'none' ? (ix.isPartialKey(a) ? 'key partial' : 'key') : ''}>{x.name}</span><code>{ix.isComplex(a) ? tr('zusammengesetzt', 'composite') : x.domain.datatype}</code></button>; })}
    <button type="button" className="quiet" onClick={() => act.addAttribute(n.id)}><Plus size={15} />{kind === 'attribute' ? tr('Komponente hinzufügen', 'Add component') : tr('Attribut hinzufügen', 'Add attribute')}</button></section>;
  return <>
    {n.kind !== 'generalization' && <Field label={tr('Name', 'Name')}>{(id) => <Text id={id} value={n.name} onChange={(v) => put((x) => { if ('name' in x) x.name = v; }, 'name')} />}</Field>}
    {n.kind === 'entity' && <Check label={tr('Schwache Entität', 'Weak entity')} value={n.weak} onChange={(v) => put((x) => { if (x.kind === 'entity') x.weak = v; })} />}
    {n.kind === 'relationship' && <>
      <Check label={tr('Identifizierende Beziehung', 'Identifying relationship')} value={n.identifying} onChange={(v) => put((x) => { if (x.kind === 'relationship') x.identifying = v; })} />
      <section><h3>{tr('Teilnehmer', 'Participants')}</h3>
        {ix.participants(n.id).map((p) => <div key={p.edge.id} className="participant"><button type="button" className="link" onClick={() => patchDoc({ selection: [p.entity] })}>{ix.entity(p.entity).name}</button><Cardinality e={p.edge} ix={ix} notation={notation} /></div>)}
        {!ix.participants(n.id).length && <p className="muted">{tr('Noch keine Entität verbunden.', 'No entity connected yet.')}</p>}</section></>}
    {n.kind === 'attribute' && <>
      <Field label={tr('Schlüssel', 'Key')}>{(id) => <select id={id} value={n.key} onChange={(e) => put((x) => { if (x.kind === 'attribute') x.key = e.target.value as AttributeNode['key']; })}>
        <option value="none">{tr('kein Schlüssel', 'no key')}</option><option value="primary">{ix.kind(ix.ownerOf(n.id)) === 'entity' && ix.entity(ix.ownerOf(n.id)!).weak ? tr('partieller Schlüssel', 'partial key') : tr('Primärschlüssel', 'primary key')}</option><option value="candidate">{tr('Schlüsselkandidat', 'candidate key')}</option></select>}</Field>
      <div className="inline wrap"><Check label={tr('mehrwertig', 'multivalued')} value={n.multivalued} onChange={(v) => put((x) => { if (x.kind === 'attribute') x.multivalued = v; })} /><Check label={tr('abgeleitet', 'derived')} value={n.derived} onChange={(v) => put((x) => { if (x.kind === 'attribute') x.derived = v; })} /></div>
      <Owner n={n} ix={ix} /></>}
    {n.kind === 'generalization' && <>
      <Field label={tr('Art', 'Type')}>{() => <Segments label={tr('Art', 'Type')} value={n.disjoint ? 1 : 0} options={[{ value: 1, label: tr('disjunkt', 'disjoint') }, { value: 0, label: tr('überlappend', 'overlapping') }]} onChange={(v) => put((x) => { if (x.kind === 'generalization') x.disjoint = v === 1; })} />}</Field>
      <Check label="Total" hint={tr('Jede Superentität gehört zu mindestens einer Subentität.', 'Every super entity belongs to at least one sub entity.')} value={n.total} onChange={(v) => put((x) => { if (x.kind === 'generalization') x.total = v; })} />
      <TransformField value={n.transform} onChange={(t) => put((x) => { if (x.kind === 'generalization') x.transform = t; })} />
      <button type="button" className="button" onClick={act.transformSingle}>{tr('Jetzt umwandeln', 'Convert now')}</button></>}
    {n.kind !== 'generalization' && <Field label={tr('Beschreibung', 'Description')}>{(id) => <Text id={id} area value={n.description} onChange={(v) => put((x) => { if ('description' in x) x.description = v; }, 'desc')} />}</Field>}
    {n.kind === 'attribute' && !ix.isComplex(n.id) && <DomainEditor n={n} />}
    {(n.kind === 'entity' || n.kind === 'relationship') && list(tr('Attribute', 'Attributes'), n.kind)}
    {n.kind === 'attribute' && list(tr('Komponenten', 'Components'), 'attribute')}
    <section><h3>{tr('Farben', 'Colours')}</h3><Colours ids={[n.id]} fg={n.fg} bg={n.bg} /></section>
  </>;
}
function Owner({ n, ix }: { n: AttributeNode; ix: Index }) {
  const e = ix.ownEdge(n.id);
  if (!e) return null;
  const options = ix.d.nodes.filter((x) => x.kind !== 'generalization' && canDock(ix, e, 'to', x.id));
  return <Field label={tr('Gehört zu', 'Belongs to')}>{(id) => <select id={id} value={String(nodeOf(e.to) ?? '')} onChange={(v) => edit((d) => { dock(d, e.id, 'to', { node: Number(v.target.value) }); })}>
    {nodeOf(e.to) === undefined && <option value="">{tr('(nicht verbunden)', '(not connected)')}</option>}
    {options.map((o) => <option key={o.id} value={o.id}>{'name' in o ? o.name : ''} ({kindName(o.kind)})</option>)}</select>}</Field>;
}

function EdgeProps({ id, ix }: { id: number; ix: Index }) {
  const e = ix.d.edges.find((x) => x.id === id)!, name = (i?: number) => { const n = i === undefined ? undefined : ix.nodes.get(i); return !n ? tr('(offen)', '(open)') : 'name' in n ? n.name : kindName(n.kind); };
  return <>
    <dl className="ends"><dt>{tr('Von', 'From')}</dt><dd>{name(nodeOf(e.from))}</dd><dt>{tr('Nach', 'To')}</dt><dd>{name(nodeOf(e.to))}</dd></dl>
    {e.kind === 'relationshipEdge' && <Field label={tr('Kardinalität', 'Cardinality')}>{() => <Cardinality e={e} ix={ix} notation={ix.d.notation} />}</Field>}
    {e.kind === 'specializationEdge' && ix.isDirect(e) && <>
      <button type="button" className="button" onClick={() => act.switchSpecialization(id)}><ArrowLeftRight size={15} />{tr('Richtung umkehren', 'Reverse direction')}</button>
      <TransformField value={e.transform} onChange={(t) => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x?.kind === 'specializationEdge') x.transform = t; })} /></>}
    <p className="muted">{tr('Die Enden lassen sich mit der Maus auf ein anderes Element ziehen.', 'Drag either end onto another element to reconnect it.')}</p>
  </>;
}

function DiagramProps({ ix }: { ix: Index }) {
  const d = ix.d, count = (k: string) => d.nodes.filter((n) => n.kind === k).length;
  return <>
    <Field label={tr('Name', 'Name')}>{(id) => <Text id={id} value={d.name} onChange={(v) => edit((x) => { x.name = v; }, 'dname')} />}</Field>
    <Field label={tr('Beschreibung', 'Description')}>{(id) => <Text id={id} area value={d.description} onChange={(v) => edit((x) => { x.description = v; }, 'ddesc')} />}</Field>
    <Field label={tr('Notation', 'Notation')}>{(id) => <select id={id} value={d.notation} onChange={(e) => act.setNotation(Number(e.target.value) as Notation)}>{([0, 1, 2] as Notation[]).map((n) => <option key={n} value={n}>{notationName(n)}</option>)}</select>}</Field>
    <dl className="counts">{(['entity', 'relationship', 'attribute', 'generalization'] as const).map((k) => <div key={k}><dt>{{ entity: tr('Entitäten', 'Entities'), relationship: tr('Beziehungen', 'Relationships'), attribute: tr('Attribute', 'Attributes'), generalization: tr('Generalisierungen', 'Generalizations') }[k]}</dt><dd>{count(k)}</dd></div>)}</dl>
    <button type="button" className="button" onClick={() => set({ dialog: 'rules' })}>{tr('Business-Rules bearbeiten', 'Edit business rules')}{d.rules.length > 0 && ` (${d.rules.length})`}</button>
  </>;
}

function Problems() {
  const diagram = useDoc((d) => d.diagram), auto = useStore((s) => s.settings.autoValidate);
  const list = useMemo(() => validate(diagram), [diagram]), ix = useMemo(() => new Index(diagram), [diagram]);
  const nameOf = (id: number) => { const n = ix.nodes.get(id); if (n) return 'name' in n ? n.name : kindName(n.kind); const e = diagram.edges.find((x) => x.id === id); return e ? kindName(e.kind) : ''; };
  return <div className="problems">
    {!list.length && <p className="fine"><CircleCheck size={18} />{diagram.nodes.length ? tr('Keine Probleme gefunden.', 'No problems found.') : tr('Das Diagramm ist leer.', 'The diagram is empty.')}</p>}
    {list.map((p, i) => <button key={i} type="button" className={`problem sev${p.severity}`} onClick={() => act.reveal([p.id])}><strong>{nameOf(p.id)}</strong><span>{problemText(p.code)}</span></button>)}
    {list.length > 0 && <dl className="legend"><dt className="sev3" /><dd>{tr('Struktur fehlerhaft', 'Faulty structure')}</dd><dt className="sev2" /><dd>{tr('Verbindung fehlt', 'Connection missing')}</dd><dt className="sev1" /><dd>{tr('Nicht sinnvoll', 'Questionable')}</dd></dl>}
    <Check label={tr('Im Diagramm markieren', 'Mark in the diagram')} value={auto} onChange={(v) => setSettings({ autoValidate: v })} />
  </div>;
}

export function Inspector() {
  const diagram = useDoc((d) => d.diagram), selection = useDoc((d) => d.selection), tab = useStore((s) => s.panelTab);
  const ix = useMemo(() => new Index(diagram), [diagram]), count = useMemo(() => validate(diagram).length, [diagram]);
  const n = selection.length === 1 ? ix.nodes.get(selection[0]) : undefined, e = selection.length === 1 ? diagram.edges.find((x) => x.id === selection[0]) : undefined;
  const title = n ? kindName(n.kind) : e ? kindName(e.kind) : selection.length ? tr(`${selection.length} Elemente`, `${selection.length} elements`) : tr('Diagramm', 'Diagram');
  const nodes = selection.filter((i) => ix.nodes.has(i));
  return <aside className="inspector" aria-label={tr('Eigenschaften', 'Properties')}>
    <div className="tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'props'} onClick={() => set({ panelTab: 'props' })}>{tr('Eigenschaften', 'Properties')}</button>
      <button type="button" role="tab" aria-selected={tab === 'check'} onClick={() => set({ panelTab: 'check' })}>{tr('Prüfung', 'Validation')}{count > 0 && <b>{count}</b>}</button>
      <button type="button" className="icon" aria-label={tr('Bereich schließen', 'Close panel')} title={tr('Bereich schließen', 'Close panel')} onClick={() => setSettings({ panel: false })}><X size={16} /></button>
    </div>
    <div className="scroll">{tab === 'check' ? <Problems /> : <><h2>{title}</h2>
      {n ? <NodeProps key={n.id} n={n} ix={ix} /> : e ? <EdgeProps id={e.id} ix={ix} /> : selection.length ? <>
        {nodes.length > 0 && <><Colours ids={nodes} /><div className="stack">
          <button type="button" className="button" onClick={() => act.hideAttributes(nodes, true)}><EyeOff size={15} />{tr('Attribute ausblenden', 'Hide attributes')}</button>
          <button type="button" className="button" onClick={() => act.hideAttributes(nodes, false)}><Eye size={15} />{tr('Attribute anzeigen', 'Show attributes')}</button></div></>}
        <button type="button" className="button" onClick={() => patchDoc({ selection: [] })}><RotateCcw size={15} />{tr('Auswahl aufheben', 'Clear selection')}</button></> : <DiagramProps ix={ix} />}</>}</div>
  </aside>;
}
