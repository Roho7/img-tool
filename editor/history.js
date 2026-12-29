import { emit } from './core.js';
import { invalidate, restore, selectionIndices, snapshot } from './model.js';

// Undo is a stack of canvas snapshots (innerHTML, inline style, selection). A whole ad
// is a few kilobytes, so a snapshot per committed action is cheaper than inverse commands.
const LIMIT = 200;
let stack = [];
let index = -1;

export function reset() {
  stack = [snapshot()];
  index = 0;
  emit('history');
}

// Records the current canvas as one undo step. `save: false` is for states that
// already match the file on disk.
export function commit({ save = true } = {}) {
  const snap = snapshot();
  const top = stack[index];
  invalidate();
  if (top && top.html === snap.html && top.style === snap.style) {
    top.sel = snap.sel;
    emit('doc');
    return false;
  }
  stack.length = index + 1;
  stack.push(snap);
  if (stack.length > LIMIT) stack.shift();
  index = stack.length - 1;
  emit('doc');
  emit('history');
  if (save) emit('dirty');
  return true;
}

function step(delta) {
  const target = stack[index + delta];
  if (!target) return;
  index += delta;
  restore(target);
  emit('history');
  emit('dirty');
}

export const undo = () => step(-1);
export const redo = () => step(1);
export const canUndo = () => index > 0;
export const canRedo = () => index < stack.length - 1;

// Drops uncommitted changes, such as a drag cancelled with Esc.
export const revert = () => restore(stack[index]);

// Call before removing layers, so undoing the removal selects them again.
export function rememberSelection() {
  stack[index].sel = selectionIndices();
}
