import { tr } from '../i18n';
import { Index, setRange } from '../model/ops';
import type { AttributeNode, GeneralizationNode, Notation, RelationshipEdge, Transform } from '../model/types';
import type { Pt } from '../render/geometry';
import * as act from '../state/actions';
import { current, edit, get, isDirty, redo, select, set, setSettings, undo, type Tool } from '../state/store';
import { EXAMPLES } from '../examples';
import { SEP, type MenuItem } from './Menu';
import { notationName, transformName } from './texts';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** Tastenkürzel lesbar, „Mod“ steht für Strg bzw. ⌘ */
export const keys = (s: string) => s.split('+').map((k) => (mac
  ? ({ Mod: '⌘', Shift: '⇧', Alt: '⌥', Del: '⌫', Enter: '↩' }[k] ?? k)
  : ({ Mod: tr('Strg', 'Ctrl'), Shift: tr('Umschalt', 'Shift'), Del: tr('Entf', 'Del') }[k] ?? k))).join(mac ? '' : '+');

const useTool = (t: Tool) => () => set({ tool: t });
export const toolItems = (p?: Pt): MenuItem[] => {
  const crow = current().diagram.notation === 2;
  return [
    { label: tr('Entität', 'Entity'), keys: 'E', run: p ? () => act.addNode('entity', p) : useTool('entity') },
    { label: tr('Beziehung', 'Relationship'), keys: 'R', run: p && !crow ? () => act.addNode('relationship', p) : useTool('relationship') },
    ...(crow ? [] : [{ label: tr('Beziehungskante', 'Relationship edge'), keys: 'K', run: useTool('relationshipEdge') }]),
    { label: tr('Attribut', 'Attribute'), keys: 'A', run: p ? () => act.addAttribute(undefined, p) : useTool('attribute') },
    { label: tr('Generalisierung', 'Generalization'), keys: 'G', run: p ? () => act.addGeneralization(undefined, p) : useTool('generalization') },
    { label: tr('Spezialisierungskante', 'Specialization edge'), keys: 'S', run: useTool('specializationEdge') },
    { label: tr('Kategorie (Union-Typ)', 'Category (union type)'), keys: 'U', run: p ? () => act.addCategory(undefined, p) : useTool('category') },
  ];
};
const notations = (): MenuItem[] => ([0, 1, 2] as Notation[]).map((n) => ({ label: notationName(n), checked: current().diagram.notation === n, run: () => act.setNotation(n) }));
const transforms = (value: Transform | undefined, run: (t: Transform) => void): MenuItem[] => (['auto', '1', '2', '3', '4'] as Transform[]).map((t) => ({ label: transformName(t), checked: value === t, run: () => run(t) }));

