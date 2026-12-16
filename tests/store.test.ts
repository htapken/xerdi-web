import { beforeAll, expect, test, vi } from 'vitest';
import { university } from '../src/examples';

// Sitzung mit anderer Notation und einem entfernten Dialekt, wie sie eine ältere Version hinterlässt
beforeAll(() => {
  const data: Record<string, string> = {
    'xerdi.session': JSON.stringify({ active: 'b', docs: ([1, 2] as const).map((notation, i) => ({ key: 'ab'[i], diagram: { ...university(), notation }, dirty: i === 1, compressed: true, view: { x: 0, y: 0, zoom: 1 }, hidden: [] })) }),
    'xerdi.settings': JSON.stringify({ sql: { dialect: 'legacy:mysql-4.1', strict: true } }),
  };
  vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } });
  vi.resetModules();
});

test('startet immer in Elmasri/Navathe und mit einem vorhandenen Dialekt', async () => {
  const { get, isDirty, newDoc } = await import('../src/state/store'), { newDiagram } = await import('../src/state/actions');
  expect(get().docs.map((d) => d.diagram.notation)).toEqual([0, 0]);
  expect(get().docs.map((d) => isDirty(d))).toEqual([false, true]);
  expect(get().settings.sql).toMatchObject({ dialect: 'mysql', strict: true });
  newDiagram();
  expect(get().docs.at(-1)!.diagram.notation).toBe(0);
  expect(newDoc).toBeDefined();
});
