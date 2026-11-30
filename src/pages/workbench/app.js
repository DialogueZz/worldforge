import { icon } from './icons.js';
import { initialState, createDocument, openDocument, closeDocument, searchableText, toolInfo, uid } from './store.js';
import { validateWorkbench } from '../../../electron/workbench-model';
import { prunePoolReferences } from '../../../electron/entry-pool-model';
import { renderEditor, bindEditor, cardCover, renderCardPreview } from './editors.js';
import { setCanvasDocumentDrag } from './canvas.js';
import { bindToolStrips, renderToolStrip } from './tool-overflow.js';
import forest from './art/forest.webp';
import lake from './art/lake.webp';
import maples from './art/maples.webp';
import snow from './art/snow.webp';
import peaks from './art/peaks.webp';
import { mountAmbientRadio } from '../ambient/radio';
import { createInkSwitchButton } from '../../components/InkSwitch/createInkSwitchButton';
import { renderTimelineControls } from './timeline.js';
import { clearTimelineHistory, removeTimeline } from './timeline-model.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const subtypeIcons = {
  传说: 'note', 魔法系统: 'spark', 宗教: 'sun', 历史: 'clock',
  城市: 'building', 建筑: 'home', 地标: 'flag', 主角: 'user', 配角: 'users',
  神明: 'spark', 国家: 'flag', 家族: 'tree', 节日: 'calendar', 武器: 'shield', 遗物: 'spark',
};
const creationKinds = [...Object.entries(toolInfo), ['template', { label: '模板', icon: 'template' }]];
const backgroundPreference = 'worldforge.setting-background';
const backgrounds = {
  theme: { name: '跟随配色' },
  forest: { name: '森林', image: forest },
  lake: { name: '暮色湖面', image: lake },
  maples: { name: '红枫林', image: maples },
  snow: { name: '雪原', image: snow },
  peaks: { name: '高峰', image: peaks },
};

function readBackground() {
  try {
    const id = localStorage.getItem(backgroundPreference);
    if (Object.hasOwn(backgrounds, id)) return id;
  } catch {}
  return 'theme';
}

export function mountWorkbench(scope, options) {
const state = options.state ?? { ...initialState(options.worldName), docs: options.docs };
if (options.importedLegacyIds?.length) (state.timelineData??={}).importedLegacyIds=options.importedLegacyIds;
let background = readBackground();
let revision = options.revision;
let query = '', pickerCategory = state.categories[0].id;
const narrowLayout = matchMedia('(max-width: 620px)');
const editorScroll = new Map();
const timelineReturns = new Map();
const splitPairs = new Map();
const selectedDocuments = new Set();
let documentMenu, referencePreview;
let mobileTreeOpen = false;
let saveTimer, toastTimer, returnFocus, stopped = false;
let changed = 0, saved = 0, saving = null, error = '';
let savedCards = new Set(state.docs.filter(doc => doc.kind === 'card').map(doc => doc.id));
let panelLifetime, unmountRadio;
const attachments = new Set();
const root = scope.querySelector('#app');
const modalRoot = scope.querySelector('#modal-root');
const toastRoot = scope.querySelector('#toast-root');
const lifetime = new AbortController();

scope.addEventListener('keydown', event => {
  const input = event.target.matches?.('label[tabindex]') && event.target.querySelector('input[type=file]');
  if (input && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    input.click();
  }
}, { signal: lifetime.signal });

function labelUploads(container) {
  for (const input of container.querySelectorAll('label input[type=file]')) {
    const label = input.closest('label');
    label.tabIndex = 0;
    label.setAttribute('role', 'button');
  }
}

function paintStatus() {
  const label = scope.querySelector('#save-label');
  if (!label) return;
  label.textContent = error ? '保存失败 · 重试' : '';
  label.title = error;
  label.classList.toggle('save-failed', Boolean(error));
  label.disabled = !error;
  label.hidden = !error;
}

async function flush() {
  while (attachments.size) await Promise.allSettled([...attachments]);
  clearTimeout(saveTimer);
  if (saving) return saving;
  if (changed === saved) return true;
  saving = (async () => {
    try {
      while (changed !== saved) {
        const current = changed;
        const snapshot = structuredClone(state);
        const cards = new Set(snapshot.docs.filter(doc => doc.kind === 'card').map(doc => doc.id));
        revision = await options.save(revision, snapshot, [...savedCards].filter(id => !cards.has(id)));
        savedCards = cards;
        saved = current;
      }
      if (error) toast('重试成功，内容已保存。');
      error = '';
      return true;
    } catch (cause) {
      error = String(cause.message || cause);
      toast('无法保存工作台。编辑内容已保留，可以重试或导出备份。', 4500);
      return false;
    } finally {
      saving = null;
      paintStatus();
    }
  })();
  return saving;
}

function track(promise) {
  attachments.add(promise);
  promise.then(() => attachments.delete(promise), () => attachments.delete(promise));
  return promise;
}

function confirmDelete(title, detail, remove) {
  formModal(title, `<p>${escape(detail)}</p>`, remove, title);
  modalRoot.querySelector('button[type="submit"]').classList.replace('primary', 'danger');
  modalRoot.querySelector('[data-cancel]').focus();
}

const settingThemes = {
  pine:{ name:'森林毛玻璃', color:'#798653' }, violet:{ name:'暮紫', color:'#cdb9ec' },
  ocean:{ name:'深海', color:'#9fc9e8' }, amber:{ name:'琥珀', color:'#e5c48d' },
};

function rememberWorkspace() {
  const active = state.workspaces.find(item => item.id === state.activeWorkspaceId);
  if (!active) return;
  active.openIds = [...state.openIds];
  active.activeDocId = state.activeDocId;
}

function setWorkspace(id) {
  const target = state.workspaces.find(item => item.id === id);
  if (!target || target.id === state.activeWorkspaceId) return;
  referencePreview = null;
  rememberWorkspace();
  state.activeWorkspaceId = target.id;
  state.openIds = [...target.openIds];
  state.activeDocId = target.activeDocId;
  persist();
  render();
  focusTab(state.activeDocId);
}

function workspaceDialog(create) {
  if (create && state.workspaces.length >= 20) return toast('一个世界最多可创建 20 个工作区。');
  const current = state.workspaces.find(item => item.id === state.activeWorkspaceId);
  const extra = create
    ? '<label class="workspace-copy"><input type="checkbox" name="copy">带入当前打开的文档</label>'
    : state.workspaces.length > 1 ? '<button type="button" class="button danger" data-remove-workspace>删除组合</button>' : '';
  formModal(create ? '新建工作区组合' : '管理工作区组合', labelField('组合名称','name','例如：北港人物') + extra, values => {
    const name = values.name.trim().slice(0,40);
    if (!name) return false;
    if (create) {
      const id = uid();
      state.workspaces.push({ id,name,openIds:values.copy ? [...state.openIds] : [],activeDocId:values.copy ? state.activeDocId : null });
      setWorkspace(id);
    } else {
      current.name = name;
      persist();
      render();
    }
  }, create ? '创建' : '保存', {name:create ? '' : current.name});
  const name = modalRoot.querySelector('input[name="name"]');
  if (name) name.maxLength = 40;
  const remove = modalRoot.querySelector('[data-remove-workspace]');
  if (remove) remove.onclick = () => confirmDelete('删除工作区组合', '此组合的标签排列将移除，文档仍可从文档树打开。', () => {
    const next = state.workspaces.find(item => item.id !== current.id);
    state.workspaces = state.workspaces.filter(item => item.id !== current.id);
    setWorkspace(next.id);
  });
}

function appearanceDialog() {
  showModal(`<header class="modal-header"><div>${icon('spark')}<h2>设定配色</h2></div>
    <button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header>
    <div class="setting-theme-menu">${Object.entries(settingThemes).map(([id,item]) => `<button data-setting-color="${id}" aria-pressed="${id === state.appearance}">
      <span style="--swatch:${item.color}"></span>${item.name}</button>`).join('')}</div>`, 'small-modal');
  modalRoot.querySelectorAll('[data-setting-color]').forEach(button => {
    button.onclick = () => {
      state.appearance = button.dataset.settingColor;
      scope.host.dataset.settingTheme = state.appearance;
      applyBackground();
      persist();
      for (const choice of modalRoot.querySelectorAll('[data-setting-color]')) choice.setAttribute('aria-pressed',String(choice === button));
    };
  });
}

function applyBackground() {
  const item = backgrounds[background];
  const image = item.image ?? (state.appearance === 'pine' ? forest : null);
  options.onAppearance(state.appearance, image);
  const trigger = root.querySelector('[data-tools-more="background-picker"]');
  trigger.setAttribute('aria-label', `切换背景，当前为${item.name}`);
  for (const choice of root.querySelectorAll('[data-action="set-background"]')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.id === background));
  }
}

