import { Database, FilePlus2, FolderOpen, Hand, MousePointer2, PanelRight, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EXAMPLES } from '../examples';
import { ConflictError, saveDoc } from '../io/files';
import { setLang, tr } from '../i18n';
import type { Notation } from '../model/types';
import { validate } from '../model/validate';
import type { Pt } from '../render/geometry';
import * as act from '../state/actions';
import { current, get, isDirty, patchDoc, set, setSettings, toast, useDoc, useStore, type Tool } from '../state/store';
import { Canvas } from './Canvas';
import { menus, shortcut } from './commands';
import { Dialogs } from './Dialogs';
import { Glyph } from './Glyph';
import { Inspector, Segments } from './Inspector';
import { ContextMenu, MenuBar, type MenuItem } from './Menu';
import { notationName } from './texts';

export function App() {
  const lang = useStore((s) => s.settings.lang), theme = useStore((s) => s.settings.theme), panel = useStore((s) => s.settings.panel);
  setLang(lang);
  const [ctx, setCtx] = useState<{ at: Pt; items: MenuItem[] }>(), [drop, setDrop] = useState(false);
  useEffect(() => { if (theme === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (!e.isComposing && shortcut(e)) e.preventDefault(); };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDrop(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDrop(false); };
    const dropped = (e: DragEvent) => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); setDrop(false); void act.openFiles([...e.dataTransfer.files].map((file) => ({ file }))); };
    window.addEventListener('keydown', key); window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', dropped);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', dropped); };
  }, []);
  useEffect(() => { act.openLink(); window.addEventListener('hashchange', act.openLink); return () => window.removeEventListener('hashchange', act.openLink); }, []);
  useAutosave();
  return <div className="app" key={lang}>
    <header className="bar"><span className="brand"><img src="./icon.svg" alt="" width={22} height={22} />XERDi</span><MenuBar menus={menus()} /><span className="grow" /><NotationSwitch />
      {!panel && <button type="button" className="icon" title={tr('Eigenschaften anzeigen', 'Show properties')} aria-label={tr('Eigenschaften anzeigen', 'Show properties')} onClick={() => setSettings({ panel: true })}><PanelRight size={18} /></button>}
      <button type="button" className="button primary" onClick={() => set({ dialog: 'sql' })}><Database size={16} />{tr('SQL erzeugen', 'Generate SQL')}</button></header>
    <Tabs />
    <main><Tools /><div className="stage"><Canvas onMenu={(at, items) => setCtx({ at, items })} /><Welcome /></div>{panel && <Inspector />}</main>
    <Status />
    <Dialogs />
    {ctx && <ContextMenu at={ctx.at} items={ctx.items} onClose={() => setCtx(undefined)} />}
    {drop && <div className="dropzone">{tr('.eer-Datei hier ablegen', 'Drop the .eer file here')}</div>}
    <Toasts />
  </div>;
}

