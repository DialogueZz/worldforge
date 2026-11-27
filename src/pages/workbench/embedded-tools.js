import { embeddedKinds, radarAxisLimit, radarPresetLimit, dialogueLineLimit, tableColumnLimit, tableRowLimit, tableColumnTypes, tableFilterLimit, validTableValue, modelFormats } from '../../../electron/workbench-tools';
import { icon } from './icons.js';
import { uid } from './store.js';

const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (action, label, symbol, disabled = false) =>
  `<button type="button" class="button compact" data-tool-action="${action}" ${disabled ? 'disabled' : ''}>${icon(symbol)}${label}</button>`;
const removeButton = label => `<button type="button" class="icon-button" data-tool-action="remove" aria-label="${h(label)}" title="${h(label)}">${icon('trash')}</button>`;
const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)));
const radarCenter = [180, 150];
const radarRadius = 104;
const angle = (index, count) => index * 2 * Math.PI / count - Math.PI / 2;
const point = (index, count, distance = 1) => [
  radarCenter[0] + Math.cos(angle(index, count)) * radarRadius * distance,
  radarCenter[1] + Math.sin(angle(index, count)) * radarRadius * distance,
];

function radarGraphic(axes, gradientId) {
  const vertices = factor => axes.map((_, i) => point(i, axes.length, factor).join(',')).join(' ');
  const bounds = axes.map((_,i) => point(i,axes.length));
  const values = axes.map((axis,i) => point(i,axes.length,axis.value/axis.max));
  const shape = values.map(value => value.join(',')).join(' ');
  const edgeGradients = axes.map((axis,index) => {
    const next = (index+1)%axes.length, [x1,y1] = bounds[index], [x2,y2] = bounds[next];
    return `<linearGradient id="${gradientId}-${index}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
      <stop stop-color="${axis.color}"/><stop offset="1" stop-color="${axes[next].color}"/></linearGradient>`;
  }).join('');
  const facets = values.map((value,index) =>
    `<polygon points="${radarCenter.join(',')} ${value.join(',')} ${values[(index+1)%values.length].join(',')}" fill="url(#${gradientId}-${index})"/>`).join('');
  const spokes = bounds.map(([x,y]) =>
    `<line class="radar-grid" x1="${radarCenter[0]}" y1="${radarCenter[1]}" x2="${x}" y2="${y}"/>`).join('');
  const rings = [.2,.4,.6,.8,1].map(factor => `<polygon class="radar-grid" points="${vertices(factor)}"/>`).join('');
  const labels = axes.map((axis,index) => {
    const [x,y] = point(index,axes.length,1.19);
    const chars = [...axis.label.trim()];
    const label = axes.length > 8 || !chars.length ? index+1 : chars.length > 8 ? chars.slice(0,7).join('')+'…' : chars.join('');
    return `<text class="radar-index" x="${Math.max(43,Math.min(317,x))}" y="${y}" text-anchor="middle" dominant-baseline="middle">
      <tspan fill="${axis.color}">◆</tspan><tspan dx="4">${h(label)}</tspan><title>${h(axis.label)} · ${axis.value} / ${axis.max}</title></text>`;
  }).join('');
  const handles = axes.map((axis,index) => {
    const [x,y] = values[index];
    return `<g data-radar-point="${axis.id}"><circle class="radar-point-mark" cx="${x}" cy="${y}" r="2.5"/>
      <circle class="radar-point-hit" cx="${x}" cy="${y}" r="9"/><title>${h(axis.label)} ${axis.value} / ${axis.max}</title></g>`;
  }).join('');
  return `<defs>${edgeGradients}</defs><g class="radar-fill">${facets}</g>${spokes}${rings}
    <polygon class="radar-shape" points="${shape}"/>${labels}${handles}`;
}

function radarPresetOptions(doc,state) {
  const presets = state.radarPresets ?? [];
  return '<option value="">无预设</option>' + presets.map(preset =>
    `<option value="${preset.id}" ${preset.id === doc.radarPresetId ? 'selected' : ''}>${h(preset.name)}</option>`).join('') +
    `<option value="+new" ${presets.length >= radarPresetLimit ? 'disabled' : ''}>＋新建预设</option>`;
}

