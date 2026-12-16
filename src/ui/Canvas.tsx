import { ArrowLeftRight, Link2, Trash2 } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { tr } from '../i18n';
import { Index, canDock, dock, makeEdge, nodeOf, setRange } from '../model/ops';
import type { DEdge, End, EndKey } from '../model/types';
import { validate } from '../model/validate';
import { between, centre, corners, grow, inside, overlaps, segmentDistance, type Box, type Pt } from '../render/geometry';
import { flat, pathData } from '../render/export';
import { FONT_FAMILY, textWidth } from '../render/metrics';
import type { Colour, EdgeItem, NodeItem, Prim, Scene } from '../render/scene';
import * as act from '../state/actions';
import { current, edit, endGesture, get, patchDoc, select, set, useDoc, useStore, type Tool } from '../state/store';
import { contextMenu } from './commands';
import { Glyph } from './Glyph';
import type { MenuItem } from './Menu';
import { problemText } from './texts';

const css = (c: Colour) => (c === 'none' ? 'none' : c[0] === '#' ? c : `var(--d-${c})`);
const Prims = memo(function Prims({ prims }: { prims: Prim[] }) {
  return <>{flat(prims).map((p, i) => (p.t === 'path'
    ? <path key={i} d={pathData(p.d)} fill={css(p.fill)} stroke={css(p.stroke)} strokeWidth={p.width} strokeDasharray={p.dash?.join(' ')} />
    : <text key={i} x={p.x} y={p.y} fontSize={p.size} textAnchor={p.anchor} fill={css(p.colour)} fontWeight={p.bold ? 700 : undefined} xmlSpace="preserve">{p.text}</text>))}</>;
});
const outline = (n: NodeItem, m: number): string => {
  const b = grow(n.box, m);
  if (n.shape === 'ellipse') return `M${b.x} ${b.y + b.h / 2}a${b.w / 2} ${b.h / 2} 0 1 0 ${b.w} 0a${b.w / 2} ${b.h / 2} 0 1 0 ${-b.w} 0Z`;
  const r = n.shape === 'rhombus' ? { ...grow(n.box, m * 1.1), x: b.x - m * 0.9, w: b.w + m * 1.8 } : b;
  return 'M' + corners(r, n.shape).map((p) => `${p.x} ${p.y}`).join('L') + 'Z';
};

type LinkTool = 'attribute' | 'relationshipEdge' | 'generalization' | 'specializationEdge' | 'category';
interface Link { tool: LinkTool; from: End; at: Pt; pos: Pt; valid: Set<number>; target?: number; sticky?: boolean; keep: boolean }
type Gesture =
  | { k: 'pan'; last: Pt }
  | { k: 'press'; id: number; start: Pt; screen: Pt; toggle: boolean; was: boolean; button: number }
  | { k: 'move'; ids: Set<number>; start: Pt; done: Pt; base?: Box; xs: number[]; ys: number[]; merge: string }
  | { k: 'marquee'; from: Pt; mode: 'set' | 'add' | 'remove'; base: number[]; button: number; moved: boolean; screen: Pt }
  | { k: 'link'; screen: Pt; moved: boolean }
  | { k: 'dock'; edge: number; end: EndKey; valid: Set<number>; merge: string; target?: number }
  | { k: 'pinch' };

const linkOf = (t: Tool, crow: boolean): LinkTool | undefined =>
  t === 'attribute' || t === 'relationshipEdge' || t === 'generalization' || t === 'specializationEdge' || t === 'category' ? t : t === 'relationship' && crow ? 'relationshipEdge' : undefined;
let gestureId = 0;

function sources(ix: Index, t: LinkTool): Set<number> {
  const ok = { attribute: ['entity', 'relationship', 'attribute'], relationshipEdge: ['entity', 'relationship'], generalization: ['entity'], specializationEdge: ['entity', 'generalization', 'category'], category: ['entity'] }[t];
  return new Set(ix.d.nodes.filter((n) => ok.includes(n.kind) && (t !== 'category' || ix.spotOf(n.id) === undefined)).map((n) => n.id));
}
function targets(ix: Index, t: LinkTool, from: End): Set<number> {
  if (t === 'attribute' || t === 'generalization' || t === 'category') return new Set();
  const kind = ix.kind(nodeOf(from));
  if (t === 'relationshipEdge') return new Set(ix.d.nodes.filter((n) => (n.kind === 'entity' && kind !== undefined) || (n.kind === 'relationship' && kind !== 'relationship') || (n.kind === 'entity' && !kind)).map((n) => n.id));
  const loose = { x: 0, y: 0 }, src = nodeOf(from), e = makeEdge(kind === 'category' ? 'unionEdge' : 'specializationEdge', -1, from, loose);
  return new Set(ix.d.nodes.filter((n) => (n.kind === 'category' ? kind === 'entity' && canDock(ix, makeEdge('unionEdge', -1, { node: n.id }, loose), 'to', src!) : canDock(ix, e, 'to', n.id))).map((n) => n.id));
}

