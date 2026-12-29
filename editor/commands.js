import { ed, emit } from './core.js';
import { commit, rememberSelection } from './history.js';
import { freeze, invalidate, isHidden, isLocked, layers, makeScalable, select, setGeom } from './model.js';
import { selectionBox } from './overlay.js';

const OFFSET = 20;
let clipboard = [];
let pasteCount = 0;

function moveBy(els, dx, dy) {
  for (const el of els) {
    const g = freeze(el);
    setGeom(el, { ...g, x: g.x + dx, y: g.y + dy });
  }
}

export function nudge(dx, dy) {
  if (!ed.selection.length) return;
  moveBy(ed.selection, dx, dy);
  commit();
}

export function remove() {
  if (!ed.selection.length) return;
  rememberSelection();
  for (const el of ed.selection) el.remove();
  select([]);
  commit();
}

export function duplicate() {
  if (!ed.selection.length) return;
  const clones = ed.selection.map((el) => {
    const clone = el.cloneNode(true);
    el.after(clone);
    return clone;
  });
  moveBy(clones, OFFSET, OFFSET);
  select(clones);
  commit();
}

export function copy() {
  if (!ed.selection.length) return;
  clipboard = ed.selection.map((el) => el.outerHTML);
  pasteCount = 0;
}

export function cut() {
  copy();
  remove();
}

export function paste() {
  if (!clipboard.length) return;
  const tpl = ed.idoc.createElement('template');
  tpl.innerHTML = clipboard.join('');
  const pasted = [...tpl.content.children];
  ed.canvas.append(...pasted);
  pasteCount += 1;
  moveBy(pasted, OFFSET * pasteCount, OFFSET * pasteCount);
  select(pasted);
  commit();
}

// Z-order is DOM order: later siblings paint on top.
const ORDER = {
  forward(sel) {
    for (const el of [...sel].reverse()) {
      const next = el.nextElementSibling;
      if (next && !sel.includes(next)) next.after(el);
    }
  },
  back(sel) {
    for (const el of sel) {
      const prev = el.previousElementSibling;
      if (prev && !sel.includes(prev)) prev.before(el);
    }
  },
  front: (sel) => ed.canvas.append(...sel),
  bottom: (sel) => ed.canvas.prepend(...sel),
};

export function reorder(how) {
  if (!ed.selection.length) return;
  ORDER[how](ed.selection);
  commit();
}

export function selectAll() {
  select(layers().filter((el) => !isLocked(el) && !isHidden(el)));
}

export function toggleLock(el) {
  el.toggleAttribute('data-locked');
  if (isLocked(el)) select(ed.selection.filter((s) => s !== el));
  commit();
}

export function toggleHidden(el) {
  el.style.visibility = isHidden(el) ? '' : 'hidden';
  commit();
}

export function rename(el, name) {
  const value = name.trim();
  if (value) el.setAttribute('data-name', value);
  else el.removeAttribute('data-name');
  commit();
}

// Live style edit on the selection. The caller commits when the edit ends.
export function setStyle(prop, value) {
  for (const el of ed.selection) {
    if (value === '') el.style.removeProperty(prop);
    else el.style.setProperty(prop, value);
  }
  invalidate();
  emit('live');
}

// Live geometry edit from the inspector. Images and svg keep their aspect ratio.
export function setBox(patch) {
  const sel = ed.selection;
  if (sel.length === 1) {
    const [el] = sel;
    const g0 = freeze(el);
    const g = { ...g0, ...patch };
    if ('w' in patch || 'h' in patch) {
      if (g0.kind === 'image' || g0.kind === 'svg') {
        if ('w' in patch) g.h = (g0.h * g.w) / g0.w;
        else g.w = (g0.w * g.h) / g0.h;
      }
      if ('w' in patch) g.autoW = false;
      if ('h' in patch) g.autoH = false;
      makeScalable(el, g0, false);
    }
    setGeom(el, g);
    if (g.autoH) g.h = el.offsetHeight;
  } else if (sel.length) {
    const box = selectionBox();
    moveBy(sel, 'x' in patch ? patch.x - box.x : 0, 'y' in patch ? patch.y - box.y : 0);
  }
  emit('live');
}
