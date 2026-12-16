import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DATATYPES, defaultParams, newDomain } from '../model/datatypes';
import { Index, nodeOf } from '../model/ops';
import type {
  AttributeNode, DatatypeName, DEdge, Diagram, DNode, Domain, End, EndKey, Max, Notation, RelationshipEdge, SpecializationEdge, Transform, UnionEdge,
} from '../model/types';
import { UNIT } from '../model/types';

export const EER_NS = 'http://www.informatik.uni-oldenburg.de/2006/EER-Designer/EER';
export type Side = 'north' | 'east' | 'south' | 'west';
/** Liefert, an welcher Seite und Position eine Kante an ihrem Knoten ansetzt. */
export type AnchorFn = (edge: DEdge, end: EndKey) => { side: Side; position: number };

export class EerFormatError extends Error {}

// ---------------------------------------------------------------- Schreiben

const esc = (s: string) =>
  // Steuerzeichen sind in XML 1.0 nicht darstellbar
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
const attr = (s: string | number | boolean) => esc(String(s)).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
const pad = (id: number) => String(id).padStart(5, '0');
/** Einheiten der Datei → Bildpunkte, ohne Rundungsrauschen */
const px = (v: number) => Number((v * UNIT).toFixed(4));
const unit = (px: number) => String(Number((px / UNIT).toFixed(6)));
const byId = <T extends { id: number }>(a: T[]) => [...a].sort((x, y) => x.id - y.id);

const extras = (e: RelationshipEdge) => ({ role: e.role, min: e.min, max: e.max });

export interface WriteOptions { zoom?: number; anchor?: AnchorFn }

