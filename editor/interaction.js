import { $, ed, emit, on } from './core.js';
import { aabb, center, deg, guidesFor, handlePoint, intersects, normDeg, rad, resizeBox, rotate, round2, snap, snapTargets, union } from './geometry.js';
import { commit, revert } from './history.js';
import { freeze, geom, hitTest, invalidate, isHidden, isLocked, kindOf, layers, makeScalable, paintedBox, select, setGeom, transformList } from './model.js';
import { selectionBox } from './overlay.js';
import { panTo, toCanvas } from './view.js';

const DRAG_THRESHOLD = 3;
const SNAP_PX = 6;
const HANDLE_VEC = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };
const IDLE = { type: 'idle' };

// One pointer state at a time:
//   idle → pressing → dragging | marquee → idle
//   idle → resizing | rotating | panning → idle
//   idle → editingText → idle
// `machine[state][event]` returns the next state, or nothing to stay.
let state = IDLE;
let spaceHeld = false;
let lastMove = null;

function setState(next) {
  if (!next || next === state) return;
  const changed = next.type !== state.type;
  state = next;
  if (changed) {
    ed.mode = next.type;
    emit('mode', next.type);
  }
}

export function dispatch(ev) {
  const handler = machine[state.type][ev.type];
  if (handler) setState(handler(state, ev));
}

function snapTargetsExcludingSelection() {
  const others = layers().filter((el) => !ed.selection.includes(el) && !isHidden(el));
  return snapTargets(ed.size, others.map((el) => aabb(geom(el))));
}

function setHover(el) {
  if (ed.hover === el) return;
  ed.hover = el;
  emit('live');
}

function startDrag(st) {
  const targets = snapTargetsExcludingSelection();
  const items = ed.selection.map((el) => {
    const g = freeze(el);
    el.style.willChange = 'transform';
    return { el, g, tf: transformList(g) };
  });
  return { type: 'dragging', pt: st.pt, items, box: union(items.map((it) => aabb(it.g))), targets, dx: 0, dy: 0 };
}

function fontOf(el) {
  const cs = ed.iwin.getComputedStyle(el);
  const { fontSize, lineHeight, letterSpacing } = el.style;
  return {
    size: parseFloat(cs.fontSize),
    lineHeight: parseFloat(cs.lineHeight),
    letterSpacing: parseFloat(cs.letterSpacing),
    inline: { fontSize, lineHeight, letterSpacing },
  };
}

function startResize(ev) {
  const targets = snapTargetsExcludingSelection();
  const items = ed.selection.map((el) => ({ el, g: freeze(el) }));
  const single = items.length === 1 ? items[0] : null;
  if (single?.g.kind === 'text') single.font = fontOf(single.el);
  const box = single ? single.g : { ...union(items.map((it) => aabb(it.g))), rot: 0 };
  const hv = HANDLE_VEC[ev.handle];
  const grip = handlePoint(box, hv);
  return {
    type: 'resizing',
    hv,
    items,
    single,
    box,
    targets,
    off: { x: ev.pt.x - grip.x, y: ev.pt.y - grip.y },
    keepByDefault: items.every((it) => it.g.kind === 'image' || it.g.kind === 'svg'),
  };
}

function applyResize(st, box, keep, fontScale) {
  const [hx, hy] = st.hv;
  const kx = box.w / st.box.w;
  const ky = box.h / st.box.h;
  for (const it of st.items) {
    const g0 = it.g;
    const g = { ...g0 };
    if (st.single) {
      Object.assign(g, box);
    } else {
      const [cx, cy] = center(g0);
      g.w = g0.w * kx;
      g.h = g0.h * ky;
      g.x = box.x + (cx - st.box.x) * kx - g.w / 2;
      g.y = box.y + (cy - st.box.y) * ky - g.h / 2;
    }
    if (g0.kind === 'text' && !fontScale) {
      if (hx || keep) g.autoW = false;
      if (hy || keep) g.autoH = false;
    }
    makeScalable(it.el, g0, !keep);
    setGeom(it.el, g);
    if (it.font) {
      const s = it.el.style;
      const scaled = (v) => `${round2(v * kx)}px`;
      s.fontSize = fontScale ? scaled(it.font.size) : it.font.inline.fontSize;
      if (it.font.lineHeight) s.lineHeight = fontScale ? scaled(it.font.lineHeight) : it.font.inline.lineHeight;
      if (it.font.letterSpacing) s.letterSpacing = fontScale ? scaled(it.font.letterSpacing) : it.font.inline.letterSpacing;
    }
  }
  const only = st.single;
  if (only && only.g.kind === 'text') {
    const g = ed.geoms.get(only.el);
    if (g.autoH) g.h = only.el.offsetHeight;
    if (g.autoW) g.w = only.el.offsetWidth;
  }
}

