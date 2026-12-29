import { $, ed, emit } from './core.js';

const MIN = 0.05;
const MAX = 32;
const PAD = 48;

function apply() {
  const v = ed.view;
  v.tx = Math.round(v.tx);
  v.ty = Math.round(v.ty);
  $('#stage').style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.s})`;
  emit('view');
}

export function measureViewport() {
  const r = $('#viewport').getBoundingClientRect();
  ed.vp = { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function toCanvas(clientX, clientY) {
  const v = ed.view;
  return { x: (clientX - ed.vp.left - v.tx) / v.s, y: (clientY - ed.vp.top - v.ty) / v.s };
}

export function setZoom(s, clientX = ed.vp.left + ed.vp.width / 2, clientY = ed.vp.top + ed.vp.height / 2) {
  const v = ed.view;
  const next = Math.min(MAX, Math.max(MIN, s));
  const px = clientX - ed.vp.left;
  const py = clientY - ed.vp.top;
  v.tx = px - ((px - v.tx) / v.s) * next;
  v.ty = py - ((py - v.ty) / v.s) * next;
  v.s = next;
  apply();
}

export function fit() {
  const { w, h } = ed.size;
  const s = Math.min((ed.vp.width - PAD * 2) / w, (ed.vp.height - PAD * 2) / h);
  ed.view.s = Math.min(MAX, Math.max(MIN, s));
  ed.view.tx = (ed.vp.width - w * ed.view.s) / 2;
  ed.view.ty = (ed.vp.height - h * ed.view.s) / 2;
  apply();
}

export function panTo(tx, ty) {
  ed.view.tx = tx;
  ed.view.ty = ty;
  apply();
}

export function initView() {
  const viewport = $('#viewport');
  new ResizeObserver(measureViewport).observe(viewport);
  measureViewport();
  // Ctrl+wheel is how Chrome reports a trackpad pinch.
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
      if (!viewport.contains(e.target)) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const dy = Math.max(-25, Math.min(25, e.deltaY));
        setZoom(ed.view.s * Math.exp(-dy * 0.01), e.clientX, e.clientY);
      } else {
        panTo(ed.view.tx - e.deltaX, ed.view.ty - e.deltaY);
      }
    },
    { passive: false },
  );
}
