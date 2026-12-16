import type { AnchorFn } from '../io/xml';
import { domainLabel } from '../model/datatypes';
import { Index, kleukerLabel, nodeOf } from '../model/ops';
import type { DEdge, Diagram, DNode, EdgeKind, NodeKind, Notation } from '../model/types';
import { centre, corners, exit, grow, union, type Box, type Pt, type Shape } from './geometry';
import { FONT, textWidth } from './metrics';

/** 'ink'/'paper' folgen dem Farbschema, alles andere sind feste Farben. */
export type Colour = 'ink' | 'paper' | 'muted' | 'none' | (string & {});
export type Seg = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface PathPrim { t: 'path'; d: Seg[]; fill: Colour; stroke: Colour; width: number; dash?: number[] }
export interface TextPrim { t: 'text'; x: number; y: number; text: string; size: number; anchor: 'start' | 'middle' | 'end'; colour: Colour; bold?: boolean; underline?: 'solid' | 'dashed' }
export type Prim = PathPrim | TextPrim;

export interface NodeItem {
  id: number; kind: NodeKind; box: Box; shape: Shape; prims: Prim[];
  /** Feld für die direkte Umbenennung */
  label?: Box;
  /** In der Krähenfuß-Notation sind Attribute Zeilen ihres Besitzers und nicht einzeln verschiebbar. */
  rowOf?: number;
}
export interface EdgeItem { id: number; kind: EdgeKind; a: Pt; b: Pt; mid: Pt; prims: Prim[]; box: Box }
export interface Scene { nodes: NodeItem[]; edges: EdgeItem[]; node: Map<number, NodeItem>; edge: Map<number, EdgeItem>; bounds?: Box }

