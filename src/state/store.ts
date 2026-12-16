import { create } from 'zustand';
import { getLang, setLang, tr, type Lang } from '../i18n';
import { emptyDiagram } from '../model/ops';
import type { Diagram, NodeKind, Transform } from '../model/types';
import { DIALECTS, type DialectId } from '../transform';

export interface View { x: number; y: number; zoom: number }
export interface Doc {
  key: string; diagram: Diagram; past: Diagram[]; future: Diagram[];
  /** zuletzt gespeicherter Stand; `undefined`, wenn es ungesicherte Änderungen aus einer früheren Sitzung gibt */
  saved?: Diagram; handle?: FileSystemFileHandle; compressed: boolean;
  /** Dateiinhalt, wie er hier zuletzt gelesen oder geschrieben wurde */
  disk?: Uint8Array;
  /** Die Datei wurde anderswo geändert; automatisches Speichern pausiert bis zur Entscheidung. */
  conflict?: boolean;
  view: View; hidden: number[]; selection: number[];
}
export type Tool = 'select' | 'hand' | NodeKind | 'relationshipEdge' | 'specializationEdge';
export type DialogName = 'sql' | 'rules' | 'settings' | 'help' | 'shortcuts' | 'about' | 'db' | 'share' | 'imprint' | 'privacy';
export interface Settings {
  lang: Lang; theme: 'system' | 'light' | 'dark'; transform: Transform; autosave: boolean; autoValidate: boolean; minimap: boolean; panel: boolean; snap: boolean;
  sql: { dialect: DialectId; autoKeys: boolean; delimited: boolean; strict: boolean; skipDerived: boolean };
}
export interface Toast { id: number; text: string; kind: 'info' | 'error' }
interface State {
  docs: Doc[]; active: string; tool: Tool; clipboard?: Diagram; pasted: number; settings: Settings; dialog?: DialogName; sqlText?: string;
  renaming?: number; panelTab: 'props' | 'check'; toasts: Toast[];
  confirm?: { text: string; detail?: string; buttons: { label: string; value: string; primary?: boolean; danger?: boolean }[]; done: (v: string) => void };
}

const DEFAULTS: Settings = {
  lang: getLang(), theme: 'system', transform: '3', autosave: false, autoValidate: true, minimap: true, panel: globalThis.innerWidth > 820, snap: true,
  sql: { dialect: 'postgresql', autoKeys: false, delimited: false, strict: false, skipDerived: false },
};
let counter = 0;
const newKey = () => `${Date.now().toString(36)}-${counter++}`;
export function newDoc(diagram: Diagram, o: Partial<Doc> = {}): Doc {
  return { key: newKey(), diagram, past: [], future: [], saved: diagram, compressed: true, view: { x: -60, y: -60, zoom: 1 }, hidden: [], selection: [], ...o };
}

// ---------------------------------------------------------------- Sitzung im Browser
const SESSION = 'xerdi.session', SETTINGS = 'xerdi.settings';
interface Stored { active: string; docs: { key: string; diagram: Diagram; dirty: boolean; compressed: boolean; view: View; hidden: number[] }[] }
const read = <T,>(k: string): T | undefined => { try { const s = localStorage.getItem(k); return s ? (JSON.parse(s) as T) : undefined; } catch { return undefined; } };

function initial(): State {
  const s = read<Partial<Settings>>(SETTINGS);
  const settings: Settings = { ...DEFAULTS, ...s, sql: { ...DEFAULTS.sql, ...s?.sql } };
  // Gespeicherte Auswahl eines entfernten Dialekts ersetzen
  if (!DIALECTS.some((d) => d.id === settings.sql.dialect)) settings.sql.dialect = DIALECTS.find((d) => settings.sql.dialect.includes(d.id))?.id ?? DEFAULTS.sql.dialect;
  setLang(settings.lang);
  const session = read<Stored>(SESSION);
  const docs = (session?.docs ?? []).filter((x) => x?.diagram?.nodes && x.diagram.edges)
    // Das Programm startet immer in der Elmasri/Navathe-Notation.
    .map((x) => ({ ...x, diagram: { ...x.diagram, notation: 0 as const } }))
    .map((x) => newDoc(x.diagram, { key: x.key, saved: x.dirty ? undefined : x.diagram, compressed: x.compressed, view: x.view, hidden: x.hidden ?? [] }));
  if (!docs.length) docs.push(newDoc(emptyDiagram(tr('Neues Diagramm', 'New diagram'))));
  return { docs, active: docs.some((d) => d.key === session?.active) ? session!.active : docs[0].key, tool: 'select', pasted: 0, settings, panelTab: 'props', toasts: [] };
}

export const useStore = create<State>()(initial);
export const get = useStore.getState;
export const set = useStore.setState;