export function menus() {
  return [
    { label: tr('Datei', 'File'), items: (): MenuItem[] => {
      const s = get(), d = current();
      return [
        { label: tr('Neues Diagramm', 'New diagram'), keys: keys('Alt+N'), run: act.newDiagram },
        { label: tr('Öffnen …', 'Open…'), keys: keys('Mod+O'), run: act.open },
        { label: tr('Beispiele', 'Examples'), items: EXAMPLES.map((e) => ({ label: e.title(), run: () => e.open() })) },
        SEP,
        { label: tr('Speichern', 'Save'), keys: keys('Mod+S'), run: () => act.save() },
        { label: tr('Speichern unter …', 'Save as…'), keys: keys('Mod+Shift+S'), run: () => act.save(true) },
        { label: tr('Alle speichern', 'Save all'), disabled: !s.docs.some(isDirty), run: act.saveAll },
        { label: tr('Per Link teilen …', 'Share by link…'), disabled: !d.diagram.nodes.length, run: () => set({ dialog: 'share' }) },
        { label: tr('Datei komprimieren', 'Compress file'), checked: d.compressed, run: () => set((x) => ({ docs: x.docs.map((y) => (y.key === d.key ? { ...y, compressed: !y.compressed } : y)) })) },
        { label: tr('Automatisch speichern', 'Save automatically'), checked: s.settings.autosave, run: () => setSettings({ autosave: !s.settings.autosave }) },
        SEP,
        { label: tr('Als Bild exportieren', 'Export as image'), items: [
          { label: 'PNG', run: () => act.exportAs('png') }, { label: 'JPEG', run: () => act.exportAs('jpg') }, { label: 'SVG', run: () => act.exportAs('svg') },
          { label: 'EPS', run: () => act.exportAs('eps') }, { label: 'PDF', run: () => act.exportAs('pdf') }] },
        { label: tr('Als Dokument exportieren', 'Export as document'), items: [{ label: 'PDF', run: () => act.exportAs('docpdf') }, { label: 'HTML', run: () => act.exportAs('html') }] },
        SEP,
        { label: tr('Schließen', 'Close'), keys: keys('Alt+W'), run: () => act.close() },
        { label: tr('Alle schließen', 'Close all'), run: act.closeAll },
      ];
    } },
    { label: tr('Bearbeiten', 'Edit'), items: (): MenuItem[] => {
      const d = current(), none = !d.selection.length;
      return [
        { label: tr('Rückgängig', 'Undo'), keys: keys('Mod+Z'), disabled: !d.past.length, run: undo },
        { label: tr('Wiederherstellen', 'Redo'), keys: keys('Mod+Y'), disabled: !d.future.length, run: redo },
        SEP,
        { label: tr('Kopieren', 'Copy'), keys: keys('Mod+C'), disabled: none, run: act.copy },
        { label: tr('Einfügen', 'Paste'), keys: keys('Mod+V'), disabled: !get().clipboard, run: () => act.paste() },
        { label: tr('Als Bild in die Zwischenablage', 'Copy as image'), keys: keys('Mod+Shift+C'), run: act.copyImage },
        { label: tr('Entfernen', 'Delete'), keys: keys('Del'), disabled: none, run: act.del },
        { label: tr('Umbenennen', 'Rename'), keys: 'F2', disabled: none, run: act.rename },
        SEP,
        { label: tr('Alles auswählen', 'Select all'), keys: keys('Mod+A'), run: act.selectAll },
        { label: tr('Auswahl umkehren', 'Invert selection'), keys: keys('Mod+I'), run: act.invertSelection },
        SEP,
        { label: tr('Neues Element', 'New element'), items: toolItems() },
      ];
    } },
    { label: 'Transformation', items: (): MenuItem[] => [
      { label: tr('Generalisierung oder Kategorie umwandeln', 'Convert generalization or category'), keys: 'F8', disabled: act.selectedGeneralization() === undefined, run: act.transformSingle },
      { label: tr('Alle Generalisierungen und Kategorien umwandeln', 'Convert all generalizations and categories'), keys: 'F7', run: act.transformAll },
      { label: tr('SQL-Skript erzeugen …', 'Generate SQL script…'), keys: 'F9', run: () => set({ dialog: 'sql' }) },
    ] },
    { label: tr('Diagramm', 'Diagram'), items: (): MenuItem[] => [
      { label: tr('Notation', 'Notation'), items: notations() },
      { label: tr('(min,max) statt Kardinalität', '(min,max) instead of cardinality'), checked: !!current().diagram.minmax, disabled: current().diagram.notation !== 0, run: act.toggleMinmax },
      { label: tr('Business-Rules …', 'Business rules…'), keys: keys('Mod+B'), run: () => set({ dialog: 'rules' }) },
      { label: tr('Diagramm prüfen', 'Validate diagram'), keys: 'F4', run: () => { setSettings({ panel: true }); set({ panelTab: 'check' }); } },
      { label: tr('Automatisch prüfen', 'Validate automatically'), checked: get().settings.autoValidate, run: () => setSettings({ autoValidate: !get().settings.autoValidate }) },
      SEP,
      { label: tr('Zeichenfläche trimmen', 'Trim canvas'), run: act.trim },
      SEP,
      { label: tr('Nächstes Diagramm', 'Next diagram'), keys: keys('Alt+PageDown').replace('PageDown', tr('Bild↓', 'PgDn')), disabled: get().docs.length < 2, run: () => act.step(1) },
      { label: tr('Vorheriges Diagramm', 'Previous diagram'), keys: keys('Alt+PageUp').replace('PageUp', tr('Bild↑', 'PgUp')), disabled: get().docs.length < 2, run: () => act.step(-1) },
    ] },
    { label: tr('Ansicht', 'View'), items: (): MenuItem[] => {
      const s = get().settings;
      return [
        { label: tr('Vergrößern', 'Zoom in'), keys: `${keys('Mod')}${mac ? '' : '+'}+`, run: () => act.zoomBy(1.2) },
        { label: tr('Verkleinern', 'Zoom out'), keys: keys('Mod+-'), run: () => act.zoomBy(1 / 1.2) },
        { label: tr('Einpassen', 'Fit'), keys: keys('Mod+0'), run: () => act.fit() },
        { label: tr('Klein (70 %)', 'Small (70%)'), keys: keys('Alt+1'), run: () => act.zoomTo(0.7) },
        { label: tr('Normal (100 %)', 'Normal (100%)'), keys: keys('Alt+2'), run: () => act.zoomTo(1) },
        { label: tr('Groß (150 %)', 'Large (150%)'), keys: keys('Alt+3'), run: () => act.zoomTo(1.5) },
        SEP,
        { label: tr('Alle Attribute ausblenden', 'Hide all attributes'), run: () => act.hideAttributes(undefined, true) },
        { label: tr('Alle Attribute anzeigen', 'Show all attributes'), disabled: !current().hidden.length, run: () => act.hideAttributes(undefined, false) },
        SEP,
        { label: tr('Eigenschaften', 'Properties'), checked: s.panel, run: () => setSettings({ panel: !s.panel }) },
        { label: tr('Übersichtskarte', 'Overview map'), checked: s.minimap, run: () => setSettings({ minimap: !s.minimap }) },
        { label: tr('An Nachbarn ausrichten', 'Snap to neighbours'), checked: s.snap, run: () => setSettings({ snap: !s.snap }) },
        { label: tr('Einstellungen …', 'Settings…'), run: () => set({ dialog: 'settings' }) },
      ];
    } },
    { label: tr('Sprache', 'Language'), items: (): MenuItem[] => (['de', 'en'] as const).map((l) => ({ label: l === 'de' ? 'Deutsch' : 'English', checked: get().settings.lang === l, run: () => setSettings({ lang: l }) })) },
    { label: tr('Hilfe', 'Help'), items: (): MenuItem[] => [
      { label: tr('Handbuch', 'Manual'), keys: 'F1', run: () => set({ dialog: 'help' }) },
      { label: tr('Tastenkürzel', 'Keyboard shortcuts'), keys: '?', run: () => set({ dialog: 'shortcuts' }) },
      { label: tr('Über XERDi', 'About XERDi'), run: () => set({ dialog: 'about' }) },
      SEP,
      { label: tr('Impressum', 'Imprint'), run: () => set({ dialog: 'imprint' }) },
      { label: tr('Datenschutzerklärung', 'Privacy policy'), run: () => set({ dialog: 'privacy' }) },
    ] },
  ];
}

