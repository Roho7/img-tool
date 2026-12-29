import { copy, cut, duplicate, nudge, paste, remove, reorder, selectAll } from './commands.js';
import { $, ed, on, toast } from './core.js';
import { canRedo, canUndo, redo, reset, undo } from './history.js';
import { ICONS } from './icons.js';
import { initInspector } from './inspector.js';
import { editSelectedText, escape, initInteraction, isIdle } from './interaction.js';
import { initLayers } from './layerspanel.js';
import { mount } from './model.js';
import { initOverlay } from './overlay.js';
import { exportDoc, fetchDoc, save, startPolling } from './sync.js';
import { fit, initView, setZoom } from './view.js';

// Shortcut table. Keys read as [mod+][shift+]key, where mod is Cmd (or Ctrl).
// `always` shortcuts also fire while a panel field has focus.
const SHORTCUTS = {
  'mod+z': undo,
  'mod+shift+z': redo,
  'mod+d': duplicate,
  'mod+c': copy,
  'mod+x': cut,
  'mod+v': paste,
  'mod+a': selectAll,
  'mod+]': () => reorder('forward'),
  'mod+[': () => reorder('back'),
  'mod+shift+]': () => reorder('front'),
  'mod+shift+[': () => reorder('bottom'),
  'mod+0': fit,
  'mod+1': () => setZoom(1),
  'mod+=': () => setZoom(ed.view.s * 1.25),
  'mod+-': () => setZoom(ed.view.s / 1.25),
  Backspace: remove,
  Delete: remove,
  Enter: editSelectedText,
  ArrowLeft: () => nudge(-1, 0),
  ArrowRight: () => nudge(1, 0),
  ArrowUp: () => nudge(0, -1),
  ArrowDown: () => nudge(0, 1),
  'shift+ArrowLeft': () => nudge(-10, 0),
  'shift+ArrowRight': () => nudge(10, 0),
  'shift+ArrowUp': () => nudge(0, -10),
  'shift+ArrowDown': () => nudge(0, 10),
};
const ALWAYS = { 'mod+s': save, 'mod+e': exportDoc };
const CODE_KEYS = { BracketLeft: '[', BracketRight: ']', Digit0: '0', Digit1: '1', Equal: '=', Minus: '-' };

function shortcutOf(e) {
  const key = CODE_KEYS[e.code] || (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  return `${e.metaKey || e.ctrlKey ? 'mod+' : ''}${e.shiftKey ? 'shift+' : ''}${key}`;
}

function onKeyDown(e) {
  const id = shortcutOf(e);
  if (ALWAYS[id]) {
    e.preventDefault();
    ALWAYS[id]();
    return;
  }
  if (e.target.closest('input, select, textarea')) return;
  if (e.key === 'Escape') {
    escape();
    return;
  }
  const run = SHORTCUTS[id];
  if (!run) return;
  e.preventDefault();
  if (isIdle()) run();
}

const STATUS = { saved: 'Saved', unsaved: 'Edited', saving: 'Saving…', offline: 'Offline' };

function initTopbar() {
  const undoBtn = $('#btn-undo');
  const redoBtn = $('#btn-redo');
  undoBtn.innerHTML = ICONS.undo;
  redoBtn.innerHTML = ICONS.redo;
  $('#btn-export .icon').innerHTML = ICONS.export;
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  $('#btn-zoom').addEventListener('click', fit);
  $('#btn-export').addEventListener('click', exportDoc);
  on('history', () => {
    undoBtn.disabled = !canUndo();
    redoBtn.disabled = !canRedo();
  });
  on('view', () => {
    $('#btn-zoom').textContent = `${Math.round(ed.view.s * 100)}%`;
  });
  on('status', (state) => {
    const el = $('#save-status');
    el.dataset.state = state;
    el.querySelector('span').textContent = STATUS[state];
  });
  on('mount', () => {
    const name = ed.idoc.title || 'Untitled';
    $('#doc-name').textContent = name;
    document.title = `${name} · img edit`;
  });
  on('save-now', save);
}

async function boot() {
  initView();
  initOverlay();
  initInteraction();
  initLayers();
  initInspector();
  initTopbar();
  window.addEventListener('keydown', onKeyDown);
  try {
    ed.source = (await fetchDoc()).source;
    await mount();
  } catch (err) {
    toast(err.message);
    $('#doc-name').textContent = 'Could not open the doc';
    return;
  }
  reset();
  fit();
  startPolling();
}

boot();
