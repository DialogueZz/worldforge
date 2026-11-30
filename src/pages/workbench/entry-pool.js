
import { poolDocuments, poolLimits, prunePoolReferences, resolvePoolType, selectedPoolEntries } from '../../../electron/entry-pool-model';
import { icon } from './icons.js';
import { uid } from './store.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const gradeStyle = grade => `--entry-grade:${grade?.color ?? '#a3ad9e'}`;
const dot = '<span class="entry-pool-dot" aria-hidden="true"></span>';
const removeButton = (label, id) => `<button type="button" class="icon-button pool-item-remove" data-pool-remove="${id}" aria-label="${label}" title="${label}">${icon('trash')}</button>`;

function entryDetails(entry, grade) {
  return `<template data-pool-detail><div class="entry-pool-detail" style="${gradeStyle(grade)}">
    <div class="entry-pool-tile-title"><strong>${escape(entry.name)}</strong>
      ${grade ? `<span class="entry-pool-grade-name">${escape(grade.name)}</span>` : ''}</div>
    ${entry.summary ? `<div class="entry-pool-summary">${escape(entry.summary)}</div>` : ''}
    ${entry.description ? `<div class="entry-pool-description">${escape(entry.description)}</div>` : ''}
  </div></template>`;
}

function positionPoolPopup(popup, trigger, minWidth, desiredHeight) {
  const anchor = trigger.getBoundingClientRect();
  const width = Math.min(window.innerWidth - 24, Math.max(anchor.width, minWidth));
  const below = window.innerHeight - anchor.bottom;
  const above = anchor.top > below && below < desiredHeight;
  popup.style.width = width + 'px';
  popup.style.left = Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12)) + 'px';
  popup.style.top = above ? 'auto' : anchor.bottom + 6 + 'px';
  popup.style.bottom = above ? window.innerHeight - anchor.top + 6 + 'px' : 'auto';
  popup.style.maxHeight = Math.max(65, Math.min(desiredHeight, (above ? anchor.top : below) - 18)) + 'px';
}

export function bindPoolDetails(el, signal) {
  let popup;
  let anchor;
  let timer;
  const close = () => {
    clearTimeout(timer);
    if (!anchor) return;
    anchor.removeAttribute('aria-describedby');
    anchor = undefined;
    if (popup.matches(':popover-open')) popup.hidePopover();
  };
  const triggerFor = target => target instanceof Element ? target.closest('[data-pool-detail-trigger]') : null;
  const show = event => {
    const trigger = triggerFor(event.target);
    if (!trigger) return;
    clearTimeout(timer);
    if (anchor === trigger) return;
    close();
    if (!popup) {
      popup = document.createElement('div');
      popup.id = `entry-pool-details-${uid()}`;
      popup.className = 'entry-pool-flyout entry-pool-tooltip';
      popup.setAttribute('role', 'tooltip');
      popup.setAttribute('popover', 'manual');
      popup.addEventListener('pointerenter', () => clearTimeout(timer), { signal });
      popup.addEventListener('pointerleave', () => { timer = setTimeout(close, 120); }, { signal });
      el.append(popup);
    }
    anchor = trigger;
    popup.replaceChildren(trigger.querySelector('[data-pool-detail]').content.cloneNode(true));
    positionPoolPopup(popup, trigger, 275, 320);
    popup.showPopover();
    trigger.setAttribute('aria-describedby', popup.id);
  };
  const leave = event => {
    if (!anchor || triggerFor(event.target) !== anchor || anchor.contains(event.relatedTarget)) return;
    clearTimeout(timer);
    timer = setTimeout(close, 120);
  };
  el.addEventListener('pointerover', show, { signal });
  el.addEventListener('pointerout', leave, { signal });
  el.addEventListener('focusin', show, { signal });
  el.addEventListener('focusout', leave, { signal });
  el.addEventListener('pointerdown', event => { if (triggerFor(event.target)) close(); }, { signal });
  const onScroll = event => { if (!popup?.contains(event.target)) close(); };
  el.addEventListener('scroll', onScroll, { capture: true, signal });
  window.addEventListener('scroll', onScroll, { capture: true, signal });
  window.addEventListener('resize', close, { signal });
  el.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !anchor) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, { signal });
  signal.addEventListener('abort', () => { close(); popup?.remove(); }, { once: true });
}