function startRotate(ev) {
  const items = ed.selection.map((el) => ({ el, g: freeze(el) }));
  const [cx, cy] = center(selectionBox());
  return { type: 'rotating', items, cx, cy, a0: Math.atan2(ev.pt.y - cy, ev.pt.x - cx) };
}

function startMarquee(st) {
  const candidates = layers()
    .filter((el) => !isLocked(el) && !isHidden(el))
    .map((el) => ({ el, box: kindOf(el) === 'svg' ? paintedBox(el) : aabb(geom(el)) }));
  return { type: 'marquee', pt: st.pt, base: st.shift ? [...ed.selection] : [], candidates };
}

export function startEditing(el, pt) {
  select([el]);
  const outline = el.style.outline;
  el.contentEditable = 'true';
  el.spellcheck = false;
  // The overlay draws the edit frame, so Chrome's own focus ring would be a second one.
  el.style.outline = 'none';
  ed.iframe.classList.add('editing');
  el.focus();
  const sel = ed.iwin.getSelection();
  const range = pt && ed.idoc.caretRangeFromPoint(pt.x + ed.origin.x, pt.y + ed.origin.y);
  if (range && el.contains(range.startContainer)) {
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    sel.selectAllChildren(el);
  }
  const onInput = () => {
    invalidate();
    emit('live');
  };
  el.addEventListener('input', onInput);
  return { type: 'editingText', el, onInput, outline };
}

function stopEditing(st) {
  const { el } = st;
  el.removeEventListener('input', st.onInput);
  el.removeAttribute('contenteditable');
  el.removeAttribute('spellcheck');
  el.style.outline = st.outline;
  ed.iwin.getSelection().removeAllRanges();
  el.blur();
  ed.iframe.classList.remove('editing');
  window.focus();
  if (!el.textContent.trim() && !el.querySelector('img, svg')) {
    el.remove();
    select([]);
  }
  commit();
  return IDLE;
}

function endGesture() {
  ed.guides = [];
  ed.marquee = null;
  return IDLE;
}

function cancelGesture() {
  endGesture();
  revert();
  return IDLE;
}

