export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const round2 = (v) => Math.round(v * 100) / 100;

export function rotate(x, y, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

export const center = (g) => [g.x + g.w / 2, g.y + g.h / 2];

export function aabb(g) {
  if (!g.rot) return { x: g.x, y: g.y, w: g.w, h: g.h };
  const a = rad(g.rot);
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = g.w * c + g.h * s;
  const h = g.w * s + g.h * c;
  const [cx, cy] = center(g);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

export function union(rects) {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export const intersects = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function normDeg(d) {
  const n = ((((d + 180) % 360) + 360) % 360) - 180;
  return n === -180 ? 180 : n;
}

export function handlePoint(g, [hx, hy]) {
  const [cx, cy] = center(g);
  const [dx, dy] = rotate((hx * g.w) / 2, (hy * g.h) / 2, rad(g.rot || 0));
  return { x: cx + dx, y: cy + dy };
}

// Moves handle [hx, hy] (each -1, 0 or 1) of box g0 to canvas point p. The opposite
// handle stays put, or the center does with fromCenter. `driver` names the axis that
// sets the scale when the aspect ratio is kept.
export function resizeBox(g0, [hx, hy], p, { keepAspect = false, fromCenter = false, driver = null } = {}) {
  const a = rad(g0.rot || 0);
  const [c0x, c0y] = center(g0);
  const [lx, ly] = rotate(p.x - c0x, p.y - c0y, -a);
  const k = fromCenter ? 2 : 1;
  const ax = fromCenter ? 0 : (-hx * g0.w) / 2;
  const ay = fromCenter ? 0 : (-hy * g0.h) / 2;
  let w = hx ? Math.max(1, (lx - ax) * hx * k) : g0.w;
  let h = hy ? Math.max(1, (ly - ay) * hy * k) : g0.h;
  if (keepAspect) {
    const sw = w / g0.w;
    const sh = h / g0.h;
    let s = hx ? sw : sh;
    if (hx && hy) s = driver === 'x' ? sw : driver === 'y' ? sh : Math.max(sw, sh);
    w = g0.w * s;
    h = g0.h * s;
  }
  const cx = hx && !fromCenter ? ax + (hx * w) / 2 : 0;
  const cy = hy && !fromCenter ? ay + (hy * h) / 2 : 0;
  const [wx, wy] = rotate(cx, cy, a);
  return { x: c0x + wx - w / 2, y: c0y + wy - h / 2, w, h };
}

// targets: [{ v, a, b }] where a..b is the target's extent on the other axis.
// Returns the offset that lands the nearest candidate on a target, or null.
export function snap(candidates, targets, threshold) {
  let best = null;
  for (const c of candidates) {
    for (const t of targets) {
      const d = t.v - c;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best;
}

export function guidesFor(axis, candidates, targets, span) {
  const out = [];
  for (const t of targets) {
    if (candidates.some((c) => Math.abs(c - t.v) < 0.01)) {
      out.push({ axis, v: t.v, from: Math.min(t.a, span[0]), to: Math.max(t.b, span[1]) });
    }
  }
  return out;
}

export function snapTargets(canvasSize, rects) {
  const xs = [0, canvasSize.w / 2, canvasSize.w].map((v) => ({ v, a: 0, b: canvasSize.h }));
  const ys = [0, canvasSize.h / 2, canvasSize.h].map((v) => ({ v, a: 0, b: canvasSize.w }));
  for (const r of rects) {
    for (const v of [r.x, r.x + r.w / 2, r.x + r.w]) xs.push({ v, a: r.y, b: r.y + r.h });
    for (const v of [r.y, r.y + r.h / 2, r.y + r.h]) ys.push({ v, a: r.x, b: r.x + r.w });
  }
  return { xs, ys };
}
