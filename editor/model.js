import { ed, emit } from './core.js';
import { deg, round2 } from './geometry.js';

const EDITOR_ATTRS = ['contenteditable', 'spellcheck'];
const px = (v) => `${round2(v)}px`;
const num = (v) => parseFloat(v) || 0;

export function splitSource(text) {
  const open = /<main\b[^>]*\bid\s*=\s*["']?canvas["']?[\s>]/i.exec(text);
  const close = text.toLowerCase().lastIndexOf('</main>');
  if (!open || close < open.index) return null;
  return { prefix: text.slice(0, open.index), suffix: text.slice(close + '</main>'.length) };
}

export const layers = () => [...ed.canvas.children];

export function kindOf(el) {
  if (el.localName === 'img') return 'image';
  if (el.localName === 'svg') return 'svg';
  return el.textContent.trim() ? 'text' : 'box';
}

function textOf(el) {
  const parts = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.nodeValue.trim();
    if (t) parts.push(t);
  }
  return parts.join(' ').replace(/\s+/g, ' ');
}

const KIND_LABEL = { text: 'Text', image: 'Image', svg: 'Vector', box: 'Box' };

export function nameOf(el) {
  const named = el.getAttribute('data-name');
  if (named) return named;
  const kind = kindOf(el);
  if (kind === 'text') return textOf(el).slice(0, 32);
  if (kind === 'image') {
    const file = (el.getAttribute('src') || '').split('/').pop().replace(/\.\w+$/, '');
    if (file && !file.startsWith('data:')) return file;
  }
  return KIND_LABEL[kind];
}

export const isLocked = (el) => el.hasAttribute('data-locked');
export const isHidden = (el) => el.style.visibility === 'hidden';

// A layer's geometry in canvas pixels: the border box (x, y, w, h) rotated by `rot`
// degrees about its center. The remaining fields say how to write it back to CSS.
function readGeom(el) {
  const cs = ed.iwin.getComputedStyle(el);
  const kind = kindOf(el);
  const contentBox = cs.boxSizing !== 'border-box';
  const ex = contentBox ? num(cs.paddingLeft) + num(cs.paddingRight) + num(cs.borderLeftWidth) + num(cs.borderRightWidth) : 0;
  const ey = contentBox ? num(cs.paddingTop) + num(cs.paddingBottom) + num(cs.borderTopWidth) + num(cs.borderBottomWidth) : 0;
  let w = num(cs.width) + ex;
  let h = num(cs.height) + ey;
  const mL = num(cs.marginLeft);
  const mT = num(cs.marginTop);
  let left = parseFloat(cs.left);
  let top = parseFloat(cs.top);
  if (Number.isNaN(left)) left = (el.offsetLeft || 0) - mL;
  if (Number.isNaN(top)) top = (el.offsetTop || 0) - mT;
  let x = left + mL;
  let y = top + mT;
  let rot = 0;
  let scale = null;

  if (cs.transform !== 'none') {
    const m = new DOMMatrix(cs.transform);
    const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
    const dx = w / 2 - ox;
    const dy = h / 2 - oy;
    x += m.a * dx + m.c * dy + ox + m.e - w / 2;
    y += m.b * dx + m.d * dy + oy + m.f - h / 2;
    rot = round2(deg(Math.atan2(m.b, m.a)));
    const sx = Math.hypot(m.a, m.b);
    const sy = Math.hypot(m.c, m.d);
    if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) {
      if (kind === 'text') {
        scale = [round2(sx), round2(sy)];
      } else {
        x -= (w * sx - w) / 2;
        y -= (h * sy - h) / 2;
        w *= sx;
        h *= sy;
      }
    }
  }

  let autoW = false;
  let autoH = false;
  if (kind === 'text') {
    const map = el.computedStyleMap();
    const auto = (p) => map.get(p) instanceof ed.iwin.CSSKeywordValue;
    autoW = auto('width') && (auto('left') || auto('right'));
    autoH = auto('height') && (auto('top') || auto('bottom'));
  }

  return {
    x: round2(x), y: round2(y), w: round2(w), h: round2(h), rot,
    mL, mT, ex, ey, autoW, autoH, scale, kind,
    cancelTransform: cs.transform !== 'none' || el.style.transform !== '',
  };
}

