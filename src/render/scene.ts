import type { AnchorFn } from '../io/xml';
import { domainLabel } from '../model/datatypes';
import { Index, nodeOf } from '../model/ops';
import type { DEdge, Diagram, DNode, EdgeKind, NodeKind, Notation } from '../model/types';
import { centre, corners, crosses, exit, grow, overlaps, union, type Box, type Pt, type Shape } from './geometry';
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
export interface EdgeItem { id: number; kind: EdgeKind; a: Pt; b: Pt; mid: Pt; prims: Prim[]; box: Box;
  /** Fläche der Kardinalität, wenn sie neben der Linie steht (zum Anklicken) */
  label?: Box;
  /** Flächen von Rollenname, Prädikat und definierendem Attribut */
  notes?: Box[] }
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
    case 'generalization': case 'category': return { w: 28, h: 28, shape: 'ellipse' };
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
  const crow = notation === 2, chen = notation === 1, minmax = notation === 0 && !!d.minmax;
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
        if (!crow && !chen) { simple([path(ellipse(box), ink, paper), text(n.disjoint ? 'd' : 'o', c.x, c.y + 4, ink)]); break; }
        const b = chen ? { x: c.x - 25, y: c.y - 20, w: 50, h: 38 } : { x: c.x - 19, y: c.y - 17, w: 38, h: 32 };
        push({ id: n.id, kind: n.kind, box: b, shape: 'triangle', prims: [path(poly(corners(b, 'triangle')), ink, paper), text(chen ? 'is-a' : n.disjoint ? 'd' : 'o', c.x, b.y + b.h - 6, ink, { size: 11 })] });
        break;
      }
      case 'category': {
        // ∪ als Linie, weil das Zeichen in den Standardschriften von PDF und EPS fehlt
        const r = 4.5, y = c.y + 1, k = r * K;
        simple([path(ellipse(box), ink, paper), path([['M', c.x - r, c.y - 6], ['L', c.x - r, y], ['C', c.x - r, y + k, c.x - k, y + r, c.x, y + r], ['C', c.x + k, y + r, c.x + r, y + k, c.x + r, y], ['L', c.x + r, c.y - 6]], ink, 'none', 1.4)]);
      }
    }
  }

  // ---------------------------------------------------------------- Kanten
  const edges: EdgeItem[] = [], edge = new Map<number, EdgeItem>();
  const groups = new Map<string, DEdge[]>();
  const keyOf = (e: DEdge) => { const a = nodeOf(e.from), b = nodeOf(e.to); return a === undefined || b === undefined ? undefined : a < b ? `${a}-${b}` : `${b}-${a}`; };
  for (const e of d.edges) { const k = keyOf(e); if (k) groups.set(k, [...(groups.get(k) ?? []), e]); }

  // Beschriftungen, die sich nach allen übrigen Elementen richten, folgen zum Schluss.
  const later: (() => void)[] = [], taken: Box[] = [];

  for (const e of d.edges) {
    const f = nodeOf(e.from), t = nodeOf(e.to);
    if ((f !== undefined && !node.has(f)) || (t !== undefined && !node.has(t))) continue;
    const A = f !== undefined ? node.get(f)! : undefined, B = t !== undefined ? node.get(t)! : undefined;
    if (A?.rowOf !== undefined || (e.kind === 'attributeEdge' && B?.rowOf !== undefined)) continue;
    let outward = 0, label: Box | undefined;
    let a = A ? centre(A.box) : (e.from as Pt), b = B ? centre(B.box) : (e.to as Pt);
    if (A?.shape === 'triangle') a = { x: a.x, y: a.y + A.box.h * 0.12 };
    if (B?.shape === 'triangle') b = { x: b.x, y: b.y + B.box.h * 0.12 };
    // Parallele Kanten (z. B. rekursive Beziehungen) laufen nebeneinander.
    const key = keyOf(e), group = key ? groups.get(key)! : [e];
    if (group.length > 1) {
      const i = group.indexOf(e) - (group.length - 1) / 2, flip = f! < t! ? 1 : -1;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / len) * flip, ny = ((b.x - a.x) / len) * flip;
      const room = (it: NodeItem | undefined) => (it ? Math.min(it.box.w, it.box.h) * 0.36 : 99);
      outward = i * flip;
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

    /** Schreibt einen Text neben die Linie, möglichst nahe am Ende `near` und ohne andere Elemente zu berühren. */
    const note = (value: string | undefined, near: 'a' | 'b' | 'mid') => {
      if (!value) return;
      later.push(() => {
        const size = 11, w = textWidth(value, size), h = size * 0.72, reach = Math.abs(v.x) * w / 2 + Math.abs(v.y) * h / 2 + 5;
        const way = outward ? Math.sign(outward) : v.y - v.x * 0.3 < 0 ? 1 : -1;
        const blocked = [...nodes.filter((n) => n.rowOf === undefined).map((n) => n.box), ...taken];
        const around = (o: Pt): Box => ({ x: o.x - w / 2 - 2, y: o.y - h / 2 - 2, w: w + 4, h: h + 4 });
        const steps = Array.from({ length: Math.max(1, Math.floor(len / 4)) }, (_, i) => i * 4 + 2);
        const along = near === 'a' ? steps : near === 'b' ? steps.map((s) => len - s) : [...steps].sort((x, y) => Math.abs(x - len / 2) - Math.abs(y - len / 2));
        const spots = [1, 2, 3, 4, 5].flatMap((far) => (outward ? [way] : [way, -way]).flatMap((s) => along.map((l) => at(p, l, s * (reach + (far - 1) * (h + 6))))));
        const free = spots.filter((o) => !blocked.some((b) => overlaps(b, around(o))));
        const c = free.find((o) => !edges.some((x) => crosses(around(o), x.a, x.b))) ?? free[0] ?? at(mid, 0, way * reach), box = around(c), item = edge.get(e.id)!;
        taken.push(box);
        item.prims.push(text(value, c.x, c.y + h / 2, 'ink', { size }));
        item.notes = [...(item.notes ?? []), box];
        item.box = union([item.box, box])!;
      });
    };
    const arc = () => {
      // ⊂-Bogen, zur Superentität geöffnet
      const c = at(mid, 0), R = 8, leg = -8, k = R * K;
      const s1 = at(c, leg, R), m1 = at(c, 0, R), e1 = at(c, R), m2 = at(c, 0, -R), s2 = at(c, leg, -R);
      const c1 = at(c, k, R), c2 = at(c, R, k), c3 = at(c, R, -k), c4 = at(c, k, -R);
      prims.push(path([['M', s1.x, s1.y], ['L', m1.x, m1.y], ['C', c1.x, c1.y, c2.x, c2.y, e1.x, e1.y], ['C', c3.x, c3.y, c4.x, c4.y, m2.x, m2.y], ['L', s2.x, s2.y]], 'ink', 'none', 1.2));
      taken.push({ x: c.x - 9, y: c.y - 9, w: 18, h: 18 });
    };
    const entityEnd = (): 'a' | 'b' => (f !== undefined && ix.kind(f) === 'entity' ? 'a' : 'b');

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
            taken.push({ x: Math.min(o.x, k.x) - 7, y: Math.min(o.y, k.y) - 7, w: Math.abs(o.x - k.x) + 14, h: Math.abs(o.y - k.y) + 14 });
          }
          note(e.role, entityEnd());
          break;
        }
        const atEntity = chen || minmax, range = ix.range(e);
        if (e.total && !atEntity) double(); else single();
        // 1, M oder N ohne Rahmen neben der Linie: bei Elmasri/Navathe an der Raute, bei Chen an der Entität.
        // (min,max) steht an der Entität und ersetzt auch die Doppellinie.
        const value = minmax ? `(${range.min},${String(range.max).toUpperCase()})` : e.cardinality.toUpperCase(), size = 13, w = textWidth(value, size), h = size * 0.72;
        const rel = ix.relationshipOfEdge(e), ent = ix.entityOfEdge(e), at0 = atEntity ? ent : rel, atStart = at0 !== undefined && at0 === f;
        const side = Math.abs(v.x) * w / 2 + Math.abs(v.y) * h / 2 + 4 + (e.total && !atEntity ? 2 : 0);
        // Bei parallelen Kanten zeigt die Kardinalität nach außen, sonst nach oben (bei senkrechten Linien nach rechts).
        const way = outward ? Math.sign(outward) : v.y - v.x * 0.3 < 0 ? 1 : -1;
        const near = at0 !== undefined ? node.get(at0)! : undefined, opposite = at0 === undefined ? undefined : atStart ? B : A;
        // So weit abrücken, bis die Schrift das Element nicht mehr berührt, höchstens bis zur Linienmitte.
        const touches = (b: Box, n = near) => {
          if (!n) return false;
          const m = centre(n.box), dx = Math.max(0, b.x - m.x, m.x - b.x - b.w) / (n.box.w / 2), dy = Math.max(0, b.y - m.y, m.y - b.y - b.h) / (n.box.h / 2);
          return n.shape === 'rhombus' ? dx + dy < 1 : Math.max(dx, dy) < 1;
        };
        const place = (along: number, extra = 0) => { const s = way * (side + extra); return at0 === undefined ? at(mid, 0, s) : atStart ? at(p, along, s) : at(q, -along, s); };
        const around = (o: Pt): Box => ({ x: o.x - w / 2 - 3, y: o.y - h / 2 - 3, w: w + 6, h: h + 6 });
        let along = Math.min(14, len / 2), c = place(along);
        while (along < len / 2 && touches(around(c))) { along = Math.min(len / 2, along + 2); c = place(along); }
        // Ist die Kante dafür zu kurz, weicht die Schrift zur Seite aus.
        for (let extra = 2; extra < 60 && (touches(around(c)) || touches(around(c), opposite)); extra += 2) c = place(along, extra);
        label = around(c);
        taken.push(label);
        prims.push(text(value, c.x, c.y + h / 2, 'ink', { size }));
        note(e.role, entityEnd());
        break;
      }
      case 'generalizationEdge': {
        const g = f !== undefined ? d.nodes.find((n) => n.id === f) : undefined;
        if (g?.kind === 'generalization' && g.total && !chen) double(); else single();
        if (g?.kind === 'generalization') note(ix.definingAttribute(g)?.name, 'mid');
        break;
      }
      case 'categoryEdge': {
        const g = f !== undefined ? d.nodes.find((n) => n.id === f) : undefined;
        if (g?.kind === 'category' && g.total && !chen) double(); else single();
        arc();
        break;
      }
      case 'unionEdge': {
        single();
        note(e.predicate, 'b');
        break;
      }
      case 'specializationEdge': {
        single();
        if (chen && ix.isDirect(e)) {
          // Dreieck mit der Spitze zur Superentität
          const tip = at(mid, -15), l = at(mid, 13, 19), r = at(mid, 13, -19), c = at(mid, 5);
          prims.push(path(poly([tip, l, r]), 'ink', 'paper'), text('is-a', c.x, c.y + 3.5, 'ink', { size: 9 }));
          taken.push({ x: mid.x - 19, y: mid.y - 19, w: 38, h: 38 });
        } else if (!chen) arc();
        note(e.predicate, 'b');
      }
    }
    const item: EdgeItem = { id: e.id, kind: e.kind, a: p, b: q, mid, prims, box: grow({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }, 10), ...(label ? { label } : {}) };
    if (label) item.box = union([item.box, label])!;
    edges.push(item); edge.set(e.id, item);
  }
  for (const f of later) f();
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