const K = 0.5522847498;
const line = (...p: Pt[]): Seg[] => p.map((q, i) => [i ? 'L' : 'M', q.x, q.y]);
const poly = (p: Pt[]): Seg[] => [...line(...p), ['Z']];
const ellipse = (b: Box): Seg[] => {
  const { x: cx, y: cy } = centre(b), rx = b.w / 2, ry = b.h / 2, kx = rx * K, ky = ry * K;
  return [['M', cx + rx, cy], ['C', cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry], ['C', cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ['C', cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry], ['C', cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy], ['Z']];
};
const round = ({ x, y, w, h }: Box, r: number): Seg[] => {
  const k = r * (1 - K);
  return [['M', x + r, y], ['L', x + w - r, y], ['C', x + w - k, y, x + w, y + k, x + w, y + r], ['L', x + w, y + h - r], ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
    ['L', x + r, y + h], ['C', x + k, y + h, x, y + h - k, x, y + h - r], ['L', x, y + r], ['C', x, y + k, x + k, y, x + r, y], ['Z']];
};
const path = (d: Seg[], stroke: Colour = 'ink', fill: Colour = 'none', width = 1, dash?: number[]): PathPrim => ({ t: 'path', d, stroke, fill, width, ...(dash ? { dash } : {}) });
const text = (s: string, x: number, y: number, colour: Colour, o: Partial<TextPrim> = {}): TextPrim => ({ t: 'text', x, y, text: s, size: FONT, anchor: 'middle', colour, ...o });

// ---------------------------------------------------------------- Maße
const ROW = 19, HEAD = 27;

/** Platzbedarf eines Knotens, gemessen von der gespeicherten linken oberen Ecke */
export function classicSize(n: DNode): { w: number; h: number; shape: Shape } {
  const tw = 'name' in n ? textWidth(n.name) : 0;
  switch (n.kind) {
    case 'entity': return { w: Math.max(50, tw + 30) + (n.weak ? 10 : 0), h: 41, shape: 'rect' };
    case 'attribute': return { w: Math.max(40, tw + 30) + (n.multivalued ? 10 : 0), h: n.multivalued ? 41 : 31, shape: 'ellipse' };
    case 'relationship': return { w: Math.max(80, tw * 1.35 + 46) + (n.identifying ? 16 : 0), h: n.identifying ? 62 : 52, shape: 'rhombus' };
    case 'generalization': return { w: 28, h: 28, shape: 'ellipse' };
  }
}

interface Row { id: number; label: string; type: string; depth: number; mark: string }
function rowsOf(ix: Index, owner: number, hidden: ReadonlySet<number>, depth = 0): Row[] {
  return ix.attributesOf(owner).filter((a) => !hidden.has(a)).flatMap((a) => {
    const n = ix.attribute(a), sub = rowsOf(ix, a, hidden, depth + 1), complex = ix.isComplex(a);
    const label = (n.derived ? '/ ' : '') + n.name + (n.multivalued ? ' [*]' : '');
    return [{ id: a, label, type: complex ? '' : domainLabel(n.domain), depth, mark: n.key === 'primary' ? 'PK' : n.key === 'candidate' ? 'K' : '' }, ...sub];
  });
}

export interface SceneOptions { hidden?: ReadonlySet<number>; notation?: Notation }

export function buildScene(d: Diagram, { hidden = new Set(), notation = d.notation }: SceneOptions = {}): Scene {
  const ix = new Index(d);
  const nodes: NodeItem[] = [], node = new Map<number, NodeItem>();
  const crow = notation === 2, kleuker = notation === 1;
  const push = (i: NodeItem) => { nodes.push(i); node.set(i.id, i); };

  const table = (n: DNode & { name: string }, rows: Row[], x: number, y: number, centreX: number, rounded: boolean) => {
    const ink = n.fg ?? 'ink', paper = n.bg ?? 'paper';
    const nameW = Math.max(0, ...rows.map((r) => textWidth(r.label) + r.depth * 12)), typeW = Math.max(0, ...rows.map((r) => textWidth(r.type, 10)));
    const w = Math.max(90, textWidth(n.name) * 1.08 + 30, 30 + nameW + 18 + typeW + 10), h = HEAD + (rows.length ? rows.length * ROW + 8 : 10);
    const box = { x: centreX - w / 2, y, w, h };
    void x;
    const prims: Prim[] = [path(rounded ? round(box, 10) : poly(corners(box, 'rect')), ink, paper, 1.2), path(line({ x: box.x, y: y + HEAD }, { x: box.x + w, y: y + HEAD }), ink),
      text(n.name, centreX, y + 18, ink, { bold: true })];
    push({ id: n.id, kind: n.kind, box, shape: 'rect', prims, label: { x: box.x + 4, y: y + 3, w: w - 8, h: HEAD - 6 } });
    rows.forEach((r, i) => {
      const a = ix.attribute(r.id), ry = y + HEAD + 4 + i * ROW, ac = a.fg ?? ink, p: Prim[] = [];
      const rb = { x: box.x + 2, y: ry, w: w - 4, h: ROW };
      if (a.bg) p.push(path(poly(corners(rb, 'rect')), 'none', a.bg));
      if (r.mark) p.push(text(r.mark, box.x + 8, ry + 13, 'muted', { anchor: 'start', size: 9 }));
      p.push(text(r.label, box.x + 30 + r.depth * 12, ry + 13.5, ac, { anchor: 'start', ...(a.key !== 'none' ? { underline: ix.isPartialKey(r.id) ? 'dashed' as const : 'solid' as const } : {}) }));
      if (r.type) p.push(text(r.type, box.x + w - 9, ry + 13, 'muted', { anchor: 'end', size: 10 }));
      push({ id: r.id, kind: 'attribute', box: rb, shape: 'rect', prims: p, rowOf: n.id, label: { x: box.x + 26 + r.depth * 12, y: ry + 1, w: w - 32 - r.depth * 12, h: ROW - 2 } });
    });
  };

  for (const n of d.nodes) {
    if (hidden.has(n.id)) continue;
    const size = classicSize(n), box: Box = { x: n.x, y: n.y, w: size.w, h: size.h }, c = centre(box);
    const ink = n.fg ?? 'ink', paper = n.bg ?? 'paper';
    const simple = (prims: Prim[]) => push({ id: n.id, kind: n.kind, box, shape: size.shape, prims, label: { x: c.x - size.w / 2 + 6, y: c.y - 11, w: size.w - 12, h: 22 } });
    switch (n.kind) {
      case 'entity': {
        if (crow) { table(n, rowsOf(ix, n.id, hidden), n.x, n.y, c.x, n.weak); break; }
        const outer = poly(corners(box, 'rect'));
        simple([path(outer, ink, paper), ...(n.weak ? [path(poly(corners(grow(box, -5), 'rect')), ink)] : []), text(n.name, c.x, c.y + 4, ink)]);
        break;
      }
      case 'relationship': {
        if (crow) {
          const rows = rowsOf(ix, n.id, hidden);
          if (rows.length) { table(n, rows, n.x, n.y, c.x, true); break; }
          const b = { x: c.x - 5, y: c.y - 5, w: 10, h: 10 }, w = textWidth(n.name) + 8;
          push({ id: n.id, kind: n.kind, box: b, shape: 'ellipse', prims: [path(ellipse(b), ink, n.bg ?? ink), text(n.name, c.x, c.y - 10, ink)], label: { x: c.x - w / 2 - 4, y: c.y - 24, w: w + 8, h: 20 } });
          break;
        }
        const inner = { x: box.x + 13, y: box.y + 6, w: box.w - 26, h: box.h - 12 };
        simple([path(poly(corners(box, 'rhombus')), ink, paper), ...(n.identifying ? [path(poly(corners(inner, 'rhombus')), ink)] : []), text(n.name, c.x, c.y + 4, ink)]);
        break;
      }
      case 'attribute': {
        // Attribute mit Besitzer stehen in der Krähenfuß-Notation als Zeile in dessen Kasten.
        if (crow && ix.ownerOf(n.id) !== undefined) break;
        const dash = n.derived ? [4, 3] : undefined;
        const prims: Prim[] = [path(ellipse(box), ink, paper, 1, dash)];
        if (n.multivalued) prims.push(path(ellipse(grow(box, -5)), ink, 'none', 1, dash));
        prims.push(text(n.name, c.x, c.y + 4, ink, n.key !== 'none' ? { underline: ix.isPartialKey(n.id) ? 'dashed' : 'solid' } : {}));
        simple(prims);
        break;
      }
      case 'generalization': {
        if (!crow && !kleuker) { simple([path(ellipse(box), ink, paper), text(n.disjoint ? 'd' : 'o', c.x, c.y + 4, ink)]); break; }
        const b = kleuker ? { x: c.x - 25, y: c.y - 20, w: 50, h: 38 } : { x: c.x - 19, y: c.y - 17, w: 38, h: 32 };
        push({ id: n.id, kind: n.kind, box: b, shape: 'triangle', prims: [path(poly(corners(b, 'triangle')), ink, paper), text(kleuker ? 'is-a' : n.disjoint ? 'd' : 'o', c.x, b.y + b.h - 6, ink, { size: 11 })] });
      }
    }
  }

  // ---------------------------------------------------------------- Kanten
  const edges: EdgeItem[] = [], edge = new Map<number, EdgeItem>();
  const groups = new Map<string, DEdge[]>();
  const keyOf = (e: DEdge) => { const a = nodeOf(e.from), b = nodeOf(e.to); return a === undefined || b === undefined ? undefined : a < b ? `${a}-${b}` : `${b}-${a}`; };
  for (const e of d.edges) { const k = keyOf(e); if (k) groups.set(k, [...(groups.get(k) ?? []), e]); }

  for (const e of d.edges) {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if ((f !== undefined && !node.has(f)) || (t !== undefined && !node.has(t))) continue;
    const A = f !== undefined ? node.get(f)! : undefined, B = t !== undefined ? node.get(t)! : undefined;
    if (A?.rowOf !== undefined || (e.kind === 'attributeEdge' && B?.rowOf !== undefined)) continue;
    let a = A ? centre(A.box) : (e.from as Pt), b = B ? centre(B.box) : (e.to as Pt);
    if (A?.shape === 'triangle') a = { x: a.x, y: a.y + A.box.h * 0.12 };
    if (B?.shape === 'triangle') b = { x: b.x, y: b.y + B.box.h * 0.12 };
    // Parallele Kanten (z. B. rekursive Beziehungen) laufen nebeneinander.
    const key = keyOf(e), group = key ? groups.get(key)! : [e];
    if (group.length > 1) {
      const i = group.indexOf(e) - (group.length - 1) / 2, flip = f! < t! ? 1 : -1;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / len) * flip, ny = ((b.x - a.x) / len) * flip;
      const room = (it: NodeItem | undefined) => (it ? Math.min(it.box.w, it.box.h) * 0.36 : 99);
      const off = (it: NodeItem | undefined) => { const s = Math.min(crow ? 26 : 22, (room(it) * 2) / group.length); return { x: nx * i * s, y: ny * i * s }; };
      const oa = off(A), ob = off(B);
      a = { x: a.x + oa.x, y: a.y + oa.y }; b = { x: b.x + ob.x, y: b.y + ob.y };
    }
    const dir = { x: b.x - a.x, y: b.y - a.y };
    const p = A ? exit(A.box, A.shape, a, dir) : a, q = B ? exit(B.box, B.shape, b, { x: -dir.x, y: -dir.y }) : b;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }, v = { x: -u.y, y: u.x };
    const at = (o: Pt, along: number, side = 0): Pt => ({ x: o.x + u.x * along + v.x * side, y: o.y + u.y * along + v.y * side });
    const mid = at(p, len / 2);
    const prims: Prim[] = [];
    const single = (dash?: number[]) => prims.push(path(line(p, q), 'ink', 'none', 1, dash));
    const double = () => prims.push(path(line(at(p, 0, 2), at(q, 0, 2))), path(line(at(p, 0, -2), at(q, 0, -2))));

    switch (e.kind) {
      case 'attributeEdge': single(); break;
      case 'relationshipEdge': {
        if (crow) {
          const r = ix.relationshipOfEdge(e), identifying = r !== undefined && ix.relationship(r).identifying;
          single(identifying ? undefined : [6, 4]);
          const ek = ix.entityEnd(e);
          if (ek) {
            const o = ek === 'from' ? p : q, s = ek === 'from' ? 1 : -1;
            if (e.cardinality === '1') prims.push(path(line(at(o, s * 9, 6), at(o, s * 9, -6)), 'ink', 'none', 1.3));
            else prims.push(path([...line(at(o, 0, 7), at(o, s * 13), at(o, 0, -7))], 'ink', 'none', 1.2));
            const k = at(o, s * 19);
            if (e.total) prims.push(path(line(at(o, s * 16, 6), at(o, s * 16, -6)), 'ink', 'none', 1.3));
            else prims.push(path(ellipse({ x: k.x - 5, y: k.y - 5, w: 10, h: 10 }), 'ink', 'paper', 1.2));
          }
          break;
        }
        if (e.total && !kleuker) double(); else single();
        const label = kleuker ? kleukerLabel(ix, e) : e.cardinality.toUpperCase();
        const r = label.length > 1 ? 12 : 9.5;
        prims.push(path(ellipse({ x: mid.x - r, y: mid.y - 9.5, w: 2 * r, h: 19 }), 'ink', 'paper'), text(label, mid.x, mid.y + 4, 'ink', { size: 11 }));
        break;
      }
      case 'generalizationEdge': {
        const g = f !== undefined ? d.nodes.find((n) => n.id === f) : undefined;
        if (g?.kind === 'generalization' && g.total) double(); else single();
        break;
      }
      case 'specializationEdge': {
        single();
        if (kleuker && ix.isDirect(e)) {
          // Dreieck mit der Spitze zur Superentität
          const tip = at(mid, -15), l = at(mid, 13, 19), r = at(mid, 13, -19), c = at(mid, 5);
          prims.push(path(poly([tip, l, r]), 'ink', 'paper'), text('is-a', c.x, c.y + 3.5, 'ink', { size: 9 }));
        } else if (!kleuker) {
          // ⊂-Bogen, zur Superentität geöffnet
          const c = at(mid, 0), R = 7, k = R * K * 1.02;
          const s1 = at(c, -6, R), m1 = at(c, 0, R), e1 = at(c, R), m2 = at(c, 0, -R), s2 = at(c, -6, -R);
          const c1 = at(c, k, R), c2 = at(c, R, k), c3 = at(c, R, -k), c4 = at(c, k, -R);
          prims.push(path([['M', s1.x, s1.y], ['L', m1.x, m1.y], ['C', c1.x, c1.y, c2.x, c2.y, e1.x, e1.y], ['C', c3.x, c3.y, c4.x, c4.y, m2.x, m2.y], ['L', s2.x, s2.y]], 'ink', 'none', 1.2));
        }
      }
    }
    const item: EdgeItem = { id: e.id, kind: e.kind, a: p, b: q, mid, prims, box: grow({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }, 10) };
    edges.push(item); edge.set(e.id, item);
  }
  const bounds = union([...nodes.map((n) => (n.kind === 'relationship' && crow && n.label ? union([n.box, n.label])! : n.box)), ...edges.map((e) => e.box)]);
  return { nodes, edges, node, edge, bounds };
}

export const allPrims = (s: Scene): Prim[] => [...s.edges.flatMap((e) => e.prims), ...s.nodes.flatMap((n) => n.prims)];

/** Andockpunkte für das XML-Format: Seite des umschließenden Rechtecks und relative Position darauf */
export function anchors(d: Diagram): AnchorFn {
  const s = buildScene(d, { notation: 0 });
  return (e, k) => {
    const i = s.edge.get(e.id), n = nodeOf(e[k]), b = n !== undefined ? s.node.get(n)?.box : undefined;
    if (!i || !b) return { side: 'north', position: 0.5 };
    const p = k === 'from' ? i.a : i.b, c = centre(b), x = (p.x - c.x) / b.w, y = (p.y - c.y) / b.h;
    const clamp = (v: number) => Number(Math.min(1, Math.max(0, v + 0.5)).toFixed(6));
    return Math.abs(x) > Math.abs(y) ? { side: x > 0 ? 'east' : 'west', position: clamp(y) } : { side: y > 0 ? 'south' : 'north', position: clamp(x) };
  };
}