/** Kontextmenü passend zur Auswahl; `p` ist die Stelle im Diagramm. */
export function contextMenu(p: Pt): MenuItem[] {
  const doc = current(), ix = new Index(doc.diagram), sel = doc.selection;
  const paste: MenuItem = { label: tr('Einfügen', 'Paste'), keys: keys('Mod+V'), disabled: !get().clipboard, run: () => act.paste(p) };
  if (!sel.length) return [...toolItems(p), SEP, paste, { label: tr('Alles auswählen', 'Select all'), keys: keys('Mod+A'), run: act.selectAll }, SEP, { label: tr('Notation', 'Notation'), items: notations() }, { label: tr('Einpassen', 'Fit'), keys: keys('Mod+0'), run: () => act.fit() }];
  const id = sel[0], n = sel.length === 1 ? ix.nodes.get(id) : undefined, e = sel.length === 1 ? doc.diagram.edges.find((x) => x.id === id) : undefined;
  const out: MenuItem[] = [];
  if (n?.kind === 'entity' || n?.kind === 'relationship') {
    const attrs = ix.allAttributesOf(id), hidden = attrs.some((a) => doc.hidden.includes(a));
    out.push({ label: tr('Attribut hinzufügen', 'Add attribute'), run: () => act.addAttribute(id) });
    if (n.kind === 'entity') out.push({ label: tr('Schwach', 'Weak'), checked: n.weak, run: () => act.editNode(id, (x) => { if (x.kind === 'entity') x.weak = !x.weak; }) });
    else out.push({ label: tr('Identifizierend', 'Identifying'), checked: n.identifying, run: () => act.editNode(id, (x) => { if (x.kind === 'relationship') x.identifying = !x.identifying; }) });
    out.push({ label: tr('Attribute auswählen', 'Select attributes'), disabled: !attrs.length, run: () => act.selectAttributes(id) },
      { label: hidden ? tr('Attribute anzeigen', 'Show attributes') : tr('Attribute ausblenden', 'Hide attributes'), disabled: !attrs.length, run: () => act.hideAttributes([id], !hidden) });
  } else if (n?.kind === 'attribute') {
    const t = (label: string, checked: boolean, fn: (x: AttributeNode) => void): MenuItem => ({ label, checked, run: () => act.editNode(id, (x) => { if (x.kind === 'attribute') fn(x); }) });
    out.push({ label: tr('Komponente hinzufügen', 'Add component'), run: () => act.addAttribute(id) },
      t(ix.isPartialKey(id) || (ix.kind(ix.ownerOf(id)) === 'entity' && ix.entity(ix.ownerOf(id)!).weak) ? tr('Partieller Schlüssel', 'Partial key') : tr('Primärschlüssel', 'Primary key'), n.key === 'primary', (x) => { x.key = x.key === 'primary' ? 'none' : 'primary'; }),
      t(tr('Schlüsselkandidat', 'Candidate key'), n.key === 'candidate', (x) => { x.key = x.key === 'candidate' ? 'none' : 'candidate'; }),
      t(tr('Mehrwertig', 'Multivalued'), n.multivalued, (x) => { x.multivalued = !x.multivalued; }), t(tr('Abgeleitet', 'Derived'), n.derived, (x) => { x.derived = !x.derived; }));
  } else if (n?.kind === 'generalization') {
    const t = (label: string, checked: boolean, fn: (x: GeneralizationNode) => void): MenuItem => ({ label, checked, run: () => act.editNode(id, (x) => { if (x.kind === 'generalization') fn(x); }) });
    out.push(t(tr('Disjunkt', 'Disjoint'), n.disjoint, (x) => { x.disjoint = true; }), t(tr('Überlappend', 'Overlapping'), !n.disjoint, (x) => { x.disjoint = false; }), t('Total', n.total, (x) => { x.total = !x.total; }),
      { label: tr('Umwandlungsoption', 'Conversion option'), items: transforms(n.transform, (v) => act.editNode(id, (x) => { if (x.kind === 'generalization') x.transform = v; })) },
      { label: tr('Jetzt umwandeln', 'Convert now'), keys: 'F8', run: act.transformSingle });
  } else if (n?.kind === 'category') {
    out.push({ label: 'Total', checked: n.total, run: () => act.editNode(id, (x) => { if (x.kind === 'category') x.total = !x.total; }) }, { label: tr('Jetzt umwandeln', 'Convert now'), keys: 'F8', run: act.transformSingle });
  } else if (e?.kind === 'relationshipEdge' && doc.diagram.minmax && doc.diagram.notation === 0) {
    const r = ix.range(e);
    for (const [min, max] of [[0, 1], [1, 1], [0, 'n'], [1, 'n']] as const) out.push({ label: `(${min},${max === 'n' ? 'N' : max})`, checked: r.min === min && r.max === max, run: () => edit((d) => setRange(d, id, min, max)) });
  } else if (e?.kind === 'relationshipEdge') {
    const E = (fn: (x: RelationshipEdge) => void) => () => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x?.kind === 'relationshipEdge') fn(x); });
    {
      for (const c of ['1', 'n', 'm']) out.push({ label: c.toUpperCase(), checked: e.cardinality === c, run: E((x) => { x.cardinality = c; }) });
      out.push({ label: tr('Totale Teilnahme', 'Total participation'), checked: e.total, run: E((x) => { x.total = !x.total; }) });
    }
  } else if (e?.kind === 'specializationEdge' && ix.isDirect(e)) {
    out.push({ label: tr('Richtung umkehren', 'Reverse direction'), run: () => act.switchSpecialization(id) },
      { label: tr('Umwandlungsoption', 'Conversion option'), items: transforms(e.transform, (v) => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x?.kind === 'specializationEdge') x.transform = v; })) },
      { label: tr('Jetzt umwandeln', 'Convert now'), keys: 'F8', run: act.transformSingle });
  } else if (sel.length > 1) {
    const owners = sel.filter((i) => ix.nodes.has(i));
    out.push({ label: tr('Attribute ausblenden', 'Hide attributes'), run: () => act.hideAttributes(owners, true) }, { label: tr('Attribute anzeigen', 'Show attributes'), run: () => act.hideAttributes(owners, false) });
  }
  if (out.length) out.push(SEP);
  if (n && 'name' in n) out.push({ label: tr('Umbenennen', 'Rename'), keys: 'F2', run: act.rename });
  out.push({ label: tr('Kopieren', 'Copy'), keys: keys('Mod+C'), run: act.copy }, paste, { label: tr('Als Bild in die Zwischenablage', 'Copy as image'), keys: keys('Mod+Shift+C'), run: act.copyImage }, { label: tr('Entfernen', 'Delete'), keys: keys('Del'), run: act.del });
  return out;
}

