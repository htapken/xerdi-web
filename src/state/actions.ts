import { ConflictError, download, pickFiles, saveDoc } from '../io/files';
import { fromLink } from '../io/link';
import { EerFormatError, fromBytes, safeName } from '../io/xml';
import { tr } from '../i18n';
import { Index, emptyDiagram, extract, insert, makeEdge, makeNode, nextId, nodeOf, remove, switchDirection } from '../model/ops';
import type { Diagram, DNode, End, Notation } from '../model/types';
import { centre, grow, overlaps, union, type Box, type Pt } from '../render/geometry';
import { buildScene, classicSize, type Scene } from '../render/scene';
import { toEps, toPdf, toRaster, toSvg } from '../render/export';
import { toDocumentHtml, toDocumentPdf } from '../render/document';
import { eliminateGeneralizations, hasGeneralizations } from '../transform/eer2er';
import { ask, current, edit, endGesture, get, isDirty, newDoc, openDoc, patchDoc, select, set, toast, type Doc } from './store';

export const names = () => ({ entity: tr('Entität', 'Entity'), relationship: tr('Beziehung', 'Relationship'), attribute: tr('Attribut', 'Attribute') });

// ---------------------------------------------------------------- Geometrie am aktiven Diagramm
/** Größe der Zeichenfläche in Bildschirmpixeln, gesetzt von der Canvas-Komponente */
export const viewport = { w: 1000, h: 700 };

let cache: { d: Diagram; h: number[]; s: Scene } | undefined;
export function sceneOf(doc: Doc): Scene {
  if (cache?.d !== doc.diagram || cache.h !== doc.hidden) cache = { d: doc.diagram, h: doc.hidden, s: buildScene(doc.diagram, { hidden: new Set(doc.hidden) }) };
  return cache.s;
}
export const centreOf = (doc = current()) => { const s = sceneOf(doc); return (id: number): Pt => { const b = s.node.get(id)?.box; if (b) return centre(b); const n = doc.diagram.nodes.find((x) => x.id === id); return n ? { x: n.x + 30, y: n.y + 20 } : { x: 0, y: 0 }; }; };

/** Ändert einen Knoten so, dass seine Mitte trotz neuer Größe am selben Ort bleibt. */
export function reshape(n: DNode, fn: () => void) {
  const a = classicSize(n);
  fn();
  const b = classicSize(n);
  n.x += (a.w - b.w) / 2; n.y += (a.h - b.h) / 2;
}
export function editNode(id: number, fn: (n: DNode) => void, merge?: string) {
  edit((d) => { const n = d.nodes.find((x) => x.id === id); if (n) reshape(n, () => fn(n)); }, merge);
}
const place = (n: DNode, c: Pt) => { const s = classicSize(n); n.x = Math.round(c.x - s.w / 2); n.y = Math.round(c.y - s.h / 2); return n; };

/** Sucht rund um den Besitzer einen freien Platz für ein neues Attribut. */
function freeSpot(doc: Doc, owner: number, n: DNode): Pt {
  const s = sceneOf(doc), o = s.node.get(owner)?.box;
  if (!o) return { x: 0, y: 0 };
  const c = centre(o), size = classicSize(n), ix = new Index(doc.diagram);
  const parent = ix.kind(owner) === 'attribute' ? ix.parentOf(owner) : undefined;
  const pc = parent !== undefined ? s.node.get(parent)?.box : undefined;
  // Komponenten wachsen vom Besitzer weg, Attribute bevorzugt nach oben.
  const start = pc ? Math.atan2(c.y - centre(pc).y, c.x - centre(pc).x) : -Math.PI / 2;
  for (let ring = 0; ring < 5; ring++) for (let i = 0; i < 12; i++) {
    const a = start + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6);
    const p = { x: c.x + Math.cos(a) * (o.w / 2 + 62 + ring * 52), y: c.y + Math.sin(a) * (o.h / 2 + 46 + ring * 42) };
    const b: Box = { x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h };
    if (!s.nodes.some((x) => x.rowOf === undefined && overlaps(grow(x.box, 8), b))) return p;
  }
  return { x: c.x, y: c.y - 120 };
}