function backgroundPicker() {
  return `<button type="button" class="toolbar-icon" data-tools-more="background-picker" aria-controls="background-picker"
    aria-expanded="false" title="切换背景">${icon('image')}</button>
    <div id="background-picker" class="tools-overflow background-picker" popover="auto" role="group" aria-label="切换背景">
      ${Object.entries(backgrounds).map(([id, { name, image }]) => `<button type="button" data-action="set-background" data-id="${id}">
        <span class="background-preview" aria-hidden="true">${image ? `<img src="${image}" alt="">` : icon('spark')}</span>
        <span class="background-name">${name}${icon('check', 'background-check')}</span>
      </button>`).join('')}
    </div>`;
}

function persist() {
  if (stopped) return;
  rememberWorkspace();
  changed += 1;
  paintStatus();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 200);
}
function touch(doc) { doc.updatedAt = Date.now(); persist(); }
function toast(message, duration = 2000, undo) {
  if (stopped) return;
  clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast" role="status">${icon('check')}<span>${escape(message)}</span>
    ${undo ? '<button type="button" class="text-button" data-undo-notice>撤销</button>' : ''}</div>`;
  if (undo) toastRoot.querySelector('[data-undo-notice]').onclick = undo;
  toastTimer = setTimeout(() => toastRoot.replaceChildren(), duration);
}
function closeModal() {
  if (!modalRoot.children.length) return;
  modalRoot.replaceChildren();
  root.inert = false;
  if (returnFocus?.isConnected) returnFocus.focus();
  returnFocus = null;
}
function showModal(html, className = '') {
  if (stopped) return;
  closeDocumentMenu(true);
  root.querySelector('.tools-overflow:popover-open')?.hidePopover();
  if (!modalRoot.children.length) returnFocus = scope.activeElement;
  modalRoot.innerHTML = `<div class="modal-shade"><section class="modal ${className}" role="dialog" aria-modal="true" aria-label="${className === 'type-picker' ? '选择卡片类型' : '工作台对话框'}">${html}</section></div>`;
  const heading = modalRoot.querySelector('h2');
  if (heading) modalRoot.querySelector('[role="dialog"]').setAttribute('aria-label', heading.textContent);
  root.inert = true;
  modalRoot.querySelector('[data-close]')?.addEventListener('click', closeModal);
  modalRoot.querySelector('.modal-shade').addEventListener('click', e => { if (e.target.classList.contains('modal-shade')) closeModal(); });
  labelUploads(modalRoot);
  (modalRoot.querySelector('form input:not([hidden]), form textarea, form select') ?? modalRoot.querySelector('button'))?.focus();
}
function formModal(title, fields, submit, submitLabel = '创建', initial = {}) {
  showModal(`<header class="modal-header"><div>${icon('spark')}<h2>${escape(title)}</h2></div><button class="icon-button" data-close aria-label="关闭对话框">${icon('close')}</button></header><form class="dialog-form">${fields}<footer><button type="button" class="button subtle" data-cancel>取消</button><button class="button primary" type="submit">${escape(submitLabel)} ${icon('chevron')}</button></footer></form>`, 'small-modal');
  const form = modalRoot.querySelector('form');
  (form.querySelector('input:not([hidden]), textarea, select') ?? form.querySelector('button'))?.focus();
  for (const select of form.querySelectorAll('select')) select.setAttribute('aria-label', select.closest('label')?.firstChild?.textContent.trim() || '选项');
  for (const [name, value] of Object.entries(initial)) if (form.elements[name]) form.elements[name].value = value;
  form.querySelector('[data-cancel]').onclick = closeModal;
  form.onsubmit = e => { e.preventDefault(); const values = Object.fromEntries(new FormData(form)); if (submit(values) !== false) closeModal(); };
}
const labelField = (label, name, placeholder = '', required = true) => `<label>${escape(label)}<input name="${name}" placeholder="${escape(placeholder)}" ${required ? 'required' : ''} maxlength="100" autocomplete="off"></label>`;

function documentIcon(doc) {
  if (doc.isTemplate) return icon('template');
  return icon(doc.kind === 'card' ? state.categories.find(category => category.name === doc.category)?.icon || 'card' : toolInfo[doc.kind].icon);
}

function documentRow(doc, dragToCanvas) {
  const opened = state.activeDocId === doc.id;
  const selected = selectedDocuments.has(doc.id);
  const thumbnail = doc.kind === 'card' && (doc.image || doc.category === '角色')
    ? `<img src="${escape(cardCover(doc))}" alt="" loading="lazy">`
    : documentIcon(doc);
  return `<li class="doc-row ${opened ? 'opened' : ''} ${selected ? 'document-selected' : ''}" data-document-row="${doc.id}">
    <button class="doc-main" data-action="open" data-id="${doc.id}" ${dragToCanvas && !opened ? 'draggable="true"' : ''} ${opened ? 'aria-current="true"' : ''} title="${escape(doc.title)}">
      <span class="document-thumbnail" aria-hidden="true">${thumbnail}</span><span>${escape(doc.title)}</span>
    </button>
    ${doc.pinned ? `<span class="document-pin" role="img" aria-label="已置顶">${icon('pushpin')}</span>` : ''}
    ${selected ? `<button type="button" class="document-selection" data-action="document-selection" data-id="${doc.id}" aria-label="取消选择 ${escape(doc.title)}">${icon('checkedSquare')}</button>` : ''}
    <button class="row-menu" data-action="doc-menu" data-id="${doc.id}" aria-label="管理 ${escape(doc.title)}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>
  </li>`;
}

function folderRows(matches, row, selectedFolder, parentId = null) {
  return state.folders.filter(folder => (folder.parentId || null) === parentId).map(folder => {
    const children = folderRows(matches, row, selectedFolder, folder.id);
    const documents = matches.filter(doc => doc.folderId === folder.id);
    if (query.trim() && !documents.length && !children) return '';
    const visible = !folder.collapsed || Boolean(query.trim());
    return `<li class="folder"><div class="folder-heading ${selectedFolder === folder.id ? 'folder-selected' : ''}">
      <button class="folder-toggle" aria-expanded="${visible}" data-action="toggle-folder" data-id="${folder.id}" title="${escape(folder.name)}">
        ${icon('chevron', visible ? 'rotated' : '')}${icon('folder')}<span>${escape(folder.name)}</span>
      </button><button class="row-menu" data-action="folder-menu" data-id="${folder.id}" aria-label="管理文件夹 ${escape(folder.name)}">${icon('more')}</button>
    </div>${visible ? `<ul class="folder-contents">${children}${documents.map(row).join('')}${!documents.length && !children ? '<li class="folder-empty">空文件夹</li>' : ''}</ul>` : ''}</li>`;
  }).join('');
}

let lastSidebarDocument;
let lastSidebarFolder;

function renderSidebar() {
  const container = scope.querySelector('#sidebar-content');
  if (!container) return;
  closeDocumentMenu();
  const scroll = container.scrollTop;
  const search = query.trim().toLowerCase();
  const matches = state.docs.filter(doc => !search || searchableText(doc).includes(search))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const folders = new Set(state.folders.map(folder => folder.id));
  const active = state.docs.find(doc => doc.id === state.activeDocId);
  const selectedFolder = active ? active.folderId : state.activeFolder;
  if (active?.id !== lastSidebarDocument || active?.folderId !== lastSidebarFolder) {
    lastSidebarDocument = active?.id;
    lastSidebarFolder = active?.folderId;
    const visited = new Set();
    for (let id = active?.folderId; id && !visited.has(id);) {
      const folder = state.folders.find(item => item.id === id);
      if (!folder) break;
      visited.add(id);
      folder.collapsed = false;
      id = folder.parentId;
    }
  }
  const dragToCanvas = active?.kind === 'canvas';
  const row = doc => documentRow(doc, dragToCanvas);
  const rootRows = matches.filter(doc => !folders.has(doc.folderId)).map(row).join('');
  const rows = folderRows(matches, row, selectedFolder) + rootRows;
  container.innerHTML = rows ? `<ul class="document-tree">${rows}</ul>` : `<p class="sidebar-empty">${search ? '未找到匹配的文档' : '暂无文档'}</p>`;
  container.scrollTop = scroll;
}

function tab(doc) {
  const selected = state.activeDocId === doc.id;
  return `<div class="document-tab ${selected ? 'active' : ''}" role="presentation" data-tab-item="${doc.id}">
    <button type="button" id="tab-${doc.id}" class="document-tab-select" data-action="open" data-id="${doc.id}" role="tab"
      aria-selected="${selected}" aria-controls="document-editor-${doc.id}" aria-haspopup="menu" aria-expanded="false"
      tabindex="${selected ? '0' : '-1'}" title="${escape(doc.title)}">
      ${documentIcon(doc)}<span>${escape(doc.title)}</span>
    </button><button type="button" class="document-tab-close" data-action="close" data-id="${doc.id}" tabindex="${selected ? '0' : '-1'}"
      aria-label="关闭标签 ${escape(doc.title)}">${icon('close')}</button>
  </div>`;
}

function panel(doc) {
  const embeddedTitle = doc.kind === 'card' || doc.kind === 'note';
  return `<article class="document-panel module-card ${doc.kind}-panel" data-doc="${doc.id}" id="document-editor-${doc.id}"
    ${doc.id === state.activeDocId ? 'data-current' : ''} role="tabpanel" aria-labelledby="tab-${doc.id}">
    <header class="panel-header">
      ${embeddedTitle ? '' : `<div class="panel-title">${documentIcon(doc)}<input aria-label="文档名称" class="title-input"
        value="${escape(doc.title)}" maxlength="100" data-title="${doc.id}"></div>`}
      ${doc.kind === 'timeline' ? renderTimelineControls(doc) : ''}
      <div class="panel-controls"><button class="icon-button" data-action="doc-menu" data-id="${doc.id}" aria-label="文档选项" title="文档选项" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button></div>
    </header><div class="panel-body">${renderEditor(doc, state)}</div>
  </article>`;
}

function referencePanel(doc) {
  return `<aside class="document-panel module-card card-panel reference-preview-panel" aria-label="引用卡片">
    <header class="panel-header"><div class="panel-controls">
      <button type="button" class="icon-button" data-action="close-reference" aria-label="关闭引用卡片" title="关闭引用卡片">${icon('close')}</button>
    </div></header>
    <div class="panel-body">${renderCardPreview(doc, state, { includePools: false })}</div>
  </aside>`;
}

function closeReferencePreview() {
  const { propertyId } = referencePreview;
  referencePreview = null;
  render();
  root.querySelector(`[data-preview-reference="${propertyId}"]`)?.focus({ preventScroll: true });
}

function welcome() {
  return `<section class="welcome module-card"><div class="welcome-emblem">${icon('leaf')}</div>
    <h2>尚未打开文档</h2><p>从左侧文档树选择一项，或新建文档。</p>
    <button class="button primary" data-action="create-menu">${icon('plus')}新建文档</button>
  </section>`;
}

function splitPair() {
  const pair = splitPairs.get(state.activeWorkspaceId);
  if (!pair?.includes(state.activeDocId) || !pair.every(id => state.openIds.includes(id))) return null;
  return pair;
}

function displayPair(left, right) {
  referencePreview = null;
  splitPairs.set(state.activeWorkspaceId, [left, right]);
  openDocument(state, left);
  openDocument(state, right);
  mobileTreeOpen = false;
  persist();
  render();
  focusTab(right, true);
}

function chooseSplit(doc) {
  const choices = state.docs.filter(item => item.id !== doc.id);
  if (!choices.length) return;
  showModal(`<header class="modal-header"><div>${icon('split')}<h2>选择并排文档</h2></div>
    <button type="button" class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header>
    <div class="split-choice-list menu-options">${choices.map(item => `<button type="button" data-split-id="${item.id}">
      ${documentIcon(item)}<span>${escape(item.title)}</span></button>`).join('')}</div>`, 'small-modal');
  modalRoot.querySelectorAll('[data-split-id]').forEach(button => {
    button.onclick = () => { closeModal(); displayPair(doc.id, button.dataset.splitId); };
  });
}

function openBeside(doc) {
  const active = state.docs.find(item => item.id === state.activeDocId);
  if (active && active.id !== doc.id) displayPair(active.id, doc.id);
  else chooseSplit(doc);
}

function closeWorkspacePicker(restoreFocus = false) {
  const picker = scope.querySelector('#workspace-picker');
  if (!picker || picker.hidden) return;
  picker.hidden = true;
  const trigger = scope.querySelector('[data-action="workspace-picker"]');
  trigger.setAttribute('aria-expanded','false');
  if (restoreFocus) trigger.focus();
}

function toggleWorkspacePicker(trigger, keyboard) {
  const picker = scope.querySelector('#workspace-picker');
  if (!picker.hidden) return closeWorkspacePicker(keyboard);
  picker.hidden = false;
  trigger.setAttribute('aria-expanded','true');
  if (keyboard) picker.querySelector('[aria-pressed="true"]')?.focus();
}

function workspacePicker() {
  const current = state.workspaces.find(item => item.id === state.activeWorkspaceId);
  return `<div class="workspace-selector">
    <button class="world-return" data-action="workspace-picker" aria-label="${escape(state.worldName)}，工作区 ${escape(current.name)}"
      title="${escape(state.worldName)} · ${escape(current.name)}" aria-expanded="false" aria-controls="workspace-picker">
      <img class="world-emblem" src="${escape(options.worldArtwork)}" alt="">
      <span class="project-name">${escape(state.worldName)}</span><span class="workspace-current">${escape(current.name)}</span>
      <span class="workspace-arrow">${icon('down')}</span>
    </button>
    <div class="workspace-picker" id="workspace-picker" aria-label="项目与工作区" hidden>
      <button data-action="home" class="workspace-picker-home">${icon('globe')}返回我的世界</button>
      <div class="workspace-picker-list" role="group" aria-label="工作区组合">
        ${state.workspaces.map(item => `<button data-action="workspace" data-id="${item.id}" aria-pressed="${item.id === current.id}">
          ${icon(item.id === current.id ? 'check' : 'grid')}<span>${escape(item.name)}</span><small>${item.openIds.length}</small></button>`).join('')}
      </div>
      <button data-action="new-workspace">${icon('plus')}新建工作区组合</button>
      <button data-action="manage-workspace">${icon('more')}管理当前工作区</button>
      <div class="workspace-picker-compact">
        <button data-action="backup">${icon('download')}导入与导出备份</button>
        <button data-action="appearance">${icon('spark')}设定配色</button>
        <button data-action="help">${icon('help')}使用指南</button>
      </div>
    </div>
  </div>`;
}

function windowButtons() {
  const buttons = [['minimize','最小化','minus'],['maximize','最大化或还原','square'],['close','关闭窗口','close']];
  return `<div class="window-controls" role="group" aria-label="窗口控制">${buttons.map(([action,label,glyph]) =>
    `<button type="button" class="window-button window-${action}" data-action="window" data-kind="${action}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`).join('')}</div>`;
}

function render() {
  if (stopped) return;
  unmountRadio?.();
  closeDocumentMenu();
  for (const previous of root.querySelectorAll('[data-doc]')) {
    editorScroll.set(previous.dataset.doc, previous.querySelector('.panel-body').scrollTop);
  }
  const treeScroll = scope.querySelector('#sidebar-content')?.scrollTop ?? 0;
  const tabScroll = scope.querySelector('.document-tabs')?.scrollLeft ?? 0;
  panelLifetime?.abort();
  panelLifetime = new AbortController();
  const doc = state.docs.find(item => item.id === state.activeDocId);
  const reference = referencePreview && doc?.id === referencePreview.sourceId
    ? doc.properties.find(property => property.id === referencePreview.propertyId)
    : null;
  const previewCard = reference && state.docs.find(item => item.kind === 'card' && item.id === reference.value);
  if (!previewCard) referencePreview = null;
  const pair = previewCard ? null : splitPair();
  const split = Boolean(pair || previewCard);
  const displayed = pair ? pair.map(id => state.docs.find(item => item.id === id)).filter(Boolean) : doc ? [doc] : [];
  scope.host.dataset.settingTheme = state.appearance;
  const treeOpen = narrowLayout.matches ? mobileTreeOpen : state.sidebarOpen;
  const creationTools = creationKinds.map(([kind, info]) => [kind, info.icon, `新建${info.label}`]);
  root.innerHTML = `<header class="workbench-toolbar module-toolbar">
    <div class="workbench-toolbar-navigation">
      <button type="button" class="toolbar-icon workspace-home-button" data-action="home" aria-label="返回首页" title="返回首页">${icon('home')}</button>
      ${workspacePicker()}
      <button type="button" class="toolbar-icon" data-action="toggle-sidebar" aria-label="${treeOpen ? '收起文档树' : '打开文档树'}"
        aria-expanded="${treeOpen}" aria-controls="document-sidebar" title="${treeOpen ? '收起文档树' : '打开文档树'}">${icon('sidebar')}</button>
    </div>
    <div class="document-tabs" role="tablist" aria-label="已打开的文档">${state.openIds.map(id => state.docs.find(item => item.id === id)).filter(Boolean).map(tab).join('')}</div>
    <button type="button" class="toolbar-icon toolbar-new" data-action="create-menu" aria-label="新建文档" title="新建文档 (N)">${icon('plus')}</button>
    <div class="titlebar-drag" aria-hidden="true"></div>
    <div class="workbench-toolbar-actions" aria-label="设定工具" role="group">
      <button type="button" class="toolbar-icon toolbar-extra" data-action="help" aria-label="使用指南" title="使用指南">${icon('help')}</button>
      <button type="button" class="toolbar-icon toolbar-extra" data-action="backup" aria-label="导入与导出备份" title="导入与导出备份">${icon('download')}</button>
      <button type="button" class="toolbar-icon toolbar-extra" data-action="appearance" aria-label="设定配色" title="设定配色">${icon('spark')}</button>
      <button type="button" id="save-label" class="text-button" data-action="retry" aria-live="polite" hidden disabled></button>
      ${backgroundPicker()}
      <div class="ambient-radio" data-ambient-radio></div>
      ${doc && (state.docs.length > 1 || split)
        ? `<button type="button" class="toolbar-icon" data-action="split-cards" aria-pressed="${split}"
          aria-label="${split ? '结束并排' : '并排显示文档'}" title="${split ? '结束并排' : '并排显示文档'}">${icon('split')}</button>` : ''}
      <span data-ink-entry></span>
    </div>
    ${windowButtons()}
  </header>
  <div class="app-layout module-columns ${treeOpen ? '' : 'sidebar-hidden'}" data-document-layout="${split ? 'split' : doc ? 'single' : 'empty'}">
    <aside class="sidebar module-card" id="document-sidebar" aria-label="文档树">
      <div class="sidebar-top">
        <div class="search-box">${icon('search')}<input id="document-search" aria-label="搜索文档" placeholder="搜索文档…" value="${escape(query)}"></div>
        <button class="icon-button" data-action="new-folder" aria-label="新建文件夹" title="新建文件夹">${icon('folderPlus')}</button>
        <button class="icon-button" data-action="toggle-sidebar" aria-label="收起文档树" aria-expanded="true" aria-controls="document-sidebar" title="收起文档树">${icon('sidebar')}</button>
      </div>
      <nav id="sidebar-content" class="sidebar-content" aria-label="文件夹与文档"></nav>
      <div class="sidebar-bottom">
        ${renderToolStrip('more-documents', 'creation-tools', '新建文档', creationTools, kind => `data-action="create" data-kind="${kind}"`, true)}
      </div>
    </aside>
    <section class="workspace" aria-label="当前文档">
      ${displayed.length ? `<div class="workspace-documents" ${split ? 'data-split' : ''}>${displayed.map(panel).join('')}${previewCard ? referencePanel(previewCard) : ''}</div>` : welcome()}
    </section>
  </div>`;

  applyBackground();
  root.querySelector('[data-ink-entry]').replaceWith(createInkSwitchButton('writing', options.onWriting));
  unmountRadio = mountAmbientRadio(root.querySelector('[data-ambient-radio]'));
  const tabs = scope.querySelector('.document-tabs');
  tabs.scrollLeft = tabScroll;
  tabs.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey && tabs.scrollWidth > tabs.clientWidth && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault();
      tabs.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    }
  }, { passive:false });
  paintStatus();
  labelUploads(root);
  bindToolStrips(root);
  renderSidebar();
  scope.querySelector('#sidebar-content').scrollTop = treeScroll;
  scope.querySelector('#document-search').addEventListener('input', event => { query = event.target.value; renderSidebar(); });
  for (const item of displayed) bindPanel(item);
  if (referencePreview) root.querySelector(`[data-preview-reference="${referencePreview.propertyId}"]`)?.setAttribute('aria-pressed', 'true');
}

function bindPanel(doc) {
  const activePanel = root.querySelector(`[data-doc="${doc.id}"]`);
  const title = activePanel.querySelector('[data-title]');
  if (title) {
    title.oninput = () => changeTitle(doc, title.value);
    title.onchange = () => { changeTitle(doc, title.value); title.value = doc.title; };
  }
  bindEditor(activePanel, doc, {
    state, scope, signal: panelLifetime.signal, track, labelUploads, confirmDelete, touch, render, toast,
    formModal, showModal, closeModal, labelField, changeTitle, openDocument: showDocument, openCard: showDocument, flush,
    previewReference(propertyId) {
      if (referencePreview?.propertyId === propertyId) return closeReferencePreview();
      referencePreview = { sourceId: doc.id, propertyId };
      render();
      root.querySelector('[data-action="close-reference"]')?.focus({ preventScroll: true });
    },
    loadChapters: options.loadChapters,
    createMap: () => createNew('map'),
    openCardFromTimeline(cardId, timelineId, eventId) {
      timelineReturns.set(cardId,{timelineId,eventId});
      const alreadyVisible = splitPair()?.includes(cardId);
      showDocument(cardId,true);
      if(alreadyVisible){render();focusTab(cardId,true);}
    },
    hasTimelineReturn: timelineReturns.has(doc.id),
    returnToTimeline: () => {
      const back=timelineReturns.get(doc.id);
      if(!back)return;
      showDocument(back.timelineId,true);
      root.querySelector(`[data-doc="${back.timelineId}"]`)?.dispatchEvent(new CustomEvent('timeline-open-event', {detail:back}));
    },
    refreshTimelines(origin) {
      for (const panel of root.querySelectorAll('.timeline-panel')) if (panel !== origin) panel.dispatchEvent(new Event('timeline-refresh'));
    },
    createTemplate: folderId => createKind('template', folderId),
  });
  activePanel.querySelector('.panel-body').scrollTop = editorScroll.get(doc.id) || 0;
}

function changeTitle(doc, value) {
  const title = value.trim() || toolInfo[doc.kind].title;
  if (doc.title === title) return;
  doc.title = title;
  const current = scope.querySelector(`[data-tab-item="${doc.id}"]`);
  if (current) {
    const trigger = current.querySelector('[role="tab"]');
    trigger.title = title;
    trigger.querySelector('span').textContent = title;
    current.querySelector('.document-tab-close').setAttribute('aria-label', `关闭标签 ${title}`);
  }
  const image = scope.querySelector(`[data-doc="${doc.id}"] .portrait img`);
  if (image && doc.image) image.alt = `${title}的封面`;
  const cardTitle = scope.querySelector(`[data-doc="${doc.id}"] [data-card-title]`);
  if (cardTitle) cardTitle.title = title;
  touch(doc);
  renderSidebar();
}

function focusTab(id, focus = false) {
  const trigger = id && scope.querySelector(`#tab-${id}`);
  if (trigger) {
    trigger.closest('.document-tab').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) trigger.focus({ preventScroll: true });
  } else if (focus) {
    const create = scope.querySelector('.workbench-toolbar .toolbar-new');
    if (create?.getClientRects().length) create.focus();
    else scope.querySelector('[data-action="workspace-picker"]')?.focus();
  }
}

