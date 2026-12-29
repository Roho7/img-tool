import { $, ed, h, on } from './core.js';
import { aabb, union } from './geometry.js';
import { geom } from './model.js';

const HANDLES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
const fmt = (v) => String(Math.round(v * 10) / 10);

let root;
let hover;
let frame;
let badge;
let outlines;
let guides;
let marquee;
const handleEls = {};
let outlinePool = [];
let guidePool = [];
let cursorTurn = null;

// Places a box given in canvas pixels. The overlay lives in screen pixels so strokes
// and handles keep their size at any zoom.
function place(el, g) {
  const { s, tx, ty } = ed.view;
  const w = g.w * s;
  const hgt = g.h * s;
  el.style.width = `${w}px`;
  el.style.height = `${hgt}px`;
  el.style.transform = `translate(${tx + g.x * s}px, ${ty + g.y * s}px) rotate(${g.rot || 0}deg)`;
}

function pool(list, parent, count, cls) {
  while (list.length < count) {
    const el = h('div', { class: cls });
    parent.append(el);
    list.push(el);
  }
  list.forEach((el, i) => {
    el.hidden = i >= count;
  });
}

export function selectionBox() {
  const sel = ed.selection;
  if (!sel.length) return null;
  if (sel.length === 1) return geom(sel[0]);
  return { ...union(sel.map((el) => aabb(geom(el)))), rot: 0 };
}

function renderSelection() {
  const box = selectionBox();
  const editing = ed.mode === 'editingText';
  frame.hidden = !box;
  badge.hidden = !box || editing;
  frame.classList.toggle('editing', editing);
  const many = ed.selection.length > 1;
  pool(outlinePool, outlines, many ? ed.selection.length : 0, 'ov-box ov-outline');
  if (!box) return;
  if (many) ed.selection.forEach((el, i) => place(outlinePool[i], geom(el)));
  place(frame, box);
  const { s, tx, ty } = ed.view;
  frame.classList.toggle('small', Math.min(box.w, box.h) * s < 28);
  for (const [axis, size] of [['x', box.w * s], ['y', box.h * s]]) {
    frame.classList.toggle(`thin-${axis}`, size < 24 && size > 8);
    frame.classList.toggle(`hair-${axis}`, size <= 8);
  }
  const turn = Math.round((box.rot || 0) / 45);
  if (turn !== cursorTurn) {
    cursorTurn = turn;
    HANDLES.forEach((name, i) => {
      handleEls[name].style.cursor = CURSORS[(((i + turn) % 4) + 4) % 4];
    });
  }
  const bounds = aabb(box);
  const label = `${fmt(box.w)} × ${fmt(box.h)}`;
  if (badge.textContent !== label) badge.textContent = label;
  badge.style.transform = `translate(${tx + (bounds.x + bounds.w / 2) * s}px, ${ty + (bounds.y + bounds.h) * s + 8}px) translateX(-50%)`;
}

function renderHover() {
  const el = ed.hover;
  const show = el && el.isConnected && ed.mode === 'idle' && !ed.selection.includes(el);
  hover.hidden = !show;
  if (show) place(hover, geom(el));
}

function renderGuides() {
  const { s, tx, ty } = ed.view;
  pool(guidePool, guides, ed.guides.length, 'ov-guide');
  ed.guides.forEach((g, i) => {
    const el = guidePool[i];
    const len = (g.to - g.from) * s;
    if (g.axis === 'x') {
      el.style.width = '1px';
      el.style.height = `${len}px`;
      el.style.transform = `translate(${Math.round(tx + g.v * s)}px, ${ty + g.from * s}px)`;
    } else {
      el.style.width = `${len}px`;
      el.style.height = '1px';
      el.style.transform = `translate(${tx + g.from * s}px, ${Math.round(ty + g.v * s)}px)`;
    }
  });
}

function renderMarquee() {
  marquee.hidden = !ed.marquee;
  if (ed.marquee) place(marquee, ed.marquee);
}

// Writes only. Geometry comes from the cache the interaction keeps current.
export function render() {
  renderSelection();
  renderHover();
  renderGuides();
  renderMarquee();
}

export function initOverlay() {
  root = $('#overlay');
  hover = h('div', { class: 'ov-box ov-hover', hidden: true });
  outlines = h('div');
  frame = h('div', { class: 'ov-box ov-frame', hidden: true });
  frame.append(h('div', { class: 'ov-rot-stem' }), h('div', { class: 'ov-rot', 'data-rotate': true }));
  for (const name of ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']) {
    handleEls[name] = h('div', { class: `ov-h ov-h-${name} ${name.length === 1 ? 'edge' : 'corner'}`, 'data-handle': name });
    frame.append(handleEls[name]);
  }
  badge = h('div', { class: 'ov-badge', hidden: true });
  guides = h('div');
  marquee = h('div', { class: 'ov-box ov-marquee', hidden: true });
  root.append(hover, outlines, frame, badge, guides, marquee);
  for (const type of ['selection', 'doc', 'view', 'live', 'mode']) on(type, render);
}
