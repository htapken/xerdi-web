export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }
export type Shape = 'rect' | 'ellipse' | 'rhombus' | 'triangle';

export const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const grow = (b: Box, m: number): Box => ({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m });
export const inside = (b: Box, p: Pt) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export function union(boxes: Box[]): Box | undefined {
  if (!boxes.length) return undefined;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
export const between = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

export const corners = (b: Box, s: Shape): Pt[] => {
  const { x, y, w, h } = b;
  if (s === 'rhombus') return [{ x: x + w / 2, y }, { x: x + w, y: y + h / 2 }, { x: x + w / 2, y: y + h }, { x, y: y + h / 2 }];
  if (s === 'triangle') return [{ x: x + w / 2, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
};

/** Schnittpunkt des Strahls von einem inneren Punkt p in Richtung d mit dem Umriss der Form */
export function exit(b: Box, s: Shape, p: Pt, d: Pt): Pt {
  if (s === 'ellipse') {
    const c = centre(b), rx = b.w / 2, ry = b.h / 2;
    const px = (p.x - c.x) / rx, py = (p.y - c.y) / ry, dx = d.x / rx, dy = d.y / ry;
    const A = dx * dx + dy * dy, B = 2 * (px * dx + py * dy), C = px * px + py * py - 1, D = B * B - 4 * A * C;
    if (A === 0 || D < 0) return p;
    const t = (-B + Math.sqrt(D)) / (2 * A);
    return t > 0 ? { x: p.x + d.x * t, y: p.y + d.y * t } : p;
  }
  const pts = corners(b, s);
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], q = pts[(i + 1) % pts.length], ex = q.x - a.x, ey = q.y - a.y, den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
  }
  return best === Infinity ? p : { x: p.x + d.x * best, y: p.y + d.y * best };
}

/** Abstand eines Punktes zur Strecke a–b */
export function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** true, wenn die Strecke a–b das Rechteck berührt (Liang–Barsky) */
export function crosses(r: Box, a: Pt, b: Pt): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  let lo = 0, hi = 1;
  for (const [p, q] of [[-dx, a.x - r.x], [dx, r.x + r.w - a.x], [-dy, a.y - r.y], [dy, r.y + r.h - a.y]]) {
    if (p === 0) { if (q < 0) return false; } else if (p < 0) lo = Math.max(lo, q / p); else hi = Math.min(hi, q / p);
  }
  return lo <= hi;
}
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
