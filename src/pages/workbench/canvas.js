import { icon } from './icons.js';
import { toolInfo, uid } from './store.js';

const mime = 'application/x-worldforge-document';
const paperMime = 'application/x-worldforge-canvas-paper';
export function setCanvasDocumentDrag(transfer, id) {
  transfer.setData(mime, id);
  transfer.effectAllowed = 'copy';
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const palette = ['#f3f4e7', '#a7ada0', '#ed6869', '#f6a167', '#eed16d', '#74b991', '#7299e3', '#ac8bd4', '#df79ab', '#292b26'];
const papers = { ruled: ['横线纸', '#faf2d9'], dotted: ['点阵纸', '#e2edf6'], grid: ['方格纸', '#eee5f3'] };
const fonts = { default: '默认字体', serif: '衬线字体', mono: '等宽字体' };
const shapes = {
  arrow: ['箭头', 'M12 83 87 17m-26 1 26-1-3 25'],
  line: ['直线', 'M10 87 90 13'],
  rectangle: ['矩形', 'M10 12H90V88H10Z'],
  circle: ['圆形', 'M90 50a40 40 0 1 1-80 0 40 40 0 1 1 80 0Z'],
  rounded: ['圆角矩形', 'M28 14H72a18 18 0 0 1 18 18v36a18 18 0 0 1-18 18H28a18 18 0 0 1-18-18V32a18 18 0 0 1 18-18Z'],
  triangle: ['三角形', 'M50 10 92 88H8Z'],
  diamond: ['菱形', 'M50 8 92 50 50 92 8 50Z'],
  parallelogram: ['平行四边形', 'M27 15H94L73 85H6Z'],
  pentagon: ['五边形', 'M50 8 93 39 77 90H23L7 39Z'],
  hexagon: ['六边形', 'M28 12H72L94 50 72 88H28L6 50Z'],
  octagon: ['八边形', 'M32 8H68L92 32V68L68 92H32L8 68V32Z'],
  star: ['星形', 'M50 6 63 35 95 38 71 59 78 92 50 75 22 92 29 59 5 38 37 35Z'],
  heart: ['爱心', 'M50 90C31 77 7 57 7 34 7 10 36 5 50 26 64 5 93 10 93 34 93 57 69 77 50 90Z'],
  cloud: ['云朵', 'M25 82C3 82 3 49 25 47 21 21 57 10 70 37 100 35 104 82 77 82Z'],
};
const tools = [
  ['select', 'cursor', '选择'], ['pan', 'hand', '平移'], ['brush', 'pen', '画笔工具'],
  ['note', 'note', '文档便签'], ['library', 'card', '文档库'], ['shape', 'shapes', '图案'], ['text', 'text', '文字'],
];
const symbols = {
  cursor: '<path d="m5 3 15 10-8 1-4 7Z"/>',
  shapes: '<rect x="3" y="3" width="8" height="8" rx="1"/><circle cx="16.5" cy="16.5" r="4.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5V4H4v12h1"/>',
  front: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 15V4h11"/>',
  back: '<rect x="4" y="4" width="12" height="12" rx="2"/><path d="M20 9v11H9"/>',
  fit: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  comment: '<path d="M21 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 15-4Z"/>',
  marker: '<path d="m7 17-3 3m4-8 4 4 9-9-4-4Zm0 0-2 4 2 2 4-2M3 21h12"/>',
  redo: '<path d="m16 4 5 5-5 5m5-5H11a7 7 0 0 0 0 14"/>',
  minus: '<path d="M5 12h14"/>',
};
const svg = (body, viewBox = '0 0 24 24') => '<svg viewBox="' + viewBox + '" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
const glyph = name => symbols[name] ? svg(symbols[name]) : icon(name);
const button = (action, name, text, options = '') => `<button type="button" data-board-action="${action}" title="${text}" aria-label="${text}" ${options}>${glyph(name)}</button>`;
const bounded = (value, min, max) => Math.min(max, Math.max(min, value));
const chosenColor = (value, fallback) => /^#[a-f0-9]{6}$/i.test(value ?? '') ? value : fallback;
const histories = new WeakMap();
const clipboards = new WeakMap();

function bounds(object) {
  if (object.type !== 'path') return { x: object.x, y: object.y, w: object.w ?? 230, h: object.h ?? 152 };
  const [first] = object.points;
  if (!first) return { x: 0, y: 0, w: 0, h: 0 };
  let [left, top] = first;
  let right = left, bottom = top;
  for (const [x, y] of object.points) {
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  const pad = Math.max(5, object.size / 2 + 2);
  return { x: left - pad, y: top - pad, w: right - left + 2 * pad, h: bottom - top + 2 * pad };
}

function appearance(object) {
  const format = object.format || {};
  const paper = papers[object.paper] || papers.ruled;
  const text = object.type === 'text';
  return `--board-paper:${chosenColor(format.background, text ? 'transparent' : paper[1])};--board-ink:${chosenColor(format.ink, text ? object.color : '#37362b')};--board-font-size:${format.size || 16}px`;
}

function renderObject(object, docs, selected, editing) {
  const { x, y, w, h } = bounds(object);
  const color = chosenColor(object.color, '#f3f4e7');
  let content = '', classes = '';
  if (object.type === 'path') {
    const points = object.points.map(([px, py]) => `${px - x},${py - y}`).join(' ');
    content = `<svg viewBox="0 0 ${w || 1} ${h || 1}" aria-hidden="true"><polyline class="board-vector-hit" points="${points}" fill="none" stroke="transparent" stroke-width="${Math.max(12, object.size)}"/><polyline points="${points}" fill="none" stroke="${color}" stroke-opacity="${object.brush === 'marker' ? .37 : 1}" stroke-width="${Math.max(.25, object.size)}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  } else if (object.type === 'rect' || object.type === 'shape') {
    const kind = object.type === 'rect' ? 'rectangle' : object.shape;
    const [, path] = shapes[kind] || shapes.rectangle;
    const fill = !['arrow', 'line'].includes(kind) && (object.fill || object.type === 'rect');
    content = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g transform="translate(${object.flipX ? 100 : 0} ${object.flipY ? 100 : 0}) scale(${object.flipX ? -1 : 1} ${object.flipY ? -1 : 1})"><path class="board-vector-hit" d="${path}" fill="${fill ? 'transparent' : 'none'}" stroke="transparent" stroke-width="12" vector-effect="non-scaling-stroke"/><path d="${path}" fill="${fill ? color : 'none'}" fill-opacity=".18" stroke="${color}" stroke-width="${object.size || 2}" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
  } else if (object.type === 'document') {
    const source = docs.get(object.docId);
    const info = source ? toolInfo[source.kind] : null;
    const blurb = source?.body || source?.aliases || source?.sections?.find(section => section.content.trim())?.content || '';
    const image = source?.image || source?.images?.[0]?.data;
    const cover = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image || '');
    content = `<div class="board-reference ${cover ? 'has-cover' : ''}">${cover ? `<img src="${escape(image)}" alt="" draggable="false">` : ''}<div class="board-reference-copy"><small>${glyph(info?.icon || 'note')}${escape(source?.subtype || info?.label || '来源已删除')}</small><strong>${escape(source?.title || object.title || '未命名文档')}</strong>${blurb ? `<p>${escape(blurb.slice(0, 180))}</p>` : ''}</div></div>`;
  } else {
    const format = object.format || {};
    const note = object.type === 'note';
    classes = ` board-formatted paper-${papers[object.paper] ? object.paper : 'ruled'} font-${fonts[format.font] ? format.font : 'default'}${format.bold ? ' is-bold' : ''}${format.italic ? ' is-italic' : ''}${format.underline ? ' is-underlined' : ''}${format.strike ? ' is-struck' : ''}`;
    content = editing
      ? `${note ? `<input data-board-field="title" aria-label="便签标题" maxlength="160" placeholder="标题" value="${escape(object.title)}">` : ''}<textarea data-board-field="text" spellcheck="false" aria-label="${note ? '便签正文' : '文字内容'}" placeholder="写点什么…">${escape(object.text)}</textarea>`
      : `${note ? `<strong class="board-note-title ${object.title ? '' : 'is-placeholder'}">${escape(object.title || '标题')}</strong>` : ''}<div class="board-note-text ${object.text ? '' : 'is-placeholder'}">${escape(object.text || '写点什么…')}</div>`;
  }
  return `<div class="board-object board-${object.type}${classes}${selected ? ' is-selected' : ''}${editing ? ' is-editing' : ''}" data-board-object="${escape(object.id)}" style="left:${x}px;top:${y}px;width:${Math.max(1, w)}px;height:${Math.max(1, h)}px;${appearance(object)}">${content}</div>`;
}

export function renderCanvas() {
  return `<div class="free-canvas">
    <div class="board-stage" data-board-stage tabindex="0" aria-label="自由画布">
      <div class="board-scene" data-board-scene></div>
      <div class="board-empty" data-board-empty><strong>自由画布</strong><span>拖入文档，或从下方选择工具开始。</span></div>
    </div>
    <div class="board-zoom board-float" role="toolbar" aria-label="画布缩放">
      ${button('zoom-out', 'minus', '缩小')}<button type="button" data-board-action="reset-zoom" aria-label="重置缩放" title="重置缩放">100%</button>${button('zoom-in', 'plus', '放大')}${button('fit', 'fit', '缩放至适合')}
    </div>
    <div class="board-selection board-float" data-board-selection hidden role="toolbar" aria-label="所选元素操作"></div>
    <div class="board-popup board-float" data-board-popup hidden></div>
    <div class="board-docks"><div class="board-options board-float" data-board-options hidden></div>
      <div class="board-tools board-float" data-board-tools role="toolbar" aria-label="画布工具"></div>
    </div>
    <div class="board-status" data-board-status role="status" aria-live="polite"></div>
  </div>`;
}

const brushTool = tool => ['pen', 'marker', 'eraser'].includes(tool);
const isEditable = object => object && ['note', 'text'].includes(object.type);
const actions = {
  edit: ['pen', '编辑文字'], open: ['book', '打开源文档'], duplicate: ['copy', '复制'],
  front: ['front', '置于顶层'], back: ['back', '置于底层'], delete: ['trash', '删除'],
  'select-all': ['square', '全选'], fit: ['fit', '缩放至适合'], comment: ['comment', '评论'],
};
const swatch = (value, field, label) => `<label class="board-swatch" title="${label}" style="--board-swatch:${value}"><input type="color" data-board-input="${field}" value="${value}" aria-label="${label}"></label>`;

export function bindCanvas(panel, doc, ctx) {
  const canvas = panel.querySelector('.free-canvas');
  const stage = canvas.querySelector('[data-board-stage]');
  const scene = canvas.querySelector('[data-board-scene]');
  const options = canvas.querySelector('[data-board-options]');
  const dock = canvas.querySelector('[data-board-tools]');
  const toolbar = canvas.querySelector('[data-board-selection]');
  const popup = canvas.querySelector('[data-board-popup]');
  const status = canvas.querySelector('[data-board-status]');
  const docs = new Map(ctx.state.docs.map(item => [item.id, item]));
  const history = histories.get(doc) || { undo: [], redo: [] };
  histories.set(doc, history);
  const legacyZoom = bounded(Math.min(stage.clientWidth, stage.clientHeight) / 1000, .15, 1);
  const legacy = !doc.view && doc.objects.length > 0;
  let view = doc.view ? { ...doc.view } : legacy
    ? { x: (stage.clientWidth - 1000 * legacyZoom) / 2, y: (stage.clientHeight - 1000 * legacyZoom) / 2, zoom: legacyZoom }
    : { x: 0, y: 0, zoom: 1 };
  let tool = doc.tool === 'rect' ? 'shape' : doc.tool;
  let paletteOpen = brushTool(tool) || ['note', 'shape'].includes(tool) ? (brushTool(tool) ? 'brush' : tool) : '';
  let paper = 'ruled', shape = 'rectangle', noteColor = '', filled = false;
  let selected = new Set(), editing = null, editStart = null, gesture = null, space = false;
  let menu = null, query = '';
  const selectedObjects = () => doc.objects.filter(item => selected.has(item.id));
  const single = () => selected.size === 1 ? selectedObjects()[0] : null;
  const sourceFor = object => object?.type === 'document' && docs.get(object.docId);
  const announce = message => { status.textContent = message; };
  const capture = () => structuredClone(doc.objects);

  function save() {
    doc.view = { ...view };
    ctx.touch(doc);
  }

  function commit(before) {
    history.undo.push(before);
    if (history.undo.length > 25) history.undo.shift();
    history.redo.length = 0;
    save();
  }

  function endEdit() {
    if (!editing) return;
    const object = doc.objects.find(item => item.id === editing);
    if (object && (object.title !== editStart.title || object.text !== editStart.text)) {
      history.undo.push(editStart.objects);
      if (history.undo.length > 25) history.undo.shift();
      history.redo.length = 0;
    }
    editing = editStart = null;
  }

  function syncView() {
    scene.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    stage.style.setProperty('--board-step', `${24 * view.zoom}px`);
    stage.style.setProperty('--board-origin', `${view.x % (24 * view.zoom)}px ${view.y % (24 * view.zoom)}px`);
    canvas.querySelector('[data-board-action="reset-zoom"]').textContent = `${Math.round(view.zoom * 100)}%`;
  }

  function paint() {
    const draft = gesture?.draft;
    scene.innerHTML = doc.objects.map(object => {
      if (gesture?.erased?.has(object.id)) return '';
      const current = gesture?.previews?.get(object.id) || object;
      return renderObject(current, docs, selected.has(object.id), editing === object.id);
    }).join('') + (draft ? renderObject(draft, docs, false, false) : '');
    const object = single();
    if (object && selected.has(object.id) && !editing) {
      scene.querySelector(`[data-board-object="${object.id}"]`)?.insertAdjacentHTML('beforeend',
        '<span class="board-resize" data-board-resize title="调整大小" aria-hidden="true"></span>');
    }
    canvas.querySelector('[data-board-empty]').hidden = !!(doc.objects.length || draft);
    stage.dataset.tool = space ? 'pan' : tool;
    syncView();
  }

  function drawLibrary() {
    const results = [...docs.values()].filter(item => item.id !== doc.id &&
      `${item.title} ${item.subtype || toolInfo[item.kind]?.label || ''}`.toLocaleLowerCase().includes(query));
    options.querySelector('[data-board-results]').innerHTML = results.length ? results.map(item =>
      `<button type="button" draggable="true" data-board-action="add-document" data-id="${escape(item.id)}" title="${escape(item.title)}">${glyph(toolInfo[item.kind]?.icon || 'note')}<span>${escape(item.title || '未命名文档')}</span><small>${escape(item.subtype || toolInfo[item.kind]?.label)}</small></button>`
    ).join('') : '<p>没有符合条件的文档。</p>';
  }

  function drawControls() {
    dock.innerHTML = tools.map(([key, name, label]) => button(key, name, label,
      `aria-pressed="${tool === key || (key === 'brush' && brushTool(tool)) || paletteOpen === key}"`)).join('')
      + '<i class="board-divider" aria-hidden="true"></i>'
      + button('undo', 'undo', '撤销', history.undo.length ? '' : 'disabled')
      + button('redo', 'redo', '重做', history.redo.length ? '' : 'disabled');
    options.hidden = !paletteOpen;
    if (paletteOpen === 'library') {
      const previous = options.querySelector('[data-board-input="search"]');
      if (!previous) {
        options.innerHTML = '<div class="board-library"><label>文档库<input type="search" data-board-input="search" placeholder="搜索卡片和文档"></label><div data-board-results></div></div>';
        options.querySelector('input').value = query;
      }
      drawLibrary();
    } else if (paletteOpen === 'brush') {
      options.innerHTML = [['pen', 'pen', '画笔'], ['marker', 'marker', '荧光笔'], ['eraser', 'eraser', '橡皮擦']].map(([key, name, label]) =>
        button(key, name, label, `aria-pressed="${key === tool}"`)).join('')
        + '<i class="board-divider" aria-hidden="true"></i>'
        + [2, 5, 10, 18].map(size => `<button type="button" data-board-action="width" data-size="${size}" aria-pressed="${doc.size === size}" title="粗细 ${size}" aria-label="粗细 ${size}"><i class="board-nib" style="width:${size + 2}px"></i></button>`).join('')
        + '<i class="board-divider" aria-hidden="true"></i>'
        + palette.map(color => `<button type="button" class="board-swatch" style="--board-swatch:${color}" data-board-action="color" data-color="${color}" aria-pressed="${doc.color === color}" aria-label="笔刷颜色 ${color}" title="${color}"></button>`).join('')
        + swatch(chosenColor(doc.color, palette[0]), 'brush-color', '自选笔刷颜色');
    } else if (paletteOpen === 'note') {
      options.innerHTML = Object.entries(papers).map(([key, [label, color]]) =>
        `<button type="button" draggable="true" class="board-paper-option" data-board-action="paper" data-id="${key}" aria-pressed="${paper === key}"><i class="paper-${key}" style="--board-paper:${color}"></i>${label}</button>`).join('')
        + swatch(noteColor || papers[paper][1], 'paper-color', '自选纸张颜色');
    } else if (paletteOpen === 'shape') {
      options.innerHTML = Object.entries(shapes).map(([key, [label, path]]) =>
        `<button type="button" data-board-action="pattern" data-id="${key}" aria-pressed="${shape === key}" aria-label="${label}" title="${label}">${svg(`<path d="${path}" stroke-width="6"/>`, '0 0 100 100')}</button>`).join('')
        + '<i class="board-divider" aria-hidden="true"></i>'
        + `<button type="button" data-board-action="fill" aria-pressed="${filled}" title="切换图案填充">填充</button>`
        + swatch(chosenColor(doc.color, palette[0]), 'brush-color', '自选图案颜色');
    } else options.replaceChildren();
  }

  function drawSelection() {
    const object = single(), format = object?.format || {};
    toolbar.hidden = !selected.size;
    const textOptions = isEditable(object)
      ? `<select data-board-input="font" aria-label="文字字体">${Object.entries(fonts).map(([key, label]) => `<option value="${key}" ${(format.font || 'default') === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <input type="number" data-board-input="size" min="10" max="72" value="${format.size || 16}" aria-label="文字字号">
        <i class="board-divider" aria-hidden="true"></i>
        ${[['bold', 'B', '加粗'], ['italic', 'I', '斜体'], ['underline', 'U', '下划线'], ['strike', 'S', '删除线']].map(([key, text, label]) => `<button type="button" class="board-format-${key}" data-board-action="format" data-id="${key}" aria-pressed="${!!format[key]}" title="${label}" aria-label="${label}">${text}</button>`).join('')}
        ${swatch(chosenColor(format.ink, object.type === 'text' ? object.color : '#37362b'), 'ink', '文字颜色')}
        ${swatch(chosenColor(format.background, (papers[object.paper] || papers.ruled)[1]), 'background', '背景颜色')}
        <i class="board-divider" aria-hidden="true"></i>`
      : '';
    const keys = [...(isEditable(object) ? ['edit'] : []), ...(sourceFor(object) ? ['open'] : []), 'duplicate', 'front', 'back', 'comment', 'delete'];
    toolbar.innerHTML = textOptions + keys.map(key => button(key, ...actions[key], key === 'comment' && !object ? 'disabled' : '')).join('');
  }

  function drawMenu() {
    popup.hidden = !menu;
    if (!menu) return;
    const object = single();
    const keys = selected.size
      ? [...(isEditable(object) ? ['edit'] : []), ...(sourceFor(object) ? ['open'] : []), 'duplicate', 'front', 'back', 'delete', 'select-all', 'fit', 'comment']
      : ['select-all', 'fit'];
    popup.innerHTML = keys.filter(key => key !== 'comment' || object).map(key =>
      `<button type="button" data-board-action="${key}" ${key === 'delete' ? 'class="board-danger"' : ''}>${glyph(actions[key][0])}${actions[key][1]}</button>`
    ).join('');
    popup.style.left = `${bounded(menu.x, 4, Math.max(4, canvas.clientWidth - popup.offsetWidth - 5))}px`;
    popup.style.top = `${bounded(menu.y, 4, Math.max(4, canvas.clientHeight - popup.offsetHeight - 5))}px`;
  }

  function refresh() {
    paint(); drawControls(); drawSelection(); drawMenu();
  }

  function point(event) {
    const rect = stage.getBoundingClientRect();
    return { x: (event.clientX - rect.left - view.x) / view.zoom, y: (event.clientY - rect.top - view.y) / view.zoom };
  }

  function center() {
    return { x: (stage.clientWidth / 2 - view.x) / view.zoom, y: (stage.clientHeight / 2 - view.y) / view.zoom };
  }

  function zoom(value, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    const next = bounded(value, .15, 4);
    const ratio = next / view.zoom;
    view = { x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio, zoom: next };
    syncView(); save();
  }

  function fit() {
    if (!doc.objects.length) {
      view = { x: 0, y: 0, zoom: 1 };
    } else {
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (const item of doc.objects) {
        const { x, y, w, h } = bounds(item);
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x + w); bottom = Math.max(bottom, y + h);
      }
      const width = right - left, height = bottom - top;
      const scale = bounded(Math.min((stage.clientWidth - 80) / Math.max(1, width), (stage.clientHeight - 150) / Math.max(1, height)), .15, 2);
      view = { x: (stage.clientWidth - width * scale) / 2 - left * scale, y: (stage.clientHeight - height * scale) / 2 - top * scale, zoom: scale };
    }
    syncView(); save();
  }

  function selectTool(next, open = '') {
    endEdit();
    tool = next;
    doc.tool = next;
    paletteOpen = open;
    menu = null;
    save();
    refresh();
  }

  function edit(object, field = 'text') {
    if (!isEditable(object)) return;
    if (editing !== object.id) {
      endEdit();
      editStart = { title: object.title, text: object.text, objects: capture() };
      editing = object.id;
    }
    selected = new Set([object.id]);
    paletteOpen = '';
    menu = null;
    refresh();
    scene.querySelector(`[data-board-field="${field}"]`)?.focus();
  }

  function add(type, location, source) {
    endEdit();
    const color = doc.color;
    const object = { id: uid(), type, ...location, color, w: 230, h: 150 };
    if (type === 'note') Object.assign(object, { title: '', text: '', paper, format: noteColor ? { background: noteColor } : {} });
    if (type === 'text') Object.assign(object, { text: '', w: 220, h: 76 });
    if (source) Object.assign(object, { docId: source.id, title: source.title, h: source.image || source.images?.[0]?.data ? 174 : 114 });
    const before = capture();
    doc.objects.push(object);
    selected = new Set([object.id]);
    tool = doc.tool = 'select';
    paletteOpen = '';
    commit(before);
    if (isEditable(object)) edit(object, type === 'note' ? 'title' : 'text');
    else { refresh(); stage.focus(); }
  }

  function mutate(apply) {
    endEdit();
    const before = capture();
    apply();
    commit(before);
    refresh();
  }

  function paste(objects) {
    objects = objects.filter(object => object.type !== 'document' || object.docId !== doc.id);
    if (!objects.length) return;
    mutate(() => {
      const copies = structuredClone(objects).map(object => {
        const copy = translated(object, 24 / view.zoom, 24 / view.zoom);
        copy.id = uid();
        return copy;
      });
      doc.objects.push(...copies);
      selected = new Set(copies.map(object => object.id));
    });
  }

  function formatText(key, value) {
    const object = single();
    if (!isEditable(object)) return;
    mutate(() => { object.format = { ...object.format, [key]: value }; });
  }

  function comment(object) {
    if (!object) return;
    const list = object.comments?.length
      ? `<ul class="board-comments">${object.comments.map(item => `<li>${escape(item.text)}</li>`).join('')}</ul>`
      : '<p>这项元素还没有评论。</p>';
    ctx.formModal('画布评论', list + '<label>新增评论<textarea name="text" rows="3" maxlength="1000" required></textarea></label>', values => {
      if (!values.text.trim()) return false;
      mutate(() => { (object.comments ||= []).push({ id: uid(), text: values.text.trim() }); });
      return true;
    }, '添加评论');
  }

  function run(action, target) {
    const object = single();
    menu = null;
    drawMenu();
    switch (action) {
      case 'select': case 'pan': case 'text': selectTool(action); break;
      case 'brush': selectTool(brushTool(tool) ? tool : 'pen', paletteOpen === 'brush' ? '' : 'brush'); break;
      case 'pen': case 'marker': case 'eraser': selectTool(action, 'brush'); break;
      case 'note': case 'shape': selectTool(action, paletteOpen === action ? '' : action); break;
      case 'library':
        selectTool('select', paletteOpen === 'library' ? '' : 'library');
        options.querySelector('input')?.focus();
        break;
      case 'paper': paper = target.dataset.id; noteColor = ''; drawControls(); break;
      case 'pattern': shape = target.dataset.id; drawControls(); break;
      case 'fill': filled = !filled; drawControls(); break;
      case 'width': doc.size = Number(target.dataset.size); save(); drawControls(); break;
      case 'color': doc.color = target.dataset.color; save(); drawControls(); break;
      case 'add-document': {
        const source = docs.get(target.dataset.id);
        const location = center();
        if (source) add('document', { x: location.x - 115, y: location.y - 65 }, source);
        break;
      }
      case 'edit': edit(object); break;
      case 'open': if (sourceFor(object)) ctx.openDocument(object.docId); break;
      case 'comment': comment(object); break;
      case 'format': formatText(target.dataset.id, !object?.format?.[target.dataset.id]); break;
      case 'duplicate': paste(selectedObjects()); break;
      case 'front': case 'back': {
        if (!selected.size) break;
        const rest = doc.objects.filter(item => !selected.has(item.id));
        const chosen = selectedObjects();
        mutate(() => { doc.objects = action === 'front' ? [...rest, ...chosen] : [...chosen, ...rest]; });
        break;
      }
      case 'delete': {
        if (!selected.size) break;
        const ids = new Set(selected);
        ctx.confirmDelete('删除画布元素', `移除画布上的 ${ids.size} 个元素。引用的源文档仍保存在文档库中。可在当前会话中撤销。`, () => {
          mutate(() => { doc.objects = doc.objects.filter(item => !ids.has(item.id)); selected.clear(); });
          stage.focus();
        });
        break;
      }
      case 'select-all':
        endEdit();
        selected = new Set(doc.objects.map(item => item.id));
        refresh();
        break;
      case 'undo': case 'redo': {
        endEdit();
        const from = history[action], to = history[action === 'undo' ? 'redo' : 'undo'];
        if (!from.length) break;
        to.push(capture());
        doc.objects = from.pop();
        selected = new Set(doc.objects.filter(item => selected.has(item.id)).map(item => item.id));
        save(); refresh();
        break;
      }
      case 'zoom-in': zoom(view.zoom * 1.2); break;
      case 'zoom-out': zoom(view.zoom / 1.2); break;
      case 'reset-zoom': zoom(1); break;
      case 'fit': fit(); break;
    }
  }

  function translated(object, dx, dy) {
    return object.type === 'path'
      ? { ...object, points: object.points.map(([x, y]) => [x + dx, y + dy]) }
      : { ...object, x: object.x + dx, y: object.y + dy };
  }

  function resized(object, dx, dy) {
    const box = bounds(object);
    const w = Math.max(object.type === 'path' ? 12 : 36, box.w + dx);
    const h = Math.max(object.type === 'path' ? 12 : 32, box.h + dy);
    if (object.type !== 'path') return { ...object, w, h };
    const pad = Math.max(5, object.size / 2 + 2);
    const scaleX = Math.max(1, w - pad * 2) / Math.max(1, box.w - pad * 2);
    const scaleY = Math.max(1, h - pad * 2) / Math.max(1, box.h - pad * 2);
    const x = box.x + pad, y = box.y + pad;
    return { ...object, points: object.points.map(([px, py]) => [x + (px - x) * scaleX, y + (py - y) * scaleY]) };
  }

  function updateDraft(event) {
    const rect = stage.getBoundingClientRect();
    const position = point(event);
    const dx = position.x - gesture.at.x, dy = position.y - gesture.at.y;
    if (gesture.kind === 'pan') {
      view.x = gesture.view.x + event.clientX - gesture.clientX;
      view.y = gesture.view.y + event.clientY - gesture.clientY;
      syncView();
      return;
    }
    if (gesture.kind === 'eraser') {
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      const hit = ctx.scope.elementFromPoint(event.clientX, event.clientY)?.closest('[data-board-object]');
      if (hit?.classList.contains('board-path')) gesture.erased.add(hit.dataset.boardObject);
      return;
    }
    const draft = gesture.draft;
    if (gesture.kind === 'path') {
      const [x, y] = draft.points.at(-1);
      if (Math.hypot(position.x - x, position.y - y) >= .7 / view.zoom) draft.points.push([position.x, position.y]);
    } else if (gesture.kind === 'shape') {
      if (Math.hypot(dx, dy) < 4 / view.zoom) return;
      Object.assign(draft, {
        x: Math.min(position.x, gesture.at.x), y: Math.min(position.y, gesture.at.y),
        w: Math.max(12, Math.abs(dx)), h: Math.max(12, Math.abs(dy)),
        flipX: ['line', 'arrow'].includes(shape) && dx < 0,
        flipY: ['line', 'arrow'].includes(shape) && dy > 0,
      });
    } else if (Math.hypot(dx, dy) >= 2 / view.zoom || gesture.previews.size) {
      for (const item of gesture.objects) {
        gesture.previews.set(item.id, gesture.kind === 'resize' ? resized(item, dx, dy) : translated(item, dx, dy));
      }
    }
  }

  let lastClick = null, frame = null;
  function paintPreview() {
    if (!gesture) return;
    if (gesture.erased) {
      for (const id of gesture.erased) scene.querySelector(`[data-board-object="${id}"]`)?.remove();
    }
    const changed = gesture.draft ? [gesture.draft] : gesture.previews?.values() || [];
    for (const object of changed) {
      const current = scene.querySelector(`[data-board-object="${object.id}"]`);
      const html = renderObject(object, docs, selected.has(object.id), false);
      if (current) current.outerHTML = html;
      else scene.insertAdjacentHTML('beforeend', html);
    }
    if (gesture.draft) canvas.querySelector('[data-board-empty]').hidden = true;
  }

  stage.onpointerdown = event => {
    if (gesture || ![0, 1].includes(event.button) || event.target.closest('[data-board-field]')) return;
    const objectId = event.target.closest('[data-board-object]')?.dataset.boardObject;
    const object = doc.objects.find(item => item.id === objectId);
    const at = point(event);
    event.preventDefault();
    stage.focus();
    menu = null;
    drawMenu();
    endEdit();
    if (space || tool === 'pan' || event.button === 1) {
      gesture = { kind: 'pan', view: { ...view }, at, clientX: event.clientX, clientY: event.clientY };
      stage.classList.add('is-panning');
    } else if (tool === 'note' || tool === 'text') {
      add(tool, at);
      return;
    } else if (tool === 'pen' || tool === 'marker') {
      const draft = { id: uid(), type: 'path', points: [[at.x, at.y], [at.x + .05, at.y + .05]], size: doc.size, color: doc.color, brush: tool };
      gesture = { kind: 'path', draft, at };
    } else if (tool === 'eraser') {
      gesture = { kind: 'eraser', erased: new Set(object?.type === 'path' ? [object.id] : []), at };
    } else if (tool === 'shape') {
      const draft = { id: uid(), type: 'shape', ...at, w: 124, h: 98, shape, size: 2, color: doc.color, fill: filled };
      gesture = { kind: 'shape', draft, at };
    } else if (object) {
      if (!event.shiftKey && lastClick?.id === object.id && performance.now() - lastClick.time < 360 &&
          Math.hypot(event.clientX - lastClick.x, event.clientY - lastClick.y) < 8 &&
          !event.target.closest('[data-board-resize]') && (isEditable(object) || sourceFor(object))) {
        lastClick = null;
        if (isEditable(object)) edit(object);
        else ctx.openDocument(object.docId);
        return;
      }
      if (event.shiftKey && selected.has(object.id)) selected.delete(object.id);
      else if (event.shiftKey) selected.add(object.id);
      else if (!selected.has(object.id)) selected = new Set([object.id]);
      if (selected.has(object.id)) {
        const resize = event.target.closest('[data-board-resize]');
        gesture = { kind: resize ? 'resize' : 'move', at, object, objects: resize ? [object] : selectedObjects(), previews: new Map() };
      }
    } else selected.clear();
    if (gesture) {
      gesture.pointerId = event.pointerId;
      stage.setPointerCapture(event.pointerId);
    }
    paint();
    drawSelection();
  };

  stage.onpointermove = event => {
    if (gesture?.pointerId !== event.pointerId) return;
    updateDraft(event);
    if (gesture.kind !== 'pan' && frame === null) frame = requestAnimationFrame(() => { frame = null; paintPreview(); });
  };

  function finish(event, cancelled = false) {
    if (gesture?.pointerId !== event.pointerId) return;
    if (frame !== null) { cancelAnimationFrame(frame); frame = null; }
    if (!cancelled) updateDraft(event);
    const { kind, draft, previews, erased, object, view: original } = gesture;
    gesture = null;
    stage.classList.remove('is-panning');
    if (cancelled && kind === 'pan') view = original;
    if (!cancelled && kind === 'pan') save();
    if (!cancelled && (draft || previews?.size || erased?.size)) {
      const before = capture();
      if (draft) doc.objects.push(draft);
      else if (erased) {
        doc.objects = doc.objects.filter(item => !erased.has(item.id));
        for (const id of erased) selected.delete(id);
      } else doc.objects = doc.objects.map(item => previews.get(item.id) || item);
      commit(before);
    } else if (!cancelled && kind === 'move') {
      lastClick = { id: object.id, time: performance.now(), x: event.clientX, y: event.clientY };
    }
    refresh();
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  }

  stage.onpointerup = event => finish(event);
  stage.onpointercancel = event => finish(event, true);
  stage.onlostpointercapture = event => finish(event, true);
  ctx.signal.addEventListener('abort', () => { if (frame !== null) cancelAnimationFrame(frame); }, { once: true });
  stage.addEventListener('wheel', event => {
    if (event.target.closest('[data-board-field]') || gesture) return;
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    zoom(view.zoom * Math.exp(-event.deltaY * .0018), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false, signal: ctx.signal });

  stage.oncontextmenu = event => {
    if (event.target.closest('[data-board-field]')) return;
    event.preventDefault();
    endEdit();
    const id = event.target.closest('[data-board-object]')?.dataset.boardObject;
    if (id && !selected.has(id)) selected = new Set([id]);
    if (!id) selected.clear();
    const rect = canvas.getBoundingClientRect();
    menu = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    refresh();
    popup.querySelector('button')?.focus();
  };

  canvas.onclick = event => {
    const target = event.target.closest('[data-board-action]');
    if (!target) return;
    const group = target.parentElement;
    run(target.dataset.boardAction, target);
    if (event.detail === 0 && !target.isConnected && canvas.contains(group) && !editing &&
        (!ctx.scope.activeElement || ctx.scope.activeElement === stage)) {
      const replacement = [...group.querySelectorAll('[data-board-action]')].find(item =>
        Object.entries(target.dataset).every(([key, value]) => item.dataset[key] === value));
      (replacement && !replacement.disabled ? replacement : stage).focus();
    }
  };
  canvas.oninput = event => {
    const field = event.target.dataset.boardField;
    if (field && editing) {
      const object = doc.objects.find(item => item.id === editing);
      object[field] = event.target.value;
      save();
    }
    if (event.target.dataset.boardInput === 'search') {
      query = event.target.value.trim().toLocaleLowerCase();
      drawLibrary();
    }
  };
  canvas.onchange = event => {
    const key = event.target.dataset.boardInput, value = event.target.value;
    if (key === 'brush-color') { doc.color = value; save(); drawControls(); }
    if (key === 'paper-color') { noteColor = value; drawControls(); }
    if (['font', 'ink', 'background'].includes(key)) formatText(key, value);
    if (key === 'size') formatText(key, bounded(Number(value) || 16, 10, 72));
  };

  canvas.ondragstart = event => {
    const item = event.target.closest('[draggable][data-board-action]');
    if (!item || !event.dataTransfer) return;
    if (item.dataset.boardAction === 'add-document') setCanvasDocumentDrag(event.dataTransfer, item.dataset.id);
    if (item.dataset.boardAction === 'paper') {
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData(paperMime, item.dataset.id);
    }
  };
  stage.ondragover = event => {
    if (!event.dataTransfer?.types.some(type => type === mime || type === paperMime)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    stage.classList.add('is-drop-target');
  };
  stage.ondragleave = event => {
    if (!stage.contains(event.relatedTarget)) stage.classList.remove('is-drop-target');
  };
  stage.ondrop = event => {
    stage.classList.remove('is-drop-target');
    const paperId = event.dataTransfer?.getData(paperMime);
    if (Object.hasOwn(papers, paperId)) {
      event.preventDefault();
      if (paper !== paperId) noteColor = '';
      paper = paperId;
      add('note', point(event));
      return;
    }
    const source = docs.get(event.dataTransfer?.getData(mime));
    if (!source || source.id === doc.id) return;
    event.preventDefault();
    add('document', point(event), source);
  };

  canvas.onkeydown = event => {
    const key = event.key.toLowerCase();
    if (key === 'escape' && (editing || menu || paletteOpen || selected.size)) {
      event.preventDefault();
      event.stopPropagation();
      endEdit(); menu = null; paletteOpen = ''; selected.clear(); refresh(); stage.focus();
      return;
    }
    if (event.target !== stage) return;
    const command = event.ctrlKey || event.metaKey;
    if (key === ' ') { event.preventDefault(); space = true; stage.dataset.tool = 'pan'; }
    if (command && key === 'a') { event.preventDefault(); run('select-all'); }
    if (command && key === 'c' && selected.size) {
      event.preventDefault();
      const clipboard = structuredClone(selectedObjects());
      clipboards.set(ctx.state, clipboard);
      announce(`已复制 ${clipboard.length} 个元素`);
    }
    if (command && key === 'v' && clipboards.has(ctx.state)) { event.preventDefault(); paste(clipboards.get(ctx.state)); }
    if (command && key === 'd' && selected.size) { event.preventDefault(); run('duplicate'); }
    if (command && key === 'z') { event.preventDefault(); run(event.shiftKey ? 'redo' : 'undo'); }
    if (command && key === 'y') { event.preventDefault(); run('redo'); }
    if (['delete', 'backspace'].includes(key) && selected.size) { event.preventDefault(); run('delete'); }
    if (key === 'enter' && single()) { event.preventDefault(); run(sourceFor(single()) ? 'open' : 'edit'); }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (!command && arrows[key] && doc.objects.length) {
      event.preventDefault();
      const [dx, dy] = arrows[key];
      if (!selected.size || event.altKey) {
        const index = doc.objects.findIndex(item => selected.has(item.id));
        const step = dx + dy;
        const next = index === -1 && step < 0 ? doc.objects.length - 1
          : (index + step + doc.objects.length) % doc.objects.length;
        selected = new Set([doc.objects[next].id]);
        refresh();
      } else {
        const distance = (event.shiftKey ? 12 : 1) / view.zoom;
        mutate(() => { doc.objects = doc.objects.map(item => selected.has(item.id) ? translated(item, dx * distance, dy * distance) : item); });
      }
    }
    if (key === '+' || key === '=') { event.preventDefault(); run('zoom-in'); }
    if (key === '-') { event.preventDefault(); run('zoom-out'); }
    if (key === '0') { event.preventDefault(); run('fit'); }
  };
  function resetSpace() { space = false; stage.dataset.tool = tool; }
  stage.onkeyup = event => { if (event.key === ' ') resetSpace(); };
  stage.onblur = resetSpace;

  refresh();
}