function entryTile(entry, grade) {
  return `<button type="button" class="entry-pool-tile" data-pool-detail-trigger data-pool-entry="${entry.id}" style="${gradeStyle(grade)}">
    <span class="entry-pool-tile-title"><strong>${escape(entry.name)}</strong><span class="entry-pool-grade-name">${escape(grade.name)}</span></span>
    ${entry.summary ? `<span class="entry-pool-summary">${escape(entry.summary)}</span>` : ''}
    ${entryDetails(entry, grade)}
  </button>`;
}

export function renderEntryPool(doc) {
  const active = doc.poolTypes.find(type => type.id === doc.activeTypeId) ?? doc.poolTypes[0];
  const groups = new Map();
  for (const entry of active?.entries ?? []) {
    if (!groups.has(entry.gradeId)) groups.set(entry.gradeId, []);
    groups.get(entry.gradeId).push(entry);
  }
  return `<div class="entry-pool-editor">
    <nav class="entry-pool-sidebar" aria-label="词条池类型">
      <div class="entry-pool-sidebar-heading"><h2>类型</h2><button type="button" class="icon-button" data-pool-add-type
        aria-label="新建类型" title="新建类型">${icon('plus')}</button></div>
      <div class="entry-pool-types">${doc.poolTypes.map(type => `<button type="button" data-pool-type="${type.id}" aria-pressed="${type === active}">
        <span>${escape(type.name)}</span>${icon('chevron')}</button>`).join('')}</div>
    </nav>
    <div class="entry-pool-workspace">
      ${active ? `<header class="entry-pool-heading">
        <div class="entry-pool-type-title"><h2>${escape(active.name)}</h2>
          <button type="button" class="icon-button" data-pool-edit-type aria-label="编辑类型" title="编辑类型">${icon('pen')}</button>
          ${removeButton('删除类型', 'type')}</div>
        <button type="button" class="button primary" data-pool-new-entry ${active.grades.length ? '' : 'disabled'}>${icon('plus')}新建词条</button>
      </header>
      <div class="entry-pool-grades" aria-label="等级">
        ${active.grades.map(grade => `<button type="button" class="entry-pool-grade" data-pool-grade="${grade.id}" style="${gradeStyle(grade)}" title="编辑等级">${dot}<span>${escape(grade.name)}</span></button>`).join('')}
        <button type="button" class="entry-pool-add-grade" data-pool-add-grade>${icon('plus')}添加等级</button>
      </div>
      ${active.entries.length ? active.grades.filter(grade => groups.has(grade.id)).map(grade =>
        `<section class="entry-pool-group"><h3 style="${gradeStyle(grade)}">${dot}${escape(grade.name)}</h3>
          <div class="entry-pool-tiles">${groups.get(grade.id).map(entry => entryTile(entry, grade)).join('')}</div></section>`).join('')
        : `<p class="entry-pool-empty">${active.grades.length ? '还没有词条。' : '添加等级后即可新建词条。'}</p>`}`
        : '<p class="entry-pool-empty">新建一个类型来管理词条。</p>'}
    </div>
  </div>`;
}