function showDocument(id, focus = false, replaceCurrent = false) {
  const doc = state.docs.find(item => item.id === id);
  if (!doc) return;
  const pair = splitPair();
  if (referencePreview && id !== state.activeDocId) {
    referencePreview = null;
    if (pair?.includes(id)) {
      activatePanel(id);
      render();
      focusTab(id, focus);
      return;
    }
  }
  if (pair?.includes(id) && !mobileTreeOpen) {
    activatePanel(id);
    focusTab(id, focus);
    return;
  }
  if (state.activeDocId !== id) {
    if (replaceCurrent && state.activeDocId && !state.openIds.includes(id)) {
      const index = state.openIds.indexOf(state.activeDocId);
      if (index !== -1) state.openIds.splice(index, 1, id);
    }
    if (pair && !pair.includes(id)) {
      splitPairs.set(state.activeWorkspaceId, pair.map(item => item === state.activeDocId ? id : item));
    }
    openDocument(state, id);
    persist();
  }
  if (narrowLayout.matches) mobileTreeOpen = false;
  render();
  focusTab(id, focus);
}

function detachTab(id) {
  const pair = splitPairs.get(state.activeWorkspaceId);
  const wasActive = id === state.activeDocId;
  closeDocument(state, id);
  if (pair?.includes(id)) {
    splitPairs.delete(state.activeWorkspaceId);
    const other = pair.find(item => item !== id && state.openIds.includes(item));
    if (wasActive && other) state.activeDocId = other;
  }
}