function radarView(doc,state) {
  const gradientId = 'radar-' + uid();
  const collapsed = Boolean(doc.radarControlsHidden), toggle = collapsed ? '显示参数' : '隐藏参数';
  return `<div class="radar-editor">
    <figure class="radar-display"><svg data-radar-plot="${gradientId}" viewBox="0 0 360 300" role="img" aria-label="属性雷达图">${radarGraphic(doc.axes,gradientId)}</svg>
      <figcaption>拖动图上的点，或直接输入数值。</figcaption></figure>
    <div class="radar-controls" ${collapsed ? 'data-radar-collapsed' : ''}>
      <div class="radar-control-bar">
        <select data-radar-preset aria-label="雷达图预设" ${collapsed ? 'hidden' : ''}>${radarPresetOptions(doc,state)}</select>
        <button type="button" data-tool-action="toggle-radar-controls" aria-expanded="${!collapsed}" aria-label="${toggle}" title="${toggle}">${icon(collapsed ? 'eye' : 'eyeOff')}</button>
      </div>
      <div class="radar-control-fields" ${collapsed ? 'hidden' : ''}><div class="radar-labels" aria-hidden="true"><span>属性</span><span>当前</span><span>上限</span></div>
      ${doc.axes.map((axis, index) => `<div class="radar-axis" data-tool-id="${axis.id}">
        <button type="button" class="radar-axis-grip" draggable="true" data-axis-grip
          aria-label="调整属性 ${index + 1} ${h(axis.label)} 的顺序" title="拖动或按上下方向键调整顺序">${icon('grip')}<span>${index + 1}</span></button>
        <input type="color" data-axis="color" aria-label="属性 ${index + 1} 的颜色" value="${axis.color}">
        <input data-axis="label" aria-label="属性 ${index + 1} 的名称" maxlength="60" value="${h(axis.label)}">
        <input type="number" data-axis="value" aria-label="属性 ${index + 1} 的当前值" min="0" max="${axis.max}" value="${axis.value}">
        <input type="number" data-axis="max" aria-label="属性 ${index + 1} 的上限" min="1" max="9999" value="${axis.max}">
        ${doc.axes.length > 3 ? removeButton('删除属性 ' + (index + 1)) : '<span></span>'}
      </div>`).join('')}
      ${button('add-axis', '添加属性', 'plus', doc.axes.length >= radarAxisLimit)}
    </div></div></div>`;
}

function dialogueView(doc, state) {
  const cards = state.docs.filter(item => item.kind === 'card');
  const limit = doc.lines.length >= dialogueLineLimit;
  return `<div class="dialogue-list">${doc.lines.map((line, index) => {
    const speaker = cards.find(card => card.id === line.speakerId);
    const label = `第 ${index + 1} 行`;
    return `<div class="dialogue-line ${line.mode === 'narration' ? 'dialogue-narration' : ''}" data-tool-id="${line.id}">
      ${line.mode === 'narration' ? '<span class="dialogue-speaker">旁白</span>' : `<div class="dialogue-speaker">
        <select data-dialogue-speaker aria-label="${label}说话者">
          <option value="" ${line.speakerId ? '' : 'selected'}>自定义说话者</option>
          ${line.speakerId && !speaker ? `<option value="${line.speakerId}" selected>${h(line.speakerName || '原角色')}（卡片已删除）</option>` : ''}
          ${cards.map(card => `<option value="${card.id}" ${card === speaker ? 'selected' : ''}>${h(card.title)}</option>`).join('')}
        </select>
        ${line.speakerId ? '' : `<input data-dialogue-name value="${h(line.speakerName)}" maxlength="120" placeholder="说话者名称" aria-label="${label}说话者名称">`}
      </div>`}
      <textarea data-dialogue-text rows="2" maxlength="4000" aria-label="${label}${line.mode === 'narration' ? '旁白' : '台词'}" placeholder="${line.mode === 'narration' ? '添加场景或动作' : '输入台词，回车新增下一句'}">${h(line.text)}</textarea>
      ${removeButton('删除' + label)}
    </div>`;
  }).join('') || '<p class="embedded-empty">添加第一句台词或一段旁白。</p>'}</div>
  <div class="embedded-actions">${button('add-line', '添加台词', 'plus', limit)}${button('add-narration', '添加旁白', 'note', limit)}</div>`;
}

const defaultTableView = { query: '', filterBy: null, sortBy: null, direction: 'asc', groupBy: null };
const tablePanels = new WeakMap();
const tableComparer = new Intl.Collator(undefined,{ numeric:true, sensitivity:'base' });

