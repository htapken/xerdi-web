import { Inflate, deflateSync, strFromU8, strToU8 } from 'fflate';
import { EerFormatError, fromXml, toXml } from './xml';
import type { Diagram } from '../model/types';

/** Der Teil hinter # wird vom Browser nie an einen Server gesendet; das Diagramm bleibt also im Link. */
const KEY = '#d=';
const LIMIT = 20_000_000;

export function toLink(d: Diagram, base: string): string {
  let s = '';
  for (const b of deflateSync(strToU8(toXml(d)), { level: 9 })) s += String.fromCharCode(b);
  return base.split('#')[0] + KEY + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Diagramm aus dem #-Teil einer Adresse; `undefined`, wenn keines enthalten ist. */
export function fromLink(hash: string): Diagram | undefined {
  if (!hash.startsWith(KEY)) return undefined;
  try {
    const raw = atob(hash.slice(KEY.length).replace(/-/g, '+').replace(/_/g, '/'));
    const parts: Uint8Array[] = [];
    let size = 0, complete = false;
    const z = new Inflate((part, last) => {
      // Ein Link stammt von anderen; kleine Daten dürfen sich nicht beliebig aufblähen.
      if ((size += part.length) > LIMIT) throw new EerFormatError('size');
      parts.push(part); complete = last;
    });
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    for (let i = 0; i < bytes.length; i += 4096) z.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
    if (!complete) throw new EerFormatError('link');
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return fromXml(strFromU8(all)).diagram;
  } catch (e) { throw e instanceof EerFormatError ? e : new EerFormatError('link'); }
}