function closeTab(id, focus) {
  detachTab(id);
  persist();
  render();
  focusTab(state.activeDocId, focus);
}

function closeTabsExcept(id = null) {
  state.openIds = id ? [id] : [];
  state.activeDocId = id;
  splitPairs.delete(state.activeWorkspaceId);
  persist();
  render();
  focusTab(id, true);
}

function activatePanel(id) {
  if (id === state.activeDocId || !splitPair()?.includes(id)) return;
  openDocument(state, id);
  persist();
  for (const tab of root.querySelectorAll('[data-tab-item]')) {
    const selected = tab.dataset.tabItem === id;
    const control = tab.querySelector('[role="tab"]');
    tab.classList.toggle('active', selected);
    control.setAttribute('aria-selected', String(selected));
    control.tabIndex = selected ? 0 : -1;
    tab.querySelector('.document-tab-close').tabIndex = selected ? 0 : -1;
  }
  for (const panel of root.querySelectorAll('[data-doc]')) panel.toggleAttribute('data-current', panel.dataset.doc === id);
  renderSidebar();
}

function createNew(kind, extra = {}) {
  const doc = createDocument(kind, { folderId: state.activeFolder, ...extra });
  if(kind==='timeline'&&!doc.axis&&state.timelineData?.axisTemplate)doc.axis={...state.timelineData.axisTemplate};
  state.docs.push(doc);
  closeModal();
  showDocument(doc.id, true);
  return doc;
}