// ---------------------------------------------------------------- Elemente anlegen
const done = (id: number, rename: boolean) => { select([id]); set({ renaming: rename ? id : undefined, panelTab: 'props' }); };

export function addNode(kind: 'entity' | 'relationship', p: Pt) {
  let id = 0;
  edit((d) => { id = nextId(d); d.nodes.push(place(makeNode(kind, id, 0, 0, names()), p)); });
  done(id, true);
}
export function addAttribute(owner: number | undefined, p?: Pt) {
  const doc = current();
  let id = 0;
  edit((d) => {
    id = nextId(d);
    const n = makeNode('attribute', id, 0, 0, names());
    const c = p ?? (owner !== undefined ? freeSpot(doc, owner, n) : { x: 0, y: 0 });
    d.nodes.push(place(n, c));
    d.edges.push(makeEdge('attributeEdge', id + 1, { node: id }, owner !== undefined ? { node: owner } : { x: c.x + 90, y: c.y + 50 }));
  });
  done(id, true);
}
export function addGeneralization(sup: number | undefined, p: Pt) {
  const o = sup !== undefined ? sceneOf(current()).node.get(sup)?.box : undefined;
  let id = 0;
  edit((d) => {
    id = nextId(d);
    const c = o && Math.hypot(p.x - centre(o).x, p.y - centre(o).y) < Math.max(o.w, o.h) / 2 + 20 ? { x: centre(o).x, y: o.y + o.h + 55 } : p;
    d.nodes.push(place(makeNode('generalization', id, 0, 0, names(), get().settings.transform), c));
    d.edges.push(makeEdge('generalizationEdge', id + 1, { node: id }, sup !== undefined ? { node: sup } : { x: c.x, y: c.y - 70 }));
  });
  done(id, false);
}
/** Die angeklickte Entität wird Kategorie; die Superentitäten folgen mit der Spezialisierungskante. */
export function addCategory(sub: number | undefined, p: Pt) {
  const doc = current(), o = sub !== undefined ? sceneOf(doc).node.get(sub)?.box : undefined;
  if (sub !== undefined && new Index(doc.diagram).spotOf(sub) !== undefined) return toast(tr('Diese Entität ist bereits eine Kategorie.', 'This entity is already a category.'));
  let id = 0;
  edit((d) => {
    id = nextId(d);
    const c = o && Math.hypot(p.x - centre(o).x, p.y - centre(o).y) < Math.max(o.w, o.h) / 2 + 20 ? { x: centre(o).x, y: o.y - 60 } : p;
    d.nodes.push(place(makeNode('category', id, 0, 0, names()), c));
    d.edges.push(makeEdge('categoryEdge', id + 1, { node: id }, sub !== undefined ? { node: sub } : { x: c.x, y: c.y + 70 }));
  });
  done(id, false);
}
export function addSpecialization(from: End, to: End) {
  let id = 0;
  const ix = new Index(current().diagram), spot = [from, to].find((e) => ix.kind(nodeOf(e)) === 'category');
  if (spot) {
    edit((d) => { id = nextId(d); d.edges.push(makeEdge('unionEdge', id, spot, spot === from ? to : from)); });
    return done(id, false);
  }
  edit((d) => { id = nextId(d); d.edges.push(makeEdge('specializationEdge', id, from, to, get().settings.transform)); });
  done(id, false);
}
/** Verbindet Entität und Beziehung. Zwischen zwei Entitäten entsteht die Beziehung gleich mit. */
export function connect(a: End, b: End) {
  const doc = current(), ix = new Index(doc.diagram), ka = ix.kind(nodeOf(a)), kb = ix.kind(nodeOf(b)), at = centreOf(doc);
  let id = 0, rename = false;
  edit((d) => {
    id = nextId(d);
    if (ka === 'entity' && kb === 'entity') {
      const p = at(nodeOf(a)!), q = at(nodeOf(b)!), self = nodeOf(a) === nodeOf(b);
      d.nodes.push(place(makeNode('relationship', id, 0, 0, names()), self ? { x: p.x + 190, y: p.y } : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }));
      d.edges.push(makeEdge('relationshipEdge', id + 1, { node: id }, a), makeEdge('relationshipEdge', id + 2, { node: id }, b));
      rename = true;
    } else {
      d.edges.push(makeEdge('relationshipEdge', id, a, b));
      // Ein zuvor gesetztes Maximum der ersten Teilnahme legt die Kardinalität der zweiten fest.
      const e = d.edges.at(-1)!, p = e.kind === 'relationshipEdge' ? new Index(d).partner(e) : undefined;
      if (e.kind === 'relationshipEdge' && p?.max !== undefined) e.cardinality = p.max === 1 ? '1' : 'n';
    }
  });
  done(id, rename);
}