export function Canvas({ onMenu }: { onMenu: (at: Pt, items: MenuItem[]) => void }) {
  const doc = useDoc((d) => d), { diagram, view, selection, hidden } = doc;
  const tool = useStore((s) => s.tool), renaming = useStore((s) => s.renaming), settings = useStore((s) => s.settings);
  const scene = useMemo(() => act.sceneOf(doc), [diagram, hidden]); // eslint-disable-line
  const ix = useMemo(() => new Index(diagram), [diagram]);
  const problems = useMemo(() => (settings.autoValidate ? validate(diagram) : []), [diagram, settings.autoValidate]);
  const ref = useRef<HTMLDivElement>(null), g = useRef<Gesture | undefined>(undefined), fingers = useRef(new Map<number, Pt>());
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [link, setLinkState] = useState<Link>(), linkRef = useRef<Link | undefined>(undefined);
  const [marquee, setMarquee] = useState<{ box: Box; mode: string }>(), [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [hover, setHover] = useState<number>(), [dockTo, setDockTo] = useState<{ valid: Set<number>; target?: number }>(), [busy, setBusy] = useState(false), [space, setSpace] = useState(false);
  const crow = diagram.notation === 2, linkTool = linkOf(tool, crow);
  const setLink = (l: Link | undefined) => { linkRef.current = l; setLinkState(l); };

  useLayoutEffect(() => {
    const el = ref.current!, ro = new ResizeObserver(() => { act.viewport.w = el.clientWidth; act.viewport.h = el.clientHeight; setSize({ w: el.clientWidth, h: el.clientHeight }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), k = e.deltaMode === 1 ? 20 : 1;
      if (e.ctrlKey || e.metaKey) act.zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * k)) * 0.008), { x: e.clientX - r.left, y: e.clientY - r.top });
      else act.pan((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (linkRef.current || g.current)) { setLink(undefined); if (g.current?.k !== 'move' && g.current?.k !== 'dock') g.current = undefined; setMarquee(undefined); }
      if (e.key === ' ' && !(e.target as HTMLElement).closest('input,textarea,select,button,[role=menu]')) { setSpace(e.type === 'keydown'); e.preventDefault(); }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key); window.addEventListener('keyup', key);
    return () => { el.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); };
  }, []);
  useEffect(() => { setLink(undefined); }, [tool, doc.key]); // eslint-disable-line

  const local = (e: { clientX: number; clientY: number }): Pt => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const world = (p: Pt): Pt => ({ x: p.x / view.zoom + view.x, y: p.y / view.zoom + view.y });
  const hitNode = (p: Pt, m = 0): NodeItem | undefined => {
    for (let i = scene.nodes.length - 1; i >= 0; i--) {
      const n = scene.nodes[i], b = grow(n.box, m + (n.box.w < 16 ? 8 : 0));
      if (inside(b, p)) {
        if (n.shape === 'rhombus') { const c = centre(b); if (Math.abs(p.x - c.x) / (b.w / 2) + Math.abs(p.y - c.y) / (b.h / 2) > 1.08) continue; }
        return n;
      }
      if (crow && n.kind === 'relationship' && n.label && inside(n.label, p)) return n;
    }
    return undefined;
  };
  const boxDistance = (p: Pt, b: Box) => Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h));
  const hitEdge = (p: Pt, tol: number): EdgeItem | undefined => {
    let best: EdgeItem | undefined, d = tol;
    for (const e of scene.edges) { const x = Math.min(segmentDistance(p, e.a, e.b), e.label ? boxDistance(p, e.label) : Math.hypot(p.x - e.mid.x, p.y - e.mid.y) - 8, ...(e.notes ?? []).map((b) => boxDistance(p, b))); if (x < d) { d = x; best = e; } }
    return best;
  };
  const handleAt = (p: Pt): { e: DEdge; end: EndKey } | undefined => {
    if (selection.length !== 1) return undefined;
    const i = scene.edge.get(selection[0]), e = i && diagram.edges.find((x) => x.id === i.id);
    if (!i || !e) return undefined;
    for (const end of ['to', 'from'] as const) if (canMoveEnd(e, end) && Math.hypot(p.x - (end === 'from' ? i.a : i.b).x, p.y - (end === 'from' ? i.a : i.b).y) < 9 / view.zoom) return { e, end };
    return undefined;
  };

  // ------------------------------------------------------------ Zeigergesten
  const startLink = (from: End, at: Pt, t: LinkTool, keep: boolean, sticky = false) => setLink({ tool: t, from, at, pos: at, valid: targets(ix, t, from), keep, sticky });
  const finishLink = (l: Link, p: Pt, moved: boolean) => {
    const src = nodeOf(l.from), target = l.target;
    setLink(undefined);
    if (l.tool === 'attribute') act.addAttribute(src, moved || src === undefined ? p : undefined);
    else if (l.tool === 'generalization') act.addGeneralization(src, p);
    else if (l.tool === 'category') act.addCategory(src, p);
    else if (l.tool === 'specializationEdge') act.addSpecialization(l.from, target !== undefined ? { node: target } : p);
    else if (crow && (target === undefined || src === undefined)) { if (src === undefined) return; return act.connect(l.from, p); }
    else act.connect(l.from, target !== undefined ? { node: target } : p);
    if (!l.keep) set({ tool: 'select' });
  };

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.overlay')) return;
    const s = local(e), p = world(s);
    (document.activeElement as HTMLElement | null)?.blur?.();
    ref.current!.focus({ preventScroll: true });
    ref.current!.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, s);
    if (fingers.current.size === 2) { g.current = { k: 'pinch' }; setMarquee(undefined); setLink(undefined); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.button === 1 || tool === 'hand' || space) { g.current = { k: 'pan', last: s }; return; }
    if (linkRef.current?.sticky) { if (e.button === 0) g.current = { k: 'link', screen: s, moved: true }; else setLink(undefined); return; }
    const n = hitNode(p, e.pointerType === 'touch' ? 6 / view.zoom : 0);
    if (e.button === 0 && tool !== 'select') {
      if (linkTool) {
        const ok = n && sources(ix, linkTool).has(n.id);
        startLink(ok ? { node: n.id } : p, ok && n.rowOf === undefined ? centre(n.box) : p, linkTool, ctrl);
        g.current = { k: 'link', screen: s, moved: false };
      } else {
        act.addNode(tool as 'entity' | 'relationship', p);
        if (!ctrl) set({ tool: 'select' });
      }
      return;
    }
    const h = e.button === 0 ? handleAt(p) : undefined;
    if (h) {
      const valid = new Set(diagram.nodes.filter((x) => canDock(ix, h.e, h.end, x.id)).map((x) => x.id));
      g.current = { k: 'dock', edge: h.e.id, end: h.end, valid, merge: `dock${++gestureId}` };
      setDockTo({ valid }); setBusy(true);
      return;
    }
    const id = n?.id ?? hitEdge(p, (e.pointerType === 'touch' ? 12 : 7) / view.zoom)?.id;
    if (id !== undefined) {
      const was = selection.includes(id), toggle = ctrl || e.shiftKey;
      if (toggle && e.button === 0) select(was ? selection.filter((x) => x !== id) : [...selection, id]);
      else if (!was) select([id]);
      set({ panelTab: 'props' });
      g.current = { k: 'press', id, start: p, screen: s, toggle, was, button: e.button };
      return;
    }
    if (e.pointerType === 'touch') { g.current = { k: 'pan', last: s }; select([]); return; }
    g.current = { k: 'marquee', from: p, screen: s, moved: false, button: e.button, base: selection, mode: e.shiftKey ? 'remove' : ctrl || e.button === 2 ? 'add' : 'set' };
  };

  const moveTo = (e: React.PointerEvent) => {
    const s = local(e), p = world(s), q = g.current;
    if (fingers.current.has(e.pointerId)) {
      if (q?.k === 'pinch') {
        const before = [...fingers.current.values()]; fingers.current.set(e.pointerId, s);
        const after = [...fingers.current.values()], dist = (a: Pt[]) => Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, mid = (a: Pt[]) => ({ x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 });
        if (after.length === 2) { const a = mid(before), b = mid(after); act.pan(a.x - b.x, a.y - b.y); act.zoomBy(dist(after) / dist(before), b); }
        return;
      }
      fingers.current.set(e.pointerId, s);
    }
    const l = linkRef.current;
    if (l) {
      if (q?.k === 'link' && Math.hypot(s.x - q.screen.x, s.y - q.screen.y) > 5) q.moved = true;
      const n = hitNode(p, 6 / view.zoom), id = n?.rowOf ?? n?.id;
      setLink({ ...l, pos: p, target: id !== undefined && l.valid.has(id) ? id : undefined });
      return;
    }
    if (!q) {
      const n = tool === 'hand' ? undefined : hitNode(p)?.id ?? (tool === 'select' ? hitEdge(p, 6 / view.zoom)?.id : undefined);
      const h = n !== undefined && linkTool && !sources(ix, linkTool).has(n) ? undefined : n;
      if (h !== hover) setHover(h);
      return;
    }
    switch (q.k) {
      case 'pan': act.pan(q.last.x - s.x, q.last.y - s.y); q.last = s; break;
      case 'press': {
        if (Math.hypot(s.x - q.screen.x, s.y - q.screen.y) < 4 || q.button !== 0) break;
        const fresh = current();
        if (!fresh.selection.includes(q.id)) { g.current = undefined; break; }
        const ids = act.movable(fresh, e.altKey), primary = scene.node.get(q.id);
        // Zeilen in Krähenfuß-Kästen ziehen den ganzen Kasten.
        if (primary?.rowOf !== undefined) { ids.add(primary.rowOf); ix.allAttributesOf(primary.rowOf).forEach((a) => ids.add(a)); }
        const still = scene.nodes.filter((n) => !ids.has(n.id) && n.rowOf === undefined && (primary?.kind !== 'attribute' || n.kind === 'attribute')).map((n) => centre(n.box));
        g.current = { k: 'move', ids, start: q.start, done: { x: 0, y: 0 }, base: primary?.rowOf !== undefined ? scene.node.get(primary.rowOf)?.box : primary?.box, xs: still.map((c) => c.x), ys: still.map((c) => c.y), merge: `move${++gestureId}` };
        setBusy(true);
        moveTo(e);
        break;
      }
      case 'move': {
        let dx = Math.round(p.x - q.start.x), dy = Math.round(p.y - q.start.y);
        const lines: { x?: number; y?: number } = {};
        if (settings.snap && q.base && !e.altKey) {
          const c = centre(q.base), tol = 6 / view.zoom;
          const near = (v: number, a: number[]) => a.reduce<number | undefined>((b, x) => (Math.abs(x - v) < Math.min(tol, b === undefined ? Infinity : Math.abs(b - v)) ? x : b), undefined);
          const x = near(c.x + dx, q.xs), y = near(c.y + dy, q.ys);
          if (x !== undefined) { dx = x - c.x; lines.x = x; }
          if (y !== undefined) { dy = y - c.y; lines.y = y; }
        }
        setGuides(lines);
        const mx = dx - q.done.x, my = dy - q.done.y;
        if (mx || my) { edit((d) => act.move(d, q.ids, mx, my), q.merge); q.done = { x: dx, y: dy }; }
        break;
      }
      case 'marquee': {
        if (Math.hypot(s.x - q.screen.x, s.y - q.screen.y) > 4) q.moved = true;
        if (!q.moved) break;
        const box = between(q.from, p);
        const within = (b: Box) => b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h;
        const hit = [...scene.nodes.filter((n) => within(grow(n.box, -4))), ...scene.edges.filter((x) => inside(box, x.a) && inside(box, x.b))].map((i) => i.id), h = new Set(hit);
        select(q.mode === 'set' ? hit : q.mode === 'add' ? [...q.base, ...hit] : q.base.filter((i) => !h.has(i)));
        setMarquee({ box, mode: q.mode });
        break;
      }
      case 'dock': {
        const n = hitNode(p, 6 / view.zoom), id = n?.rowOf ?? n?.id;
        q.target = id !== undefined && q.valid.has(id) ? id : undefined;
        setDockTo({ valid: q.valid, target: q.target });
        edit((d) => { const x = d.edges.find((y) => y.id === q.edge); if (x) x[q.end] = { x: p.x, y: p.y }; }, q.merge);
      }
    }
  };

  const up = (e: React.PointerEvent) => {
    const s = local(e), p = world(s), q = g.current;
    fingers.current.delete(e.pointerId);
    if (q?.k === 'pinch') { if (!fingers.current.size) g.current = undefined; return; }
    g.current = undefined;
    setMarquee(undefined); setGuides({}); setDockTo(undefined); setBusy(false);
    if (!q) return;
    const menu = (button: number) => { if (button === 2) onMenu({ x: e.clientX, y: e.clientY }, contextMenu(p)); };
    switch (q.k) {
      case 'link': {
        const l = linkRef.current;
        if (!l) break;
        if (q.moved || l.sticky) finishLink(l, p, true);
        else if (l.tool === 'attribute' || l.tool === 'generalization' || l.tool === 'category') finishLink(l, p, false);
        else if (nodeOf(l.from) !== undefined) setLink({ ...l, sticky: true });
        else setLink(undefined);
        break;
      }
      case 'press': if (q.button === 0 && !q.toggle && q.was && selection.length > 1) select([q.id]); menu(q.button); break;
      case 'marquee': if (!q.moved) { if (q.mode === 'set') select([]); menu(q.button); } break;
      case 'dock': {
        const target = q.target;
        if (target !== undefined) edit((d) => { dock(d, q.edge, q.end, { node: target }); }, q.merge);
        break;
      }
    }
    endGesture();
  };
  const dbl = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.overlay') || tool !== 'select') return;
    const p = world(local(e)), n = hitNode(p), id = n?.id ?? hitEdge(p, 7 / view.zoom)?.id;
    if (id === undefined) return;
    if (n && n.kind !== 'generalization' && n.kind !== 'category') { set({ renaming: id }); return; }
    if (n) { act.editNode(id, (x) => { if (x.kind === 'generalization') x.disjoint = !x.disjoint; else if (x.kind === 'category') x.total = !x.total; }); return; }
    edit((d) => {
      const x = d.edges.find((y) => y.id === id);
      if (x?.kind !== 'relationshipEdge') return;
      if (d.minmax && d.notation === 0) {
        // (0,1) → (1,1) → (0,N) → (1,N)
        const r = ix.range(x), [min, max] = r.max === 1 ? (r.min ? [0, 'n' as const] : [1, 1]) : r.min ? [0, 1] : [1, 'n' as const];
        setRange(d, x.id, min, max);
        return;
      }
      x.cardinality = { 1: 'n', n: 'm' }[x.cardinality] ?? '1';
    });
  };

  const beginFrom = (id: number, t: LinkTool) => { const b = scene.node.get(id)!.box; startLink({ node: id }, centre(b), t, false, true); };

  const sel = useMemo(() => new Set(selection), [selection]);
  const worst = useMemo(() => { const m = new Map<number, { severity: number; text: string }>(); for (const x of problems) { const o = m.get(x.id), t = problemText(x.code); m.set(x.id, { severity: o?.severity ?? x.severity, text: o ? `${o.text}\n${t}` : t }); } return m; }, [problems, settings.lang]); // eslint-disable-line
  const visible = { x: view.x, y: view.y, w: size.w / view.zoom, h: size.h / view.zoom }, shown = (b: Box) => overlaps(grow(visible, 40), b);
  const valid = link?.valid ?? dockTo?.valid, target = link?.target ?? dockTo?.target;
  const dim = (id: number) => valid !== undefined && link?.tool !== 'attribute' && link?.tool !== 'generalization' && link?.tool !== 'category' && !valid.has(id) && !(link && nodeOf(link.from) === id);
  const sole = selection.length === 1 ? selection[0] : undefined;
  const cursor = tool === 'hand' || space ? 'grab' : tool !== 'select' || link ? 'crosshair' : hover !== undefined ? 'pointer' : 'default';

  return (
    <div ref={ref} className="canvas" tabIndex={0} style={{ cursor }} role="application" aria-label={tr('Zeichenfläche', 'Drawing canvas')}
      // Den Fokus setzt down() selbst; sonst nähme der Browser ihn dem gerade geöffneten Namensfeld wieder weg.
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('.overlay')) e.preventDefault(); }}
      onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={(e) => { fingers.current.delete(e.pointerId); g.current = undefined; setMarquee(undefined); setBusy(false); setDockTo(undefined); }}
      onDoubleClick={dbl} onContextMenu={(e) => e.preventDefault()}>
      <svg width={size.w} height={size.h} fontFamily={FONT_FAMILY}>
        <defs><pattern id="grid" width={25} height={25} patternUnits="userSpaceOnUse" patternTransform={`scale(${view.zoom}) translate(${-view.x} ${-view.y})`}><circle cx="0.8" cy="0.8" r={0.8 / Math.max(0.6, view.zoom)} fill="var(--grid)" /></pattern></defs>
        <rect width="100%" height="100%" fill="url(#grid)" />
        <g transform={`scale(${view.zoom}) translate(${-view.x} ${-view.y})`}>
          {scene.edges.filter((e) => shown(e.box)).map((e) => {
            const w = worst.get(e.id);
            return <g key={e.id} data-edge={e.id} opacity={valid && !sel.has(e.id) ? 0.35 : 1}>
              {(sel.has(e.id) || w || hover === e.id) && <path d={`M${e.a.x} ${e.a.y}L${e.b.x} ${e.b.y}`} stroke={sel.has(e.id) ? 'var(--accent)' : w ? `var(--sev${w.severity})` : 'var(--hover)'} strokeOpacity={hover === e.id && !sel.has(e.id) && !w ? 0.35 : 0.45} strokeWidth={8} strokeLinecap="round" />}
              <Prims prims={e.prims} />
              {'x' in (diagram.edges.find((x) => x.id === e.id)?.from ?? {}) && <circle cx={e.a.x} cy={e.a.y} r={3.5} className="loose" />}
              {'x' in (diagram.edges.find((x) => x.id === e.id)?.to ?? {}) && <circle cx={e.b.x} cy={e.b.y} r={3.5} className="loose" />}
            </g>;
          })}
          {scene.nodes.filter((n) => shown(n.box)).map((n) => {
            const w = worst.get(n.id);
            return <g key={n.id} data-node={n.id} opacity={n.rowOf === undefined && dim(n.id) ? 0.3 : 1}>
              {w && <path d={outline(n, 5)} fill={`var(--sev${w.severity})`} fillOpacity={0.5} />}
              <Prims prims={n.prims} />
              {sel.has(n.id) && <path d={outline(n, n.rowOf === undefined ? 4 : 0)} fill="none" stroke="var(--accent)" strokeWidth={2 / Math.min(1.5, view.zoom)} />}
              {hover === n.id && !sel.has(n.id) && !valid && <path d={outline(n, n.rowOf === undefined ? 4 : 0)} fill="none" stroke={linkTool ? 'var(--dock)' : 'var(--hover)'} strokeWidth={1.5 / view.zoom} />}
              {target === n.id && <path d={outline(n, 6)} fill="none" stroke="var(--dock)" strokeWidth={3} />}
              {w && <title>{w.text}</title>}
            </g>;
          })}
          {sole !== undefined && !busy && (() => {
            const i = scene.edge.get(sole), e = diagram.edges.find((x) => x.id === sole);
            return i && e && (['from', 'to'] as const).filter((k) => canMoveEnd(e, k)).map((k) => <circle key={k} cx={(k === 'from' ? i.a : i.b).x} cy={(k === 'from' ? i.a : i.b).y} r={5 / view.zoom} className="handle" style={{ strokeWidth: 2 / view.zoom }} />);
          })()}
          {link && <path d={`M${link.at.x} ${link.at.y}L${link.pos.x} ${link.pos.y}`} className="rubber" style={{ strokeWidth: 1.5 / view.zoom }} />}
          {guides.x !== undefined && <path d={`M${guides.x} ${visible.y}V${visible.y + visible.h}`} className="guide" style={{ strokeWidth: 1 / view.zoom }} />}
          {guides.y !== undefined && <path d={`M${visible.x} ${guides.y}H${visible.x + visible.w}`} className="guide" style={{ strokeWidth: 1 / view.zoom }} />}
          {marquee && <rect x={marquee.box.x} y={marquee.box.y} width={marquee.box.w} height={marquee.box.h} className={`marquee ${marquee.mode}`} style={{ strokeWidth: 1 / view.zoom }} />}
        </g>
      </svg>
      {sole !== undefined && !busy && !link && renaming === undefined && tool === 'select' && <QuickBar id={sole} scene={scene} ix={ix} begin={beginFrom} width={size.w} />}
      {renaming !== undefined && scene.node.get(renaming)?.label && <Rename key={renaming} id={renaming} box={scene.node.get(renaming)!.label!} />}
      {settings.minimap && <Minimap scene={scene} w={size.w} h={size.h} />}
    </div>
  );
}

