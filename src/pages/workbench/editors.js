import { TYPE_COLORS } from '../../types';
import { poolDocuments, resolvePoolType, selectedPoolEntries } from '../../../electron/entry-pool-model';
import { bindEntryPool, bindPoolProperties, renderEntryPool, renderPoolProperty } from './entry-pool.js';
export { bindPoolDetails } from './entry-pool.js';
import { icon } from './icons.js';
import archivist from './art/archivist.webp';
import { uid, createDocument, toolInfo } from './store.js';
import { bindEmbeddedTool, embeddedKinds, renderEmbeddedTool, refreshEmbeddedTool } from './embedded-tools.js';
import { renderToolStrip } from './tool-overflow.js';
import { applyCardTemplate } from './card-template.js';
import { renderTimeline, bindTimeline } from './timeline.js';
import { cardTagSeparator, formatCardTags, splitCardTags, uniqueCardTags } from '../../../electron/card-tags';
import { renderRelationTree, bindRelationTree } from './relation-tree.js';
import { renderCanvas, bindCanvas } from './canvas.js';
import { renderMapEditor, bindMapEditor } from './map-editor.js';
import { bindModuleResizing } from './module-resize.js';
import { bindModuleLayout, moduleRows, shiftModule } from './module-layout.js';
const h = value => String(value ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
export function cardCover(doc) {
  return doc.image || archivist;
}

function portrait() {
  return `<img src="${archivist}" alt="林间档案员示意立绘">`;
}
function terrain(id, mode = 'island', mini = false) {
  const island = mode !== 'archipelago';
  return `<svg class="terrain-svg" viewBox="0 0 1000 750" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><pattern id="sea-${id}-${mini ? 'mini' : mode}" width="42" height="36" patternUnits="userSpaceOnUse"><path d="M0 18q10-4 20 0t20 0" fill="none" stroke="#a2c6bd" stroke-opacity=".12"/></pattern><radialGradient id="ocean-${id}-${mini ? 'mini' : mode}"><stop stop-color="#527c78"/><stop offset="1" stop-color="#294b4d"/></radialGradient></defs><rect width="1000" height="750" fill="url(#ocean-${id}-${mini ? 'mini' : mode})"/><rect width="1000" height="750" fill="url(#sea-${id}-${mini ? 'mini' : mode})"/><g transform="${island ? 'translate(65 22)' : 'translate(-160 -40) scale(.72)'}"><path d="m217 181 83-47 82 21 67-50 105 35 24 47 83-4 66 49 71 98-16 61 43 76-43 68-48 7-17 59-92 16-75-30-86 23-50-41-77-3-37-48-51-20-7-60-53-29 24-75 37-32Z" fill="#8b9d79" stroke="#a5c0a0" stroke-opacity=".2" stroke-width="36"/><path d="m217 181 83-47 82 21 67-50 105 35 24 47 83-4 66 49 71 98-16 61 43 76-43 68-48 7-17 59-92 16-75-30-86 23-50-41-77-3-37-48-51-20-7-60-53-29 24-75 37-32Z" fill="#9da47b" stroke="#c5c391" stroke-width="12"/><path d="m258 224 48-36 72 11 80-49 71 24 15 48 88 12 62 64 25 63-32 41 18 61-55 40-37 39-72-2-53-24-72 12-42-31-58-9-22-52-36-18-17-72 18-44Z" fill="#718766"/><path d="m337 231 51 6 50-24 45 39 61 1 26 54-36 34-74-23-24 26-54-40-57 6-20-34Z" fill="#526c58"/><path d="m399 211 18-29 18 29m22-7 28-39 28 39m-9 43 21-32 21 32m-7 40 23-35 23 35m-193-50 15-22 15 22" fill="#b9baa0" stroke="#6a7d67" stroke-width="4"/><path d="m469 287 9 49-35 41 11 36-24 44 5 44" stroke="#98bec0" stroke-width="12" fill="none"/><path d="m302 402 43-40 91 25 76-6 76 72" stroke="#c7b996" stroke-width="3" stroke-dasharray="8 9" fill="none"/><g fill="#375548">${[[285,270],[265,290],[304,287],[280,320],[616,331],[636,353],[602,360],[626,388],[532,459],[553,467],[508,455],[309,441],[329,450],[340,430]].map(([x,y]) => `<path d="m${x} ${y} 8-20 8 20Zm4 7 5-15 5 15Z"/>`).join('')}</g><g fill="#e3dbc0" stroke="#455c4d" stroke-width="2"><rect x="298" y="399" width="13" height="15"/><path d="m295 399 10-10 10 10Z"/><rect x="578" y="446" width="15" height="17"/><path d="m575 446 11-12 11 12Z"/></g></g>${!island ? '<g fill="#889a74" stroke="#bbc599" stroke-width="8"><path d="m731 128 66-23 52 19 49 70-17 70-63 29-62-18-20-43-42-30Z"/><path d="m553 435 71-27 52 23 32 59-32 66-74 21-55-45-13-58Z"/><path d="m767 552 48-34 58 16 24 38-31 52-53-2Z"/></g>' : ''}<g stroke="#c8d9be" opacity=".65" fill="none" transform="translate(897 90)"><path d="M0-25v50M-25 0h50m-7-18-36 36m0-36 36 36"/><path d="m0-35-8 20h16Z" fill="#c8d9be"/></g><text x="897" y="42" fill="#d8e0cd" text-anchor="middle" font-family="Georgia" font-size="17">N</text>${!mini ? '<g fill="#e4e6cc" font-family="Georgia,serif" text-anchor="middle"><text x="460" y="675" font-size="26" letter-spacing="8">THE MIST ISLES</text><text x="460" y="701" font-size="13" letter-spacing="4" opacity=".6">每一处未知，都有一个故事</text></g>' : ''}</svg>`;
}
const linkedTypes = ['map', 'canvas', 'timeline', 'tree', 'note', ...embeddedKinds];
const propertyTypes = [
  ['text', 'text', '文本'], ['number', 'number', '数字'], ['select', 'down', '选择'], ['date', 'calendar', '日期'],
  ['item', 'bag', '物品'], ['lore', 'book', '传闻'], ['event', 'calendar', '事件'], ['ecology', 'leaf', '生态学'],
  ['faction', 'users', '派系'], ['species', 'dna', '物种'], ['place', 'pin', '地点'], ['character', 'user', '角色'],
  ['entry-pool', 'book', '词条池']
];
const coreFields = {
  aliases: { label: '别名', icon: 'link' },
  summary: { label: '简介', icon: 'text' },
  tags: { label: '标签', icon: 'tag' },
};
const visibleCoreFields = doc => Object.entries(coreFields).filter(([key]) => !doc.removedCardFields?.includes(key));
const coreFieldValue = (doc, key) => key === 'tags' ? formatCardTags(splitCardTags(doc.tags ?? '')) : doc[key];
const propertyCategories = { item: '物品', lore: '传闻', event: '事件', ecology: '生态学', faction: '派系', species: '物种', place: '地点', character: '角色' };
export function cardPropertyRows(doc, docs, includePools = true) {
  const pools = includePools ? poolDocuments(docs) : null;
  return (doc.properties || []).flatMap(property => {
    if (property.type === 'entry-pool') {
      const type = pools && resolvePoolType(property, pools);
      if (!type) return [];
      const names = selectedPoolEntries(type, property.entryIds).map(entry => entry.name);
      return names.length ? [{ key: type.name, value: names.join('、') }] : [];
    }
    const key = String(property.key).trim();
    const value = String(property.value);
    if (!key || !value.trim()) return [];
    return [{ key, value: Object.hasOwn(propertyCategories, property.type)
      ? docs.find(item => item.kind === 'card' && item.id === property.value)?.title || '引用已删除'
      : value }];
  });
}
function propertyMenu(doc) {
  const choices = (items, label) => `<span class="property-menu-label">${label}</span><div class="property-menu-grid">${items.map(([type, ico, name]) => `<button data-property-type="${type}">${type === 'number' ? '<b>#</b>' : icon(ico)}<span>${name}</span>${propertyCategories[type] ? icon('chevron') : ''}</button>`).join('')}</div>`;
  return `<div class="property-menu" data-property-menu hidden><div class="property-menu-title">${icon('more')}<span>属性类型</span></div>${choices([...propertyTypes.slice(0, 4), ...(doc.removedCardFields || []).map(key => [key, coreFields[key].icon, coreFields[key].label])], '类型')}${choices(propertyTypes.slice(4), '引用')}</div>`;
}
function propertyEditor(property, state) {
  const type = property.type || 'text';
  const typeInfo = propertyTypes.find(item => item[0] === type) || propertyTypes[0];
  let value;
  if (propertyCategories[type]) {
    const options = state.docs.filter(item => item.kind === 'card' && item.category === propertyCategories[type]);
    const outsideCategory = property.value && !options.some(item => item.id === property.value);
    const reference = state.docs.find(item => item.kind === 'card' && item.id === property.value);
    const select = `<select data-property-value="${property.id}" data-reference-select aria-label="${reference ? '更换' : '选择'}${propertyCategories[type]}引用" ${reference ? 'title="更换引用"' : ''}>
      <button type="button">${reference ? '' : '<selectedcontent></selectedcontent>'}</button>
      <option value="">${reference ? '清除引用' : `选择${propertyCategories[type]}…`}</option>
      ${outsideCategory ? `<option value="${h(property.value)}" selected>${reference ? `${h(reference.title)}（${h(reference.category)}）` : '引用已删除'}</option>` : ''}
      ${options.map(item => `<option value="${item.id}" ${item.id === property.value ? 'selected' : ''}>${h(item.title)}</option>`).join('')}</select>`;
    value = reference ? `<div class="property-reference">
      <button type="button" class="property-reference-link" data-preview-reference="${property.id}" aria-pressed="false"
        aria-label="并排查看 ${h(reference.title)}" title="${h(reference.title)}"><span>${h(reference.title)}</span></button>${select}</div>` : select;
  } else if (type === 'select') {
    const options = property.options?.length ? property.options : ['是', '否', '未知'];
    value = `<select data-property-value="${property.id}" aria-label="属性值"><button type="button"><selectedcontent></selectedcontent></button><option value="">请选择…</option>${options.map(option => `<option ${option === property.value ? 'selected' : ''}>${h(option)}</option>`).join('')}</select>`;
  } else if (type === 'text') {
    value = `<textarea data-property-value="${property.id}" aria-label="属性值" rows="1" placeholder="值">${h(property.value)}</textarea>`;
  } else {
    value = `<input data-property-value="${property.id}" aria-label="属性值" type="${type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'}" value="${h(property.value)}" placeholder="${type === 'date' ? '' : '值'}">`;
  }
  return `<div class="property-row"><span class="property-type" title="${h(typeInfo[2])}">${type === 'number' ? '<b>#</b>' : icon(typeInfo[1])}</span><textarea data-property-key="${property.id}" aria-label="属性名称" rows="1" placeholder="属性名称">${h(property.key)}</textarea>${value}<button class="icon-button" data-remove-property="${property.id}" aria-label="删除属性">${icon('close')}</button></div>`;
}
function corePropertyEditor(doc, key, field) {
  const input = key === 'tags'
    ? `<input data-core="tags" aria-label="${field.label}" value="${h(coreFieldValue(doc, key))}" placeholder="用 # 分隔，如 #李家 #苏家" list="card-tags-${doc.id}">`
    : `<textarea data-core="${key}" aria-label="${field.label}" rows="1" placeholder="添加${field.label}">${h(doc[key])}</textarea>`;
  return `<div class="property-row"><span class="property-type" aria-hidden="true">${icon(field.icon)}</span>
    <span class="core-property-label">${field.label}</span>${input}
    <button type="button" class="icon-button" data-remove-core="${key}" aria-label="删除${field.label}">${icon('close')}</button></div>`;
}

function modulePreview(module, readOnly = false) {
  if (module.type === 'text') return readOnly
    ? `<p class="card-read-text">${h(module.content)}</p>`
    : `<div class="module-text"><textarea aria-label="模块正文" data-module-content="${module.id}" placeholder="写下这个模块的内容…" spellcheck="false">${h(module.content)}</textarea></div>`;
  if (module.type === 'media') {
    const media = module.mime.startsWith('image/') ? `<img src="${h(module.data)}" alt="${h(module.title || module.name)}">` : module.mime.startsWith('audio/') ? `<audio controls preload="metadata" src="${h(module.data)}"></audio>` : `<video controls preload="metadata" src="${h(module.data)}"></video>`;
    return `<div class="module-media ${module.mime.split('/')[0]}">${media}<small>${h(module.name)}</small></div>`;
  }
}

function moduleOrderActions(module,index,count) {
  return `<button type="button" data-module-move="${module.id}" data-direction="-1" aria-label="上移模块" title="上移模块" ${index === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" data-module-move="${module.id}" data-direction="1" aria-label="下移模块" title="下移模块" ${index === count-1 ? 'disabled' : ''}>↓</button>`;
}

function removeModuleAction(module) {
  return `<button type="button" data-remove-module="${module.id}" aria-label="移除模块" title="移除模块">${icon('trash')}</button>`;
}

function moduleHeading(module, index, count, headingClass, title, extraActions = '') {
  const grip = `<button type="button" draggable="true" data-module-grip aria-label="拖动模块，也可使用方向键调整"
    title="拖到左右并排，拖到上下另起一行">${icon('grip')}</button>`;
  return `<div class="${headingClass}" data-module-header ${module.titleHidden ? 'hidden' : ''}>
    ${title}
    <div class="module-actions">
      ${extraActions}
      ${moduleOrderActions(module,index,count)}
      <button type="button" data-hide-module-title aria-label="隐藏标题栏" title="隐藏标题栏">${icon('eyeOff')}</button>
      ${grip}
      ${removeModuleAction(module)}
    </div>
  </div>
  <div class="module-actions module-title-restore" ${module.titleHidden ? '' : 'hidden'}>
    <button type="button" data-show-module-title aria-label="显示标题栏" title="显示标题栏">${icon('eye')}</button>
    ${grip}
  </div>`;
}

function moduleSection(module, readOnly, heading, body, className = '') {
  const width = Number.isInteger(module.widthPercent) && module.widthPercent >= 1 && module.widthPercent <= 100
    ? `--module-width:${module.widthPercent}%;--module-grow:${module.widthPercent};` : '';
  const height = Number.isSafeInteger(module.heightPx) && module.heightPx > 0
    ? `--module-height:${module.heightPx}px;` : '';
  const label = h(module.title || '模块');
  return `<section class="card-section content-module${className}" data-content-module="${module.id}"
    ${height ? 'data-module-sized-height' : ''} style="${width}${height}">
    ${heading}<div class="module-content">${body}</div>
    ${readOnly ? '' : `<span class="module-resize-edge" data-module-edge="right" tabindex="0" role="slider" aria-label="${label}的宽度"></span>
      <span class="module-resize-edge" data-module-edge="bottom" tabindex="0" role="slider" aria-orientation="vertical" aria-label="${label}的高度"></span>
      <span class="module-resize-edge" data-module-edge="corner" aria-hidden="true"></span>`}
  </section>`;
}

function linkedModule(module,state,index,count,readOnly) {
  const linked = state.docs.find(item => item.id === module.docId && item.kind === module.type);
  const info = toolInfo[module.type];
  const title = h((module.title && module.title !== info.label ? module.title : linked?.title) || module.title || info.label);
  const embedded = linked && embeddedKinds.includes(module.type) && !readOnly;
  const summary = linked ? `打开${info.label}` : '关联文档已删除';
  const body = embedded ? renderEmbeddedTool(linked,state)
    : readOnly ? `<div class="module-link"><span class="module-link-icon">${icon(info.icon)}</span><strong>${h(linked ? info.label : summary)}</strong></div>`
    : `<button type="button" class="module-link" data-open-module="${module.docId}" ${linked ? '' : 'disabled'}>
      <span class="module-link-icon">${icon(info.icon)}</span><strong>${h(summary)}</strong>${icon('chevron')}</button>`;
  const heading = readOnly
    ? (module.titleHidden ? '' : `<div class="linked-module-header"><h2>${title}</h2></div>`)
    : moduleHeading(module, index, count, 'linked-module-header',
      `<input class="linked-module-title" data-module-title="${module.id}" value="${h(module.title === info.label && linked ? linked.title : module.title)}"
        aria-label="模块标题" placeholder="${title}">`,
      linked ? `<button type="button" data-open-module="${linked.id}" aria-label="打开原文档" title="打开原文档">${icon('expand')}</button>` : '');
  return moduleSection(module, readOnly, heading,
    `<div class="module-card linked-module-body${embedded ? ' embedded-module' : ''}">${body}</div>`, ' linked-module');
}

function contentModule(module, index, count, readOnly) {
  const heading = readOnly
    ? (module.title && !module.titleHidden ? `<h2>${h(module.title)}</h2>` : '')
    : moduleHeading(module, index, count, 'section-heading',
      `<input data-module-title="${module.id}" value="${h(module.title)}" aria-label="模块标题" placeholder="添加标题…">
      <span class="section-rule"></span>`);
  return moduleSection(module, readOnly, heading, modulePreview(module,readOnly), module.type === 'text' ? ' text-module' : '');
}

function cardEditor(doc, state, readOnly = false, includePools = true) {
  if (!readOnly) doc.modules ||= [];
  const modules = doc.modules || [];
  const tools = [['template','template','模板'],['text','text','文本'],['media','image','媒体'],['map','map','地图'],['canvas','grid','画布'],
    ['timeline','timeline','时间线'],['tree','tree','关系树'],['note','note','笔记'],
    ...embeddedKinds.map(kind => [kind, toolInfo[kind].icon, toolInfo[kind].label])];
  const type = doc.entryType || doc.category;
  const color = Object.hasOwn(TYPE_COLORS, type) ? TYPE_COLORS[type] : 'var(--field-border)';
  const typeLabel = doc.category === doc.subtype ? doc.category : `${doc.category} / ${doc.subtype}`;
  const typeIcon = state.categories.find(category => category.name === doc.category)?.icon || 'card';
  const cover = `<img src="${h(cardCover(doc))}" alt="${doc.image ? `${h(doc.title)}的封面` : '林间档案员示意立绘'}" ${readOnly ? 'data-reference-shared="avatar"' : ''}>`;
  const pools = poolDocuments(state.docs);
  const tagSuggestions = readOnly || doc.removedCardFields?.includes('tags') ? [] : uniqueCardTags(
    state.docs.filter(item => item.kind === 'card').flatMap(item => splitCardTags(item.tags ?? ''))
  );
  const readPoolFields = readOnly && includePools ? (doc.properties || []).filter(property => property.type === 'entry-pool')
    .map(property => renderPoolProperty(property, pools, true)).join('') : '';
  const readFields = readOnly ? [
    ...visibleCoreFields(doc).map(([key, field]) => ({ key: field.label, value: coreFieldValue(doc, key) })).filter(field => field.value),
    ...cardPropertyRows(doc, state.docs, false),
  ] : [];
  return `<div class="card-editor ${readOnly ? 'card-read-only' : ''}">
    <div class="card-hero">
      <div class="card-intro">
        <div class="card-heading">
          ${readOnly ? `<h1 class="card-name" data-reference-shared="name">${h(doc.title)}</h1>
          <span class="card-type-button" style="--type-color:${color}">${icon(typeIcon)}<span>${h(typeLabel)}</span></span>` : `
          <input class="card-name" data-card-title aria-label="卡片名称" maxlength="100" value="${h(doc.title)}" title="${h(doc.title)}">
          <button type="button" class="card-type-button" data-action="change-card-type" data-id="${doc.id}" aria-haspopup="dialog"
            aria-label="切换卡片类型，当前为 ${h(typeLabel)}" title="切换卡片类型 · ${h(typeLabel)}" style="--type-color:${color}">
            ${icon(typeIcon)}<span>${h(typeLabel)}</span>${icon('down')}
          </button>`}
        </div>
        ${readOnly ? `${readFields.length || readPoolFields ? `<dl class="properties">${readFields.map(field => `<div class="card-field"><dt>${h(field.key)}</dt><dd>${h(field.value)}</dd></div>`).join('')}${readPoolFields}</dl>` : ''}` : `
        ${doc.isTemplate ? `<div class="card-template-actions"><span>模板卡片</span><button type="button" class="button primary compact" data-save-template>${icon('check')}保存模板</button></div>` : ''}
        <div class="properties">${visibleCoreFields(doc).map(([key, field]) => corePropertyEditor(doc, key, field)).join('')}
          ${doc.properties.map(property => property.type === 'entry-pool'
            ? renderPoolProperty(property, pools) : propertyEditor(property, state)).join('')}</div>
        ${doc.removedCardFields?.includes('tags') ? '' : `<datalist id="card-tags-${doc.id}">${tagSuggestions.map(tag => `<option data-tag-name="${h(tag)}"></option>`).join('')}</datalist>`}
        <div class="property-add-wrap"><button class="text-button add-property" data-add-property aria-expanded="false">${icon('plus')}添加属性</button>${propertyMenu(doc)}</div>`}
      </div>
      ${readOnly ? `<div class="portrait">${cover}</div>` : `<label class="portrait ${doc.image ? 'has-image' : ''}" title="更换封面" aria-label="更换卡片封面">
        ${cover}
        <span class="portrait-action">${icon('image')}更换封面</span><input type="file" accept="image/*" data-card-image hidden>
      </label>`}
    </div>
    ${readOnly ? '' : `<div class="content-addbar">
      ${renderToolStrip(`more-card-modules-${doc.id}`, 'module-addbar', '添加内容', tools, kind => `data-add-module="${kind}"`)}
      <input type="file" accept="image/*,audio/*,video/*" data-module-file hidden>
    </div>`}
    <div class="card-sections">
      ${readOnly && doc.body ? `<section class="card-section"><p class="card-read-text">${h(doc.body)}</p></section>` : ''}
      ${doc.sections.map(section => readOnly ? `<section class="card-section"><h2>${h(section.title)}</h2><p class="card-read-text">${h(section.content)}</p></section>` : `<section class="card-section">
        <div class="section-heading"><input value="${h(section.title)}" data-section-title="${section.id}" aria-label="文本标题">
          <span class="section-rule"></span><button class="icon-button" data-remove-section="${section.id}" aria-label="删除文本">${icon('close')}</button>
        </div><textarea data-section="${section.id}" aria-label="${h(section.title)}" placeholder="在这里写下${h(section.title)}…" spellcheck="false">${h(section.content)}</textarea>
      </section>`).join('')}
      <div class="card-modules">
        ${moduleRows(modules).map(row => `<div class="card-module-row${row.length > 1 ? ' shared-module-row' : ''}">
          ${row.map(module => {
            const index = modules.indexOf(module);
            return linkedTypes.includes(module.type)
              ? linkedModule(module,state,index,modules.length,readOnly)
              : contentModule(module,index,modules.length,readOnly);
          }).join('')}
        </div>`).join('')}
      </div>
    </div>
  </div>`;
}

export function renderCardPreview(doc, state, { includePools = true } = {}) {
  return cardEditor(doc, state, true, includePools);
}

function noteEditor(doc) {
  doc.images ||= [];
  return `<div class="note-editor"><div class="note-paper"><input class="note-title" data-note-title value="${h(doc.title)}" aria-label="笔记标题" placeholder="未命名笔记"><textarea class="note-body" data-note-body aria-label="笔记正文" placeholder="开始写作…&#10;&#10;在这里记录角色片段、灵感、清单与尚未确定的设定。">${h(doc.body)}</textarea>${doc.images.length ? `<div class="note-gallery">${doc.images.map(item => `<figure><img src="${h(item.data)}" alt="${h(item.name)}"><figcaption>${h(item.name)}<button data-remove-note-image="${item.id}" aria-label="删除图片">${icon('close')}</button></figcaption></figure>`).join('')}</div>` : ''}<div class="note-toolbar"><span>${icon('pen')}纯文本笔记 · 自动保存</span><label>${icon('image')}插入图片<input type="file" accept="image/*" data-note-image hidden></label></div></div></div>`;
}
export function renderEditor(doc, state) {
  if (doc.kind === 'entry-pool') return renderEntryPool(doc);
  if (doc.kind === 'tree') return renderRelationTree(doc, state, portrait);
  if (embeddedKinds.includes(doc.kind)) return renderEmbeddedTool(doc, state);
  if (doc.kind === 'map') return renderMapEditor(doc, state, terrain);
  return ({ card: cardEditor, canvas: renderCanvas, timeline: renderTimeline, note: noteEditor })[doc.kind](doc, state);
}

async function imageData(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('请选择一个图片文件。');
  if (file.size > 8 * 1024 * 1024) throw new Error('图片需小于 8 MB。');
  const bitmap = await createImageBitmap(file);
  const factor = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width*factor)); canvas.height = Math.max(1, Math.round(bitmap.height*factor));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  return canvas.toDataURL('image/webp', .84);
}
async function mediaData(file) {
  if (!file || !/^(image|audio|video)\//.test(file.type)) throw new Error('请选择图片、音频或视频文件。');
  if (file.type.startsWith('image/')) return imageData(file);
  if (file.size > 3 * 1024 * 1024) throw new Error('音频或视频需小于 3 MB。');
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('无法读取这个媒体文件。')); reader.readAsDataURL(file); });
}
function addLinkedModule(kind, doc, ctx) {
  const inline = embeddedKinds.includes(kind);
  const existing = ctx.state.docs.filter(item => item.kind === kind &&
    (!inline || !doc.modules.some(module => module.docId === item.id)));
  const info = toolInfo[kind];
  ctx.showModal(`<header class="modal-header"><div>${icon(info.icon)}<h2>添加${h(info.label)}模块</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="module-picker"><button class="module-picker-new" data-new-linked>${icon('plus')}<span><strong>新建${h(info.label)}</strong><small>${inline ? '创建后在卡片中编辑' : '创建后关联到这张角色卡'}</small></span></button>${existing.length ? `<span class="small-label">或选择已有文档</span>${existing.map(item => `<button data-linked-doc="${item.id}">${icon(info.icon)}<span>${h(item.title)}</span>${icon('chevron')}</button>`).join('')}` : '<p>还没有可关联的文档。</p>'}</div>`, 'small-modal');
  const add = linked => {
    if (!linked) return;
    doc.modules.push({ id: uid(), type: kind, title: info.label, docId: linked.id });
    ctx.touch(doc);
    ctx.closeModal();
    ctx.render();
    if (inline) {
      const module = ctx.scope.querySelector(`[data-doc="${doc.id}"] [data-embedded-tool="${linked.id}"]`);
      module?.scrollIntoView({ block: 'nearest', container: 'nearest' });
      const focus = module?.querySelector('input:not(:disabled), button:not(:disabled), [tabindex="0"]') ??
        module?.parentElement.querySelector('[data-open-module]');
      focus?.focus({ preventScroll: true });
    }
    ctx.toast(`已关联「${linked.title}」。`);
  };
  ctx.scope.querySelectorAll('[data-linked-doc]').forEach(button => button.onclick = () => add(ctx.state.docs.find(item => item.id === button.dataset.linkedDoc)));
  ctx.scope.querySelector('[data-new-linked]').onclick = () => {
    const linked = createDocument(kind, { folderId: doc.folderId ?? ctx.state.activeFolder });
    ctx.state.docs.push(linked);
    add(linked);
    if (!inline) ctx.openDocument(linked.id);
  };
}
function chooseCardTemplate(doc, ctx) {
  const templates = ctx.state.docs.filter(item => item.kind === 'card' && item.isTemplate && item.id !== doc.id);
  ctx.showModal(`<header class="modal-header"><div>${icon('template')}<h2>选择卡片模板</h2></div>
    <button type="button" class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header>
    <div class="module-picker">
      ${templates.length ? templates.map(template => `<button type="button" data-choose-template="${template.id}">${icon('template')}<span>${h(template.title)}</span>${icon('chevron')}</button>`).join('') : '<p>还没有可用的模板。</p>'}
      <button type="button" class="module-picker-new" data-new-template>${icon('plus')}新建模板</button>
    </div>`, 'small-modal');
  ctx.scope.querySelector('[data-new-template]').onclick = () => ctx.createTemplate(doc.folderId ?? ctx.state.activeFolder);
  ctx.scope.querySelectorAll('[data-choose-template]').forEach(button => button.onclick = () => {
    const template = templates.find(item => item.id === button.dataset.chooseTemplate);
    if (!template) return;
    ctx.confirmDelete('替换卡片内容',
      `应用「${template.title}」将替换当前卡片的名称、类型、封面、属性、正文和模块。此操作无法撤销。`, () => {
        applyCardTemplate(ctx.state, doc, template);
        ctx.touch(doc);
        ctx.closeModal();
        ctx.openDocument(doc.id);
        void ctx.flush().then(ok => { if (ok) ctx.toast('已应用卡片模板。'); });
      });
  });
}
function bindCard(el, doc, ctx) {
  doc.modules ||= [];
  if(ctx.hasTimelineReturn){
    const back=document.createElement('button');
    back.type='button';
    back.className='button compact timeline-return-event';
    back.textContent='返回时间线事件';
    back.onclick=ctx.returnToTimeline;
    el.querySelector('.card-editor').prepend(back);
  }
  const cardTitle = el.querySelector('[data-card-title]');
  cardTitle.oninput = () => ctx.changeTitle(doc, cardTitle.value);
  cardTitle.onchange = () => { ctx.changeTitle(doc, cardTitle.value); cardTitle.value = doc.title; };
  const saveTemplate = el.querySelector('[data-save-template]');
  if (saveTemplate) saveTemplate.onclick = async () => {
    saveTemplate.disabled = true;
    try {
      if (await ctx.flush()) ctx.toast('模板已保存。');
    } finally {
      saveTemplate.disabled = false;
    }
  };
  el.querySelectorAll('[data-core]:not([data-core="tags"])').forEach(input => input.oninput = () => {
    doc[input.dataset.core] = input.value;
    ctx.touch(doc);
  });
  const tags = el.querySelector('[data-core="tags"]');
  if (tags) {
    const options = el.querySelectorAll('option[data-tag-name]');
    const updateSuggestions = () => {
      const lastPart = tags.value.split(cardTagSeparator).at(-1);
      const prefix = tags.value.slice(0, tags.value.length - lastPart.trimStart().length) || '#';
      for (const option of options) option.value = prefix + option.dataset.tagName;
    };
    updateSuggestions();
    tags.oninput = () => {
      updateSuggestions();
      doc.tags = tags.value;
      ctx.touch(doc);
    };
    tags.onchange = () => {
      doc.tags = formatCardTags(uniqueCardTags(splitCardTags(tags.value)));
      tags.value = doc.tags;
      ctx.touch(doc);
      updateSuggestions();
    };
  }
  el.querySelectorAll('[data-section]').forEach(input => { input.oninput = e => { doc.sections.find(s => s.id === input.dataset.section).content = e.target.value; ctx.touch(doc); }; });
  el.querySelectorAll('[data-section-title]').forEach(input => input.oninput = e => { doc.sections.find(s => s.id === input.dataset.sectionTitle).title = e.target.value; ctx.touch(doc); });
  el.querySelectorAll('[data-property-key]').forEach(input => input.oninput = e => { doc.properties.find(p => p.id === input.dataset.propertyKey).key = e.target.value; ctx.touch(doc); });
  el.querySelectorAll('[data-property-value]').forEach(input => {
    const property = doc.properties.find(p => p.id === input.dataset.propertyValue);
    const saveValue = () => { property.value = input.value; ctx.touch(doc); };
    if (!input.hasAttribute('data-reference-select')) {
      input.oninput = saveValue;
      return;
    }
    input.onchange = () => {
      saveValue();
      ctx.render();
      ctx.scope.querySelector(`[data-property-value="${property.id}"]`)?.focus({ preventScroll: true });
    };
  });
  el.querySelectorAll('[data-preview-reference]').forEach(button => {
    button.onclick = () => ctx.previewReference(button.dataset.previewReference);
  });
  el.querySelectorAll('[data-remove-core]').forEach(button => {
    button.onclick = () => {
      const key = button.dataset.removeCore;
      const label = coreFields[key].label;
      ctx.confirmDelete(`删除${label}`, `卡片中的${label}及其值会被清除。`, () => {
        (doc.removedCardFields ??= []).push(key);
        if (key === 'aliases') doc.aliases = '';
        else delete doc[key];
        ctx.touch(doc);
        ctx.render();
        ctx.scope.querySelector(`[data-doc="${doc.id}"] [data-add-property]`)?.focus();
      });
    };
  });
  el.querySelectorAll('[data-remove-property]').forEach(b => b.onclick = () => {
    ctx.confirmDelete('删除属性', '该属性及其值会从卡片移除。', () => {
      doc.properties = doc.properties.filter(p => p.id !== b.dataset.removeProperty);
      ctx.touch(doc);
      ctx.render();
    });
  });
  el.querySelectorAll('[data-remove-section]').forEach(b => b.onclick = () => {
    const s = doc.sections.find(s => s.id === b.dataset.removeSection);
    ctx.formModal('删除文本', `<p>确认删除「${h(s.title)}」及其中的内容？</p>`, () => { doc.sections = doc.sections.filter(item => item.id !== s.id); ctx.touch(doc); ctx.render(); }, '删除');
  });
  bindPoolProperties(el, doc, ctx);
  const propertyButton = el.querySelector('[data-add-property]'), propertyMenuEl = el.querySelector('[data-property-menu]');
  propertyButton.onclick = e => { e.stopPropagation(); propertyMenuEl.hidden = !propertyMenuEl.hidden; propertyButton.setAttribute('aria-expanded', String(!propertyMenuEl.hidden)); if (!propertyMenuEl.hidden && e.detail === 0) propertyMenuEl.querySelector('button').focus(); };
  propertyMenuEl.onclick = e => e.stopPropagation();
  const closePropertyMenu = () => { propertyMenuEl.hidden = true; propertyButton.setAttribute('aria-expanded', 'false'); };
  ctx.scope.addEventListener('click', closePropertyMenu, { signal: ctx.signal });
  propertyMenuEl.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); closePropertyMenu(); propertyButton.focus(); } };
  el.querySelectorAll('[data-property-type]').forEach(button => button.onclick = () => {
    const type = button.dataset.propertyType;
    if (Object.hasOwn(coreFields, type)) {
      doc.removedCardFields = doc.removedCardFields.filter(key => key !== type);
      ctx.touch(doc);
      ctx.render();
      ctx.scope.querySelector(`[data-doc="${doc.id}"] [data-core="${type}"]`)?.focus();
      return;
    }
    const id = uid();
    const add = options => {
      doc.properties.push({ id, type, key: propertyCategories[type] || '', value: '', ...(options ? { options } : {}) });
      ctx.touch(doc); ctx.render();
      ctx.scope.querySelector(`[data-property-key="${id}"]`)?.focus();
    };
    if (type === 'entry-pool') {
      doc.properties.push({ id, type, key: '', value: '', poolId: '', poolTypeId: '', entryIds: [] });
      ctx.touch(doc);
      ctx.render();
      ctx.scope.querySelector(`[data-pool-property="${id}"] select`)?.focus();
    } else if (type === 'select') {
      closePropertyMenu();
      ctx.formModal('添加选择属性', '<label>选项（每行一个）<textarea name="options" rows="4" required>是&#10;否&#10;未知</textarea></label>', values => {
        const options = [...new Set(values.options.split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
        if (!options.length) return false;
        add(options);
      }, '添加');
    } else add();
  });
  el.querySelector('[data-card-image]').onchange = async e => { try { if (!e.target.files[0]) return; doc.image = await ctx.track(imageData(e.target.files[0])); ctx.touch(doc); ctx.render(); } catch (err) { ctx.toast(err.message); } };
  bindModuleResizing(el.querySelector('.card-sections'), doc, ctx);
  bindModuleLayout(el.querySelector('.card-modules'), doc, ctx);
  el.querySelectorAll('[data-module-content]').forEach(input => input.oninput = () => {
    doc.modules.find(item => item.id === input.dataset.moduleContent).content = input.value;
    ctx.touch(doc);
  });
  el.querySelectorAll('[data-module-title]').forEach(input => input.oninput = () => { doc.modules.find(item => item.id === input.dataset.moduleTitle).title = input.value; ctx.touch(doc); });
  el.querySelectorAll('[data-open-module]').forEach(button => button.onclick = () => ctx.openDocument(button.dataset.openModule));
  el.querySelectorAll('[data-hide-module-title],[data-show-module-title]').forEach(button => button.onclick = () => {
    const section = button.closest('[data-content-module]');
    const module = doc.modules.find(item => item.id === section.dataset.contentModule);
    const hide = button.hasAttribute('data-hide-module-title');
    const header = section.querySelector('[data-module-header]');
    const restore = section.querySelector('[data-show-module-title]');
    module.titleHidden = hide;
    header.hidden = hide;
    restore.closest('.module-title-restore').hidden = !hide;
    (hide ? restore : section.querySelector('[data-hide-module-title]')).focus({ preventScroll:true });
    ctx.touch(doc);
  });
  el.querySelectorAll('[data-module-move]').forEach(button => button.onclick = () => { if (!shiftModule(doc, button.dataset.moduleMove, Number(button.dataset.direction))) return; ctx.touch(doc); ctx.render(); });
  el.querySelectorAll('[data-remove-module]').forEach(button => button.onclick = () => { const module = doc.modules.find(item => item.id === button.dataset.removeModule); ctx.formModal('移除模块', `<p>确认从角色卡移除「${h(module.title || '未命名模块')}」？关联文档仍会保留在文档库中。</p>`, () => { doc.modules = doc.modules.filter(item => item.id !== module.id); ctx.touch(doc); ctx.render(); }, '移除'); });
  const fileInput = el.querySelector('[data-module-file]');
  fileInput.onchange = async e => { try { const file = e.target.files[0]; if (!file) return; const data = await ctx.track(mediaData(file)); doc.modules.push({ id: uid(), type: 'media', title: file.name.replace(/\.[^.]+$/,''), name: file.name, mime: file.type, data }); ctx.touch(doc); ctx.render(); ctx.toast('媒体已添加到角色卡。'); } catch (err) { ctx.toast(err.message); } };
  el.querySelectorAll('[data-add-module]').forEach(button => button.onclick = () => { const type = button.dataset.addModule; if (type === 'template') return chooseCardTemplate(doc, ctx); if (type === 'media') return fileInput.click(); if (type === 'text') { const id = uid(); doc.modules.push({ id, type, title: '新文本', content: '' }); ctx.touch(doc); ctx.render(); ctx.scope.querySelector(`[data-module-content="${id}"]`)?.focus(); return; } if (linkedTypes.includes(type)) addLinkedModule(type, doc, ctx); });
}

function bindNote(el, doc, ctx) {
  doc.images ||= [];
  const title = el.querySelector('[data-note-title]'), body = el.querySelector('[data-note-body]');
  const resize = () => { body.style.height = 'auto'; body.style.height = `${Math.max(360,body.scrollHeight)}px`; };
  resize();
  title.oninput = () => ctx.changeTitle(doc, title.value);
  title.onchange = () => { ctx.changeTitle(doc, title.value); title.value = doc.title; };
  body.oninput = () => { doc.body = body.value; resize(); ctx.touch(doc); };
  el.querySelector('[data-note-image]').onchange = async e => { try { const file = e.target.files[0]; if (!file) return; doc.images.push({ id: uid(), name: file.name, data: await ctx.track(imageData(file)) }); ctx.touch(doc); ctx.render(); } catch (err) { ctx.toast(err.message); } };
  el.querySelectorAll('[data-remove-note-image]').forEach(button => button.onclick = () => { ctx.confirmDelete('删除图片', '这张图片会从笔记中移除。', () => { doc.images = doc.images.filter(item => item.id !== button.dataset.removeNoteImage); ctx.touch(doc); ctx.render(); }); });
}
const refreshEmbeddedView = new WeakMap();

export function bindEditor(el, doc, ctx) {
  if (doc.kind === 'entry-pool') return bindEntryPool(el, doc, ctx);
  if (doc.kind === 'tree') return bindRelationTree(el, doc, ctx, portrait, imageData);
  if (doc.kind === 'map') bindMapEditor(el, doc, ctx, imageData);
  else if (!embeddedKinds.includes(doc.kind)) {
    ({ card: bindCard, canvas: bindCanvas, timeline: bindTimeline, note: bindNote })[doc.kind](el, doc, ctx);
  }
  for (const root of el.querySelectorAll('[data-embedded-tool]')) {
    const linked = ctx.state.docs.find(item => item.id === root.dataset.embeddedTool);
    if (linked.kind === 'model') {
      bindEmbeddedTool(root, linked, ctx);
      continue;
    }
    const tools = {
      ...ctx,
      touch(changed) {
        ctx.touch(changed);
        for (const peer of ctx.scope.querySelectorAll(`[data-embedded-tool="${changed.id}"]`)) {
          if (peer !== root) refreshEmbeddedView.get(peer)?.();
        }
      },
    };
    refreshEmbeddedView.set(root, () => refreshEmbeddedTool(root, linked, tools));
    bindEmbeddedTool(root, linked, tools);
  }
}