// ---------------------------------------------------------------- Datei
export const newDiagram = () => {
  const n = get().docs.length;
  set((s) => { const d = newDoc(emptyDiagram(tr('Neues Diagramm', 'New diagram') + (n ? ` ${n + 1}` : ''))); return { docs: [...s.docs, d], active: d.key }; });
};
export async function openFiles(files: { file: File; handle?: FileSystemFileHandle }[]) {
  for (const { file, handle } of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()), { diagram, zoom } = fromBytes(bytes);
      if (!diagram.name) diagram.name = file.name.replace(/\.(eer|xml)$/i, '');
      openDoc(newDoc(diagram, { handle, disk: bytes, compressed: bytes[0] === 0x50 && bytes[1] === 0x4b, view: { x: 0, y: 0, zoom } }));
      requestAnimationFrame(() => fit(true));
    } catch (e) {
      if (!(e instanceof EerFormatError)) console.error(e);
      toast(tr(`„${file.name}“ ist keine gültige XERDi-Datei.`, `“${file.name}” is not a valid XERDi file.`), 'error');
    }
  }
}
export const open = async () => openFiles(await pickFiles());
/** Öffnet das Diagramm aus der Adresse, falls sie eines enthält, und entfernt es dort. */
export function openLink() {
  const { hash, pathname, search } = location;
  try {
    const d = fromLink(hash);
    if (!d) return;
    history.replaceState(null, '', pathname + search);
    openDoc(newDoc(d, { saved: undefined }));
    requestAnimationFrame(() => fit(true));
    toast(tr(`„${d.name}“ aus dem Link geöffnet. Änderungen bleiben bei Ihnen.`, `Opened “${d.name}” from the link. Changes stay with you.`));
  } catch {
    history.replaceState(null, '', pathname + search);
    toast(tr('Der Link enthält kein vollständiges Diagramm. Möglicherweise wurde er abgeschnitten.', 'The link does not contain a complete diagram. It may have been cut off.'), 'error');
  }
}
export async function save(as = false, key = get().active, force = false): Promise<boolean> {
  const d = get().docs.find((x) => x.key === key);
  if (!d) return false;
  try {
    const r = await saveDoc(d, as, force);
    if (r === false) return false;
    patchDoc({ saved: d.diagram, ...(typeof r === 'object' ? { ...r, conflict: undefined } : {}) }, key);
    toast(typeof r === 'object' ? tr(`„${r.handle.name}“ gespeichert.`, `“${r.handle.name}” saved.`) : tr('Datei heruntergeladen.', 'File downloaded.'));
    return true;
  } catch (e) {
    if (e instanceof ConflictError) {
      patchDoc({ conflict: true }, key);
      const a = await ask(tr(`„${e.file.name}“ wurde inzwischen geändert`, `“${e.file.name}” has been changed`), [
        { label: tr('Als Kopie speichern …', 'Save as a copy…'), value: 'copy', primary: true }, { label: tr('Andere Fassung öffnen', 'Open other version'), value: 'open' },
        { label: tr('Überschreiben', 'Overwrite'), value: 'force', danger: true }, { label: tr('Abbrechen', 'Cancel'), value: 'cancel' },
      ], tr('Jemand anderes oder ein anderes Programm hat die Datei seit Ihrem letzten Öffnen oder Speichern geändert. Beim Überschreiben gehen diese Änderungen verloren.', 'Someone else or another program changed the file since you last opened or saved it. Overwriting discards those changes.'));
      if (a === 'copy') return save(true, key);
      if (a === 'force') return save(false, key, true);
      if (a === 'open') await openFiles([{ file: e.file, handle: d.handle }]);
      return false;
    }
    toast(tr('Speichern fehlgeschlagen: ', 'Saving failed: ') + (e as Error).message, 'error'); return false;
  }
}
export const saveAll = async () => { for (const d of get().docs) if (isDirty(d) && !(await save(false, d.key))) return; };
export async function close(key = get().active): Promise<boolean> {
  const d = get().docs.find((x) => x.key === key);
  if (!d) return true;
  if (isDirty(d) && d.diagram.nodes.length) {
    set({ active: key });
    const a = await ask(tr(`„${d.diagram.name}“ speichern?`, `Save “${d.diagram.name}”?`), [
      { label: tr('Speichern', 'Save'), value: 'save', primary: true }, { label: tr('Verwerfen', 'Discard'), value: 'drop', danger: true }, { label: tr('Abbrechen', 'Cancel'), value: 'cancel' },
    ], tr('Ohne Speichern gehen die Änderungen verloren.', 'Your changes will be lost if you don’t save them.'));
    if (a === 'cancel' || (a === 'save' && !(await save(false, key)))) return false;
  }
  set((s) => {
    const i = s.docs.findIndex((x) => x.key === key), docs = s.docs.filter((x) => x.key !== key);
    if (!docs.length) docs.push(newDoc(emptyDiagram(tr('Neues Diagramm', 'New diagram'))));
    return { docs, active: s.active === key ? docs[Math.min(Math.max(0, i), docs.length - 1)].key : s.active, renaming: undefined };
  });
  return true;
}
export const closeAll = async () => { for (const d of [...get().docs]) if (!(await close(d.key))) return; };
export const step = (by: number) => set((s) => ({ active: s.docs[(s.docs.findIndex((d) => d.key === s.active) + by + s.docs.length) % s.docs.length].key, renaming: undefined }));