const canMoveEnd = (e: DEdge, k: EndKey) => k === 'to' || e.kind === 'relationshipEdge' || e.kind === 'specializationEdge';

// ---------------------------------------------------------------- Umbenennen direkt im Diagramm
function Rename({ id, box }: { id: number; box: Box }) {
  const { diagram, view } = useDoc((d) => d), node = diagram.nodes.find((n) => n.id === id);
  const [value, setValue] = useState(node && 'name' in node ? node.name : ''), ended = useRef(false), ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const end = (ok: boolean, next = false) => {
    if (ended.current) return;
    ended.current = true;
    const name = value.trim();
    if (ok && name && node && 'name' in node && node.name !== name) act.editNode(id, (n) => { if ('name' in n) n.name = name; });
    if (get().renaming === id) set({ renaming: undefined });
    // Tab legt gleich das nächste Attribut an.
    if (next && node) {
      const owner = node.kind === 'attribute' ? new Index(current().diagram).parentOf(id) : id;
      act.addAttribute(owner);
    } else document.querySelector<HTMLElement>('.canvas')?.focus({ preventScroll: true });
  };
  const w = Math.max(box.w, textWidth(value) + 24) * view.zoom, size = Math.max(11, 12 * view.zoom);
  const c = { x: (box.x + box.w / 2 - view.x) * view.zoom, y: (box.y + box.h / 2 - view.y) * view.zoom };
  return <input ref={ref} className="overlay rename" value={value} aria-label={tr('Name', 'Name')} onChange={(e) => setValue(e.target.value)} onBlur={() => end(true)}
    style={{ left: c.x - w / 2, top: c.y - size, width: w, height: size * 2, fontSize: size }}
    onKeyDown={(e) => {
      e.stopPropagation();
      if (e.key === 'Enter') end(true);
      else if (e.key === 'Escape') end(false);
      else if (e.key === 'Tab') { e.preventDefault(); end(true, true); }
    }} />;
}