export function toXml(d: Diagram, { zoom = 1, anchor = () => ({ side: 'north', position: 0.5 }) }: WriteOptions = {}): string {
  const ix = new Index(d);
  const out: string[] = [];
  let depth = 0;
  const line = (s: string) => out.push('    '.repeat(depth) + s);
  const tag = (name: string, attrs: Record<string, string | number | boolean | undefined>, body?: () => void) => {
    const a = Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${attr(v!)}"`).join('');
    if (!body) { line(`<${name}${a} />`); return; }
    line(`<${name}${a}>`); depth++; body(); depth--; line(`</${name}>`);
  };
  const text = (name: string, s: string) => line(`<${name}>${esc(s)}</${name}>`);
  const attributes = (id: number) => {
    const refs = ix.attributesOf(id);
    if (refs.length) tag('attributes', {}, () => refs.forEach((r) => tag('attributeRef', { idref: pad(r) })));
    else tag('attributes', {});
  };
  const isSpot = (id: number | undefined) => ix.kind(id) === 'generalization';

  line('<?xml version="1.0" encoding="UTF-8"?>');
  // Das ursprüngliche XERDi kennt Chen nicht. Es überliest diese Anweisung und öffnet die Datei in Elmasri/Navathe.
  if (d.notation === 1) line('<?xerdi-web notation="chen"?>');
  tag('eer', { xmlns: EER_NS }, () => {
    tag('head', {}, () => {
      text('name', d.name);
      if (d.description) text('description', d.description);
    });
    tag('model', {}, () => {
      const nodes = byId(d.nodes);
      for (const n of nodes) if (n.kind === 'attribute') {
        tag('attribute', { id: pad(n.id), key: n.key === 'primary' ? 'primary' : n.key === 'candidate', derived: n.derived, multivalued: n.multivalued }, () => {
          text('name', n.name);
          if (ix.isComplex(n.id)) attributes(n.id);
          else {
            const dm = n.domain, params = DATATYPES[dm.datatype].params;
            tag('domain', {}, () => {
              tag('datatype', { name: dm.datatype }, params.length
                ? () => params.forEach((p) => tag('parameter', { name: p.name, type: p.type, value: dm.params[p.name] ?? p.default }))
                : undefined);
              const r: [string, string?][] = [];
              if (dm.notNull) r.push(['notNull']);
              if (dm.minimum !== undefined) r.push(['minimum', dm.minimum]);
              if (dm.maximum !== undefined) r.push(['maximum', dm.maximum]);
              if (dm.pattern !== undefined) r.push(['pattern', dm.pattern]);
              dm.enumeration.forEach((v) => r.push(['enumeration', v]));
              if (r.length) tag('restrictions', {}, () => r.forEach(([k, v]) => tag(k, { value: v })));
            });
            if (dm.default !== undefined) tag('default', { value: dm.default });
          }
        });
      }
      for (const n of nodes) if (n.kind === 'entity') tag('entity', { id: pad(n.id), weak: n.weak }, () => { text('name', n.name); attributes(n.id); });
      for (const n of nodes) if (n.kind === 'relationship') {
        tag('relationship', { id: pad(n.id), identifying: n.identifying }, () => {
          text('name', n.name);
          attributes(n.id);
          const p = ix.participants(n.id);
          tag('participatingEntities', {}, p.length ? () => p.forEach((x) => tag('entityRef', { idref: pad(x.entity), cardinality: x.edge.cardinality, total: x.edge.total, ...extras(x.edge) })) : undefined);
        });
      }
      const gen = (id: number, a: Record<string, string | boolean | undefined>, sup: number | undefined, subs: [number, string?][]) =>
        tag('generalization', { id: pad(id), ...a }, () => {
          tag('superEntity', {}, sup === undefined ? undefined : () => tag('entityRef', { idref: pad(sup) }));
          tag('subEntities', {}, subs.length ? () => subs.forEach(([s, predicate]) => tag('entityRef', { idref: pad(s), predicate })) : undefined);
        });
      const sub = (e: SpecializationEdge | UnionEdge): [number, string?][] => { const s = nodeOf(e.to); return s === undefined ? [] : [[s, e.predicate]]; };
      for (const n of nodes) if (n.kind === 'generalization')
        gen(n.id, { type: n.disjoint ? 'disjoint' : 'overlapping', total: n.total, transform: n.transform, attribute: n.attribute === undefined ? undefined : pad(n.attribute) }, ix.superOfSpot(n.id), ix.specEdgesOf(n.id).flatMap(sub));
      for (const e of byId(d.edges)) if (e.kind === 'specializationEdge' && !isSpot(nodeOf(e.from)))
        gen(e.id, { type: 'overlapping', total: false, transform: e.transform }, nodeOf(e.from), sub(e));
      for (const n of nodes) if (n.kind === 'category') tag('category', { id: pad(n.id), total: n.total, sharedKey: n.sharedKey }, () => {
        const c = ix.categoryOf(n.id), sup = ix.unionEdgesOf(n.id).flatMap(sub);
        tag('subEntity', {}, c === undefined ? undefined : () => tag('entityRef', { idref: pad(c) }));
        tag('superEntities', {}, sup.length ? () => sup.forEach(([s, predicate]) => tag('entityRef', { idref: pad(s), predicate })) : undefined);
      });
      for (const n of nodes) if ('description' in n && n.description)
        tag('businessRule', { type: 'description', about: pad(n.id) }, () => text('text', n.description));
      for (const r of d.rules)
        tag('businessRule', { type: r.type, about: r.about === undefined ? undefined : pad(r.about) }, () => text('text', r.text));
    });
    tag('view', { scaleSize: Math.round(50 * zoom), fontSize: Math.round(12 * zoom), notation: d.notation === 2 ? 2 : 0, constraints: d.minmax ? 'minmax' : undefined }, () => {
      for (const n of byId(d.nodes))
        tag('node', { idref: pad(n.id), foreground: n.fg?.replace('#', ''), background: n.bg?.replace('#', '') }, () => tag('pointAnchor', { x: unit(n.x), y: unit(n.y) }));
      for (const kind of ['attributeEdge', 'relationshipEdge', 'generalizationEdge', 'specializationEdge', 'categoryEdge', 'unionEdge'] as const)
        for (const e of d.edges) if (e.kind === kind) {
          const spot = nodeOf(e.from);
          const total = e.kind === 'relationshipEdge' ? e.total
            : (e.kind === 'generalizationEdge' || e.kind === 'categoryEdge') && spot !== undefined ? (ix.nodes.get(spot) as { total: boolean }).total : undefined;
          tag(kind, { total, ...(e.kind === 'relationshipEdge' ? extras(e) : 'predicate' in e ? { predicate: e.predicate } : {}) }, () => {
            for (const k of ['from', 'to'] as const) tag(k, {}, () => {
              const end = e[k];
              if ('node' in end) tag('nodeAnchor', { idref: pad(end.node), ...anchor(e, k) });
              else tag('pointAnchor', { x: unit(end.x), y: unit(end.y) });
            });
            if (e.kind === 'relationshipEdge') {
              tag('over', {});
              tag('label', {}, () => { text('text', e.cardinality); tag('pointAnchor', { x: '0.0', y: '0.0' }); });
            }
            if (e.kind === 'specializationEdge' && !isSpot(spot)) tag('generalizationRef', { idref: pad(e.id) });
          });
        }
    });
  });
  return out.join('\n') + '\n';
}

