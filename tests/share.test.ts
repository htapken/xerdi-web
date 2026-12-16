import { deflateSync } from 'fflate';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { registration, supply, university } from '../src/examples';
import { setLang } from '../src/i18n';
import { fromLink, toLink } from '../src/io/link';
import { fromXml, toXml } from '../src/io/xml';
import { randomDiagram, richDiagram } from './random';

setLang('de');
const hash = (l: string) => l.slice(l.indexOf('#'));
const url = (b: Uint8Array) => '#d=' + Buffer.from(b).toString('base64url');

describe('Link', () => {
  test('enthält das vollständige Diagramm', () => {
    for (const d of [university(), supply(), registration(), ...Array.from({ length: 30 }, (_, i) => richDiagram(i + 1)), randomDiagram(3)]) {
      const l = toLink(d, 'https://example.org/xerdi/?a=1#alt');
      expect(l).toMatch(/^https:\/\/example\.org\/xerdi\/\?a=1#d=[\w-]+$/);
      // Gleichwertig zum Speichern und Öffnen als Datei
      expect(fromLink(hash(l))).toEqual(fromXml(toXml(d)).diagram);
    }
  });
  test('Beispiele bleiben unter der Warnschwelle', () => { for (const d of [university(), supply(), registration()]) expect(toLink(d, 'https://example.org/').length).toBeLessThan(8000); });
  test('andere Adressen werden ignoriert, beschädigte abgelehnt', () => {
    expect(fromLink('')).toBeUndefined();
    expect(fromLink('#abschnitt')).toBeUndefined();
    const h = hash(toLink(university(), 'https://example.org/'));
    for (const bad of ['#d=', '#d=%%%', h.slice(0, h.length / 2), h.slice(0, -8), url(deflateSync(new TextEncoder().encode('<a/>')))]) expect(() => fromLink(bad)).toThrow();
  });
  test('aufgeblähte Daten werden abgebrochen', () => { expect(() => fromLink(url(deflateSync(new Uint8Array(60_000_000))))).toThrow('size'); });
});

const data: Record<string, string> = {};
const listeners: [string, EventListener][] = [];
const tab = async () => { vi.resetModules(); return { store: await import('../src/state/store'), act: await import('../src/state/actions') }; };
beforeEach(() => {
  // „Tabs“ früherer Tests schließen
  for (const [t, f] of listeners.splice(0)) window.removeEventListener(t, f);
  vi.restoreAllMocks();
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((t: string, f: unknown) => { listeners.push([t, f as EventListener]); add(t, f as EventListener); });
  for (const k of Object.keys(data)) delete data[k];
  data['xerdi.settings'] = JSON.stringify({ lang: 'de' });
  vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } });
});

/** Datei auf einem gemeinsamen Laufwerk */
function disk(text: string) {
  const f = { content: new TextEncoder().encode(text) as Uint8Array };
  const handle = {
    name: 'x.eer', getFile: async () => ({ name: 'x.eer', arrayBuffer: async () => f.content.slice().buffer }),
    createWritable: async () => ({ write: async (b: Uint8Array) => { f.content = b.slice(); }, close: async () => {} }),
  } as unknown as FileSystemFileHandle;
  return { f, handle, text: () => new TextDecoder().decode(f.content) };
}
describe('geänderte Datei', () => {
  const start = async () => {
    const t = await tab(), file = disk(toXml(university()));
    await t.act.openFiles([{ file: await file.handle.getFile(), handle: file.handle }]);
    const rename = (name: string) => t.store.edit((d) => { d.name = name; });
    const answer = async (v: string) => { await vi.waitFor(() => expect(t.store.get().confirm).toBeDefined()); t.store.get().confirm!.done(v); };
    return { ...t, file, rename, answer };
  };
  test('unverändert: Speichern ohne Rückfrage, auch mehrmals', async () => {
    const { act, store, file, rename } = await start();
    for (const n of ['eins', 'zwei']) {
      rename(n);
      expect(await act.save()).toBe(true);
      expect(store.isDirty(store.current())).toBe(false);
      expect(store.get().confirm).toBeUndefined();
    }
    expect(file.f.content.length).toBeGreaterThan(100);
  });
  test('anderswo geändert: Abbrechen und Öffnen lassen die Datei unberührt, Überschreiben erst auf Wunsch', async () => {
    const { act, store, file, rename, answer } = await start(), key = store.current().key;
    const theirs = toXml({ ...university(), name: 'Fassung der anderen' });
    file.f.content = new TextEncoder().encode(theirs);
    rename('meine');
    let r = act.save(); await answer('cancel');
    expect(await r).toBe(false);
    expect(file.text()).toBe(theirs);
    expect(store.current().conflict).toBe(true);
    r = act.save(); await answer('open');
    expect(await r).toBe(false);
    expect(store.current().diagram.name).toBe('Fassung der anderen');
    expect(file.text()).toBe(theirs);
    r = act.save(false, key); await answer('force');
    expect(await r).toBe(true);
    expect(file.text()).not.toBe(theirs);
    expect(store.get().docs.find((d) => d.key === key)).toMatchObject({ conflict: undefined });
  });
});

describe('mehrere Tabs', () => {
  const persist = () => window.dispatchEvent(new Event('pagehide'));
  const stored = () => (JSON.parse(data['xerdi.session']).docs as { diagram: { name: string } }[]).map((d) => d.diagram.name).sort();
  test('Tabs überschreiben einander nicht', async () => {
    const a = await tab();
    a.store.openDoc(a.store.newDoc(university()));
    persist();
    const b = await tab();
    b.store.openDoc(b.store.newDoc(supply()));
    persist();
    expect(stored()).toEqual(['Firma', 'Hochschule']);
    // Änderung in Tab b, danach sichert der unveränderte Tab a
    b.store.set({ active: b.store.get().docs.find((d) => d.diagram.name === 'Hochschule')!.key });
    b.store.edit((d) => { d.name = 'Hochschule neu'; });
    persist(); persist();
    expect(stored()).toEqual(['Firma', 'Hochschule neu']);
  });
  test('geschlossene Diagramme bleiben geschlossen', async () => {
    const a = await tab();
    a.store.openDoc(a.store.newDoc(university()));
    persist();
    await a.act.close();
    persist();
    expect(stored()).toEqual(['Neues Diagramm']);
  });
});