// ---------------------------------------------------------------- Schnellaktionen am ausgewählten Element
function QuickBar({ id, scene, ix, begin, width }: { id: number; scene: Scene; ix: Index; begin: (id: number, t: LinkTool) => void; width: number }) {
  const view = useDoc((d) => d.view);
  const n = ix.nodes.get(id), e = ix.d.edges.find((x) => x.id === id), item = scene.node.get(id), ei = scene.edge.get(id);
  const b = item?.box ?? ei?.box;
  if (!b) return null;
  const B = (key: string, title: string, icon: ReactNode, run: () => void, on?: boolean) => <button key={key} type="button" title={title} aria-label={title} aria-pressed={on} onClick={run}>{icon}</button>;
  const out: ReactNode[] = [];
  const toggle = (fn: (x: NonNullable<typeof n>) => void) => () => act.editNode(id, fn as never);
  if (n?.kind === 'entity' || n?.kind === 'relationship') {
    out.push(B('attr', tr('Attribut hinzufügen', 'Add attribute'), <Glyph name="attribute" size={18} />, () => act.addAttribute(id)));
    out.push(B('link', n.kind === 'entity' ? tr('Verbinden: mit Beziehung oder Entität', 'Connect to a relationship or entity') : tr('Mit Entität verbinden', 'Connect to an entity'), <Link2 size={16} />, () => begin(id, 'relationshipEdge')));
  }
  if (n?.kind === 'entity') {
    out.push(B('gen', tr('Generalisierung anlegen (diese Entität ist Superentität)', 'Add generalization (this entity is the super entity)'), <Glyph name="generalization" size={18} />, () => { const o = item!.box; act.addGeneralization(id, centre(o)); }));
    out.push(B('weak', tr('Schwache Entität', 'Weak entity'), <Glyph name="weak" size={18} />, toggle((x) => { if (x.kind === 'entity') x.weak = !x.weak; }), n.weak));
  }
  if (n?.kind === 'category') {
    out.push(B('sup', tr('Superentität verbinden', 'Connect super entity'), <Glyph name="specializationEdge" size={18} />, () => begin(id, 'specializationEdge')));
    out.push(B('tot', tr('Total', 'Total'), <Glyph name="total" size={18} />, toggle((x) => { if (x.kind === 'category') x.total = !x.total; }), n.total));
  }
  if (n?.kind === 'relationship') out.push(B('ident', tr('Identifizierende Beziehung', 'Identifying relationship'), <Glyph name="identifying" size={18} />, toggle((x) => { if (x.kind === 'relationship') x.identifying = !x.identifying; }), n.identifying));
  if (n?.kind === 'attribute') {
    out.push(B('comp', tr('Komponente hinzufügen', 'Add component'), <Glyph name="attribute" size={18} />, () => act.addAttribute(id)));
    out.push(B('key', tr('Schlüssel', 'Key'), <Glyph name="key" size={18} />, toggle((x) => { if (x.kind === 'attribute') x.key = x.key === 'primary' ? 'none' : 'primary'; }), n.key === 'primary'));
    out.push(B('multi', tr('Mehrwertig', 'Multivalued'), <Glyph name="multivalued" size={18} />, toggle((x) => { if (x.kind === 'attribute') x.multivalued = !x.multivalued; }), n.multivalued));
    out.push(B('der', tr('Abgeleitet', 'Derived'), <Glyph name="derived" size={18} />, toggle((x) => { if (x.kind === 'attribute') x.derived = !x.derived; }), n.derived));
  }
  if (n?.kind === 'generalization') {
    out.push(B('sub', tr('Subentität verbinden', 'Connect sub entity'), <Glyph name="specializationEdge" size={18} />, () => begin(id, 'specializationEdge')));
    out.push(B('dis', tr('Disjunkt (d) oder überlappend (o)', 'Disjoint (d) or overlapping (o)'), <b className="letter">{n.disjoint ? 'd' : 'o'}</b>, toggle((x) => { if (x.kind === 'generalization') x.disjoint = !x.disjoint; })));
    out.push(B('tot', tr('Total', 'Total'), <Glyph name="total" size={18} />, toggle((x) => { if (x.kind === 'generalization') x.total = !x.total; }), n.total));
  }
  if (e?.kind === 'relationshipEdge') {
    if (ix.d.minmax && ix.d.notation === 0) {
      const r = ix.range(e);
      for (const [min, max] of [[0, 1], [1, 1], [0, 'n'], [1, 'n']] as const) { const s = `(${min},${max === 'n' ? 'N' : max})`; out.push(B(s, s, <b className="letter small">{min},{max === 'n' ? 'N' : max}</b>, () => edit((d) => setRange(d, id, min, max)), r.min === min && r.max === max)); }
    } else for (const c of ['1', 'n', 'm']) out.push(B(c, `${tr('Kardinalität', 'Cardinality')} ${c.toUpperCase()}`, <b className="letter">{c.toUpperCase()}</b>, () => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x?.kind === 'relationshipEdge') x.cardinality = c; }), e.cardinality === c));
    if (!ix.d.minmax || ix.d.notation !== 0) out.push(B('tot', tr('Totale Teilnahme', 'Total participation'), <Glyph name="total" size={18} />, () => edit((d) => { const x = d.edges.find((y) => y.id === id); if (x?.kind === 'relationshipEdge') x.total = !x.total; }), e.total));
  }
  if (e?.kind === 'specializationEdge' && ix.isDirect(e)) out.push(B('dir', tr('Richtung umkehren', 'Reverse direction'), <ArrowLeftRight size={16} />, () => act.switchSpecialization(id)));
  out.push(B('del', tr('Entfernen', 'Delete'), <Trash2 size={16} />, act.del));
  const w = out.length * 32 + 8, x = (b.x + b.w / 2 - view.x) * view.zoom - w / 2, above = (b.y - view.y) * view.zoom - 48, below = (b.y + b.h - view.y) * view.zoom + 12;
  return <div className="overlay quickbar" role="toolbar" style={{ left: Math.max(8, Math.min(width - w - 8, x)), top: above > 8 ? above : below }}>{out}</div>;
}

