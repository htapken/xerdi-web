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

/** Speichert ein Diagramm. Liefert das Dateihandle, `true` nach einem Download und `false` nach einem Abbruch. */
export async function saveDoc(d: Doc, as: boolean): Promise<FileSystemFileHandle | boolean> {
  const bytes = bytesOf(d);
  let h = as ? undefined : d.handle;
  if (!h) {
    if (!window.showSaveFilePicker) { download(bytes, `${safeName(d.diagram.name)}.eer`, 'application/octet-stream'); return true; }
    try { h = await window.showSaveFilePicker({ suggestedName: `${safeName(d.diagram.name)}.eer`, types: TYPES }); } catch (e) { if (aborted(e)) return false; throw e; }
  }
  const w = await h.createWritable();
  await w.write(bytes); await w.close();
  return h;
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