let timer: ReturnType<typeof setTimeout> | undefined, warned = false;
/** Stand, den dieser Tab zuletzt mit dem Browser-Speicher abgeglichen hat, je Diagramm */
const synced = new Map<string, string>();
const fingerprint = new Map<string, [Doc, string]>();
const pack = (d: Doc): Stored['docs'][number] => ({ key: d.key, diagram: d.diagram, dirty: d.saved !== d.diagram, compressed: d.compressed, view: d.view, hidden: d.hidden });
const textOf = (d: Doc) => { const c = fingerprint.get(d.key); if (c && c[0] === d) return c[1]; const t = JSON.stringify({ ...pack(d), view: undefined }); fingerprint.set(d.key, [d, t]); return t; };
for (const d of get().docs) synced.set(d.key, textOf(d));
/**
 * Mehrere Tabs teilen sich den Browser-Speicher. Geschrieben wird deshalb nur, was sich in diesem Tab geändert hat;
 * Diagramme und Änderungen anderer Tabs bleiben stehen.
 */
function merged(docs: Doc[]): Stored['docs'] {
  const stored = new Map((read<Stored>(SESSION)?.docs ?? []).map((d) => [d.key, d]));
  const mine = docs.map((d) => {
    const text = textOf(d), other = stored.get(d.key);
    if (other && synced.get(d.key) === text) return { ...other, view: d.view };
    synced.set(d.key, text);
    return pack(d);
  });
  const open = new Set(docs.map((d) => d.key));
  const foreign = [...stored.values()].filter((d) => !open.has(d.key) && !synced.has(d.key) && (d.dirty || d.diagram.nodes.length > 0));
  return [...mine, ...foreign];
}
function persist() {
  const { docs, active, settings } = get();
  try {
    localStorage.setItem(SETTINGS, JSON.stringify(settings));
    const s: Stored = { active, docs: merged(docs) };
    localStorage.setItem(SESSION, JSON.stringify(s));
  } catch {
    if (!warned) { warned = true; toast(tr('Der Browser-Speicher ist voll oder gesperrt. Bitte Diagramme als Datei speichern.', 'Browser storage is full or blocked. Please save your diagrams as files.'), 'error'); }
  }
}
useStore.subscribe((s, p) => {
  if (s.docs === p.docs && s.active === p.active && s.settings === p.settings) return;
  clearTimeout(timer); timer = setTimeout(persist, 400);
});
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
}

// ---------------------------------------------------------------- Zugriffe
export const current = (s = get()): Doc => s.docs.find((d) => d.key === s.active) ?? s.docs[0];
export const useDoc = <T,>(f: (d: Doc) => T): T => useStore((s) => f(current(s)));
export const isDirty = (d: Doc) => d.saved !== d.diagram;

export function patchDoc(p: Partial<Doc> | ((d: Doc) => Partial<Doc>), key = get().active) {
  set((s) => ({ docs: s.docs.map((d) => (d.key === key ? { ...d, ...(typeof p === 'function' ? p(d) : p) } : d)) }));
}
export const setSettings = (p: Partial<Settings>) => set((s) => ({ settings: { ...s.settings, ...p } }));

const HISTORY = 200;
let gesture: string | undefined;
/** Beendet das Zusammenfassen aufeinanderfolgender Änderungen. */
export const endGesture = () => { gesture = undefined; };
/**
 * Ändert das aktive Diagramm. Änderungen mit gleichem `merge`-Schlüssel (Ziehen, Tippen)
 * ergeben einen gemeinsamen Schritt in der Rückgängig-Liste.
 */
export function edit(fn: (draft: Diagram) => void, merge?: string) {
  const d = current(), next = structuredClone(d.diagram);
  fn(next);
  const joined = merge !== undefined && merge === gesture && d.past.length > 0;
  gesture = merge;
  const ids = new Set([...next.nodes, ...next.edges].map((x) => x.id));
  patchDoc({ diagram: next, past: joined ? d.past : [...d.past.slice(-HISTORY), d.diagram], future: [], selection: d.selection.filter((i) => ids.has(i)) });
}
export function undo() {
  const d = current(), prev = d.past.at(-1);
  endGesture();
  if (prev) patchDoc({ diagram: prev, past: d.past.slice(0, -1), future: [d.diagram, ...d.future], selection: [] });
  set({ renaming: undefined });
}
export function redo() {
  const d = current(), [next, ...rest] = d.future;
  endGesture();
  if (next) patchDoc({ diagram: next, past: [...d.past, d.diagram], future: rest, selection: [] });
}
/** Bricht die laufende Geste ab und stellt den Stand davor wieder her. */
export function cancelGesture(merge: string) {
  const d = current(), prev = d.past.at(-1);
  if (gesture === merge && prev) patchDoc({ diagram: prev, past: d.past.slice(0, -1) });
  endGesture();
}

export const select = (ids: number[]) => patchDoc({ selection: [...new Set(ids)] });

export function openDoc(d: Doc) {
  set((s) => {
    const only = s.docs.length === 1 ? s.docs[0] : undefined;
    // Ein unberührtes leeres Startdiagramm wird ersetzt.
    const replace = only && !only.diagram.nodes.length && !only.past.length && !isDirty(only);
    return { docs: replace ? [d] : [...s.docs, d], active: d.key, tool: 'select', renaming: undefined };
  });
}

let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 8000 : 3500);
}
export function ask(text: string, buttons: { label: string; value: string; primary?: boolean; danger?: boolean }[], detail?: string): Promise<string> {
  return new Promise((ok) => set({ confirm: { text, detail, buttons, done: (v) => { set({ confirm: undefined }); ok(v); } } }));
}