const machine = {
  idle: {
    down(_, ev) {
      if (ev.button === 1 || (ev.button === 0 && spaceHeld)) {
        return { type: 'panning', x: ev.x, y: ev.y, tx: ed.view.tx, ty: ed.view.ty };
      }
      if (ev.button !== 0) return null;
      if (ev.handle) return startResize(ev);
      if (ev.rotate) return startRotate(ev);
      const hit = hitTest(ev.pt);
      let toggled = false;
      if (hit && ev.shift) {
        select(ed.selection.includes(hit) ? ed.selection.filter((el) => el !== hit) : [...ed.selection, hit]);
        toggled = true;
      } else if (hit && !ed.selection.includes(hit)) {
        select([hit]);
      }
      setHover(null);
      return { type: 'pressing', hit, toggled, x: ev.x, y: ev.y, pt: ev.pt, shift: ev.shift };
    },
    move(_, ev) {
      setHover(ev.inside ? hitTest(ev.pt) : null);
    },
    dblclick(_, ev) {
      const hit = hitTest(ev.pt);
      return hit && kindOf(hit) === 'text' ? startEditing(hit, ev.pt) : null;
    },
  },

  pressing: {
    move(st, ev) {
      if (Math.hypot(ev.x - st.x, ev.y - st.y) < DRAG_THRESHOLD) return null;
      if (st.hit) return ed.selection.includes(st.hit) ? machine.dragging.move(startDrag(st), ev) : null;
      return machine.marquee.move(startMarquee(st), ev);
    },
    up(st) {
      if (!st.hit && !st.shift) select([]);
      else if (st.hit && !st.toggled && ed.selection.length > 1) select([st.hit]);
      return IDLE;
    },
    cancel: () => IDLE,
  },

  dragging: {
    move(st, ev) {
      let dx = ev.pt.x - st.pt.x;
      let dy = ev.pt.y - st.pt.y;
      if (ev.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      dx = Math.round(dx);
      dy = Math.round(dy);
      ed.guides = [];
      if (!ev.meta) {
        const b = st.box;
        const threshold = SNAP_PX / ed.view.s;
        const xs = [b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx];
        const ys = [b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy];
        const sx = snap(xs, st.targets.xs, threshold);
        const sy = snap(ys, st.targets.ys, threshold);
        if (sx != null) dx += sx;
        if (sy != null) dy += sy;
        if (sx != null) ed.guides.push(...guidesFor('x', xs.map((v) => v + sx), st.targets.xs, [b.y + dy, b.y + b.h + dy]));
        if (sy != null) ed.guides.push(...guidesFor('y', ys.map((v) => v + sy), st.targets.ys, [b.x + dx, b.x + b.w + dx]));
      }
      for (const it of st.items) {
        it.el.style.transform = `translate(${dx}px, ${dy}px) ${it.tf}`;
        ed.geoms.set(it.el, { ...it.g, x: it.g.x + dx, y: it.g.y + dy });
      }
      st.dx = dx;
      st.dy = dy;
      emit('live');
      return st;
    },
    up(st) {
      for (const it of st.items) {
        it.el.style.willChange = '';
        setGeom(it.el, { ...it.g, x: round2(it.g.x + st.dx), y: round2(it.g.y + st.dy) });
      }
      endGesture();
      commit();
      return IDLE;
    },
    cancel: cancelGesture,
  },

  resizing: {
    move(st, ev) {
      const [hx, hy] = st.hv;
      const fontScale = Boolean(ev.meta && hx && hy && st.single?.font);
      const keep = fontScale || st.keepByDefault !== ev.shift;
      const opts = { keepAspect: keep, fromCenter: ev.alt };
      const p = { x: ev.pt.x - st.off.x, y: ev.pt.y - st.off.y };
      let box = resizeBox(st.box, st.hv, p, opts);
      ed.guides = [];
      if (!ev.meta && !st.box.rot) {
        const threshold = SNAP_PX / ed.view.s;
        const edgeX = (b) => (hx > 0 ? b.x + b.w : b.x);
        const edgeY = (b) => (hy > 0 ? b.y + b.h : b.y);
        const sx = hx ? snap([edgeX(box)], st.targets.xs, threshold) : null;
        const sy = hy && !(keep && sx != null) ? snap([edgeY(box)], st.targets.ys, threshold) : null;
        if (sx != null || sy != null) {
          p.x += sx || 0;
          p.y += sy || 0;
          box = resizeBox(st.box, st.hv, p, { ...opts, driver: keep ? (sx != null ? 'x' : 'y') : null });
          if (sx != null) ed.guides.push(...guidesFor('x', [edgeX(box)], st.targets.xs, [box.y, box.y + box.h]));
          if (sy != null) ed.guides.push(...guidesFor('y', [edgeY(box)], st.targets.ys, [box.x, box.x + box.w]));
        }
      }
      applyResize(st, box, keep, fontScale);
      emit('live');
      return st;
    },
    up() {
      endGesture();
      commit();
      return IDLE;
    },
    cancel: cancelGesture,
  },

  rotating: {
    move(st, ev) {
      let da = deg(Math.atan2(ev.pt.y - st.cy, ev.pt.x - st.cx) - st.a0);
      if (ev.shift) {
        const base = st.items.length === 1 ? st.items[0].g.rot : 0;
        da = Math.round((base + da) / 15) * 15 - base;
      }
      for (const it of st.items) {
        const [gx, gy] = center(it.g);
        const [rx, ry] = rotate(gx - st.cx, gy - st.cy, rad(da));
        setGeom(it.el, {
          ...it.g,
          x: st.cx + rx - it.g.w / 2,
          y: st.cy + ry - it.g.h / 2,
          rot: normDeg(Math.round((it.g.rot + da) * 10) / 10),
        });
      }
      emit('live');
      return st;
    },
    up() {
      endGesture();
      commit();
      return IDLE;
    },
    cancel: cancelGesture,
  },

  marquee: {
    move(st, ev) {
      const r = {
        x: Math.min(st.pt.x, ev.pt.x),
        y: Math.min(st.pt.y, ev.pt.y),
        w: Math.abs(ev.pt.x - st.pt.x),
        h: Math.abs(ev.pt.y - st.pt.y),
      };
      ed.marquee = r;
      select([...st.base, ...st.candidates.filter((c) => intersects(c.box, r)).map((c) => c.el)]);
      emit('live');
      return st;
    },
    up() {
      endGesture();
      emit('live');
      return IDLE;
    },
    cancel() {
      endGesture();
      emit('live');
      return IDLE;
    },
  },

  panning: {
    move(st, ev) {
      panTo(st.tx + ev.x - st.x, st.ty + ev.y - st.y);
      return st;
    },
    up: () => IDLE,
    cancel: () => IDLE,
  },

  editingText: {
    finish: stopEditing,
  },
};

export const isIdle = () => state.type === 'idle';
export const isEditing = () => state.type === 'editingText';

// Esc: back out of whatever is in progress, or deselect when nothing is.
export function escape() {
  if (state.type === 'idle') select([]);
  else dispatch({ type: state.type === 'editingText' ? 'finish' : 'cancel' });
}

export function editSelectedText() {
  const [el] = ed.selection;
  if (state.type === 'idle' && ed.selection.length === 1 && kindOf(el) === 'text') setState(startEditing(el, null));
}

function eventOf(type, e) {
  const data = e.target.dataset || {};
  return {
    type,
    x: e.clientX,
    y: e.clientY,
    pt: toCanvas(e.clientX, e.clientY),
    shift: e.shiftKey,
    alt: e.altKey,
    meta: e.metaKey || e.ctrlKey,
    button: e.button,
    handle: data.handle,
    rotate: 'rotate' in data,
    inside: true,
  };
}

export function initInteraction() {
  const viewport = $('#viewport');
  let pending = null;
  let raf = 0;

  // Pointer moves are coalesced to one dispatch per frame, so a gesture writes styles
  // once per frame however fast the mouse reports.
  const flush = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!pending) return;
    lastMove = pending;
    pending = null;
    dispatch(lastMove);
  };

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (state.type === 'editingText') dispatch({ type: 'finish' });
      if (viewport.contains(e.target) && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    },
    true,
  );

  viewport.addEventListener('pointerdown', (e) => {
    flush();
    viewport.setPointerCapture(e.pointerId);
    e.preventDefault();
    dispatch(eventOf('down', e));
  });
  viewport.addEventListener('pointermove', (e) => {
    pending = eventOf('move', e);
    if (!raf) raf = requestAnimationFrame(flush);
  });
  viewport.addEventListener('pointerup', (e) => {
    flush();
    dispatch(eventOf('up', e));
  });
  viewport.addEventListener('pointercancel', () => dispatch({ type: 'cancel' }));
  viewport.addEventListener('pointerleave', () => {
    pending = { type: 'move', inside: false, pt: { x: 0, y: 0 } };
    if (state.type === 'idle' && !raf) raf = requestAnimationFrame(flush);
  });
  viewport.addEventListener('dblclick', (e) => dispatch(eventOf('dblclick', e)));
  viewport.addEventListener('contextmenu', (e) => e.preventDefault());

  // Shift, Alt and Cmd change a gesture the moment they are pressed, without a mouse move.
  const onModifier = (e) => {
    if (e.code === 'Space' && !isEditing() && !e.target.closest?.('input, select, textarea')) {
      spaceHeld = e.type === 'keydown';
      viewport.classList.toggle('pan', spaceHeld);
      e.preventDefault();
      return;
    }
    if (!['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) return;
    if (!lastMove || state.type === 'idle' || state.type === 'editingText') return;
    dispatch({ ...lastMove, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey || e.ctrlKey });
  };
  window.addEventListener('keydown', onModifier);
  window.addEventListener('keyup', onModifier);

  on('mount', () => {
    const { idoc } = ed;
    idoc.addEventListener(
      'pointerdown',
      (e) => {
        if (state.type === 'editingText' && !state.el.contains(e.target)) {
          e.preventDefault();
          dispatch({ type: 'finish' });
        }
      },
      true,
    );
    idoc.addEventListener('keydown', (e) => {
      if (state.type !== 'editingText') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        dispatch({ type: 'finish' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        idoc.execCommand('insertLineBreak');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        dispatch({ type: 'finish' });
        emit('save-now');
      }
    });
    idoc.addEventListener('paste', (e) => {
      if (state.type !== 'editingText') return;
      e.preventDefault();
      idoc.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });
    idoc.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  });
}
