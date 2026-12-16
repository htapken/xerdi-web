import { ArrowLeftRight, CircleCheck, Eye, EyeOff, Plus, RotateCcw, X } from 'lucide-react';
import { useId, useMemo, type ReactNode } from 'react';
import { tr } from '../i18n';
import { DATATYPES, DATATYPE_NAMES, changeDatatype } from '../model/datatypes';
import { Index, canDock, dock, nodeOf, setRange } from '../model/ops';
import type { AttributeNode, DNode, Domain, DEdge, GeneralizationNode, Notation, RelationshipEdge, SpecializationEdge, Transform, UnionEdge } from '../model/types';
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
const onEdge = (id: number, fn: (x: DEdge) => void, merge?: string) => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x) fn(x); }, merge && `${merge}${id}`);
const optional = (v: string) => (v === '' ? undefined : v);
const Role = ({ e }: { e: RelationshipEdge }) => <input value={e.role ?? ''} aria-label={tr('Rollenname', 'Role name')} placeholder={tr('Rollenname', 'Role name')} onBlur={endGesture}
  onChange={(v) => onEdge(e.id, (x) => { if (x.kind === 'relationshipEdge') { x.role = optional(v.target.value); if (!x.role) delete x.role; } }, 'role')} />;
const Predicate = ({ e, value }: { e: SpecializationEdge | UnionEdge; value?: boolean }) => <input value={e.predicate ?? ''} aria-label={value ? tr('Wert', 'Value') : tr('Prädikat', 'Predicate')} placeholder={value ? tr("Wert, z. B. 'Ingenieur'", "Value, e.g. 'Engineer'") : tr('Prädikat, z. B. Gehalt > 5000', 'Predicate, e.g. Salary > 5000')} onBlur={endGesture}
  onChange={(v) => onEdge(e.id, (x) => { if (x.kind === 'specializationEdge' || x.kind === 'unionEdge') { x.predicate = optional(v.target.value); if (!x.predicate) delete x.predicate; } }, 'pred')} />;