export function geom(el) {
  let g = ed.geoms.get(el);
  if (!g) {
    g = readGeom(el);
    ed.geoms.set(el, g);
  }
  return g;
}

export const invalidate = () => ed.geoms.clear();

export function transformList(g) {
  const parts = [];
  if (g.rot) parts.push(`rotate(${round2(g.rot)}deg)`);
  if (g.scale) parts.push(`scale(${g.scale[0]}, ${g.scale[1]})`);
  return parts.join(' ');
}

// Pure write: no layout reads, so it is safe inside a frame.
export function setGeom(el, g) {
  const s = el.style;
  s.left = px(g.x - g.mL);
  s.top = px(g.y - g.mT);
  if (!g.autoW) s.width = px(g.w - g.ex);
  if (!g.autoH) s.height = px(g.h - g.ey);
  s.transform = transformList(g) || (g.cancelTransform ? 'none' : '');
  ed.geoms.set(el, g);
}

// Pins a layer's computed geometry into inline left/top/width/height so a class-based
// layout (right:, translateX(-50%), width:100%) becomes editable without moving.
export function freeze(el) {
  let g = geom(el);
  const cs = ed.iwin.getComputedStyle(el);
  const s = el.style;
  const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
  const unscaled = readUnscaledSize(g, cs);
  if (Math.abs(ox - unscaled.w / 2) > 0.01 || Math.abs(oy - unscaled.h / 2) > 0.01) s.transformOrigin = '50% 50%';
  // left/top now place the layer, so a right or bottom from the class must not also apply.
  const map = el.computedStyleMap();
  for (const side of ['right', 'bottom']) {
    s[side] = '';
    if (!(map.get(side) instanceof ed.iwin.CSSKeywordValue)) s[side] = 'auto';
  }
  setGeom(el, g);
  if (g.autoW) {
    s.width = 'max-content';
    if (Math.abs(num(cs.width) + g.ex - g.w) > 0.5) {
      g = { ...g, autoW: false };
      setGeom(el, g);
    }
  }
  return g;
}

function readUnscaledSize(g, cs) {
  return { w: num(cs.width) + g.ex, h: num(cs.height) + g.ey };
}

// An svg without a viewBox crops instead of scaling when its box changes.
export function makeScalable(el, g, freeAspect) {
  if (g.kind !== 'svg') return;
  if (!el.hasAttribute('viewBox')) el.setAttribute('viewBox', `0 0 ${g.w} ${g.h}`);
  if (freeAspect && el.getAttribute('preserveAspectRatio') !== 'none') el.setAttribute('preserveAspectRatio', 'none');
}

export function toCanvasRect(r) {
  return { x: r.left - ed.origin.x, y: r.top - ed.origin.y, w: r.width, h: r.height };
}

// The painted bounds of a layer. An svg often spans the whole canvas while its shapes
// cover a corner, so the marquee tests the shapes.
export function paintedBox(el) {
  if (kindOf(el) !== 'svg' || !el.children.length) return toCanvasRect(el.getBoundingClientRect());
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const child of el.children) {
    const r = child.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    x1 = Math.min(x1, r.left);
    y1 = Math.min(y1, r.top);
    x2 = Math.max(x2, r.right);
    y2 = Math.max(y2, r.bottom);
  }
  if (x1 === Infinity) return toCanvasRect(el.getBoundingClientRect());
  return { x: x1 - ed.origin.x, y: y1 - ed.origin.y, w: x2 - x1, h: y2 - y1 };
}

export function layerOf(node) {
  let el = node;
  while (el && el.parentElement !== ed.canvas) el = el.parentElement;
  return el || null;
}

// Topmost unlocked layer under a canvas point. The empty part of an svg is not a hit.
export function hitTest(pt) {
  for (const node of ed.idoc.elementsFromPoint(pt.x + ed.origin.x, pt.y + ed.origin.y)) {
    if (node === ed.canvas) return null;
    const layer = layerOf(node);
    if (!layer || isLocked(layer)) continue;
    if (layer.localName === 'svg' && node === layer) continue;
    return layer;
  }
  return null;
}