function useAutosave() {
  const on = useStore((s) => s.settings.autosave), docs = useStore((s) => s.docs);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(async () => {
      for (const d of get().docs) if (d.handle && isDirty(d) && !d.conflict) {
        try { const r = await saveDoc(d, false); patchDoc({ saved: d.diagram, ...(typeof r === 'object' ? r : {}) }, d.key); } catch (e) {
          if (e instanceof ConflictError) { patchDoc({ conflict: true }, d.key); toast(tr(`„${e.file.name}“ wurde anderswo geändert und deshalb nicht automatisch gespeichert. Bitte selbst speichern.`, `“${e.file.name}” was changed elsewhere and not saved automatically. Please save it yourself.`), 'error'); continue; }
          setSettings({ autosave: false }); toast(tr('Automatisches Speichern ist fehlgeschlagen und wurde abgeschaltet.', 'Automatic saving failed and was turned off.'), 'error'); return; }
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [on, docs]);
}

const NotationSwitch = () => {
  const n = useDoc((d) => d.diagram.notation);
  return <div className="notation"><Segments label={tr('Notation', 'Notation')} value={n} options={([0, 1, 2] as Notation[]).map((v) => ({ value: v, label: notationName(v) }))} onChange={act.setNotation} /></div>;
};

function Tabs() {
  const docs = useStore((s) => s.docs), active = useStore((s) => s.active);
  return <div className="doctabs" role="tablist" aria-label={tr('Diagramme', 'Diagrams')}>
    {docs.map((d) => <div key={d.key} className={`doctab${d.key === active ? ' on' : ''}`} onAuxClick={(e) => e.button === 1 && act.close(d.key)}>
      <button type="button" role="tab" aria-selected={d.key === active} onClick={() => set({ active: d.key, renaming: undefined })} title={d.handle?.name}>{d.diagram.name || tr('Ohne Namen', 'Untitled')}{isDirty(d) && <i title={tr('Nicht als Datei gespeichert', 'Not saved to a file')}>•</i>}</button>
      <button type="button" className="icon" aria-label={tr('Schließen', 'Close')} onClick={() => act.close(d.key)}><X size={14} /></button></div>)}
    <button type="button" className="icon" aria-label={tr('Neues Diagramm', 'New diagram')} title={tr('Neues Diagramm', 'New diagram')} onClick={act.newDiagram}><Plus size={16} /></button>
  </div>;
}

function Tools() {
  const tool = useStore((s) => s.tool), crow = useDoc((d) => d.diagram.notation === 2);
  const T = (t: Tool, label: string, key: string, icon: React.ReactNode) => <button key={t} type="button" aria-pressed={tool === t} title={`${label} (${key})`} onClick={() => set({ tool: t })}>{icon}<span>{label}</span></button>;
  return <div className="tools" role="toolbar" aria-label={tr('Werkzeuge', 'Tools')} aria-orientation="vertical">
    {T('select', tr('Auswählen', 'Select'), 'V', <MousePointer2 size={20} strokeWidth={1.6} />)}{T('hand', tr('Verschieben', 'Pan'), 'H', <Hand size={20} strokeWidth={1.6} />)}<hr />
    {T('entity', tr('Entität', 'Entity'), 'E', <Glyph name="entity" />)}{T('attribute', tr('Attribut', 'Attribute'), 'A', <Glyph name="attribute" />)}
    {T('relationship', tr('Beziehung', 'Relationship'), 'R', <Glyph name={crow ? 'crowRelationship' : 'relationship'} />)}{!crow && T('relationshipEdge', tr('Kante', 'Edge'), 'K', <Glyph name="relationshipEdge" />)}<hr />
    {T('generalization', tr('Generali­sierung', 'Generali­zation'), 'G', <Glyph name="generalization" />)}{T('specializationEdge', tr('Speziali­sierung', 'Speciali­zation'), 'S', <Glyph name="specializationEdge" />)}{T('category', tr('Kategorie', 'Category'), 'U', <Glyph name="category" />)}
  </div>;
}

function Welcome() {
  const empty = useDoc((d) => !d.diagram.nodes.length && !d.diagram.edges.length && !d.past.length), tool = useStore((s) => s.tool);
  if (!empty || tool !== 'select') return null;
  return <div className="welcome"><h1>{tr('Entität anlegen und losmodellieren', 'Create an entity and start modelling')}</h1>
    <div className="stack"><button type="button" className="button primary" onClick={() => act.addNode('entity', { x: current().view.x + act.viewport.w / 2 / current().view.zoom, y: current().view.y + act.viewport.h / 3 / current().view.zoom })}><FilePlus2 size={16} />{tr('Erste Entität anlegen', 'Create first entity')}</button>
      <button type="button" className="button" onClick={act.open}><FolderOpen size={16} />{tr('.eer-Datei öffnen', 'Open .eer file')}</button></div>
    <p>{tr('Oder ein Beispiel ansehen:', 'Or look at an example:')}</p>
    <div className="stack">{EXAMPLES.map((e, i) => <button key={i} type="button" className="quiet" onClick={e.open}>{e.title()}</button>)}</div></div>;
}

function Status() {
  const diagram = useDoc((d) => d.diagram), zoom = useDoc((d) => d.view.zoom), sel = useDoc((d) => d.selection.length), hidden = useDoc((d) => d.hidden.length), dirty = useDoc(isDirty), tool = useStore((s) => s.tool);
  const problems = useMemo(() => validate(diagram), [diagram]), bad = problems.filter((p) => p.severity > 1).length;
  const crow = diagram.notation === 2;
  const hint = ({
    select: sel ? tr(`${sel} ausgewählt`, `${sel} selected`) : '', hand: tr('Ziehen verschiebt die Ansicht', 'Drag to move the view'), entity: tr('Auf die Zeichenfläche klicken', 'Click the canvas'),
    relationship: crow ? tr('Von einer Entität zur anderen ziehen', 'Drag from one entity to another') : tr('Auf die Zeichenfläche klicken', 'Click the canvas'),
    relationshipEdge: tr('Von einer Entität zu einer Beziehung oder Entität ziehen', 'Drag from an entity to a relationship or entity'),
    attribute: tr('Entität, Beziehung oder Attribut anklicken', 'Click an entity, relationship or attribute'), generalization: tr('Superentität anklicken', 'Click the super entity'),
    category: tr('Die Entität anklicken, die zur Kategorie wird', 'Click the entity that becomes the category'),
    specializationEdge: tr('Von der Superentität oder dem Kreis zur Subentität ziehen, bei Kategorien zwischen Superentität und ∪', 'Drag from the super entity or circle to the sub entity; for categories between super entity and ∪'),
  } satisfies Record<Tool, string>)[tool];
  return <footer className="status"><button type="button" className={problems.length ? (bad ? 'bad' : 'warn') : 'ok'} onClick={() => { setSettings({ panel: true }); set({ panelTab: 'check' }); }}>
    {problems.length ? tr(`${problems.length} Hinweis${problems.length > 1 ? 'e' : ''} zur Struktur`, `${problems.length} structure issue${problems.length > 1 ? 's' : ''}`) : tr('Struktur in Ordnung', 'Structure is valid')}</button>
    <span role="status">{hint}</span>{hidden > 0 && <button type="button" onClick={() => act.hideAttributes(undefined, false)}>{tr(`${hidden} Attribute ausgeblendet, anzeigen`, `${hidden} attributes hidden, show`)}</button>}<span className="grow" />
    <span>{dirty ? tr('Im Browser gesichert, nicht als Datei', 'Kept in the browser, not saved as a file') : ''}</span><button type="button" onClick={() => set({ dialog: 'imprint' })}>{tr('Impressum', 'Imprint')}</button><button type="button" onClick={() => set({ dialog: 'privacy' })}>{tr('Datenschutz', 'Privacy')}</button><button type="button" title={tr('Einpassen', 'Fit')} onClick={() => act.fit()}>{Math.round(zoom * 100)} %</button></footer>;
}

const Toasts = () => { const t = useStore((s) => s.toasts); return <div className="toasts" aria-live="polite">{t.map((x) => <div key={x.id} className={`toast ${x.kind}`}>{x.text}</div>)}</div>; };