/** Minimum und Maximum; ungültige Zwischenstände beim Tippen bleiben bis zum Verlassen des Feldes lokal. */
function Range({ e, ix }: { e: RelationshipEdge; ix: Index }) {
  const r = ix.range(e), max = String(r.max).toUpperCase();
  const put = (a: string, b: string) => {
    const lo = /^\d{1,9}$/.test(a.trim()) ? Number(a) : r.min, hi = /^[nm*]$/i.test(b.trim()) ? 'n' as const : /^[1-9]\d{0,8}$/.test(b.trim()) ? Number(b) : r.max;
    if (lo !== r.min || hi !== r.max) edit((d) => setRange(d, e.id, lo, hi));
  };
  const field = (label: string, value: string, done: (v: string) => void) => <input key={`${label}${value}`} className="short" aria-label={label} title={label} defaultValue={value}
    onBlur={(x) => { done(x.target.value); x.target.value = value; }} onKeyDown={(x) => { if (x.key === 'Enter') x.currentTarget.blur(); }} />;
  return <div className="inline range"><span>(</span>{field(tr('Minimum', 'Minimum'), String(r.min), (v) => put(v, max))}<span>,</span>{field(tr('Maximum, N für beliebig viele', 'Maximum, N for any number'), max, (v) => put(String(r.min), v))}<span>)</span></div>;
}
const Cardinality = ({ e, ix, notation }: { e: RelationshipEdge; ix: Index; notation: Notation }) => {
  const set = (fn: (x: RelationshipEdge) => void) => edit((d) => { const x = d.edges.find((y) => y.id === e.id); if (x?.kind === 'relationshipEdge') fn(x); });
  return <div className="inline"><Segments label={tr('Kardinalität', 'Cardinality')} value={e.cardinality} options={['1', 'n', 'm'].map((v) => ({ value: v, label: v.toUpperCase() }))} onChange={(v) => set((x) => { x.cardinality = v; })} />
    <Check label="total" hint={notation === 1 ? tr('in Chen nicht sichtbar', 'not shown in Chen') : undefined} value={e.total} onChange={(v) => set((x) => { x.total = v; })} /></div>;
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
    {'name' in n && <Field label={tr('Name', 'Name')}>{(id) => <Text id={id} value={n.name} onChange={(v) => put((x) => { if ('name' in x) x.name = v; }, 'name')} />}</Field>}
    {n.kind === 'entity' && <Check label={tr('Schwache Entität', 'Weak entity')} value={n.weak} onChange={(v) => put((x) => { if (x.kind === 'entity') x.weak = v; })} />}
    {n.kind === 'relationship' && <>
      <Check label={tr('Identifizierende Beziehung', 'Identifying relationship')} value={n.identifying} onChange={(v) => put((x) => { if (x.kind === 'relationship') x.identifying = v; })} />
      <section><h3>{tr('Teilnehmer', 'Participants')}</h3>
        {ix.participants(n.id).map((p) => <div key={p.edge.id} className="participant"><button type="button" className="link" onClick={() => patchDoc({ selection: [p.entity] })}>{ix.entity(p.entity).name}</button>{ix.d.minmax && notation === 0 ? <Range e={p.edge} ix={ix} /> : <Cardinality e={p.edge} ix={ix} notation={notation} />}<Role e={p.edge} /></div>)}
        {!ix.participants(n.id).length && <p className="muted">{tr('Noch keine Entität verbunden.', 'No entity connected yet.')}</p>}</section></>}
    {n.kind === 'attribute' && <>
      <Field label={tr('Schlüssel', 'Key')}>{(id) => <select id={id} value={n.key} onChange={(e) => put((x) => { if (x.kind === 'attribute') x.key = e.target.value as AttributeNode['key']; })}>
        <option value="none">{tr('kein Schlüssel', 'no key')}</option><option value="primary">{ix.kind(ix.ownerOf(n.id)) === 'entity' && ix.entity(ix.ownerOf(n.id)!).weak ? tr('partieller Schlüssel', 'partial key') : tr('Primärschlüssel', 'primary key')}</option><option value="candidate">{tr('Schlüsselkandidat', 'candidate key')}</option></select>}</Field>
      <div className="inline wrap"><Check label={tr('mehrwertig', 'multivalued')} value={n.multivalued} onChange={(v) => put((x) => { if (x.kind === 'attribute') x.multivalued = v; })} /><Check label={tr('abgeleitet', 'derived')} value={n.derived} onChange={(v) => put((x) => { if (x.kind === 'attribute') x.derived = v; })} /></div>
      <Owner n={n} ix={ix} /></>}
    {n.kind === 'generalization' && <>
      <Field label={tr('Art', 'Type')}>{() => <Segments label={tr('Art', 'Type')} value={n.disjoint ? 1 : 0} options={[{ value: 1, label: tr('disjunkt', 'disjoint') }, { value: 0, label: tr('überlappend', 'overlapping') }]} onChange={(v) => put((x) => { if (x.kind === 'generalization') x.disjoint = v === 1; })} />}</Field>
      <Check label="Total" hint={tr('Jede Superentität gehört zu mindestens einer Subentität.', 'Every super entity belongs to at least one sub entity.')} value={n.total} onChange={(v) => put((x) => { if (x.kind === 'generalization') x.total = v; })} />
      <Predicates n={n} ix={ix} />
      <TransformField value={n.transform} onChange={(t) => put((x) => { if (x.kind === 'generalization') x.transform = t; })} />
      <button type="button" className="button" onClick={act.transformSingle}>{tr('Jetzt umwandeln', 'Convert now')}</button></>}
    {n.kind === 'category' && <CategoryProps id={n.id} ix={ix} />}
    {'description' in n && <Field label={tr('Beschreibung', 'Description')}>{(id) => <Text id={id} area value={n.description} onChange={(v) => put((x) => { if ('description' in x) x.description = v; }, 'desc')} />}</Field>}
    {n.kind === 'attribute' && !ix.isComplex(n.id) && <DomainEditor n={n} />}
    {(n.kind === 'entity' || n.kind === 'relationship') && list(tr('Attribute', 'Attributes'), n.kind)}
    {n.kind === 'attribute' && list(tr('Komponenten', 'Components'), 'attribute')}
    <section><h3>{tr('Farben', 'Colours')}</h3><Colours ids={[n.id]} fg={n.fg} bg={n.bg} /></section>
  </>;
}
function Predicates({ n, ix }: { n: GeneralizationNode; ix: Index }) {
  const sup = ix.superOfSpot(n.id), defining = ix.definingAttribute(n);
  return <section><h3>{tr('Prädikate', 'Predicates')}</h3>
    <Field label={tr('Definierendes Attribut', 'Defining attribute')} hint={defining ? tr('Bei den Subentitäten steht der jeweilige Wert. Umwandlungsoption 3 verwendet dieses Attribut statt „type“.', 'Enter the matching value for each sub entity. Conversion option 3 uses this attribute instead of “type”.') : undefined}>{(id) =>
      <select id={id} value={n.attribute ?? ''} onChange={(e) => act.editNode(n.id, (x) => { if (x.kind !== 'generalization') return; if (e.target.value) x.attribute = Number(e.target.value); else delete x.attribute; })}>
        <option value="">{tr('keines', 'none')}</option>{n.attribute !== undefined && !defining && <option value={n.attribute}>{tr('(gehört nicht zur Superentität)', '(not part of the super entity)')}</option>}
        {sup !== undefined && ix.allAttributesOf(sup).filter((a) => !ix.isComplex(a)).map((a) => <option key={a} value={a}>{ix.attribute(a).name}</option>)}</select>}</Field>
    {ix.specEdgesOf(n.id).map((e) => { const s = nodeOf(e.to); return s !== undefined && <div key={e.id} className="participant"><button type="button" className="link" onClick={() => patchDoc({ selection: [s] })}>{ix.entity(s).name}</button><Predicate e={e} value={!!defining} /></div>; })}</section>;
}
function CategoryProps({ id, ix }: { id: number; ix: Index }) {
  const n = ix.nodes.get(id), c = ix.categoryOf(id);
  if (n?.kind !== 'category') return null;
  const link = (e: number) => <button type="button" className="link" onClick={() => patchDoc({ selection: [e] })}>{ix.entity(e).name}</button>;
  return <>
    <div className="field"><span className="label">{tr('Kategorie', 'Category')}</span>{c !== undefined ? link(c) : <p className="muted">{tr('Noch nicht verbunden.', 'Not connected yet.')}</p>}</div>
    <Check label="Total" hint={tr('Jede Entität der Superentitäten gehört zur Kategorie.', 'Every member of the super entities belongs to the category.')} value={n.total} onChange={(v) => act.editNode(id, (x) => { if (x.kind === 'category') x.total = v; })} />
    <Check label={tr('Gemeinsamer Schlüssel', 'Shared key')} hint={n.sharedKey ? tr('Die Kategorie übernimmt den Schlüssel der Superentitäten. SQL kann diese Verbindung nicht erzwingen.', 'The category adopts the key of the super entities. SQL cannot enforce this link.') : tr('Aus: Die Kategorie erhält einen Surrogatschlüssel, auf den jede Superentität verweist.', 'Off: the category gets a surrogate key that each super entity references.')} value={n.sharedKey} onChange={(v) => act.editNode(id, (x) => { if (x.kind === 'category') x.sharedKey = v; })} />
    <section><h3>{tr('Superentitäten', 'Super entities')}</h3>
      {ix.unionEdgesOf(id).map((e) => { const s = nodeOf(e.to); return s !== undefined && <div key={e.id} className="participant">{link(s)}<Predicate e={e} /></div>; })}
      {!ix.unionOf(id).length && <p className="muted">{tr('Mit der Spezialisierungskante zwischen Superentität und ∪ ziehen.', 'Drag the specialization edge between a super entity and ∪.')}</p>}</section>
    <button type="button" className="button" onClick={act.transformSingle}>{tr('Jetzt umwandeln', 'Convert now')}</button></>;
}
function Owner({ n, ix }: { n: AttributeNode; ix: Index }) {
  const e = ix.ownEdge(n.id);
  if (!e) return null;
  const options = ix.d.nodes.filter((x) => 'name' in x && canDock(ix, e, 'to', x.id));
  return <Field label={tr('Gehört zu', 'Belongs to')}>{(id) => <select id={id} value={String(nodeOf(e.to) ?? '')} onChange={(v) => edit((d) => { dock(d, e.id, 'to', { node: Number(v.target.value) }); })}>
    {nodeOf(e.to) === undefined && <option value="">{tr('(nicht verbunden)', '(not connected)')}</option>}
    {options.map((o) => <option key={o.id} value={o.id}>{'name' in o ? o.name : ''} ({kindName(o.kind)})</option>)}</select>}</Field>;
}