/** Globale Tastenkürzel. Liefert true, wenn die Taste verarbeitet wurde. */
export function shortcut(e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), s = e.shiftKey, code = e.code;
  const field = (e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]');
  if (get().dialog || get().confirm) return false;
  const go = (fn: () => unknown) => { void fn(); return true; };
  // Auch aus Eingabefeldern erreichbar
  if (mod && k === 's') return go(() => act.save(s));
  if (mod && k === 'o') return go(act.open);
  if (e.key === 'F9') return go(() => set({ dialog: 'sql' }));
  if (e.key === 'F1') return go(() => set({ dialog: 'help' }));
  if (field || (e.target as HTMLElement).closest?.('[role=menu]')) return false;
  if (mod && !e.altKey) switch (k) {
    case 'z': return go(s ? redo : undo);
    case 'y': return go(redo);
    case 'c': if (!s && String(getSelection() ?? '')) return false; return go(s ? act.copyImage : act.copy);
    case 'v': return get().clipboard ? go(() => act.paste()) : false;
    case 'a': return go(act.selectAll);
    case 'i': return go(act.invertSelection);
    case 'b': return go(() => set({ dialog: 'rules' }));
    case 'n': return go(act.newDiagram);
    case '+': case '=': return go(() => act.zoomBy(1.2));
    case '-': return go(() => act.zoomBy(1 / 1.2));
    case '0': return go(() => act.fit());
    case '1': return go(() => act.zoomTo(0.7));
    case '2': return go(() => act.zoomTo(1));
    case '3': return go(() => act.zoomTo(1.5));
    case 'f4': return go(() => (s ? act.closeAll() : act.close()));
    default: return false;
  }
  if (e.altKey) switch (code) {
    case 'KeyN': return go(act.newDiagram);
    case 'KeyW': return go(() => act.close());
    case 'Digit1': return go(() => act.zoomTo(0.7));
    case 'Digit2': return go(() => act.zoomTo(1));
    case 'Digit3': return go(() => act.zoomTo(1.5));
    case 'PageDown': return go(() => act.step(1));
    case 'PageUp': return go(() => act.step(-1));
  }
  const by = 60;
  switch (e.key) {
    case 'Delete': case 'Backspace': return go(act.del);
    case 'F2': case 'Enter': if ((e.target as HTMLElement).closest('button')) return false; return go(act.rename);
    case 'F4': return go(() => { setSettings({ panel: true }); set({ panelTab: 'check' }); });
    case 'F7': return go(act.transformAll);
    case 'F8': return go(act.transformSingle);
    case '?': return go(() => set({ dialog: 'shortcuts' }));
    case 'Escape': return go(() => { if (get().tool !== 'select') set({ tool: 'select' }); else select([]); });
    // Umschalt verschiebt die Ansicht, sonst wird die Auswahl bewegt.
    case 'ArrowLeft': return go(() => (s || !current().selection.length ? act.pan(-by, 0) : act.nudge(e.altKey ? -1 : -5, 0)));
    case 'ArrowRight': return go(() => (s || !current().selection.length ? act.pan(by, 0) : act.nudge(e.altKey ? 1 : 5, 0)));
    case 'ArrowUp': return go(() => (s || !current().selection.length ? act.pan(0, -by) : act.nudge(0, e.altKey ? -1 : -5)));
    case 'ArrowDown': return go(() => (s || !current().selection.length ? act.pan(0, by) : act.nudge(0, e.altKey ? 1 : 5)));
  }
  if (mod || e.altKey) return false;
  const tool = ({ v: 'select', h: 'hand', e: 'entity', r: 'relationship', k: 'relationshipEdge', a: 'attribute', g: 'generalization', s: 'specializationEdge', u: 'category' } as Record<string, Tool>)[k];
  return tool ? go(() => set({ tool: tool === 'relationshipEdge' && current().diagram.notation === 2 ? 'relationship' : tool })) : false;
}