function createKind(kind, folderId = state.activeFolder) {
  if (kind === 'card' || kind === 'template') showTypePicker(folderId, null, kind === 'template');
  else createNew(kind, { folderId });
}

function showTypePicker(folderId = state.activeFolder, card = null, template = false) {
  let categoryId = state.categories.find(category => category.name === card?.category)?.id ??
    (state.categories.some(category => category.id === pickerCategory) ? pickerCategory : state.categories[0].id);

  const selectType = ({ category, subtype }) => {
    if (card) {
      if (card.category === category.name && card.subtype === subtype) {
        closeModal();
        return;
      }
      card.category = category.name;
      card.subtype = subtype;
      // The main process projects the new category into the entries table.
      delete card.entryType;
      touch(card);
      closeModal();
      render();
      scope.querySelector('[data-action="change-card-type"]')?.focus({ preventScroll: true });
      return;
    }
    createNew('card', {
      folderId, title: template ? `新${subtype}模板` : `新${subtype}`, category: category.name, subtype,
      ...(template ? { isTemplate: true } : {}),
    });
  };

  function openPicker() {
    showModal(`<header class="modal-header">
      <div>${icon(template ? 'template' : 'card')}<h2>${card ? '切换卡片类型' : template ? '选择模板的卡片类型' : '选择卡片类型'}</h2></div>
      <button type="button" class="icon-button" data-close aria-label="关闭类型选择">${icon('close')}</button>
    </header>
    <div class="type-picker-layout">
      <aside class="type-categories">
        <label class="search-box">${icon('search')}<input id="type-search" type="search" placeholder="搜索类型…" aria-label="搜索类型"></label>
        <span class="type-category-label" id="type-category-label">分类</span>
        <div class="type-category-list" role="group" aria-labelledby="type-category-label"></div>
      </aside>
      <section class="type-options" aria-labelledby="type-options-title">
        <div class="type-options-heading"><h3 id="type-options-title"></h3><span class="type-result-count" role="status"></span></div>
        <div class="subtype-grid"></div>
      </section>
    </div>
    <footer class="type-footer">
      <button type="button" class="text-button" id="add-category">${icon('plus')}添加分类</button>
      <button type="button" class="text-button" id="add-subtype">${icon('plus')}添加类型</button>
      <span class="type-keys"><kbd>↑</kbd><kbd>↓</kbd> 浏览 <kbd>Enter</kbd> 选择</span>
    </footer>`, 'type-picker');

    const picker = modalRoot.querySelector('.type-picker');
    const search = picker.querySelector('#type-search');
    const categories = picker.querySelector('.type-category-list');
    const options = picker.querySelector('.type-options');
    const subtypes = picker.querySelector('.subtype-grid');
    let results = [];

    function paintResults() {
      const category = state.categories.find(item => item.id === categoryId);
      const filter = search.value.trim().toLowerCase();
      results = (filter ? state.categories : [category]).flatMap(category => category.subtypes
        .filter(subtype => !filter || `${category.name} ${subtype}`.toLowerCase().includes(filter))
        .map(subtype => ({ category, subtype })));
      options.querySelector('h3').textContent = filter ? '搜索结果' : category.name;
      options.querySelector('.type-result-count').textContent = `${results.length} 种类型`;
      subtypes.innerHTML = results.map(({ category, subtype }, index) => {
        const current = category.name === card?.category && subtype === card?.subtype;
        const symbol = Object.hasOwn(subtypeIcons, subtype) ? subtypeIcons[subtype] : category.icon;
        return `<button type="button" class="subtype-choice" data-subtype-index="${index}" ${current ? 'aria-current="true"' : ''}>
          <span class="subtype-icon">${icon(symbol)}</span>
          <span class="subtype-name">${escape(subtype)}${filter ? `<small>${escape(category.name)}</small>` : ''}</span>
          ${current ? icon('check', 'subtype-current') : ''}
        </button>`;
      }).join('') || '<p class="empty-note">没有匹配的类型。</p>';
      options.scrollTop = 0;
    }

    categories.innerHTML = state.categories.map(category =>
      `<button type="button" class="category-choice" data-category="${category.id}">${icon(category.icon)}<span>${escape(category.name)}</span></button>`).join('');
    function paintCategory() {
      for (const choice of categories.querySelectorAll('button')) {
        choice.setAttribute('aria-current', String(choice.dataset.category === categoryId));
      }
      paintResults();
    }
    paintCategory();
    search.oninput = paintResults;
    search.oncompositionend = paintResults;
    search.focus();

    categories.onclick = event => {
      const choice = event.target.closest('[data-category]');
      if (!choice) return;
      categoryId = choice.dataset.category;
      if (!card) pickerCategory = categoryId;
      search.value = '';
      paintCategory();
    };
    subtypes.onclick = event => {
      const choice = event.target.closest('[data-subtype-index]');
      if (choice) selectType(results[Number(choice.dataset.subtypeIndex)]);
    };

    picker.onkeydown = event => {
      if (event.isComposing) return;
      const { key, target } = event;
      const choices = [...subtypes.querySelectorAll('button')];
      const selected = subtypes.querySelector('[aria-current="true"]') || choices[0];
      let destination;
      if (target === search) {
        if (key === 'ArrowDown') destination = selected;
        if (key === 'ArrowUp') destination = choices.at(-1);
        if (key === 'Enter' && selected) {
          event.preventDefault();
          selected.click();
          return;
        }
      } else if (categories.contains(target)) {
        const buttons = [...categories.querySelectorAll('button')];
        const index = buttons.indexOf(target);
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          const step = key === 'ArrowDown' ? 1 : -1;
          destination = buttons[(index + step + buttons.length) % buttons.length];
        }
        if (key === 'ArrowRight') destination = selected;
      } else if (subtypes.contains(target) && (key === 'ArrowDown' || key === 'ArrowUp')) {
        const step = key === 'ArrowDown' ? 1 : -1;
        destination = choices[(choices.indexOf(target) + step + choices.length) % choices.length];
      }
      if (destination) {
        event.preventDefault();
        destination.focus();
      }
    };

    picker.querySelector('#add-category').onclick = () => formModal('添加分类',
      labelField('分类名称', 'name', '例如：语言学') + labelField('第一个类型', 'subtype', '例如：语言'), values => {
        const name = values.name.trim(), subtype = values.subtype.trim();
        if (!name || !subtype) { toast('名称不能为空。'); return false; }
        if (state.categories.some(item => item.name === name)) { toast('这个分类已经存在。'); return false; }
        const category = { id: uid(), name, icon: 'spark', subtypes: [subtype] };
        state.categories.push(category);
        categoryId = category.id;
        if (!card) pickerCategory = categoryId;
        persist();
        openPicker();
        return false;
      }, '添加分类');

    picker.querySelector('#add-subtype').onclick = () => {
      const category = state.categories.find(item => item.id === categoryId);
      formModal(`添加类型 · ${category.name}`, labelField('类型名称', 'name', '例如：游侠'), values => {
        const name = values.name.trim();
        if (!name) { toast('名称不能为空。'); return false; }
        if (category.subtypes.includes(name)) { toast('这个类型已经存在。'); return false; }
        category.subtypes.push(name);
        persist();
        openPicker();
        return false;
      }, '添加类型');
    };
  }

  openPicker();
}
function newFolder(parentId = null) {
  formModal(parentId ? '添加子文件夹' : '添加文件夹', labelField('文件夹名称', 'name', '例如：北境故事'), values => {
    if (!values.name.trim()) { toast('文件夹名称不能为空。'); return false; }
    const f = { id: uid(), name: values.name.trim(), collapsed: false, parentId }; state.folders.push(f); state.activeFolder = f.id; persist(); render();
  });
}
function folderMenu(id) {
  const folder = state.folders.find(f => f.id === id);
  showModal(`<header class="modal-header"><div>${icon('folder')}<h2>${escape(folder.name)}</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="menu-options"><button id="rename-folder">${icon('pen')}重命名文件夹</button><button id="sub-folder">${icon('folderPlus')}添加子文件夹</button><button id="folder-target">${icon('check')}设为新建文档的目标文件夹</button><button class="danger-text" id="delete-folder">${icon('trash')}删除文件夹<small>内部文档会移到文档库根目录</small></button></div>`, 'small-modal');
  modalRoot.querySelector('#rename-folder').onclick = () => formModal('重命名文件夹', labelField('文件夹名称', 'name'), v => { if (!v.name.trim()) return false; folder.name = v.name.trim(); persist(); render(); }, '保存', { name: folder.name });
  modalRoot.querySelector('#sub-folder').onclick = () => newFolder(id);
  modalRoot.querySelector('#folder-target').onclick = () => { state.activeFolder = id; persist(); closeModal(); renderSidebar(); toast(`新文档将保存到「${folder.name}」。`); };
  modalRoot.querySelector('#delete-folder').onclick = () => formModal('删除文件夹', '<p>这个文件夹里的文档会移到根目录。子文件夹会上移一级。</p>', () => { state.docs.filter(d => d.folderId === id).forEach(d => d.folderId = null); state.folders.filter(f => f.parentId === id).forEach(f => f.parentId = folder.parentId); state.folders = state.folders.filter(f => f.id !== id); if (state.activeFolder === id) state.activeFolder = null; persist(); closeModal(); render(); }, '删除文件夹');
}