export type ExportType = 'png' | 'jpg' | 'svg' | 'eps' | 'pdf' | 'html' | 'docpdf';
export async function exportAs(type: ExportType) {
  const doc = current(), d = doc.diagram, name = safeName(d.name), scene = sceneOf(doc);
  if (!d.nodes.length) return toast(tr('Das Diagramm ist leer.', 'The diagram is empty.'), 'error');
  try {
    switch (type) {
      case 'png': download(await toRaster(scene, 'image/png'), `${name}.png`, 'image/png'); break;
      case 'jpg': download(await toRaster(scene, 'image/jpeg'), `${name}.jpg`, 'image/jpeg'); break;
      case 'svg': download(toSvg(scene, { title: d.name }), `${name}.svg`, 'image/svg+xml'); break;
      case 'eps': download(toEps(scene, d.name), `${name}.eps`, 'application/postscript'); break;
      case 'pdf': download(toPdf(scene, d.name) as Uint8Array<ArrayBuffer>, `${name}.pdf`, 'application/pdf'); break;
      case 'html': download(toDocumentHtml(d, scene), `${name}.html`, 'text/html'); break;
      case 'docpdf': download(toDocumentPdf(d, scene) as Uint8Array<ArrayBuffer>, `${name}-dokument.pdf`, 'application/pdf');
    }
  } catch (e) { console.error(e); toast(tr('Export fehlgeschlagen.', 'Export failed.'), 'error'); }
}