/** Dateiname ohne Zeichen, die Dateisysteme ablehnen */
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120) || 'diagramm';

/** Bytes einer .eer-Datei: wahlweise reines XML oder wie im Original als ZIP komprimiert. */
export function toBytes(d: Diagram, o: WriteOptions & { compressed?: boolean } = {}): Uint8Array {
  const xml = strToU8(toXml(d, o));
  return o.compressed ? zipSync({ [`${safeName(d.name)}.eer`]: xml }) : xml;
}

// ---------------------------------------------------------------- Lesen

export interface Loaded { diagram: Diagram; zoom: number }

export function fromBytes(bytes: Uint8Array): Loaded {
  let data = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let files: Record<string, Uint8Array>;
    try { files = unzipSync(bytes, { filter: (f) => !f.name.endsWith('/') && f.originalSize < 50_000_000 }); } catch { throw new EerFormatError('zip'); }
    const entry = Object.keys(files).find((n) => /\.(eer|xml)$/i.test(n)) ?? Object.keys(files)[0];
    if (!entry) throw new EerFormatError('zip');
    data = files[entry];
  }
  const head = strFromU8(data.slice(0, 200), true);
  const enc = /encoding=["']([\w-]+)["']/.exec(head)?.[1];
  let dec: TextDecoder;
  try { dec = new TextDecoder(enc ?? 'utf-8'); } catch { dec = new TextDecoder('utf-8'); }
  return fromXml(dec.decode(data));
}

