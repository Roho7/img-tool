import { $, ed, h, on } from './core.js';
import { rename, setBox, setStyle } from './commands.js';
import { normDeg } from './geometry.js';
import { commit } from './history.js';
import { ICONS } from './icons.js';
import { invalidate, kindOf, nameOf } from './model.js';
import { selectionBox } from './overlay.js';

const SYSTEM_FONTS = ['system-ui', 'Helvetica Neue', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Menlo'];
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const ALIGNS = [['left', 'alignLeft'], ['center', 'alignCenter'], ['right', 'alignRight'], ['justify', 'alignJustify']];
const GEOMETRY = ['x', 'y', 'w', 'h', 'rot'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmt = (v) => (v == null || Number.isNaN(v) ? '' : String(Math.round(v * 100) / 100));

// One row per number field: how to read it from the selection and how to write it.
// `c` is { box, cs }: the selection's box and the first layer's computed style.
const NUMBERS = {
  x: { get: (c) => c.box.x, set: (v) => setBox({ x: v }) },
  y: { get: (c) => c.box.y, set: (v) => setBox({ y: v }) },
  w: { get: (c) => c.box.w, set: (v) => setBox({ w: v }), min: 1, single: true },
  h: { get: (c) => c.box.h, set: (v) => setBox({ h: v }), min: 1, single: true },
  rot: { get: (c) => c.box.rot || 0, set: (v) => setBox({ rot: normDeg(v) }), single: true },
  opacity: { get: (c) => parseFloat(c.cs.opacity) * 100, set: (v) => setStyle('opacity', v >= 100 ? '' : String(v / 100)), min: 0, max: 100 },
  fontSize: { get: (c) => parseFloat(c.cs.fontSize), set: (v) => setStyle('font-size', `${v}px`), min: 1 },
  letterSpacing: { get: (c) => parseFloat(c.cs.letterSpacing) || 0, set: (v) => setStyle('letter-spacing', `${v}px`), step: 0.1 },
  lineHeight: { get: (c) => parseFloat(c.cs.lineHeight), set: (v) => setStyle('line-height', `${v}px`), min: 1 },
};

const COLORS = {
  color: { get: (c) => c.cs.color, set: (v) => setStyle('color', v) },
  fill: { get: (c) => c.cs.fill, set: (v) => setStyle('fill', v) },
  background: {
    get: () => ed.iwin.getComputedStyle(ed.canvas).backgroundColor,
    set: (v) => {
      ed.canvas.style.backgroundColor = v;
    },
  },
};

let root;
let els = {};

function toHex(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css || '');
  if (!m) return '#000000';
  const [r, g, b] = m[1].split(/[\s,/]+/).map(Number);
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

function parseHex(text) {
  const t = text.trim().replace(/^#?/, '#');
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(t)) return `#${[...t.slice(1)].map((ch) => ch + ch).join('')}`.toLowerCase();
  return null;
}

function numberField(key, label, title) {
  const input = h('input', { type: 'text', inputmode: 'decimal', spellcheck: 'false', autocomplete: 'off', 'data-num': key, 'aria-label': title });
  els[key] = input;
  return h('label', { class: 'field', title }, h('span', { class: 'field-label', 'data-scrub': key, html: label }), input);
}

function colorField(key, title) {
  const swatch = h('input', { type: 'color', 'data-color': key, 'aria-label': `${title} picker` });
  const hex = h('input', { type: 'text', class: 'hex', spellcheck: 'false', maxlength: '7', 'data-hex': key, 'aria-label': `${title} hex` });
  els[key] = { swatch, hex };
  return h('div', { class: 'field color-field', title }, swatch, hex);
}

function section(name, title, ...children) {
  const el = h('section', { class: 'insp-section', 'data-section': name }, h('h3', {}, title), ...children);
  els[`section:${name}`] = el;
  return el;
}

const row = (...children) => h('div', { class: 'insp-row' }, ...children);

function build() {
  els.kindIcon = h('span', { class: 'layer-icon' });
  els.name = h('input', { type: 'text', class: 'name-input', spellcheck: 'false', 'aria-label': 'Layer name' });
  els.count = h('span', { class: 'insp-count' });
  els.family = h('select', { 'aria-label': 'Font family', 'data-style': 'font-family' });
  els.weight = h('select', { 'aria-label': 'Font weight', 'data-style': 'font-weight' }, ...WEIGHTS.map((w) => h('option', { value: w }, String(w))));
  els.align = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Text align' }, ...ALIGNS.map(([value, icon]) => h('button', { 'data-align': value, title: `Align ${value}`, 'aria-label': `Align ${value}`, html: ICONS[icon] })));
  els.src = h('span', { class: 'insp-value' });
  els.canvasW = h('input', { type: 'text', readonly: true, tabindex: '-1', 'aria-label': 'Canvas width' });
  els.canvasH = h('input', { type: 'text', readonly: true, tabindex: '-1', 'aria-label': 'Canvas height' });

  root.append(
    section('header', '', row(els.kindIcon, els.name, els.count)),
    section(
      'layout',
      'Layout',
      row(numberField('x', 'X', 'X position'), numberField('y', 'Y', 'Y position')),
      row(numberField('w', 'W', 'Width'), numberField('h', 'H', 'Height')),
      row(numberField('rot', ICONS.rotation, 'Rotation in degrees'), numberField('opacity', ICONS.opacity, 'Opacity in percent')),
    ),
    section(
      'text',
      'Text',
      row(els.family),
      row(els.weight, numberField('fontSize', 'Size', 'Font size')),
      row(numberField('lineHeight', ICONS.lineHeight, 'Line height'), numberField('letterSpacing', ICONS.letterSpacing, 'Letter spacing')),
      row(els.align),
      row(colorField('color', 'Text color')),
    ),
    section('fill', 'Fill', row(colorField('fill', 'Fill color'))),
    section('image', 'Image', row(h('span', { class: 'insp-key' }, 'Source'), els.src)),
    section(
      'canvas',
      'Canvas',
      row(h('label', { class: 'field readonly' }, h('span', { class: 'field-label' }, 'W'), els.canvasW), h('label', { class: 'field readonly' }, h('span', { class: 'field-label' }, 'H'), els.canvasH)),
      row(colorField('background', 'Background')),
    ),
  );
}

function context() {
  const first = ed.selection[0];
  return { box: selectionBox(), cs: first ? ed.iwin.getComputedStyle(first) : null };
}

function fillFonts(current) {
  const families = new Set();
  for (const face of ed.idoc.fonts) families.add(face.family.replace(/["']/g, ''));
  for (const name of SYSTEM_FONTS) families.add(name);
  if (current) families.add(current);
  const wanted = [...families];
  if (wanted.join('|') !== [...els.family.options].map((o) => o.value).join('|')) {
    els.family.replaceChildren(...wanted.map((name) => h('option', { value: name }, name)));
  }
  els.family.value = current;
}

function show(name, visible) {
  els[`section:${name}`].hidden = !visible;
}

function setValue(input, value) {
  if (document.activeElement !== input) input.value = value;
}

function syncColor(key, c) {
  const hex = toHex(COLORS[key].get(c));
  els[key].swatch.value = hex;
  setValue(els[key].hex, hex.toUpperCase());
}

function syncGeometry(c) {
  const many = ed.selection.length > 1;
  for (const key of GEOMETRY) {
    els[key].disabled = many && Boolean(NUMBERS[key].single);
    setValue(els[key], fmt(NUMBERS[key].get(c)));
  }
}

function sync() {
  if (!ed.canvas) return;
  const sel = ed.selection;
  const kinds = new Set(sel.map(kindOf));
  const only = (kind) => sel.length > 0 && kinds.size === 1 && kinds.has(kind);
  const c = context();
  show('header', sel.length > 0);
  show('layout', sel.length > 0);
  show('text', only('text'));
  show('fill', only('svg'));
  show('image', sel.length === 1 && only('image'));
  show('canvas', sel.length === 0);

  if (!sel.length) {
    els.canvasW.value = fmt(ed.size.w);
    els.canvasH.value = fmt(ed.size.h);
    syncColor('background', c);
    return;
  }

  const [first] = sel;
  els.kindIcon.innerHTML = sel.length === 1 ? ICONS[kindOf(first)] : '';
  els.name.hidden = sel.length > 1;
  els.count.hidden = sel.length === 1;
  els.count.textContent = `${sel.length} layers`;
  setValue(els.name, first.getAttribute('data-name') || '');
  els.name.placeholder = nameOf(first);

  syncGeometry(c);
  setValue(els.opacity, fmt(NUMBERS.opacity.get(c)));

  if (only('text')) {
    fillFonts(c.cs.fontFamily.split(',')[0].trim().replace(/["']/g, ''));
    els.weight.value = String(Math.round(parseFloat(c.cs.fontWeight) / 100) * 100);
    for (const key of ['fontSize', 'letterSpacing', 'lineHeight']) setValue(els[key], fmt(NUMBERS[key].get(c)));
    els.lineHeight.placeholder = 'Auto';
    const align = { start: 'left', end: 'right' }[c.cs.textAlign] || c.cs.textAlign;
    for (const btn of els.align.children) btn.classList.toggle('on', btn.dataset.align === align);
    syncColor('color', c);
  }
  if (only('svg')) syncColor('fill', c);
  if (sel.length === 1 && only('image')) {
    const src = first.getAttribute('src') || '';
    els.src.textContent = src.startsWith('data:') ? 'embedded image' : src;
    els.src.title = els.src.textContent;
  }
}

function applyNumber(key, raw) {
  const def = NUMBERS[key];
  const v = parseFloat(raw);
  if (Number.isNaN(v) || !ed.selection.length) return false;
  def.set(clamp(v, def.min ?? -Infinity, def.max ?? Infinity));
  return true;
}

function onInput(e) {
  const t = e.target;
  if (t.dataset.num) applyNumber(t.dataset.num, t.value);
  if (t.dataset.color) {
    COLORS[t.dataset.color].set(t.value);
    els[t.dataset.color].hex.value = t.value.toUpperCase();
    invalidate();
  }
}

function onChange(e) {
  const t = e.target;
  if (t.dataset.num) applyNumber(t.dataset.num, t.value);
  else if (t.dataset.color) COLORS[t.dataset.color].set(t.value);
  else if (t.dataset.hex) {
    const hex = parseHex(t.value);
    if (hex) COLORS[t.dataset.hex].set(hex);
  } else if (t.dataset.style === 'font-family') setStyle('font-family', /^[a-z-]+$/.test(t.value) ? t.value : `"${t.value}"`);
  else if (t.dataset.style) setStyle(t.dataset.style, t.value);
  else if (t === els.name) {
    if (ed.selection[0]) rename(ed.selection[0], t.value);
    return;
  } else return;
  commit();
  sync();
  // A focused select would keep eating the arrow keys and Cmd+Z meant for the canvas.
  if (t instanceof HTMLSelectElement) t.blur();
}

function onKeyDown(e) {
  const t = e.target;
  if (!(t instanceof HTMLInputElement)) return;
  if (e.key === 'Enter' || e.key === 'Escape') {
    t.blur();
    return;
  }
  const key = t.dataset.num;
  if (!key || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const def = NUMBERS[key];
  const step = (def.step || 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
  const base = parseFloat(t.value);
  const next = fmt((Number.isNaN(base) ? def.get(context()) || 0 : base) + step);
  if (applyNumber(key, next)) {
    t.value = fmt(clamp(parseFloat(next), def.min ?? -Infinity, def.max ?? Infinity));
    commit();
  }
}

// Dragging a field label scrubs its value: 1 per pixel, 10 with Shift.
function onScrub(e) {
  const label = e.target.closest('[data-scrub]');
  if (!label || e.button !== 0) return;
  const key = label.dataset.scrub;
  const def = NUMBERS[key];
  const input = els[key];
  if (input.disabled || !ed.selection.length) return;
  e.preventDefault();
  input.blur();
  const start = def.get(context()) || 0;
  let moved = false;
  label.setPointerCapture(e.pointerId);
  document.body.classList.add('scrubbing');
  const onMove = (m) => {
    const dx = Math.round(m.clientX - e.clientX);
    if (!dx && !moved) return;
    moved = true;
    const v = clamp(start + dx * (def.step || 1) * (m.shiftKey ? 10 : 1), def.min ?? -Infinity, def.max ?? Infinity);
    def.set(v);
    input.value = fmt(v);
  };
  const onUp = () => {
    label.removeEventListener('pointermove', onMove);
    label.removeEventListener('pointerup', onUp);
    label.removeEventListener('pointercancel', onUp);
    document.body.classList.remove('scrubbing');
    if (!moved) return;
    // The click that ends a scrub would focus the field through its <label>.
    label.addEventListener('click', (c) => c.preventDefault(), { once: true });
    commit();
  };
  label.addEventListener('pointermove', onMove);
  label.addEventListener('pointerup', onUp);
  label.addEventListener('pointercancel', onUp);
}

export function initInspector() {
  root = $('#inspector');
  build();
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('pointerdown', onScrub);
  els.align.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-align]');
    if (!btn) return;
    setStyle('text-align', btn.dataset.align);
    commit();
  });
  on('selection', sync);
  on('doc', sync);
  on('mount', sync);
  on('live', () => {
    if (ed.selection.length) syncGeometry({ box: selectionBox() });
  });
}