// ---------------------------------------------------------------- Bearbeiten
export function copy() {
  const doc = current();
  if (!doc.selection.length) return;
  set({ clipboard: extract(doc.diagram, withRows(doc), centreOf(doc)), pasted: 0 });
}
/** Ausgeblendete und als Zeilen dargestellte Attribute gehören zur Auswahl ihres Besitzers. */
function withRows(doc: Doc): Set<number> {
  const ids = new Set(doc.selection), ix = new Index(doc.diagram), hidden = new Set(doc.hidden);
  for (const id of doc.selection) if (ix.nodes.has(id)) for (const a of ix.allAttributesOf(id)) if (doc.diagram.notation === 2 || hidden.has(a)) ids.add(a);
  return ids;
}
export function paste(at?: Pt) {
  const { clipboard: c, pasted } = get();
  if (!c?.nodes.length && !c?.edges.length) return;
  const b = buildScene(c, {}).bounds, off = at && b ? { x: at.x - b.x - b.w / 2, y: at.y - b.y - b.h / 2 } : { x: 30 * (pasted + 1), y: 30 * (pasted + 1) };
  let ids: number[] = [];
  edit((d) => { ids = insert(d, c, off.x, off.y); });
  set({ pasted: pasted + 1 });
  select(ids);
}
export function del() {
  const doc = current();
  if (!doc.selection.length) return;
  const at = centreOf(doc);
  edit((d) => remove(d, doc.selection, at));
}
export const rename = () => { const s = current().selection, n = current().diagram.nodes.find((x) => x.id === s[0]); if (n && 'name' in n) set({ renaming: n.id }); };
export const selectAll = () => { const s = sceneOf(current()); select([...s.nodes.map((n) => n.id), ...s.edges.map((e) => e.id)]); };
export const invertSelection = () => { const doc = current(), s = sceneOf(doc), x = new Set(doc.selection); select([...s.nodes, ...s.edges].map((i) => i.id).filter((i) => !x.has(i))); };
export function selectAttributes(id: number) {
  const ix = new Index(current().diagram);
  if (ix.nodes.has(id)) select([id, ...ix.allAttributesOf(id)]);
}
export async function copyImage() {
  const doc = current();
  const part = doc.selection.length ? extract(doc.diagram, withRows(doc), centreOf(doc)) : doc.diagram;
  if (!part.nodes.length) return toast(tr('Es ist nichts ausgewählt.', 'Nothing is selected.'), 'error');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': toRaster(buildScene(part, { hidden: new Set(doc.hidden) }), 'image/png') })]);
    toast(tr('Bild in die Zwischenablage kopiert.', 'Image copied to the clipboard.'));
  } catch { toast(tr('Der Browser erlaubt den Zugriff auf die Zwischenablage nicht.', 'The browser does not allow access to the clipboard.'), 'error'); }
}
export function nudge(dx: number, dy: number) {
  const ids = movable(current());
  if (ids.size) edit((d) => move(d, ids, dx, dy), 'nudge');
}
/** Knoten, die beim Ziehen der Auswahl mitgehen: Attribute folgen ihrem Besitzer, außer mit `alone`. */
export function movable(doc: Doc, alone = false): Set<number> {
  const ix = new Index(doc.diagram), ids = new Set<number>();
  for (const i of doc.selection) if (ix.nodes.has(i) || doc.diagram.edges.some((e) => e.id === i)) {
    ids.add(i);
    if (!alone && ix.nodes.has(i)) ix.allAttributesOf(i).forEach((a) => ids.add(a));
  }
  return ids;
}
export function move(d: Diagram, ids: Set<number>, dx: number, dy: number) {
  for (const n of d.nodes) if (ids.has(n.id)) { n.x += dx; n.y += dy; }
  for (const e of d.edges) for (const k of ['from', 'to'] as const) {
    const end = e[k], far = nodeOf(e[k === 'from' ? 'to' : 'from']);
    if (!('node' in end) && (ids.has(e.id) || (far !== undefined && ids.has(far)))) { end.x += dx; end.y += dy; }
  }
}

// ---------------------------------------------------------------- Transformation
export const selectedGeneralization = (doc = current()): number | undefined => {
  const ix = new Index(doc.diagram);
  for (const i of doc.selection) {
    if (ix.kind(i) === 'generalization' || ix.kind(i) === 'category') return i;
    const e = doc.diagram.edges.find((x) => x.id === i);
    if (e?.kind === 'specializationEdge') return ix.isDirect(e) ? i : nodeOf(e.from);
    if (e?.kind === 'generalizationEdge' || e?.kind === 'categoryEdge' || e?.kind === 'unionEdge') return nodeOf(e.from);
  }
  return undefined;
};
export function transformSingle() {
  const id = selectedGeneralization(), category = id !== undefined && new Index(current().diagram).kind(id) === 'category';
  if (id === undefined) return toast(tr('Bitte zuerst eine Generalisierung oder Kategorie auswählen.', 'Select a generalization or category first.'));
  edit((d) => Object.assign(d, eliminateGeneralizations(d, id)));
  toast(category ? tr('Kategorie umgewandelt.', 'Category converted.') : tr('Generalisierung umgewandelt.', 'Generalization converted.'));
}
export function transformAll() {
  const doc = current();
  if (!hasGeneralizations(doc.diagram)) return toast(tr('Das Diagramm enthält keine Generalisierungen oder Kategorien.', 'The diagram contains no generalizations or categories.'));
  const d = eliminateGeneralizations(doc.diagram);
  d.name = `${doc.diagram.name} (ER)`;
  openDoc(newDoc(d, { saved: undefined, view: doc.view, hidden: doc.hidden }));
  toast(tr('Das ER-Diagramm wurde als neues Diagramm geöffnet.', 'The ER diagram was opened as a new diagram.'));
}

