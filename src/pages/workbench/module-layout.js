export function moduleRows(modules) {
  const rows = [];
  for (const module of modules) {
    const previous = rows.at(-1);
    if (module.rowId && previous?.[0].rowId === module.rowId) previous.push(module);
    else rows.push([module]);
  }
  return rows;
}

function placeModule(doc, sourceId, targetId, position) {
  if (sourceId === targetId) return false;
  const rows = moduleRows(doc.modules);
  const sourceRow = rows.find(row => row.some(module => module.id === sourceId));
  const targetRow = rows.find(row => row.some(module => module.id === targetId));
  if (!sourceRow || !targetRow) return false;

  const [source] = sourceRow.splice(sourceRow.findIndex(module => module.id === sourceId), 1);
  if (position === 'left' || position === 'right') {
    const index = targetRow.findIndex(module => module.id === targetId);
    targetRow.splice(index + Number(position === 'right'), 0, source);
  } else {
    rows.splice(rows.indexOf(targetRow) + Number(position === 'below'), 0, [source]);
  }
  saveRows(doc, rows);
  return true;
}

function saveRows(doc, rows) {
  for (const row of rows) {
    for (const module of row) {
      if (row.length > 1) module.rowId = row[0].id;
      else delete module.rowId;
    }
  }
  doc.modules = rows.flat();
}

export function shiftModule(doc, sourceId, direction) {
  const index = doc.modules.findIndex(module => module.id === sourceId);
  const source = doc.modules[index];
  const target = doc.modules[index + direction];
  if (!source || !target) return false;
  const rows = moduleRows(doc.modules);
  const sourceRow = rows.find(row => row.includes(source));
  const targetRow = rows.find(row => row.includes(target));
  const sourceIndex = sourceRow.indexOf(source);
  const targetIndex = targetRow.indexOf(target);
  sourceRow[sourceIndex] = target;
  targetRow[targetIndex] = source;
  saveRows(doc, rows);
  return true;
}

function moveModule(doc, sourceId, direction) {
  const index = doc.modules.findIndex(module => module.id === sourceId);
  const rows = moduleRows(doc.modules);
  const rowIndex = rows.findIndex(row => row.includes(doc.modules[index]));
  const row = rows[rowIndex];
  if (!row) return false;
  if (direction === 'left' || direction === 'right') {
    const target = doc.modules[index + (direction === 'left' ? -1 : 1)];
    return target ? placeModule(doc, sourceId, target.id, direction) : false;
  }
  const otherRow = rows[rowIndex + (direction === 'above' ? -1 : 1)];
  const target = row.length > 1 ? row.find(module => module.id !== sourceId) : otherRow?.[0];
  return target ? placeModule(doc, sourceId, target.id, direction) : false;
}

export function bindModuleLayout(container, doc, ctx) {
  let source;
  let target;

  const clearTarget = () => {
    target?.removeAttribute('data-module-drop');
    target = undefined;
  };
  const finish = () => {
    clearTarget();
    source?.removeAttribute('data-module-dragging');
    source = undefined;
  };
  const dropPosition = (section, event) => {
    const bounds = section.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    if (x < .3) return 'left';
    if (x > .7) return 'right';
    return event.clientY < bounds.top + bounds.height / 2 ? 'above' : 'below';
  };
  const handle = event => event.target.closest('[data-module-grip]');
  const sectionFor = event => {
    const section = event.target.closest('[data-content-module]');
    return section?.parentElement.parentElement === container ? section : null;
  };

  container.ondragstart = event => {
    if (!handle(event)) return;
    source = sectionFor(event);
    if (!source) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-worldforge-module', source.dataset.contentModule);
    source.setAttribute('data-module-dragging', '');
  };
  container.ondragover = event => {
    if (!source) return;
    const section = sectionFor(event);
    clearTarget();
    if (!section || section === source) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    target = section;
    target.dataset.moduleDrop = dropPosition(section, event);
  };
  container.ondragleave = event => {
    if (!container.contains(event.relatedTarget)) clearTarget();
  };
  container.ondrop = event => {
    if (!source) return;
    event.preventDefault();
    const section = sectionFor(event);
    const moved = section && placeModule(doc, source.dataset.contentModule, section.dataset.contentModule, dropPosition(section, event));
    finish();
    if (moved) {
      ctx.touch(doc);
      ctx.render();
    }
  };
  container.ondragend = finish;
  container.onkeydown = event => {
    const grip = handle(event);
    const direction = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'above', ArrowDown: 'below' }[event.key];
    if (!grip || !direction || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    const id = grip.closest('[data-content-module]').dataset.contentModule;
    if (!moveModule(doc, id, direction)) return;
    const panelId = grip.closest('[data-doc]').dataset.doc;
    ctx.touch(doc);
    ctx.render();
    ctx.scope.querySelector(`[data-doc="${panelId}"] [data-content-module="${id}"] [data-module-grip]:not([hidden] *)`)?.focus();
  };
}