function closeDocumentMenu(restoreFocus = false) {
  if (!documentMenu) return;
  const { menu, trigger } = documentMenu;
  documentMenu = undefined;
  menu.remove();
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

function toggleDocumentSelection(id, restoreRowFocus = true) {
  if (!selectedDocuments.delete(id)) selectedDocuments.add(id);
  renderSidebar();
  if (restoreRowFocus) scope.querySelector(`[data-document-row="${id}"] .doc-main`)?.focus({ preventScroll: true });
}

function documentFolderOptions(parentId = null, path = '') {
  return state.folders.filter(folder => (folder.parentId ?? null) === parentId).flatMap(folder => {
    const label = path ? `${path} / ${folder.name}` : folder.name;
    return [[folder.id, label], ...documentFolderOptions(folder.id, label)];
  });
}

function showDocumentMenu(doc, trigger, x, y) {
  if (!doc) return;
  closeDocumentMenu();
  root.querySelector('.tools-overflow:popover-open')?.hidePopover();
  closeWorkspacePicker();
  const menu = document.createElement('div');
  menu.className = 'document-context-menu';
  menu.setAttribute('role', 'menu');
  const folderId = doc.folderId ?? null;
  const anchor = trigger.getBoundingClientRect();
  const selected = selectedDocuments.has(doc.id);
  const finish = run => () => { closeDocumentMenu(true); run(); };
  const restoreRowFocus = () => {
    if (!trigger.isConnected) scope.querySelector(`[data-document-row="${doc.id}"] .row-menu`)?.focus({ preventScroll: true });
  };
  const kindLabel = toolInfo[doc.kind].label;
  const fromTab = Boolean(trigger.closest('[data-tab-item]'));
  const beside = ['split', '并排打开', finish(() => openBeside(doc)), { disabled: state.docs.length < 2 }];

  const move = () => paint('移动到文件夹', [
    [['chevron', '返回', back]],
    [[null, '文档库根目录'], ...documentFolderOptions()].map(([id, label]) =>
      ['folder', label, finish(() => {
        doc.folderId = id;
        // Reveal the destination so the moved card can still be reached.
        for (let folder = state.folders.find(item => item.id === id); folder;
          folder = state.folders.find(item => item.id === folder.parentId)) folder.collapsed = false;
        touch(doc);
        renderSidebar();
        restoreRowFocus();
      }), { disabled: id === folderId }]),
  ]);
  const create = () => paint('新建文档', [
    [['chevron', '返回', back]],
    creationKinds.map(([kind, info]) => [info.icon, `新建${info.label}`, finish(() => createKind(kind, folderId))]),
  ]);
  const main = fromTab ? [
    [beside],
    [
      ['close', '关闭标签', finish(() => closeTab(doc.id, true))],
      ['close', '关闭其他标签', finish(() => closeTabsExcept(doc.id)), { disabled: state.openIds.length < 2 }],
      ['close', '关闭全部标签', finish(() => closeTabsExcept())],
    ],
  ] : [
    [[selected ? 'checkedSquare' : 'square', selected ? '取消选择' : '选择', finish(() =>
      toggleDocumentSelection(doc.id, Boolean(trigger.closest('[data-document-row]'))))]],
    [
      ['sidebar', '打开', finish(() => showDocument(doc.id, true, true))],
      ['newTab', '在新标签页中打开', finish(() => showDocument(doc.id, true))],
      beside,
      ['pushpin', doc.pinned ? '取消置顶' : '置顶', finish(() => {
        doc.pinned = !doc.pinned;
        persist();
        renderSidebar();
        restoreRowFocus();
      })],
      ['pen', '重命名', finish(() => {
        formModal(`重命名${kindLabel}`, labelField(`${kindLabel}名称`, 'title'), values => {
          if (!values.title.trim()) return false;
          changeTitle(doc, values.title);
          const title = scope.querySelector(`[data-doc="${doc.id}"] :is([data-title], [data-card-title], [data-note-title])`);
          if (title) title.value = doc.title;
          queueMicrotask(restoreRowFocus);
        }, '保存', { title: doc.title });
      })],
      ['copy', '复制', finish(() => {
        const { id, createdAt, updatedAt, ...content } = structuredClone(doc);
        const title = doc.title.slice(0, 97).replace(/[\uD800-\uDBFF]$/, '');
        if (content.kind === 'timeline') {
          const ids = new Map(content.events.map(event => [event.id, uid()]));
          for (const event of content.events) {
            event.id = ids.get(event.id);
            event.parentId = ids.get(event.parentId);
            delete event.timelineIds;
            delete event.lineIds;
          }
          delete content.compareIds;
          delete content.lines;
          delete content.filters;
          content.narrative = content.narrative?.filter(entry => ids.has(entry.eventId))
            .map(entry => ({ ...entry, id:uid(), eventId:ids.get(entry.eventId) }));
        }
        createNew(doc.kind, { ...content, title: `${title} 副本`, pinned: false,
          ...(doc.kind === 'card' ? { public: false } : {}) });
      })],
    ],
    [
      ['folder', '移动到文件夹', move, { next: true }],
      ['note', '新建文档', create, { next: true }],
      ['folderPlus', '新建文件夹', finish(() => newFolder(folderId))],
    ],
    [['trash', '删除', finish(() => deleteDocument(doc)), { danger: true }]],
  ];
  const back = () => paint(`${fromTab ? '标签操作' : `${kindLabel}操作`} · ${doc.title}`, main);

  function paint(label, groups) {
    menu.setAttribute('aria-label', label);
    menu.replaceChildren(...groups.map(items => {
      const group = document.createElement('div');
      group.setAttribute('role', 'group');
      for (const [symbol, title, run, { next, disabled, danger } = {}] of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.tabIndex = -1;
        button.disabled = Boolean(disabled);
        button.classList.toggle('document-menu-danger', Boolean(danger));
        button.innerHTML = `${icon(symbol, title === '返回' ? 'document-menu-back' : '')}<span>${escape(title)}</span>${next ? icon('chevron') : ''}`;
        button.title = title;
        button.onclick = run;
        if (next) button.dataset.next = '';
        group.append(button);
      }
      return group;
    }));
    menu.scrollTop = 0;
    menu.style.left = `${Math.max(8, Math.min(x ?? anchor.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y ?? anchor.bottom + 4, innerHeight - menu.offsetHeight - 8))}px`;
    menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  menu.addEventListener('keydown', event => {
    const items = [...menu.querySelectorAll('button:not(:disabled)')];
    const index = items.indexOf(scope.activeElement);
    const targets = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length,
      Home: 0, End: items.length - 1 };
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      items[targets[event.key]]?.focus();
    } else if (event.key === 'ArrowRight' && scope.activeElement?.hasAttribute('data-next')) {
      event.preventDefault();
      scope.activeElement.click();
    } else if (event.key === 'ArrowLeft' && menu.querySelector('.document-menu-back')) {
      event.preventDefault();
      back();
    }
  });
  documentMenu = { menu, trigger };
  if (trigger.hasAttribute('aria-haspopup')) trigger.setAttribute('aria-expanded', 'true');
  root.append(menu);
  back();
}