function EdgeProps({ id, ix }: { id: number; ix: Index }) {
  const e = ix.d.edges.find((x) => x.id === id)!, name = (i?: number) => { const n = i === undefined ? undefined : ix.nodes.get(i); return !n ? tr('(offen)', '(open)') : 'name' in n ? n.name : kindName(n.kind); };
  return <>
    <dl className="ends"><dt>{tr('Von', 'From')}</dt><dd>{name(nodeOf(e.from))}</dd><dt>{tr('Nach', 'To')}</dt><dd>{name(nodeOf(e.to))}</dd></dl>
    {e.kind === 'relationshipEdge' && <>
      <div className="field"><span className="label">{tr('Rollenname', 'Role name')}</span><Role e={e} /></div>
      <Field label={tr('Kardinalität', 'Cardinality')}>{() => <Cardinality e={e} ix={ix} notation={ix.d.notation} />}</Field>
      <div className="field"><span className="label">(min,max)</span><Range e={e} ix={ix} /><small>{tr('Wie oft jede Entität mindestens und höchstens teilnimmt. Totalität und Kardinalität passen sich an.', 'How often each entity participates at least and at most. Totality and cardinality follow.')}</small></div></>}
    {(e.kind === 'specializationEdge' || e.kind === 'unionEdge') && (() => {
      const g = ix.nodes.get(nodeOf(e.from) ?? -1), value = g?.kind === 'generalization' && !!ix.definingAttribute(g);
      return <div className="field"><span className="label">{value ? tr('Wert des definierenden Attributs', 'Value of the defining attribute') : tr('Prädikat', 'Predicate')}</span><Predicate e={e} value={value} /></div>;
    })()}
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
    {d.notation === 0 && <Field label={tr('Strukturelle Einschränkungen', 'Structural constraints')}>{() => <Segments label={tr('Strukturelle Einschränkungen', 'Structural constraints')} value={d.minmax ? 1 : 0} options={[{ value: 0, label: '1 : N' }, { value: 1, label: '(min,max)' }]} onChange={(v) => { if (!!v !== !!d.minmax) act.toggleMinmax(); }} />}</Field>}
    <dl className="counts">{(['entity', 'relationship', 'attribute', 'generalization', 'category'] as const).map((k) => <div key={k}><dt>{{ entity: tr('Entitäten', 'Entities'), relationship: tr('Beziehungen', 'Relationships'), attribute: tr('Attribute', 'Attributes'), generalization: tr('Generalisierungen', 'Generalizations'), category: tr('Kategorien', 'Categories') }[k]}</dt><dd>{count(k)}</dd></div>)}</dl>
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