function columnOptions(doc, selected, none) {
  return `<option value="">${none}</option>` + doc.columns.map((column,index) =>
    `<option value="${column.id}" ${selected === column.id ? 'selected' : ''}>${h(column.label || '第 ' + (index + 1) + ' 列')}</option>`).join('');
}

function tableView(doc) {
  const view = doc.tableView ?? defaultTableView;
  const panel = tablePanels.get(doc);
  const toggle = (name,label,symbol,active) => `<button type="button" class="button compact${active ? ' table-option-active' : ''}"
    data-table-panel="${name}" aria-expanded="${panel === name}">${icon(symbol)}${label}</button>`;
  return `<div class="table-sheet"><div class="embedded-actions table-toolbar">
    <div class="embedded-actions" role="group" aria-label="表格视图">
      ${toggle('filter','筛选','filter',!!view.query.trim())}${toggle('sort','排序','sort',!!view.sortBy)}${toggle('group','分组','layers',!!view.groupBy)}
    </div>
    <div class="embedded-actions" role="group" aria-label="表格编辑">
      ${button('add-column', '添加列', 'plus', doc.columns.length >= tableColumnLimit)}
      ${button('add-row', '添加行', 'plus', doc.rows.length >= tableRowLimit)}
    </div>
  </div>
  <div class="table-view-options" data-table-controls="filter" ${panel !== 'filter' ? 'hidden' : ''}>
    <label>筛选列<select data-table-view="filterBy">${columnOptions(doc,view.filterBy,'全部列')}</select></label>
    <label>筛选内容<input type="search" data-table-view="query" maxlength="${tableFilterLimit}" placeholder="输入关键词" value="${h(view.query)}"></label>
  </div>
  <div class="table-view-options" data-table-controls="sort" ${panel !== 'sort' ? 'hidden' : ''}>
    <label>排序列<select data-table-view="sortBy">${columnOptions(doc,view.sortBy,'按录入顺序')}</select></label>
    <label>排序方向<select data-table-view="direction" ${view.sortBy ? '' : 'disabled'}>
      <option value="asc" ${view.direction === 'asc' ? 'selected' : ''}>升序</option>
      <option value="desc" ${view.direction === 'desc' ? 'selected' : ''}>降序</option>
    </select></label>
  </div>
  <div class="table-view-options" data-table-controls="group" ${panel !== 'group' ? 'hidden' : ''}>
    <label>分组列<select data-table-view="groupBy">${columnOptions(doc,view.groupBy,'不分组')}</select></label>
  </div>
  <div class="embedded-table-scroll" tabindex="0" role="region" aria-label="表格记录">
    <table class="embedded-table"><thead><tr><th scope="col">行</th>
      ${doc.columns.map((column, index) => `<th scope="col" data-tool-id="${column.id}"><div class="table-column">
        <input data-column-label aria-label="第 ${index + 1} 列名称" maxlength="80" value="${h(column.label)}">
        <button type="button" class="icon-button" data-tool-action="sort" aria-label="按${h(column.label || '此列')}排序" title="切换升序或降序">↕</button>
        ${doc.columns.length > 1 ? removeButton('删除列 ' + (column.label || index + 1)) : ''}
        <select data-column-type aria-label="第 ${index + 1} 列类型">
          ${Object.entries(tableColumnTypes).map(([type, label]) => `<option value="${type}" ${column.type === type ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </div></th>`).join('')}<th scope="col" class="table-row-actions"><span class="table-action-label">操作</span></th></tr></thead>
    <tbody>${doc.rows.map((row, index) => `<tr data-tool-id="${row.id}"><th scope="row">${index + 1}</th>
      ${row.cells.map((value, i) => {
        const type = doc.columns[i].type;
        const constraints = { number: 'step="any"', date: 'min="0001-01-01" max="9999-12-31"', text: 'maxlength="1000"' };
        return `<td><input data-table-cell="${i}" type="${type}" ${constraints[type]} value="${h(value)}" aria-label="第 ${index + 1} 行 ${h(doc.columns[i].label || '第 ' + (i + 1) + ' 列')}"></td>`;
      }).join('')}
      <td>${removeButton('删除第 ' + (index + 1) + ' 行')}</td></tr>`).join('')}</tbody></table>
  </div><p class="embedded-empty" data-table-empty hidden>没有匹配的记录。</p></div>`;
}

function modelView(doc) {
  return `<div class="embedded-actions">
    <label class="button compact model-file">${icon('upload')}${doc.asset ? '更换模型' : '导入模型'}
      <input type="file" data-model-file disabled accept="${modelFormats.map(format => '.' + format).join(',')}">
    </label>
    <button type="button" class="button compact" data-model-reset ${doc.asset ? '' : 'disabled'}>${icon('undo')}重置视角</button>
    <button type="button" class="button compact" data-model-download ${doc.asset ? '' : 'disabled'}>${icon('download')}下载原文件</button>
    ${doc.asset ? `<span class="model-name" title="${h(doc.asset.name)}">${h(doc.asset.name)}</span>` : ''}
  </div>
  <div class="model-stage" data-model-stage>
    <p data-model-status role="status">${doc.asset ? '正在加载模型…' : '导入一个本地模型开始查看。'}</p>
  </div>
  <p class="model-hint">${doc.asset ? '左键拖动旋转，右键或 Shift + 左键拖动平移，滚轮缩放。方向键可平移视角。' : '支持 GLB、GLTF、FBX、OBJ、STL、PLY，单个文件最大 20 MB。带贴图的模型建议使用自包含 GLB。'}</p>`;
}

const views = { radar: radarView, dialogue: dialogueView, table: tableView, model: modelView };
export function renderEmbeddedTool(doc, state) {
  return `<div class="embedded-tool tool-${doc.kind}" data-embedded-tool="${doc.id}">${views[doc.kind](doc, state)}</div>`;
}
export { embeddedKinds };

function bindRadar(root, doc, ctx) {
  const svg = root.querySelector('[data-radar-plot]');
  const draw = () => { svg.innerHTML = radarGraphic(doc.axes,svg.dataset.radarPlot); };
  let dragged, reordering, dropRow;
  function reorder(id, index) {
    const before = doc.axes.findIndex(axis => axis.id === id);
    if (before < 0 || index < 0 || index >= doc.axes.length || before === index) return;
    const [axis] = doc.axes.splice(before,1);
    doc.axes.splice(index,0,axis);
    ctx.touch(doc);
    repaint(root,doc,ctx,`[data-tool-id="${id}"] [data-axis-grip]`);
  }
  function clearDrop() {
    if (dropRow) delete dropRow.dataset.axisDrop;
    dropRow = undefined;
  }
  function endReorder() {
    reordering?.row.classList.remove('radar-axis-dragging');
    reordering = undefined;
    clearDrop();
  }
  root.ondragstart = event => {
    const grip = event.target.closest('[data-axis-grip]');
    if (!grip || !event.dataTransfer) return;
    const row = grip.closest('.radar-axis');
    reordering = { id:row.dataset.toolId, row };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-worldforge-radar-axis',reordering.id);
    row.classList.add('radar-axis-dragging');
  };
  root.ondragover = event => {
    if (!reordering || !event.dataTransfer) return;
    const row = event.target.closest('.radar-axis');
    if (!row || row === reordering.row) { clearDrop(); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    clearDrop();
    dropRow = row;
    row.dataset.axisDrop = event.clientY >= rect.top+rect.height/2 ? 'after' : 'before';
  };
  root.ondragleave = event => {
    if (dropRow && !dropRow.contains(event.relatedTarget)) clearDrop();
  };
  root.ondrop = event => {
    const row = event.target.closest('.radar-axis');
    if (!reordering || !row || reordering.row === row) return;
    event.preventDefault();
    const id = reordering.id, before = doc.axes.findIndex(axis => axis.id === id);
    const target = doc.axes.findIndex(axis => axis.id === row.dataset.toolId);
    const rect = row.getBoundingClientRect();
    const position = target+(event.clientY >= rect.top+rect.height/2 ? 1 : 0);
    endReorder();
    reorder(id,position-(before < position ? 1 : 0));
  };
  root.ondragend = endReorder;
  root.onkeydown = event => {
    const grip = event.target.closest('[data-axis-grip]');
    if (!grip || !['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const id = grip.closest('.radar-axis').dataset.toolId;
    const index = doc.axes.findIndex(axis => axis.id === id);
    reorder(id,index+(event.key === 'ArrowUp' ? -1 : 1));
  };
  svg.onpointerdown = event => {
    const id = event.target.closest('[data-radar-point]')?.dataset.radarPoint;
    if (event.button !== 0 || !id || dragged) return;
    event.preventDefault();
    dragged = { id, pointerId: event.pointerId };
    svg.setPointerCapture(event.pointerId);
  };
  svg.onpointermove = event => {
    if (dragged?.pointerId !== event.pointerId) return;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const index = doc.axes.findIndex(axis => axis.id === dragged.id);
    const axis = doc.axes[index];
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const theta = angle(index, doc.axes.length);
    const ratio = ((position.x - radarCenter[0]) * Math.cos(theta) + (position.y - radarCenter[1]) * Math.sin(theta)) / radarRadius;
    const next = clamp(ratio * axis.max, 0, axis.max);
    if (next === axis.value) return;
    axis.value = next;
    root.querySelector(`[data-tool-id="${axis.id}"] [data-axis="value"]`).value = next;
    draw();
    ctx.touch(doc);
  };
  svg.onlostpointercapture = () => { dragged = undefined; };
  const presetSelect = root.querySelector('[data-radar-preset]');
  presetSelect.onfocus = () => {
    if (presetSelect.options.length !== (ctx.state.radarPresets?.length ?? 0)+2) {
      presetSelect.innerHTML = radarPresetOptions(doc,ctx.state);
    }
  };
  function choosePreset(select) {
    const choice = select.value;
    select.value = ctx.state.radarPresets?.some(item => item.id === doc.radarPresetId) ? doc.radarPresetId : '';
    if (choice === '+new') {
      const presets = ctx.state.radarPresets ??= [];
      if (presets.length >= radarPresetLimit) return;
      ctx.formModal('新建雷达图预设',ctx.labelField('预设名称','name','例如：角色能力') +
        '<p class="field-hint">保存当前属性的顺序、颜色、数值和上限，可在同一世界的其他雷达图中使用。</p>',values => {
        const name = values.name.trim();
        if (!name || presets.some(item => item.name === name)) {
          ctx.toast('请输入未使用的预设名称。');
          return false;
        }
        const id = uid();
        presets.push({ id,name,axes:doc.axes.map(axis => ({ ...axis })) });
        doc.radarPresetId = id;
        ctx.touch(doc);
        repaint(root,doc,ctx,'[data-radar-preset]');
      },'保存预设');
      return;
    }
    if (!choice) {
      doc.radarPresetId = null;
      select.value = '';
      ctx.touch(doc);
      return;
    }
    const preset = ctx.state.radarPresets?.find(item => item.id === choice);
    if (preset) ctx.formModal('应用雷达图预设',
      `<p>应用「${h(preset.name)}」会替换当前雷达图的属性和数值。</p>`,() => {
        doc.axes = preset.axes.map(axis => ({ ...axis,id:uid() }));
        doc.radarPresetId = preset.id;
        ctx.touch(doc);
        repaint(root,doc,ctx,'[data-radar-preset]');
      },'应用预设');
  }
  root.oninput = event => {
    const field = event.target.dataset.axis;
    if (field !== 'label' && field !== 'color') return;
    const axis = doc.axes.find(item => item.id === event.target.closest('[data-tool-id]').dataset.toolId);
    axis[field] = event.target.value;
    draw();
    ctx.touch(doc);
  };
  root.onchange = event => {
    if (event.target.hasAttribute('data-radar-preset')) return choosePreset(event.target);
    const field = event.target.dataset.axis;
    if (field !== 'max' && field !== 'value') return;
    const row = event.target.closest('[data-tool-id]');
    const axis = doc.axes.find(item => item.id === row.dataset.toolId);
    axis[field] = field === 'max' ? clamp(event.target.value, 1, 9999) : clamp(event.target.value, 0, axis.max);
    axis.value = Math.min(axis.value, axis.max);
    event.target.value = axis[field];
    const value = row.querySelector('[data-axis="value"]');
    value.value = axis.value;
    value.max = axis.max;
    draw();
    ctx.touch(doc);
  };
  root.onclick = event => {
    const action = event.target.closest('[data-tool-action]');
    if (action?.dataset.toolAction === 'toggle-radar-controls') {
      doc.radarControlsHidden = !doc.radarControlsHidden;
      ctx.touch(doc);
      repaint(root,doc,ctx,'[data-tool-action="toggle-radar-controls"]');
      return;
    }
    if (action?.dataset.toolAction === 'add-axis' && doc.axes.length < radarAxisLimit) {
      const id = uid();
      doc.axes.push({ id, label: '新属性', color: '#91b7a3', value: 3, max: 5 });
      ctx.touch(doc);
      repaint(root, doc, ctx, `[data-tool-id="${id}"] [data-axis="label"]`);
    }
    if (action?.dataset.toolAction === 'remove' && doc.axes.length > 3) {
      const id = action.closest('[data-tool-id]').dataset.toolId;
      ctx.confirmDelete('删除雷达图属性', '这一轴的名称、数值和上限会从雷达图移除。', () => {
        doc.axes = doc.axes.filter(axis => axis.id !== id);
        ctx.touch(doc);
        repaint(root, doc, ctx, '[data-tool-action="add-axis"]');
      });
    }
  };
}

function bindDialogue(root, doc, ctx) {
  const findLine = target => doc.lines.find(line => line.id === target.closest('[data-tool-id]')?.dataset.toolId);
  const add = (mode, after = doc.lines.at(-1)) => {
    if (doc.lines.length >= dialogueLineLimit) return ctx.toast('对话列表最多可添加 300 行。');
    const id = uid();
    const previous = mode === 'dialogue' && after?.mode === 'dialogue' ? after : null;
    doc.lines.splice(doc.lines.indexOf(after) + 1, 0, { id, mode, speakerId: previous?.speakerId ?? null, speakerName: previous?.speakerName || '', text: '' });
    ctx.touch(doc);
    repaint(root, doc, ctx, `[data-tool-id="${id}"] [data-dialogue-text]`);
  };
  root.onkeydown = event => {
    if (!event.target.hasAttribute('data-dialogue-text') || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    const line = findLine(event.target);
    if (!line.text.trim()) return;
    event.preventDefault();
    add(line.mode, line);
  };
  root.oninput = event => {
    const line = findLine(event.target);
    if (!line) return;
    if (event.target.hasAttribute('data-dialogue-text')) line.text = event.target.value;
    else if (event.target.hasAttribute('data-dialogue-name')) line.speakerName = event.target.value;
    else return;
    ctx.touch(doc);
  };
  root.onchange = event => {
    if (!event.target.hasAttribute('data-dialogue-speaker')) return;
    const line = findLine(event.target);
    const card = ctx.state.docs.find(item => item.kind === 'card' && item.id === event.target.value);
    line.speakerId = card?.id ?? null;
    if (card) line.speakerName = card.title.slice(0, 120);
    ctx.touch(doc);
    repaint(root, doc, ctx, `[data-tool-id="${line.id}"] [data-dialogue-speaker]`);
  };
  root.onclick = event => {
    const action = event.target.closest('[data-tool-action]');
    if (action?.dataset.toolAction === 'add-line') add('dialogue');
    if (action?.dataset.toolAction === 'add-narration') add('narration');
    if (action?.dataset.toolAction === 'remove') {
      const line = findLine(action);
      ctx.confirmDelete('删除对话行', '这行台词或旁白会从列表中移除。', () => {
        doc.lines = doc.lines.filter(item => item !== line);
        ctx.touch(doc);
        repaint(root, doc, ctx, '[data-tool-action="add-line"]');
      });
    }
  };
}

function bindTable(root, doc, ctx) {
  const view = doc.tableView ??= { ...defaultTableView };
  const body = root.querySelector('tbody');
  const rows = new Map([...body.querySelectorAll('[data-tool-id]')].map(row => [row.dataset.toolId,row]));
  const field = name => root.querySelector(`[data-table-view="${name}"]`);
  const columnIndex = id => doc.columns.findIndex(column => column.id === id);
  let frame = 0;

  function showPanel(name, focus = false) {
    tablePanels.set(doc,name);
    for (const panel of root.querySelectorAll('[data-table-controls]')) panel.hidden = panel.dataset.tableControls !== name;
    for (const button of root.querySelectorAll('[data-table-panel]')) {
      button.setAttribute('aria-expanded',String(button.dataset.tablePanel === name));
    }
    if (focus && name) {
      const target = { filter:'query', sort:'sortBy', group:'groupBy' }[name];
      field(target).focus();
    }
  }

  function compareRows(a,b,index) {
    const left = a.cells[index], right = b.cells[index];
    if (!left.trim() || !right.trim()) return Number(!left.trim())-Number(!right.trim());
    const order = doc.columns[index].type === 'number' ? Number(left)-Number(right) : tableComparer.compare(left,right);
    return view.direction === 'asc' ? order : -order;
  }

  function applyView() {
    const focused = ctx.scope.activeElement;
    const query = view.query.trim().toLowerCase();
    const filterIndex = columnIndex(view.filterBy), sortIndex = columnIndex(view.sortBy), groupIndex = columnIndex(view.groupBy);
    const visible = doc.rows.filter(row => !query || (filterIndex < 0 ?
      row.cells.some(cell => cell.toLowerCase().includes(query)) : row.cells[filterIndex].toLowerCase().includes(query)));
    if (sortIndex >= 0) visible.sort((a,b) => compareRows(a,b,sortIndex));

    const chosen = new Set(visible.map(row => row.id));
    for (const [id,tr] of rows) tr.hidden = !chosen.has(id);
    const next = [];
    if (groupIndex < 0) next.push(...visible.map(row => rows.get(row.id)));
    else {
      const groups = new Map();
      for (const row of visible) {
        const value = row.cells[groupIndex].trim();
        const key = value && doc.columns[groupIndex].type === 'number' ? Number(value) : value;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(rows.get(row.id));
      }
      for (const [name,items] of groups) {
        const header = document.createElement('tr');
        header.className = 'table-group';
        const heading = document.createElement('th');
        heading.colSpan = doc.columns.length+2;
        heading.scope = 'row';
        const title = document.createElement('span'), count = document.createElement('small');
        title.textContent = name === '' ? '空白' : String(name);
        title.title = title.textContent;
        count.textContent = items.length + ' 行';
        heading.append(title,count);
        header.append(heading);
        next.push(header,...items);
      }
    }
    next.push(...[...rows.values()].filter(row => row.hidden));
    let rowNumber = 0;
    for (const row of next) {
      if (row.hidden || !row.dataset.toolId) continue;
      const number = String(++rowNumber);
      if (row.firstElementChild.textContent === number) continue;
      row.firstElementChild.textContent = number;
      for (const cell of row.querySelectorAll('[data-table-cell]')) {
        const index = Number(cell.dataset.tableCell);
        cell.setAttribute('aria-label',`第 ${number} 行 ${doc.columns[index].label || '第 ' + (index + 1) + ' 列'}`);
      }
    }
    if (next.length !== body.children.length || next.some((row,index) => row !== body.children[index])) {
      body.replaceChildren(...next);
      if (body.contains(focused) && !focused.closest('[hidden]') && ctx.scope.activeElement !== focused) focused.focus({ preventScroll:true });
    }
    for (const header of root.querySelectorAll('thead [data-tool-id]')) {
      if (header.dataset.toolId === view.sortBy) header.setAttribute('aria-sort',view.direction === 'asc' ? 'ascending' : 'descending');
      else header.removeAttribute('aria-sort');
    }
    const flags = { filter:Boolean(query),sort:sortIndex >= 0,group:groupIndex >= 0 };
    for (const button of root.querySelectorAll('[data-table-panel]')) {
      button.classList.toggle('table-option-active',flags[button.dataset.tablePanel]);
    }
    field('direction').disabled = sortIndex < 0;
    root.querySelector('[data-table-empty]').hidden = visible.length > 0;
  }

  function refreshAfterEdit() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!ctx.signal.aborted && body.isConnected) applyView();
    });
  }

  function setView(key,value) {
    if (view[key] === value) return;
    view[key] = value;
    ctx.touch(doc);
    applyView();
  }

  applyView();
  root.onkeydown = event => {
    const panel = event.target.closest('[data-table-controls]');
    if (event.key === 'Escape' && panel) {
      event.preventDefault();
      event.stopPropagation();
      showPanel(null);
      root.querySelector(`[data-table-panel="${panel.dataset.tableControls}"]`).focus();
    }
  };
  root.oninput = event => {
    const input = event.target;
    if (input === field('query')) { setView('query',input.value.slice(0,tableFilterLimit)); return; }
    const id = input.closest('[data-tool-id]')?.dataset.toolId;
    if (input.hasAttribute('data-table-cell')) {
      const index = Number(input.dataset.tableCell);
      const value = input.value;
      if (input.validity.badInput || !validTableValue(value,doc.columns[index].type)) return;
      doc.rows.find(row => row.id === id).cells[index] = value;
    } else if (input.hasAttribute('data-column-label')) doc.columns.find(column => column.id === id).label = input.value;
    else return;
    ctx.touch(doc);
  };
  root.onchange = event => {
    const input = event.target;
    if (input.hasAttribute('data-table-view') && input !== field('query')) {
      const key = input.dataset.tableView;
      setView(key,input.value || null);
      return;
    }
    const id = input.closest('[data-tool-id]')?.dataset.toolId;
    if (input.hasAttribute('data-table-cell')) {
      const row = doc.rows.find(row => row.id === id);
      input.value = row.cells[Number(input.dataset.tableCell)];
      if (view.query || view.sortBy || view.groupBy) refreshAfterEdit();
      return;
    }
    if (input.hasAttribute('data-column-label')) {
      for (const [name,none] of [['filterBy','全部列'],['sortBy','按录入顺序'],['groupBy','不分组']]) {
        field(name).innerHTML = columnOptions(doc,view[name],none);
      }
      return;
    }
    if (!input.hasAttribute('data-column-type')) return;
    const index = columnIndex(id), type = input.value;
    if (doc.rows.some(row => !validTableValue(row.cells[index],type))) {
      input.value = doc.columns[index].type;
      ctx.toast('该列有与新类型不兼容的值。请先修改这些单元格。');
      return;
    }
    doc.columns[index].type = type;
    ctx.touch(doc);
    repaint(root,doc,ctx,`[data-tool-id="${id}"] [data-column-type]`);
  };
  root.onclick = event => {
    const toggle = event.target.closest('[data-table-panel]');
    if (toggle) {
      const name = toggle.dataset.tablePanel;
      showPanel(tablePanels.get(doc) === name ? null : name,true);
      return;
    }
    const control = event.target.closest('[data-tool-action]');
    if (!control) return;
    const action = control.dataset.toolAction;
    const id = control.closest('[data-tool-id]')?.dataset.toolId;
    const index = columnIndex(id);
    if (action === 'add-column' && doc.columns.length < tableColumnLimit) {
      const id = uid();
      doc.columns.push({ id,label:'新列',type:'text' });
      doc.rows.forEach(row => row.cells.push(''));
      ctx.touch(doc);
      repaint(root,doc,ctx,`[data-tool-id="${id}"] [data-column-label]`);
    } else if (action === 'add-row' && doc.rows.length < tableRowLimit) {
      const id = uid();
      doc.rows.push({ id,cells:doc.columns.map(() => '') });
      view.query = '';
      ctx.touch(doc);
      repaint(root,doc,ctx,`[data-tool-id="${id}"] [data-table-cell]`);
    } else if (action === 'sort' && index !== -1) {
      view.direction = view.sortBy === id && view.direction === 'asc' ? 'desc' : 'asc';
      view.sortBy = id;
      field('sortBy').value = id;
      field('direction').value = view.direction;
      ctx.touch(doc);
      applyView();
    } else if (action === 'remove') {
      const column = index !== -1;
      if (column && doc.columns.length === 1) return;
      ctx.confirmDelete(column ? '删除表格列' : '删除表格行',
        column ? '这一列及其中的单元格会被删除。' : '这一行的所有单元格会被删除。', () => {
          if (column) {
            doc.columns.splice(index,1);
            doc.rows.forEach(row => row.cells.splice(index,1));
            for (const key of ['filterBy','sortBy','groupBy']) if (view[key] === id) view[key] = null;
          } else doc.rows = doc.rows.filter(row => row.id !== id);
          ctx.touch(doc);
          repaint(root,doc,ctx,`[data-tool-action="add-${column ? 'column' : 'row'}"]`);
        });
    }
  };
}

function repaint(root, doc, ctx, focus) {
  root.innerHTML = views[doc.kind](doc, ctx.state);
  bindEmbeddedTool(root, doc, ctx);
  if (focus) queueMicrotask(() => {
    if (!root.isConnected) return;
    const control = root.querySelector(focus);
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
  });
}

export { repaint as refreshEmbeddedTool };

export function bindEmbeddedTool(root, doc, ctx) {
  if (doc.kind === 'model') {
    void import('./model-viewer.js').then(({ bindModelViewer }) => {
      if (!ctx.signal.aborted && root.isConnected) bindModelViewer(root, doc, ctx);
    }).catch(() => {
      if (!ctx.signal.aborted) root.querySelector('[data-model-status]').textContent = '无法启动 3D 模型查看器。';
    });
  } else ({ radar: bindRadar, dialogue: bindDialogue, table: bindTable })[doc.kind](root, doc, ctx);
}