// ---------------------------------------------------------------- Diagramm und Ansicht
export function setNotation(n: Notation) {
  const doc = current();
  if (doc.diagram.notation === n) return;
  edit((d) => { d.notation = n; });
  set({ tool: 'select', renaming: undefined });
}
export const toggleMinmax = () => edit((d) => { if (d.minmax) delete d.minmax; else d.minmax = true; });
export const switchSpecialization = (id: number) => edit((d) => { switchDirection(d, id); });

export function zoomTo(z: number, at: Pt = { x: viewport.w / 2, y: viewport.h / 2 }) {
  patchDoc((d) => {
    const zoom = Math.min(4, Math.max(0.26, z)), v = d.view;
    return { view: { zoom, x: v.x + at.x / v.zoom - at.x / zoom, y: v.y + at.y / v.zoom - at.y / zoom } };
  });
}
export const zoomBy = (f: number, at?: Pt) => zoomTo(current().view.zoom * f, at);
export const pan = (dx: number, dy: number) => patchDoc((d) => ({ view: { ...d.view, x: d.view.x + dx / d.view.zoom, y: d.view.y + dy / d.view.zoom } }));
export function fit(keepSmall = false) {
  const b = sceneOf(current()).bounds;
  if (!b) return patchDoc({ view: { x: -60, y: -60, zoom: 1 } });
  // Die Übersichtskarte liegt unten rechts: entweder rechts oder unten Platz für sie lassen.
  const m = 48, map = get().settings.minimap && viewport.w > 700, spaces = map ? [{ r: 160, b: 0 }, { r: 0, b: 110 }] : [{ r: 0, b: 0 }];
  const best = spaces.map((p) => ({ ...p, z: Math.min((viewport.w - 2 * m - p.r) / b.w, (viewport.h - 2 * m - p.b) / b.h) })).reduce((x, y) => (y.z > x.z ? y : x));
  const zoom = Math.min(keepSmall ? 1 : 2, Math.max(0.26, best.z));
  patchDoc({ view: { zoom, x: b.x + b.w / 2 - (viewport.w - best.r) / 2 / zoom, y: b.y + b.h / 2 - (viewport.h - best.b) / 2 / zoom } });
}
export function reveal(ids: number[]) {
  const doc = current(), s = sceneOf(doc), boxes = ids.flatMap((i) => s.node.get(i)?.box ?? s.edge.get(i)?.box ?? []), b = union(boxes);
  select(ids);
  if (!b) return;
  const c = centre(b), v = doc.view;
  patchDoc({ view: { ...v, x: c.x - viewport.w / 2 / v.zoom, y: c.y - viewport.h / 2 / v.zoom } });
}
/** Zeichenfläche trimmen: Das Diagramm beginnt danach am Ursprung. */
export function trim() {
  const b = sceneOf(current()).bounds;
  if (!b) return;
  const dx = Math.round(20 - b.x), dy = Math.round(20 - b.y);
  if (dx || dy) edit((d) => move(d, new Set([...d.nodes, ...d.edges].map((x) => x.id)), dx, dy));
  fit(true);
}
export function hideAttributes(ids: number[] | undefined, hide: boolean) {
  const doc = current(), ix = new Index(doc.diagram);
  const owners = ids ?? doc.diagram.nodes.filter((n) => n.kind === 'entity' || n.kind === 'relationship').map((n) => n.id);
  const attrs = new Set(owners.flatMap((o) => (ix.nodes.has(o) ? ix.allAttributesOf(o) : [])));
  endGesture();
  patchDoc({ hidden: hide ? [...new Set([...doc.hidden, ...attrs])] : doc.hidden.filter((a) => !attrs.has(a)), selection: doc.selection.filter((i) => !attrs.has(i)) });
}