function deleteDocument(doc) {
  const id = doc.id;
  showModal(`<header class="modal-header"><div>${icon('trash')}<h2>删除文档？</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="dialog-form"><p>「${escape(doc.title)}」的内容会被删除。${doc.kind === 'card' ? '对应条目及其关系也会删除，地图标记将取消对该条目的关联。' : doc.kind === 'entry-pool'
      ? '其他卡片中引用此词条池的选择也会清空。' : '引用它的卡片将显示关联文档已删除。'}</p><footer><button class="button subtle" data-cancel>取消</button><button class="button danger" id="confirm-delete">确认删除</button></footer></div>`, 'small-modal');
  const cancel = modalRoot.querySelector('[data-cancel]');
  cancel.onclick = closeModal;
  cancel.focus();
  modalRoot.querySelector('#confirm-delete').onclick = () => {
    if (doc.kind === 'timeline') removeTimeline(state, doc);
    timelineReturns.delete(id);
    if (doc.kind === 'timeline') for (const [cardId, back] of timelineReturns) if (back.timelineId === id) timelineReturns.delete(cardId);
    for (const tree of state.docs.filter(d => d.kind === 'tree')) {
      for (const node of tree.nodes.filter(n => n.cardId === id)) {
        node.cardId = null;
        node.name = doc.title;
        node.image = doc.image;
      }
    }
    if (doc.kind === 'card') {
      for (const dialogue of state.docs.filter(d => d.kind === 'dialogue')) {
        for (const line of dialogue.lines.filter(line => line.speakerId === id)) {
          line.speakerName = doc.title.slice(0, 120);
        }
      }
    }
    state.docs = state.docs.filter(d => d.id !== id);
    if (doc.kind === 'entry-pool') prunePoolReferences(state.docs);
    selectedDocuments.delete(id);
    detachTab(id);
    for (const workspace of state.workspaces) closeDocument(workspace, id);
    for (const [workspace, pair] of splitPairs) if (pair.includes(id)) splitPairs.delete(workspace);
    editorScroll.delete(id);
    persist();
    closeModal();
    render();
    focusTab(state.activeDocId, true);
    void flush().then(ok => { if (ok) toast('文档已删除。'); });
  };
}
function backupModal() {
  showModal(`<header class="modal-header"><div>${icon('shield')}<h2>工作台备份</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="backup-body"><p>导出工作台的文档、文件夹、分类和媒体。也可以导入 OC Workbench 的 JSON 备份。</p><button class="backup-option" id="export-backup">${icon('download')}<span><strong>导出工作台备份</strong><small>下载 JSON 文件，包含全部设定</small></span>${icon('chevron')}</button><label class="backup-option">${icon('upload')}<span><strong>导入工作台备份</strong><small>导入前先备份 · 将替换工作台文档和条目</small></span>${icon('chevron')}<input type="file" accept=".json,application/json" id="import-backup" hidden></label><p class="field-hint">当前世界：${state.docs.length} 份文档 · ${state.folders.length} 个文件夹</p></div>`, 'small-modal');
  modalRoot.querySelector('#export-backup').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'save.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('工作台备份已导出。');
  };
  modalRoot.querySelector('#import-backup').onchange = async e => {
    const field = e.currentTarget;
    const file = field.files[0]; if (!file) return;
    try {
      if (file.size > 80 * 1024 * 1024) throw new Error('备份文件过大。');
      const parsed = JSON.parse(await file.text());
      const imported = validateWorkbench(parsed?.workbench ?? parsed);
      if (stopped || !field.isConnected) return;
      showModal(`<header class="modal-header"><div>${icon('upload')}<h2>替换工作台内容？</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="dialog-form"><p>即将导入 ${imported.docs.length} 份文档。当前工作台文档及条目将被替换。被删除条目的关系也会移除。</p><footer><button class="button subtle" data-cancel>取消</button><button class="button primary" id="confirm-import">确认导入</button></footer></div>`, 'small-modal');
      modalRoot.querySelector('[data-cancel]').onclick = closeModal;
      modalRoot.querySelector('#confirm-import').onclick = async event => {
        event.currentTarget.disabled = true;
        while (attachments.size) await Promise.allSettled([...attachments]);
        if (stopped) return;
        delete state.timelineData;
        delete state.radarPresets;
        Object.assign(state, imported, { worldName: options.worldName });
        clearTimelineHistory(state);
        editorScroll.clear();
        splitPairs.clear();
        selectedDocuments.clear();
        query = '';
        persist();
        closeModal();
        render();
        void flush().then(ok => { if (ok) toast('工作台备份已导入。'); });
      };
    } catch (error) { toast(error.message || '无法读取备份。'); }
  };
}
function helpModal() {
  showModal(`<header class="modal-header"><div>${icon('leaf')}<h2>工作台使用指南</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="help-body"><p>这是一个属于你的 OC 世界工作台。所有编辑会自动保存在本地。</p><div>${icon('folder')}<span><strong>整理你的文档</strong>添加文件夹，使用文档「⋯」移动文档。顶部搜索支持名称和正文。</span></div><div>${icon('grid')}<span><strong>切换已打开的文档</strong>每个工作区组合保留独立的文档标签。点击顶部标签切换编辑。</span></div><div>${icon('pen')}<span><strong>六种文档</strong>写卡片和笔记、添加地图标记、绘制画布、记录事件、连接人物关系。</span></div><div>${icon('download')}<span><strong>定期备份</strong>点击右上角下载图标，导出完整世界备份。</span></div><footer><kbd>Ctrl / ⌘ K</kbd> 搜索文档 <kbd>N</kbd> 新建文档 <kbd>Esc</kbd> 关闭弹窗</footer></div>`, 'small-modal');
}
root.addEventListener('dragstart', e => {
  const source = e.target.closest('.doc-main[draggable="true"]');
  if (source && e.dataTransfer) setCanvasDocumentDrag(e.dataTransfer, source.dataset.id);
});
root.addEventListener('contextmenu', event => {
  const row = event.target.closest('[data-document-row], [data-tab-item]');
  if (!row) return;
  event.preventDefault();
  const doc = state.docs.find(item => item.id === (row.dataset.tabItem ?? row.dataset.documentRow));
  const trigger = row.dataset.tabItem ? row.querySelector('[role="tab"]') : event.target.closest('button') ?? row.querySelector('.doc-main');
  showDocumentMenu(doc, trigger, event.clientX, event.clientY);
}, { signal: lifetime.signal });
window.addEventListener('pointerdown', event => {
  if (documentMenu && !event.composedPath().includes(documentMenu.menu) && !event.composedPath().includes(documentMenu.trigger)) closeDocumentMenu();
}, { signal: lifetime.signal });
window.addEventListener('resize', () => {
  closeDocumentMenu(true);
  root.querySelector('.tools-overflow:popover-open')?.hidePopover();
  focusTab(state.activeDocId);
}, { signal: lifetime.signal });
const selectPanel = event => {
  const panel = event.target.closest?.('[data-doc]');
  if (panel) activatePanel(panel.dataset.doc);
};
root.addEventListener('focusin', selectPanel, { signal: lifetime.signal });
root.addEventListener('pointerdown', selectPanel, { signal: lifetime.signal });
root.addEventListener('click', e => {
  const b = e.target.closest('[data-action]'); if (!b) return;
  const { action, id, kind } = b.dataset;
  if (action === 'workspace-picker') return toggleWorkspacePicker(b,e.detail === 0);
  if (action === 'window') void window.api.windowAction(kind);
  const fromWorkspacePicker = Boolean(b.closest('#workspace-picker'));
  if (fromWorkspacePicker) closeWorkspacePicker(true);
  if (action === 'workspace') {
    setWorkspace(id);
    if (fromWorkspacePicker) scope.querySelector('[data-action="workspace-picker"]')?.focus();
  }
  if (action === 'new-workspace') workspaceDialog(true);
  if (action === 'manage-workspace') workspaceDialog(false);
  if (action === 'appearance') appearanceDialog();
  if (action === 'set-background' && Object.hasOwn(backgrounds, id)) {
    background = id;
    applyBackground();
    try { localStorage.setItem(backgroundPreference, background); } catch {}
  }
  if (action === 'home') void options.onHome();
  if (action === 'close-reference') return closeReferencePreview();
  if (action === 'split-cards') {
    if (referencePreview) return closeReferencePreview();
    if (splitPair()) {
      splitPairs.delete(state.activeWorkspaceId);
      render();
      root.querySelector('[data-action="split-cards"]')?.focus();
    } else {
      const doc = state.docs.find(item => item.id === state.activeDocId);
      if (doc) chooseSplit(doc);
    }
  }
  if (action === 'toggle-sidebar') {
    if (narrowLayout.matches) mobileTreeOpen = !mobileTreeOpen;
    else { state.sidebarOpen = !state.sidebarOpen; persist(); }
    render();
    if (e.detail === 0) [...scope.querySelectorAll('[data-action="toggle-sidebar"]')].find(button => button.getClientRects().length)?.focus();
  }
  if (action === 'new-folder') newFolder();
  if (action === 'folder-menu') folderMenu(id);
  if (action === 'toggle-folder') {
    const folder = state.folders.find(item => item.id === id);
    folder.collapsed = !folder.collapsed;
    state.activeFolder = id;
    persist();
    renderSidebar();
    if (e.detail === 0) scope.querySelector(`[data-action="toggle-folder"][data-id="${id}"]`)?.focus();
  }
  if (action === 'open') showDocument(id, e.detail === 0);
  if (action === 'close') closeTab(id, e.detail === 0);
  if (action === 'document-selection') toggleDocumentSelection(id);
  if (action === 'doc-menu') {
    const doc = state.docs.find(item => item.id === id);
    if (documentMenu?.trigger === b) closeDocumentMenu(true);
    else showDocumentMenu(doc, b);
  }
  if (action === 'create') createKind(kind);
  if (action === 'change-card-type') {
    const card = state.docs.find(item => item.id === id && item.kind === 'card');
    if (card) showTypePicker(card.folderId, card);
  }
  if (action === 'create-menu') {
    showModal(`<header class="modal-header"><div>${icon('plus')}<h2>新建文档</h2></div><button class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div class="menu-options">${creationKinds.map(([kind, info]) => `<button data-new-kind="${kind}">${icon(info.icon)}新建${info.label}${icon('chevron')}</button>`).join('')}</div>`, 'small-modal');
    modalRoot.querySelectorAll('[data-new-kind]').forEach(button => button.onclick = () => createKind(button.dataset.newKind));
  }
  if (action === 'retry') void flush();
  if (action === 'backup') backupModal();
  if (action === 'help') helpModal();
}, { signal: lifetime.signal });
scope.addEventListener('click', event => {
  if (!event.target.closest?.('.workspace-selector')) closeWorkspacePicker();
}, { signal:lifetime.signal });
window.addEventListener('keydown', e => {
  if (scope.host.closest('[inert]') || e.defaultPrevented) return;
  const active = scope.activeElement;
  if (!active && document.activeElement !== scope.host && document.activeElement !== document.body &&
      !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) return;
  if (documentMenu && (e.key === 'Escape' || e.key === 'Tab')) {
    closeDocumentMenu(true);
    if (e.key === 'Escape') e.preventDefault();
    return;
  }
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    const row = active?.closest('[data-document-row], [data-tab-item]');
    if (row) {
      e.preventDefault();
      showDocumentMenu(state.docs.find(item => item.id === (row.dataset.tabItem ?? row.dataset.documentRow)), active);
      return;
    }
  }
  if (e.key === 'Escape' && modalRoot.children.length) { e.preventDefault(); closeModal(); return; }
  const toolMenu = root.querySelector('.tools-overflow:popover-open');
  if (e.key === 'Escape' && toolMenu) {
    e.preventDefault();
    toolMenu.hidePopover();
    root.querySelector(`[data-tools-more="${toolMenu.id}"]`)?.focus({ preventScroll: true });
    return;
  }
  const picker = scope.querySelector('#workspace-picker');
  if (e.key === 'Escape' && picker && !picker.hidden) { e.preventDefault(); closeWorkspacePicker(true); return; }
  if (e.key === 'Escape' && narrowLayout.matches && mobileTreeOpen) {
    mobileTreeOpen = false;
    render();
    scope.querySelector('[data-action="toggle-sidebar"]')?.focus();
    return;
  }
  if (e.key === 'Escape' && active?.closest('.reference-preview-panel')) {
    e.preventDefault();
    closeReferencePreview();
    return;
  }
  if (active?.matches('[role="tab"]')) {
    const id = active.dataset.id;
    const index = state.openIds.indexOf(id);
    const last = state.openIds.length - 1;
    const target = { ArrowLeft: index ? index - 1 : last, ArrowRight: index < last ? index + 1 : 0, Home: 0, End: last }[e.key];
    if (typeof target === 'number') { e.preventDefault(); showDocument(state.openIds[target], true); }
    if (e.key === 'Delete') { e.preventDefault(); closeTab(id, true); }
  }
  if (modalRoot.children.length && e.key === 'Tab') {
    const controls = [...modalRoot.querySelectorAll('button, input:not([hidden]), select, textarea, a[href], [tabindex="0"]')].filter(x => !x.disabled && x.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (e.shiftKey && scope.activeElement === first) { e.preventDefault(); last?.focus(); }
    if (!e.shiftKey && scope.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    closeModal();
    if (narrowLayout.matches) { mobileTreeOpen = true; render(); }
    else if (!state.sidebarOpen) { state.sidebarOpen = true; persist(); render(); }
    scope.querySelector('#document-search')?.focus();
  }
  if (!modalRoot.children.length && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName) && !active?.isContentEditable && !e.repeat) {
    e.preventDefault();
    closeWorkspacePicker();
    root.querySelector('.workbench-toolbar .toolbar-new').click();
  }
}, { signal: lifetime.signal });
narrowLayout.addEventListener('change', () => { mobileTreeOpen = false; render(); }, { signal: lifetime.signal });
render();
focusTab(state.activeDocId);
return {
  flush,
  hasPending: () => saved !== changed || Boolean(attachments.size),
  destroy() {
    stopped = true;
    unmountRadio?.();
    clearTimeout(saveTimer);
    clearTimeout(toastTimer);
    lifetime.abort();
    panelLifetime.abort();
  },
};
}
