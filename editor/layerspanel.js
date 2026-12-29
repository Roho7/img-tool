import { $, ed, emit, h, on } from './core.js';
import { rename, toggleHidden, toggleLock } from './commands.js';
import { commit } from './history.js';
import { ICONS } from './icons.js';
import { isHidden, isLocked, kindOf, layers, nameOf, select } from './model.js';

const DRAG_THRESHOLD = 4;
let list;
let marker;
const layerOfRow = new WeakMap();
let renaming = false;

function row(el) {
  const locked = isLocked(el);
  const hidden = isHidden(el);
  const r = h(
    'div',
    { class: `layer-row${locked ? ' locked' : ''}${hidden ? ' hidden-layer' : ''}`, role: 'option' },
    h('span', { class: 'layer-icon', html: ICONS[kindOf(el)] }),
    h('span', { class: 'layer-name' }, nameOf(el)),
    h('button', { class: `layer-toggle${locked ? ' on' : ''}`, 'data-toggle': 'lock', title: locked ? 'Unlock' : 'Lock', 'aria-label': locked ? 'Unlock layer' : 'Lock layer', html: locked ? ICONS.lock : ICONS.unlock }),
    h('button', { class: `layer-toggle${hidden ? ' on' : ''}`, 'data-toggle': 'hide', title: hidden ? 'Show' : 'Hide', 'aria-label': hidden ? 'Show layer' : 'Hide layer', html: hidden ? ICONS.eyeOff : ICONS.eye }),
  );
  layerOfRow.set(r, el);
  return r;
}

const rows = () => [...list.querySelectorAll('.layer-row')];

function markSelected() {
  for (const r of rows()) r.classList.toggle('selected', ed.selection.includes(layerOfRow.get(r)));
}

function render() {
  if (renaming) return;
  list.replaceChildren(...layers().reverse().map(row), marker);
  markSelected();
}

function startRename(r) {
  const el = layerOfRow.get(r);
  const label = r.querySelector('.layer-name');
  const input = h('input', { class: 'layer-rename', value: nameOf(el), spellcheck: 'false', 'aria-label': 'Layer name' });
  renaming = true;
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    renaming = false;
    if (save && input.value.trim() !== nameOf(el)) rename(el, input.value);
    else render();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  label.replaceWith(input);
  input.focus();
  input.select();
}

// Drops `el` so that it sits just above the layer shown at panel index `slot`.
function moveToSlot(el, slot, order) {
  const below = order[slot];
  if (below === el || order[slot - 1] === el) return;
  if (below) below.after(el);
  else ed.canvas.prepend(el);
  commit();
}

function onPointerDown(e) {
  const r = e.target.closest('.layer-row');
  if (!r || e.button !== 0 || e.target.closest('input')) return;
  const el = layerOfRow.get(r);
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    if (toggle.dataset.toggle === 'lock') toggleLock(el);
    else toggleHidden(el);
    return;
  }
  if (e.shiftKey || e.metaKey) select(ed.selection.includes(el) ? ed.selection.filter((s) => s !== el) : [...ed.selection, el]);
  else select([el]);

  const order = rows().map((x) => layerOfRow.get(x));
  const rects = rows().map((x) => x.getBoundingClientRect());
  const top = list.getBoundingClientRect().top - list.scrollTop;
  let slot = null;
  const onMove = (m) => {
    if (slot === null && Math.abs(m.clientY - e.clientY) < DRAG_THRESHOLD) return;
    slot = rects.findIndex((rect) => m.clientY < rect.top + rect.height / 2);
    if (slot < 0) slot = rects.length;
    const edge = slot < rects.length ? rects[slot].top : rects[rects.length - 1].bottom;
    marker.hidden = false;
    marker.style.transform = `translateY(${edge - top}px)`;
    list.classList.add('reordering');
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    marker.hidden = true;
    list.classList.remove('reordering');
    if (slot !== null) moveToSlot(el, slot, order);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

export function initLayers() {
  list = $('#layer-list');
  marker = h('div', { class: 'layer-marker', hidden: true });
  list.addEventListener('pointerdown', onPointerDown);
  list.addEventListener('dblclick', (e) => {
    const r = e.target.closest('.layer-row');
    if (r && !e.target.closest('[data-toggle]')) startRename(r);
  });
  list.addEventListener('pointerover', (e) => {
    const r = e.target.closest('.layer-row');
    const el = r ? layerOfRow.get(r) : null;
    if (ed.hover !== el) {
      ed.hover = el;
      emit('live');
    }
  });
  list.addEventListener('pointerleave', () => {
    ed.hover = null;
    emit('live');
  });
  on('doc', render);
  on('mount', render);
  on('selection', markSelected);
}