const nameField = label => `<label>${label}<input name="name" maxlength="${poolLimits.name}" required></label>`;
function checkName(items, value, current, ctx) {
  const name = value.trim();
  const duplicate = items.some(item => item !== current && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (!name || duplicate) ctx.toast(duplicate ? '已存在同名项目。' : '请输入名称。');
  return name && !duplicate ? name : null;
}

export function bindEntryPool(el, doc, ctx) {
  bindPoolDetails(el, ctx.signal);
  const active = doc.poolTypes.find(type => type.id === doc.activeTypeId) ?? doc.poolTypes[0];
  const update = () => {
    ctx.touch(doc);
    ctx.render();
  };
  const remove = (label, detail, change) => ctx.confirmDelete(label, detail, () => {
    change();
    prunePoolReferences(ctx.state.docs);
    update();
  });
  const typeForm = type => {
    if (!type && doc.poolTypes.length >= poolLimits.types) return ctx.toast('该词条池的类型已达上限。');
    ctx.formModal(type ? '编辑类型' : '新建类型', nameField('类型名称'), values => {
      const name = checkName(doc.poolTypes, values.name, type, ctx);
      if (!name) return false;
      if (type) type.name = name;
      else {
        const added = { id: uid(), name, grades: [], entries: [] };
        doc.poolTypes.push(added);
        doc.activeTypeId = added.id;
      }
      update();
    }, type ? '保存' : '新建', { name: type?.name ?? '' });
  };
  const gradeForm = grade => {
    if (!grade && active.grades.length >= poolLimits.grades) return ctx.toast('该类型的等级已达上限。');
    const inUse = grade && active.entries.some(entry => entry.gradeId === grade.id);
    const deleteField = grade && !inUse ? '<button type="button" class="button subtle" data-delete-pool-grade>删除等级</button>' : '';
    ctx.formModal(grade ? '编辑等级' : '添加等级',
      `${nameField('等级名称')}<label>等级颜色<input type="color" name="color" value="#9cb578"></label>${deleteField}`,
      values => {
        const name = checkName(active.grades, values.name, grade, ctx);
        if (!name) return false;
        if (grade) Object.assign(grade, { name, color: values.color });
        else active.grades.push({ id: uid(), name, color: values.color });
        update();
      }, grade ? '保存' : '添加', { name: grade?.name ?? '', color: grade?.color ?? '#9cb578' });
    const deleteGrade = ctx.scope.querySelector('[data-delete-pool-grade]');
    if (deleteGrade) deleteGrade.onclick = () => remove('删除等级', '该等级将从当前类型移除。', () => {
      active.grades = active.grades.filter(item => item !== grade);
    });
  };
  const entryForm = entry => {
    if (!entry && active.entries.length >= poolLimits.entries) return ctx.toast('该类型的词条已达上限。');
    const options = active.grades.map(grade => `<option value="${grade.id}">${escape(grade.name)}</option>`).join('');
    const deleteField = entry ? '<button type="button" class="button subtle" data-delete-pool-entry>删除词条</button>' : '';
    ctx.formModal(entry ? '编辑词条' : '新建词条', `${nameField('名称')}
      <label>等级<select name="gradeId" required>${options}</select></label>
      <label>简介<textarea name="summary" rows="2" maxlength="${poolLimits.summary}"></textarea></label>
      <label>描述<textarea name="description" rows="4" maxlength="${poolLimits.description}"></textarea></label>${deleteField}`,
      values => {
        const name = checkName(active.entries, values.name, entry, ctx);
        if (!name || !active.grades.some(grade => grade.id === values.gradeId)) return false;
        const changes = { name, gradeId: values.gradeId, summary: values.summary.trim(), description: values.description.trim() };
        if (entry) Object.assign(entry, changes);
        else active.entries.push({ id: uid(), ...changes });
        update();
      }, entry ? '保存' : '新建', { ...entry, gradeId: entry?.gradeId ?? active.grades[0].id });
    const deleteEntry = ctx.scope.querySelector('[data-delete-pool-entry]');
    if (deleteEntry) deleteEntry.onclick = () => remove('删除词条', '卡片中对此词条的引用也会移除。', () => {
      active.entries = active.entries.filter(item => item !== entry);
    });
  };

  el.querySelector('[data-pool-add-type]').onclick = () => typeForm();
  for (const button of el.querySelectorAll('[data-pool-type]')) {
    button.onclick = () => {
      if (doc.activeTypeId === button.dataset.poolType) return;
      doc.activeTypeId = button.dataset.poolType;
      update();
      ctx.scope.querySelector(`[data-doc="${doc.id}"] [data-pool-type="${doc.activeTypeId}"]`)?.focus();
    };
  }
  if (!active) return;
  el.querySelector('[data-pool-edit-type]').onclick = () => typeForm(active);
  el.querySelector('[data-pool-remove="type"]').onclick = () => remove('删除类型',
    '该类型中的等级、词条和卡片引用会一并移除。', () => {
      doc.poolTypes = doc.poolTypes.filter(type => type !== active);
    });
  el.querySelector('[data-pool-add-grade]').onclick = () => gradeForm();
  el.querySelector('[data-pool-new-entry]').onclick = () => entryForm();
  for (const button of el.querySelectorAll('[data-pool-grade]')) {
    button.onclick = () => gradeForm(active.grades.find(grade => grade.id === button.dataset.poolGrade));
  }
  for (const button of el.querySelectorAll('[data-pool-entry]')) {
    button.onclick = () => entryForm(active.entries.find(entry => entry.id === button.dataset.poolEntry));
  }
}

function chips(type, ids) {
  if (!type) return '';
  const grades = new Map(type.grades.map(grade => [grade.id, grade]));
  return selectedPoolEntries(type, ids).map(entry => {
    const grade = grades.get(entry.gradeId);
    return `<span class="entry-pool-chip" tabindex="0" data-pool-detail-trigger style="${gradeStyle(grade)}">
      ${dot}<span>${escape(entry.name)}</span>${entryDetails(entry, grade)}</span>`;
  }).join('');
}

export function renderPoolProperty(property, pools, readOnly = false) {
  const type = resolvePoolType(property, pools);
  const selected = chips(type, property.entryIds);
  if (readOnly) return selected ? `<div class="entry-pool-reference"><dt>${escape(type.name)}</dt><dd class="entry-pool-chips">${selected}</dd></div>` : '';
  const choices = [...pools.values()].flatMap(pool => pool.poolTypes.map(item =>
    `<option value="${pool.id}:${item.id}" ${pool.id === property.poolId && item.id === property.poolTypeId ? 'selected' : ''}>
      ${escape(pools.size > 1 ? `${item.name} · ${pool.title}` : item.name)}</option>`)).join('');
  return `<div class="entry-pool-property" data-pool-property="${property.id}">
    <div class="entry-pool-property-heading" data-pool-property-heading ${type ? '' : 'hidden'}>
      <span data-pool-property-name>${escape(type?.name)}</span>
      <div class="entry-pool-property-actions">
        <button type="button" class="icon-button" data-remove-property="${property.id}" aria-label="删除属性" title="删除属性">${icon('close')}</button>
        <button type="button" class="icon-button" data-pool-edit-property aria-label="编辑词条属性" title="编辑词条属性">${icon('equal')}</button>
      </div>
    </div>
    <div class="entry-pool-property-editor" data-pool-property-editor ${type ? 'hidden' : ''}>
      <select data-pool-property-type aria-label="词条池类型" ${choices ? '' : 'disabled'}>
        <option value="">${choices ? '选择类型' : '暂无词条池类型'}</option>${choices}</select>
      <button type="button" class="entry-pool-trigger" data-pool-picker-toggle aria-expanded="false" ${type ? '' : 'disabled'}>
        <span>选择词条</span>${icon('down')}</button>
      <button type="button" class="button subtle compact" data-pool-finish ${type ? '' : 'disabled'}>完成</button>
      <button type="button" class="icon-button" data-remove-property="${property.id}" aria-label="删除属性" title="删除属性">${icon('close')}</button>
    </div>
    <div class="entry-pool-chips" data-pool-chips>${selected}</div>
    <div popover="auto" class="entry-pool-flyout entry-pool-picker" data-pool-picker role="group" aria-label="选择词条">
      <input data-pool-search placeholder="搜索词条…" aria-label="搜索词条" autofocus>
      <div data-pool-options class="entry-pool-options"></div>
    </div>
  </div>`;
}

export function bindPoolProperties(el, card, ctx) {
  bindPoolDetails(el, ctx.signal);
  const pools = poolDocuments(ctx.state.docs);
  for (const row of el.querySelectorAll('[data-pool-property]')) {
    const property = card.properties.find(item => item.id === row.dataset.poolProperty);
    const target = row.querySelector('[data-pool-property-type]');
    const trigger = row.querySelector('[data-pool-picker-toggle]');
    const picker = row.querySelector('[data-pool-picker]');
    const search = row.querySelector('[data-pool-search]');
    const list = row.querySelector('[data-pool-options]');
    const selected = row.querySelector('[data-pool-chips]');
    const heading = row.querySelector('[data-pool-property-heading]');
    const name = row.querySelector('[data-pool-property-name]');
    const editor = row.querySelector('[data-pool-property-editor]');
    const edit = row.querySelector('[data-pool-edit-property]');
    const finish = row.querySelector('[data-pool-finish]');
    const setEditing = (editing, restoreFocus = false) => {
      heading.hidden = editing;
      editor.hidden = !editing;
      if (restoreFocus) (editing ? trigger : edit).focus({ preventScroll: true });
    };
    edit.onclick = () => setEditing(true, true);
    finish.onclick = () => {
      if (picker.matches(':popover-open')) picker.hidePopover();
      setEditing(false, true);
    };
    const repaint = () => {
      const type = resolvePoolType(property, pools);
      name.textContent = type?.name ?? '';
      const query = search.value.trim().toLocaleLowerCase();
      const checked = new Set(property.entryIds);
      const grades = new Map(type?.grades.map(grade => [grade.id, grade]));
      const entries = (type?.entries ?? [])
        .filter(entry => [entry.name, entry.summary, entry.description, grades.get(entry.gradeId)?.name]
          .some(value => value?.toLocaleLowerCase().includes(query)))
        .sort((a, b) => Number(checked.has(b.id)) - Number(checked.has(a.id)));
      list.innerHTML = entries.map(entry => {
        const grade = grades.get(entry.gradeId);
        return `<label class="entry-pool-option" style="${gradeStyle(grade)}">
          <input type="checkbox" value="${entry.id}" ${checked.has(entry.id) ? 'checked' : ''}>
          ${dot}<span>${escape(entry.name)}</span><small>${escape(grade?.name)}</small></label>`;
      }).join('') || `<p class="entry-pool-empty">${query ? '没有匹配的词条。' : '这个类型还没有词条。'}</p>`;
      selected.innerHTML = chips(type, property.entryIds);
    };
    target.onchange = () => {
      const [poolId = '', poolTypeId = ''] = target.value.split(':');
      Object.assign(property, { poolId, poolTypeId, entryIds: [] });
      if (picker.matches(':popover-open')) picker.hidePopover();
      trigger.disabled = finish.disabled = !poolTypeId;
      search.value = '';
      repaint();
      ctx.touch(card);
    };
    const position = () => positionPoolPopup(picker, trigger, 300, 380);
    trigger.onclick = () => {
      if (picker.matches(':popover-open')) return picker.hidePopover();
      search.value = '';
      repaint();
      position();
      picker.showPopover({ source: trigger });
      search.focus();
    };
    picker.onbeforetoggle = event => {
      trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
      if (event.newState !== 'closed' || !property.entryIds.length || editor.hidden) return;
      const focus = ctx.scope.activeElement;
      queueMicrotask(() => {
        if (row.isConnected && !picker.matches(':popover-open') && property.entryIds.length) {
          setEditing(false, editor.contains(focus) || picker.contains(focus));
        }
      });
    };
    window.addEventListener('resize', () => { if (picker.matches(':popover-open')) position(); }, { signal: ctx.signal });
    el.querySelector('.panel-body').addEventListener('scroll', () => {
      if (picker.matches(':popover-open')) position();
    }, { signal: ctx.signal });
    search.oninput = repaint;
    list.onchange = event => {
      const box = event.target;
      if (!box.matches('input[type="checkbox"]')) return;
      const id = box.value;
      property.entryIds = box.checked ? [...property.entryIds, id] : property.entryIds.filter(value => value !== id);
      const scroll = list.scrollTop;
      repaint();
      list.scrollTop = scroll;
      list.querySelector(`[value="${id}"]`)?.focus({ preventScroll: true });
      ctx.touch(card);
    };
  }
}
