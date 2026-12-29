import { ed, emit, on, toast } from './core.js';
import { commit } from './history.js';
import { layers, morph, mount, select, serialize, splitSource } from './model.js';

const SAVE_DELAY = 300;

let version = null;
let dirty = false;
let saving = false;
let saves = 0;
let timer = 0;
let offline = false;
let reloadPending = false;
let checking = false;

function status(state) {
  emit('status', state);
}

export async function fetchDoc() {
  const res = await fetch('/api/doc', { cache: 'no-store' });
  if (!res.ok) throw new Error(`GET /api/doc answered ${res.status}`);
  version = res.headers.get('X-Doc-Version');
  const text = await res.text();
  const source = splitSource(text);
  if (!source) throw new Error('The doc has no <main id="canvas">');
  return { text, source };
}

export async function save() {
  clearTimeout(timer);
  if (!dirty || saving || reloadPending) return;
  saving = true;
  saves += 1;
  dirty = false;
  status('saving');
  try {
    const res = await fetch('/api/doc', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
      body: serialize(),
    });
    const answer = await res.json();
    if (!answer.ok) throw new Error(answer.error || 'save failed');
    version = answer.version;
    offline = false;
  } catch {
    dirty = true;
    offline = true;
  }
  saving = false;
  if (offline) status('offline');
  else if (dirty) schedule();
  else status('saved');
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(save, SAVE_DELAY);
}

on('dirty', () => {
  dirty = true;
  if (!offline) status('unsaved');
  schedule();
});

function selectionKeys() {
  const order = layers();
  return ed.selection.map((el) => ({ name: el.getAttribute('data-name'), index: order.indexOf(el) }));
}

function reselect(keys) {
  const order = layers();
  select(keys.map((k) => (k.name && order.find((el) => el.getAttribute('data-name') === k.name)) || order[k.index]).filter(Boolean));
}

// The file changed under us (Claude or another tool wrote it). Disk wins.
async function reloadFromDisk() {
  reloadPending = false;
  const lost = dirty;
  dirty = false;
  clearTimeout(timer);
  const keys = selectionKeys();
  const { text, source } = await fetchDoc();
  if (source.prefix === ed.source.prefix && source.suffix === ed.source.suffix) {
    const next = new DOMParser().parseFromString(text, 'text/html').getElementById('canvas');
    morph(next.innerHTML, next.getAttribute('style'));
  } else {
    ed.source = source;
    await mount();
  }
  reselect(keys);
  commit({ save: false });
  emit('selection');
  status('saved');
  toast(lost ? 'Updated from disk. Your unsaved edits were replaced.' : 'Updated from disk');
}

async function check() {
  if (saving) return;
  const before = saves;
  let answer;
  try {
    answer = await (await fetch('/api/version', { cache: 'no-store' })).json();
  } catch {
    offline = true;
    status('offline');
    return;
  }
  if (offline) {
    offline = false;
    status(dirty ? 'unsaved' : 'saved');
    if (dirty) schedule();
  }
  if (saving || before !== saves || answer.version === version) return;
  if (ed.mode === 'idle') await reloadFromDisk();
  else reloadPending = true;
}

async function poll() {
  if (checking) return;
  checking = true;
  try {
    if (reloadPending && ed.mode === 'idle') await reloadFromDisk();
    else await check();
  } catch (err) {
    toast(err.message);
  }
  checking = false;
}

on('mode', (mode) => {
  if (mode === 'idle' && reloadPending) poll();
});

export function startPolling() {
  new Worker('/editor/heartbeat.js').onmessage = poll;
  // Closing the window inside the autosave delay must not drop the last edit.
  window.addEventListener('pagehide', () => {
    if (dirty && !reloadPending) fetch('/api/doc', { method: 'PUT', body: serialize(), keepalive: true });
  });
}

export async function exportDoc() {
  if (dirty) await save();
  toast('Exporting…');
  try {
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scale: 2, format: 'png' }),
    });
    const answer = await res.json();
    if (!answer.ok) throw new Error(answer.error?.message || answer.error || answer.message || 'export failed');
    toast(`Exported ${answer.width}×${answer.height} to ${answer.output}`);
  } catch (err) {
    toast(`Export failed: ${err.message}`);
  }
}