export function fromXml(xml: string): Loaded {
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, ''), 'application/xml');
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName('parsererror').length || root.localName !== 'eer') throw new EerFormatError('xml');

  const kids = (e: Element | undefined, name?: string) => (e ? [...e.children].filter((c) => !name || c.localName === name) : []);
  const kid = (e: Element | undefined, name: string) => kids(e, name)[0] as Element | undefined;
  const at = (e: Element | undefined, n: string) => e?.getAttribute(n) ?? undefined;
  const flag = (e: Element | undefined, n: string) => { const v = at(e, n); return v === 'true' || v === '1'; };
  const num = (v: string | undefined, def = 0) => { const x = Number(v); return v !== undefined && Number.isFinite(x) ? x : def; };
  const txt = (e: Element | undefined) => e?.textContent ?? '';

  const head = kid(root, 'head'), model = kid(root, 'model'), view = kid(root, 'view');
  if (!model) throw new EerFormatError('xml');
  const nv = num(at(view, 'notation'));
  const chen = [...doc.childNodes].some((c) => c.nodeName === 'xerdi-web' && /notation="chen"/.test(c.nodeValue ?? ''));
  // 1 steht in alten Dateien für Kleuker, das durch Chen ersetzt wurde.
  const notation: Notation = chen || nv === 1 ? 1 : nv === 2 ? 2 : 0;
  const d: Diagram = { name: txt(kid(head, 'name')), description: txt(kid(head, 'description')), notation, ...(at(view, 'constraints') === 'minmax' ? { minmax: true } : {}), nodes: [], edges: [], rules: [] };

  // IDs sind im Original für Knoten und direkte Spezialisierungen eindeutig; Kanten bekommen neue.
  let max = 0;
  const id = (e: Element | undefined, n = 'id') => { const v = Math.trunc(num(at(e, n), -1)); if (v > max) max = v; return v; };
  for (const e of kids(model)) id(e);
  const fresh = () => ++max;

  const pos = new Map<number, { x: number; y: number; fg?: string; bg?: string }>();
  const colour = (v?: string) => (v && /^#?[0-9a-f]{6}$/i.test(v) ? '#' + v.replace('#', '').toUpperCase() : undefined);
  for (const n of kids(view, 'node')) {
    const p = kid(n, 'pointAnchor');
    pos.set(id(n, 'idref'), { x: px(num(at(p, 'x'))), y: px(num(at(p, 'y'))), fg: colour(at(n, 'foreground')), bg: colour(at(n, 'background')) });
  }
  let auto = 0;
  const base = (i: number) => {
    const p = pos.get(i) ?? { x: 40 + (auto % 6) * 170, y: 40 + Math.floor(auto++ / 6) * 110 };
    return { id: i, x: p.x, y: p.y, ...('fg' in p && p.fg ? { fg: p.fg } : {}), ...('bg' in p && p.bg ? { bg: p.bg } : {}) };
  };

  const descriptions = new Map<number, string>();
  for (const r of kids(model, 'businessRule')) {
    const t = txt(kid(r, 'text')), type = at(r, 'type'), about = at(r, 'about');
    if (type === 'description' && about !== undefined) descriptions.set(Number(about), t);
    else if (type === 'constraint' || type === 'derivation') d.rules.push({ id: fresh(), type, text: t, ...(about !== undefined ? { about: Number(about) } : {}) });
  }

  const add = (n: DNode) => { if (n.id < 0 || d.nodes.some((x) => x.id === n.id)) throw new EerFormatError('id'); d.nodes.push(n); };
  const attrRefs: [owner: number, attr: number][] = [];
  const refs = (e: Element, owner: number) => kids(kid(e, 'attributes'), 'attributeRef').forEach((r) => attrRefs.push([owner, id(r, 'idref')]));
  type Extra = { role?: string; min?: number; max?: Max };
  const extra = (e: Element): Extra => {
    const role = at(e, 'role'), min = at(e, 'min'), max = at(e, 'max');
    return { ...(role ? { role } : {}), ...(min !== undefined ? { min: Math.max(0, Math.trunc(num(min))) } : {}), ...(max !== undefined ? { max: max === 'n' ? 'n' as const : Math.max(1, Math.trunc(num(max, 1))) } : {}) };
  };
  const pred = (e: Element) => { const p = at(e, 'predicate'); return p ? { predicate: p } : {}; };
  type Part = { rel: number; entity: number; cardinality: string; total: boolean; extra: Extra };
  const parts: Part[] = [];
  const direct = new Map<number, { sup?: number; sub?: number; transform: Transform }>();
  const gens = new Map<number, { sup?: number; subs: [number, { predicate?: string }][] }>();
  const cats = new Map<number, { sub?: number; sups: [number, { predicate?: string }][] }>();
  const directIds = new Set(kids(view, 'specializationEdge').flatMap((e) => { const r = kid(e, 'generalizationRef'); return r ? [id(r, 'idref')] : []; }));

  for (const e of kids(model)) {
    const i = id(e), name = txt(kid(e, 'name')), description = descriptions.get(i) ?? '';
    switch (e.localName) {
      case 'attribute': {
        const key = at(e, 'key');
        const n: AttributeNode = {
          ...base(i), kind: 'attribute', name, description, derived: flag(e, 'derived'), multivalued: flag(e, 'multivalued'),
          key: key === 'primary' ? 'primary' : key === 'true' || key === '1' ? 'candidate' : 'none', domain: domain(kid(e, 'domain'), kid(e, 'default')),
        };
        add(n); refs(e, i); break;
      }
      case 'entity': add({ ...base(i), kind: 'entity', name, description, weak: flag(e, 'weak') }); refs(e, i); break;
      case 'relationship':
        add({ ...base(i), kind: 'relationship', name, description, identifying: flag(e, 'identifying') }); refs(e, i);
        for (const r of kids(kid(e, 'participatingEntities'), 'entityRef'))
          parts.push({ rel: i, entity: id(r, 'idref'), cardinality: at(r, 'cardinality') ?? '1', total: flag(r, 'total'), extra: extra(r) });
        break;
      case 'generalization': {
        const t = at(e, 'transform');
        const transform: Transform = t === '1' || t === '2' || t === '3' || t === '4' ? t : 'auto';
        const s = kid(kid(e, 'superEntity'), 'entityRef');
        const sup = s && id(s, 'idref'), subs = kids(kid(e, 'subEntities'), 'entityRef').map((x): [number, { predicate?: string }] => [id(x, 'idref'), pred(x)]);
        if (directIds.has(i)) direct.set(i, { sup, sub: subs[0]?.[0], transform });
        else {
          add({ ...base(i), kind: 'generalization', disjoint: at(e, 'type') !== 'overlapping', total: flag(e, 'total'), transform, ...(at(e, 'attribute') !== undefined ? { attribute: id(e, 'attribute') } : {}) });
          gens.set(i, { sup, subs });
        }
        break;
      }
      case 'category': {
        add({ ...base(i), kind: 'category', total: flag(e, 'total'), sharedKey: flag(e, 'sharedKey') });
        const s = kid(kid(e, 'subEntity'), 'entityRef');
        cats.set(i, { sub: s && id(s, 'idref'), sups: kids(kid(e, 'superEntities'), 'entityRef').map((x) => [id(x, 'idref'), pred(x)]) });
      }
    }
  }

  function domain(e: Element | undefined, def: Element | undefined): Domain {
    const dt = kid(e, 'datatype'), name = at(dt, 'name');
    if (!dt || !name || !(name in DATATYPES)) return newDomain();
    const datatype = name as DatatypeName, r = kid(e, 'restrictions');
    const params = defaultParams(datatype);
    for (const p of kids(dt, 'parameter')) {
      const n = at(p, 'name')!, v = at(p, 'value')!;
      if (n in params) params[n] = typeof params[n] === 'boolean' ? v === 'true' || v === '1' : num(v, Number(params[n]));
    }
    const value = (n: string) => at(kid(r, n), 'value');
    return {
      datatype, params, notNull: !!kid(r, 'notNull'), enumeration: kids(r, 'enumeration').map((x) => at(x, 'value') ?? ''),
      ...Object.fromEntries((['minimum', 'maximum', 'pattern'] as const).map((k) => [k, value(k)]).filter(([, v]) => v !== undefined)),
      ...(at(def, 'value') !== undefined ? { default: at(def, 'value') } : {}),
    };
  }

  // ------- Kanten. Die Reihenfolge folgt dem Modellteil, lose Enden stehen nur im Darstellungsteil.
  const kind = new Map(d.nodes.map((n) => [n.id, n.kind]));
  const end = (e: Element | undefined): End => {
    const n = kid(e, 'nodeAnchor'), i = n && id(n, 'idref');
    if (i !== undefined && kind.has(i)) return { node: i };
    const p = kid(e, 'pointAnchor');
    return { x: px(num(at(p, 'x'))), y: px(num(at(p, 'y'))) };
  };
  const ends = (e: Element) => [end(kid(e, 'from')), end(kid(e, 'to'))] as const;
  const free = (dx = 90): End => ({ x: 40 + dx, y: 40 });

  const owned = new Set<number>();
  for (const [owner, a] of attrRefs) if (kind.get(a) === 'attribute' && !owned.has(a)) {
    owned.add(a); d.edges.push({ id: fresh(), kind: 'attributeEdge', from: { node: a }, to: { node: owner } });
  }
  for (const e of kids(view, 'attributeEdge')) {
    const [f, t] = ends(e), a = nodeOf(f);
    if (a !== undefined && kind.get(a) === 'attribute' && !owned.has(a)) { owned.add(a); d.edges.push({ id: fresh(), kind: 'attributeEdge', from: f, to: t }); }
  }
  for (const n of d.nodes) if (n.kind === 'attribute' && !owned.has(n.id))
    d.edges.push({ id: fresh(), kind: 'attributeEdge', from: { node: n.id }, to: { x: n.x + 120, y: n.y + 60 } });

  const viewRel = kids(view, 'relationshipEdge').map((e) => {
    const [from, to] = ends(e), ks = [from, to];
    const pick = (k: string) => ks.map(nodeOf).find((x) => x !== undefined && kind.get(x) === k);
    return { from, to, rel: pick('relationship'), entity: pick('entity'), card: txt(kid(kid(e, 'label'), 'text')) || '1', total: flag(e, 'total'), extra: extra(e), used: false };
  });
  for (const p of parts) {
    if (kind.get(p.entity) !== 'entity') continue;
    const c = viewRel.filter((v) => !v.used && v.rel === p.rel && v.entity === p.entity);
    const v = c.find((x) => x.card === p.cardinality && x.total === p.total && x.extra.role === p.extra.role) ?? c[0];
    if (v) v.used = true;
    d.edges.push({ id: fresh(), kind: 'relationshipEdge', from: v?.from ?? { node: p.entity }, to: v?.to ?? { node: p.rel }, cardinality: p.cardinality, total: p.total, ...p.extra });
  }
  for (const v of viewRel) if (!v.used) d.edges.push({ id: fresh(), kind: 'relationshipEdge', from: v.from, to: v.to, cardinality: v.card, total: v.total, ...v.extra });

  const catEnds = new Map(kids(view, 'categoryEdge').map((e) => { const [f, t] = ends(e); return [nodeOf(f), t] as const; }));
  for (const [i, c] of cats) {
    const n = d.nodes.find((x) => x.id === i)!, loose = catEnds.get(i);
    d.edges.push({ id: fresh(), kind: 'categoryEdge', from: { node: i }, to: c.sub !== undefined && kind.get(c.sub) === 'entity' ? { node: c.sub } : loose && 'x' in loose ? loose : { x: n.x + 14, y: n.y + 90 } });
    for (const [s, p] of c.sups) if (kind.get(s) === 'entity') d.edges.push({ id: fresh(), kind: 'unionEdge', from: { node: i }, to: { node: s }, ...p });
  }
  for (const e of kids(view, 'unionEdge')) {
    const [f, t] = ends(e);
    if ('node' in f && kind.get(f.node) === 'category' && !('node' in t)) d.edges.push({ id: fresh(), kind: 'unionEdge', from: f, to: t, ...pred(e) });
  }

  const genEnds = new Map(kids(view, 'generalizationEdge').map((e) => { const [f, t] = ends(e); return [nodeOf(f), t] as const; }));
  for (const [i, g] of gens) {
    const n = d.nodes.find((x) => x.id === i)!;
    const to: End = g.sup !== undefined && kind.get(g.sup) === 'entity' ? { node: g.sup } : genEnds.get(i) ?? { x: n.x + 20, y: n.y - 80 };
    d.edges.push({ id: fresh(), kind: 'generalizationEdge', from: { node: i }, to: 'node' in to && g.sup === undefined ? free() : to });
  }
  for (const [i, g] of gens) for (const [s, p] of g.subs) if (kind.get(s) === 'entity')
    d.edges.push({ id: fresh(), kind: 'specializationEdge', from: { node: i }, to: { node: s }, transform: 'auto', ...p });
  for (const e of kids(view, 'specializationEdge')) {
    const ref = kid(e, 'generalizationRef'), [f, t] = ends(e);
    if (ref) {
      const i = id(ref, 'idref'), g = direct.get(i);
      if (!g) continue;
      // Welches Ende die Superentität ist, legt der Modellteil fest.
      const swap = (g.sup !== undefined && nodeOf(t) === g.sup && nodeOf(f) !== g.sup) || (g.sup === undefined && g.sub !== undefined && nodeOf(f) === g.sub);
      d.edges.push({ id: i, kind: 'specializationEdge', from: swap ? t : f, to: swap ? f : t, transform: g.transform, ...pred(e) });
    } else if (!('node' in f) || !('node' in t)) {
      d.edges.push({ id: fresh(), kind: 'specializationEdge', from: f, to: t, transform: 'auto', ...pred(e) });
    }
  }
  if (nv === 1) fromKleuker(d);
  return { diagram: d, zoom: Math.min(4, Math.max(0.26, num(at(view, 'scaleSize'), 50) / 50)) };
}

/** Ältere Dateien: Kleuker-Kürzel (1, C, N, X) auf Elmasri/Navathe-Semantik abbilden. */
function fromKleuker(d: Diagram) {
  const ix = new Index(d);
  const marks = new Map(d.edges.flatMap((e) => (e.kind === 'relationshipEdge' ? [[e.id, e.cardinality.toUpperCase()] as const] : [])));
  for (const e of d.edges) if (e.kind === 'relationshipEdge') {
    const m = marks.get(e.id)!;
    const many = m !== '1' && m !== 'C';
    const p = ix.partner(e);
    const pm = p && marks.get(p.id)!;
    e.cardinality = !many ? '1' : pm && pm !== '1' && pm !== 'C' && p.id > e.id ? 'm' : 'n';
    if (pm) e.total = pm === '1' || pm === 'N';
  }
}