// ---------------------------------------------------------------- Übersichtskarte mit Zoom
function Minimap({ scene, w, h }: { scene: Scene; w: number; h: number }) {
  const view = useDoc((d) => d.view), W = 180, H = 110, drag = useRef(false);
  const b = scene.bounds ? grow(scene.bounds, 40) : { x: 0, y: 0, w: 900, h: 550 }, k = Math.min(W / b.w, H / b.h), ox = (W - b.w * k) / 2, oy = (H - b.h * k) / 2;
  const go = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left - ox) / k + b.x, y = (e.clientY - r.top - oy) / k + b.y;
    patchDoc((d) => ({ view: { ...d.view, x: x - w / 2 / d.view.zoom, y: y - h / 2 / d.view.zoom } }));
  }, [ox, oy, k, b.x, b.y, w, h]);
  const percent = Math.round(view.zoom * 100), [text, setText] = useState<string>();
  return <div className="overlay minimap">
    <svg width={W} height={H} aria-label={tr('Übersicht', 'Overview')} onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={(e) => drag.current && go(e)} onPointerUp={() => { drag.current = false; }}>
      <g transform={`translate(${ox} ${oy}) scale(${k}) translate(${-b.x} ${-b.y})`}>
        {scene.edges.map((e) => <path key={e.id} d={`M${e.a.x} ${e.a.y}L${e.b.x} ${e.b.y}`} stroke="var(--d-muted)" strokeWidth={1 / k} opacity={0.5} />)}
        {scene.nodes.filter((n) => n.rowOf === undefined).map((n) => <path key={n.id} d={outline(n, 0)} fill={n.kind === 'attribute' ? 'var(--line)' : 'var(--d-muted)'} />)}
        <rect x={view.x} y={view.y} width={w / view.zoom} height={h / view.zoom} fill="var(--accent)" fillOpacity={0.08} stroke="var(--accent)" strokeWidth={1.5 / k} />
      </g>
    </svg>
    <div className="zoom">
      <input type="range" min={26} max={400} value={percent} aria-label="Zoom" onChange={(e) => act.zoomTo(Number(e.target.value) / 100)} />
      <input className="percent" aria-label={tr('Zoom in Prozent', 'Zoom in percent')} value={text ?? `${percent} %`} onFocus={(e) => { setText(String(percent)); requestAnimationFrame(() => e.target.select()); }} onChange={(e) => setText(e.target.value)}
        onBlur={() => { const v = parseInt(text ?? '', 10); if (v) act.zoomTo(v / 100); setText(undefined); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </div>
  </div>;
}
