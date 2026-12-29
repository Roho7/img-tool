export const ed = {
  iframe: null,
  iwin: null,
  idoc: null,
  canvas: null,
  origin: { x: 0, y: 0 },
  size: { w: 0, h: 0 },
  source: { prefix: '', suffix: '' },
  selection: [],
  hover: null,
  view: { s: 1, tx: 0, ty: 0 },
  vp: { left: 0, top: 0, width: 0, height: 0 },
  geoms: new Map(),
  guides: [],
  marquee: null,
  mode: 'idle',
};

const listeners = new Map();

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, []);
  listeners.get(type).push(fn);
}

export function emit(type, data) {
  for (const fn of listeners.get(type) || []) fn(data);
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.filter((c) => c != null));
  return el;
}

export function toast(message) {
  const el = h('div', { class: 'toast' }, message);
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3600);
}
