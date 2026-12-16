import { anchors } from '../render/scene';
import type { Doc } from '../state/store';
import { safeName, toBytes } from './xml';

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const bytesOf = (d: Doc): Uint8Array<ArrayBuffer> =>
  toBytes(d.diagram, { zoom: d.view.zoom, anchor: anchors(d.diagram), compressed: d.compressed }) as Uint8Array<ArrayBuffer>;

declare global {
  interface Window {
    showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>;
    showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>;
  }
}
const TYPES = [{ description: 'XERDi (*.eer)', accept: { 'application/xml': ['.eer'] } }];
const aborted = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Die Datei wurde seit dem letzten Lesen oder Schreiben anderswo geändert. */
export class ConflictError extends Error { constructor(readonly file: File) { super('conflict'); } }
export interface Written { handle: FileSystemFileHandle; disk: Uint8Array }
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Speichert ein Diagramm. Liefert Handle und Inhalt, `true` nach einem Download und `false` nach einem Abbruch.
 * Ohne `force` wird eine zwischenzeitlich geänderte Datei nicht überschrieben (ConflictError).
 * Verglichen wird der Inhalt, denn Synchronisationsdienste ändern das Datum auch ohne Anlass.
 */
export async function saveDoc(d: Doc, as: boolean, force = false): Promise<Written | boolean> {
  const bytes = bytesOf(d);
  let h = as ? undefined : d.handle;
  if (!h) {
    if (!window.showSaveFilePicker) { download(bytes, `${safeName(d.diagram.name)}.eer`, 'application/octet-stream'); return true; }
    try { h = await window.showSaveFilePicker({ suggestedName: `${safeName(d.diagram.name)}.eer`, types: TYPES }); } catch (e) { if (aborted(e)) return false; throw e; }
  } else if (!force && d.disk) {
    const file = await h.getFile();
    if (!same(new Uint8Array(await file.arrayBuffer()), d.disk)) throw new ConflictError(file);
  }
  const w = await h.createWritable();
  await w.write(bytes); await w.close();
  return { handle: h, disk: bytes };
}
export async function pickFiles(): Promise<{ file: File; handle?: FileSystemFileHandle }[]> {
  if (window.showOpenFilePicker) {
    try {
      const hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: 'XERDi', accept: { 'application/xml': ['.eer', '.xml'] } }] });
      return Promise.all(hs.map(async (handle) => ({ handle, file: await handle.getFile() })));
    } catch (e) { if (aborted(e)) return []; throw e; }
  }
  return new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file'; i.multiple = true; i.accept = '.eer,.xml';
    i.onchange = () => ok([...(i.files ?? [])].map((file) => ({ file })));
    i.oncancel = () => ok([]);
    i.click();
  });
}