export function select(els) {
  const order = layers();
  const next = order.filter((el) => els.includes(el) && !isLocked(el));
  const same = next.length === ed.selection.length && next.every((el, i) => el === ed.selection[i]);
  ed.selection = next;
  if (!same) emit('selection');
}

function tidy(root) {
  for (const el of [root, ...root.querySelectorAll('[style=""]')]) {
    if (el.getAttribute('style') === '') el.removeAttribute('style');
  }
}

export function selectionIndices() {
  const order = layers();
  return ed.selection.map((el) => order.indexOf(el));
}

export function snapshot() {
  tidy(ed.canvas);
  return { html: ed.canvas.innerHTML, style: ed.canvas.getAttribute('style'), sel: selectionIndices() };
}

function syncAttributes(from, to) {
  for (const { name } of [...to.attributes]) if (!from.hasAttribute(name)) to.removeAttribute(name);
  for (const { name, value } of from.attributes) if (to.getAttribute(name) !== value) to.setAttribute(name, value);
}

// Swaps the canvas content while keeping every element that still matches, so images
// do not reload and nothing flashes.
export function morph(html, style) {
  const tpl = ed.idoc.createElement('template');
  tpl.innerHTML = html;
  const wanted = [...tpl.content.childNodes];
  const pool = layers().map((el) => ({ el, html: el.outerHTML, used: false }));
  const take = (test) => {
    const hit = pool.find((p) => !p.used && test(p));
    if (hit) hit.used = true;
    return hit?.el;
  };
  const result = wanted.map((node) => (node.nodeType === 1 ? take((p) => p.html === node.outerHTML) || null : node));
  wanted.forEach((node, i) => {
    if (result[i]) return;
    const old = take((p) => p.el.localName === node.localName && p.el.getAttribute('src') === node.getAttribute('src'));
    if (!old) {
      result[i] = node;
      return;
    }
    syncAttributes(node, old);
    if (old.innerHTML !== node.innerHTML) old.innerHTML = node.innerHTML;
    result[i] = old;
  });
  ed.canvas.replaceChildren(...result);
  if (style == null) ed.canvas.removeAttribute('style');
  else ed.canvas.setAttribute('style', style);
  invalidate();
}

export function restore(snap) {
  morph(snap.html, snap.style);
  const order = layers();
  // Layers that survived stay selected. Otherwise fall back to what the snapshot had.
  const kept = ed.selection.filter((el) => el.isConnected);
  ed.selection = (kept.length ? kept : snap.sel.map((i) => order[i])).filter((el) => el && !isLocked(el));
  emit('doc');
  emit('selection');
}

export function serialize() {
  const clone = ed.canvas.cloneNode(true);
  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of EDITOR_ATTRS) el.removeAttribute(attr);
  }
  tidy(clone);
  return ed.source.prefix + clone.outerHTML + ed.source.suffix;
}

// Loads /doc/index.html in a new iframe and swaps it in once it has painted, so a
// reload never shows a blank frame.
export async function mount() {
  const stage = document.getElementById('stage');
  const iframe = document.createElement('iframe');
  iframe.className = 'doc-frame loading';
  iframe.tabIndex = -1;
  iframe.src = '/doc/index.html';
  stage.append(iframe);
  await new Promise((resolve, reject) => {
    iframe.onload = resolve;
    iframe.onerror = reject;
  });
  const idoc = iframe.contentDocument;
  const canvas = idoc.getElementById('canvas');
  if (!canvas) {
    iframe.remove();
    throw new Error('The doc has no <main id="canvas">');
  }
  await idoc.fonts.ready;
  const r = canvas.getBoundingClientRect();
  ed.iframe?.remove();
  Object.assign(ed, {
    iframe,
    idoc,
    canvas,
    iwin: iframe.contentWindow,
    origin: { x: r.left, y: r.top },
    size: { w: r.width, h: r.height },
    selection: [],
    hover: null,
  });
  iframe.style.left = `${-r.left}px`;
  iframe.style.top = `${-r.top}px`;
  iframe.style.width = `${r.left + r.width}px`;
  iframe.style.height = `${r.top + r.height}px`;
  stage.style.width = `${r.width}px`;
  stage.style.height = `${r.height}px`;
  iframe.classList.remove('loading');
  invalidate();
  emit('mount');
}
