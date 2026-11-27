import { icon } from './icons.js';
import { uid, createDocument } from './store.js';
import { normalizeTree, resolvePerson, addPerson, relatedPosition, connectPeople, removePerson, connectionGeometry, directions, nodeScale, nodeSize, NODE_W, NODE_H } from './tree-model.js';
const h = v => String(v ?? '').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const uiStates = new WeakMap();
function uiFor(doc) {
  if (!uiStates.has(doc)) uiStates.set(doc,{ selected:doc.treeMode === 'browse' ? null : doc.nodes[0]?.id ?? null, tool:'select' });
  return uiStates.get(doc);
}
const relations = ['父母','子女','伴侣','前任','兄弟姐妹','同父异母','养父母','继父母','朋友','导师','对手','盟友'];
const dirNames = {top:'上方',right:'右侧',bottom:'下方',left:'左侧'};

function personToolbar(node, person) {
  const id = node.id;
  const action = (command, symbol, title, text = '') =>
    `<button type="button" data-tree-command="${command}" data-id="${id}" aria-label="${title}" title="${title}">${icon(symbol)}${text ? `<span>${text}</span>` : ''}</button>`;
  return `<div class="person-toolbar">
    ${action('assign','link',person.card ? '替换角色卡片' : '分配角色卡片',person.card ? '替换' : '分配卡片')}
    ${person.card ? action('open-card','card','打开角色卡片') : action('create-card','user','创建角色卡片')}
    <label title="${person.card ? '更换关联角色封面' : '上传人物图片'}">${icon('image')}<input type="file" accept="image/*" data-person-image="${id}" hidden></label>
    ${action('person-note','book','添加人物备注')}${action('edit-person','pen','编辑人物')}${action('remove-person','trash','移除人物')}
  </div>`;
}

const annotationActions = id => `<div class="annotation-actions"><button data-tree-command="edit-annotation" data-id="${id}">编辑</button><button data-tree-command="remove-annotation" data-id="${id}">移除</button></div>`;

function sceneContent(doc,state,portrait) {
  const ui = uiFor(doc), browsing = doc.treeMode === 'browse';
  const byId = new Map(doc.nodes.map(node => [node.id,node]));
  const lines = doc.edges.map(edge => {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    if (!from || !to) return '';
    const g = connectionGeometry(from,to,edge), w = Math.max(56,edge.label.length*12+24);
    return `<g class="relation-edge" data-edge="${edge.id}"><path class="edge-hit" d="${g.path}"/><path class="edge-line" d="${g.path}"/><rect x="${g.x-w/2}" y="${g.y-13}" width="${w}" height="26" rx="9"/><text x="${g.x}" y="${g.y+4}">${h(edge.label)}</text></g>`;
  }).join('');
  const nodes = doc.nodes.map(node => {
    const person = resolvePerson(node,state), selected = ui.selected === node.id, name = h(person.name);
    return `<div class="person-card ${selected ? 'person-selected' : ''} ${!person.card&&!person.image ? 'person-unassigned' : ''}"
        data-person="${node.id}" style="left:${node.x}px;top:${node.y}px;--person-scale:${nodeScale(node)}" tabindex="0" role="group" aria-label="人物 ${name}">
      ${selected && !browsing ? personToolbar(node,person) : ''}
      <button class="person-image" data-tree-command="select-person" data-id="${node.id}" aria-label="选择人物 ${name}" aria-pressed="${selected}">
        ${person.image ? `<img src="${h(person.image)}" alt="${name}的角色图片" draggable="false">` : person.card ? portrait() :
          `<span class="person-image-placeholder">${icon('plus')}<small>独立人物</small></span>`}
      </button>
      <button class="person-name" data-tree-command="${browsing ? 'select-person' : 'edit-person'}" data-id="${node.id}" title="${name}">${name}</button>
      ${node.note ? `<div class="person-note-preview" title="${h(node.note)}">${icon('book')}${h(node.note)}</div>` : ''}
      ${browsing ? '' : directions.map(port => `<button class="person-port port-${port}" data-tree-command="add-relation" data-id="${node.id}"
        data-port="${port}" aria-label="在${name}${dirNames[port]}新增关系">${icon('plus')}</button>`).join('')}
    </div>`;
  }).join('');
  const annotations = doc.annotations.map(item => `<div class="relation-annotation annotation-${item.kind} ${ui.selected===item.id ? 'annotation-selected' : ''}"
      data-annotation="${item.id}" style="left:${item.x}px;top:${item.y}px" tabindex="0" role="group" aria-label="${item.kind==='text' ? '文本' : '备注'} ${h(item.title||item.content.slice(0,16))}">
    ${item.kind === 'note' ? `<header>${icon('book')}<strong>${h(item.title||'备注')}</strong>${browsing ? '' :
      `<button data-tree-command="edit-annotation" data-id="${item.id}" aria-label="编辑备注">${icon('pen')}</button>`}</header>` : ''}
    <p>${h(item.content)}</p>${!browsing && ui.selected===item.id ? annotationActions(item.id) : ''}
    </div>`).join('');
  return `<svg class="relation-lines" width="1" height="1" aria-label="人物关系连线">${lines}</svg>${nodes}${annotations}`;
}

function modeTools(ui,browsing) {
  const tools = [['select','cursor','选择与移动'],['pan','hand','拖动画布']];
  if (!browsing) tools.push(['independent','user','添加独立人物'],['note','book','添加备注'],['text','text','添加文本']);
  return tools.map(([command,symbol,title],index) => `<button type="button" class="${ui.tool===command ? 'active' : ''}"
    ${index<2 ? `aria-pressed="${ui.tool===command}"` : ''} data-tree-command="${command}" title="${title}" aria-label="${title}">${icon(symbol)}</button>`).join('');
}

export function renderRelationTree(doc,state,portrait) {
  normalizeTree(doc);
  const ui = uiFor(doc), browsing = doc.treeMode === 'browse';
  return `<div class="relation-editor" data-tree-mode="${browsing ? 'browse' : 'edit'}">
    <div class="relation-topbar"><span>${icon('tree')}人物关系画布</span>
      <div class="relation-top-actions"><div class="relation-mode-switch" role="group" aria-label="关系树模式">
        <button type="button" data-tree-command="mode-edit" aria-pressed="${!browsing}">编辑模式</button>
        <button type="button" data-tree-command="mode-browse" aria-pressed="${browsing}">浏览模式</button>
      </div><button class="text-button" data-tree-command="add-card">${icon('link')}添加角色卡片</button></div>
    </div>
    <div class="relation-viewport" data-relation-viewport tabindex="0" aria-label="人物关系画布，滚轮缩放画布，Ctrl 加滚轮缩放选中卡片">
      <div class="relation-scene" data-relation-scene>${sceneContent(doc,state,portrait)}</div>
      ${!doc.nodes.length&&!doc.annotations.length ? `<div class="relation-welcome"><div class="setup-symbol">${icon('tree')}</div><h2>添加关系图中的人物</h2>
        <p class="relation-edit-hint">人物卡片的四个方向都可以添加关系。</p><p class="relation-browse-hint">切换到编辑模式添加人物。</p>
        <button class="button primary" data-tree-command="add-card">${icon('link')}选择角色卡片</button>
        <button class="text-button" data-tree-command="independent">${icon('plus')}添加独立人物</button></div>` : ''}
    </div>
    <div class="relation-bottom">
      <div class="relation-inspect">
        <span class="relation-variant">${doc.nodes.length} 人物</span>
        <div class="relation-card-scale" role="group" aria-label="选中卡片大小" hidden>
          <span title="Ctrl + 滚轮">卡片大小</span><button type="button" data-tree-command="card-smaller" aria-label="缩小选中卡片">−</button>
          <output data-card-scale></output><button type="button" data-tree-command="card-larger" aria-label="放大选中卡片">＋</button>
        </div>
      </div>
      <div class="relation-tools">${modeTools(ui,browsing)}</div>
      <div class="relation-zoom"><button data-tree-command="zoom-out" aria-label="缩小关系画布" title="缩小（−）">−</button><span data-zoom-label>100%</span>
        <button data-tree-command="zoom-in" aria-label="放大关系画布" title="放大（+）">+</button><button data-tree-command="fit" aria-label="适应画布" title="适应画布（0）">${icon('expand')}</button></div>
    </div><div class="relation-context" data-relation-context hidden></div>
  </div>`;
}
export function bindRelationTree(el,doc,ctx,portrait,imageData) {
  normalizeTree(doc);
  const ui = uiFor(doc), editor = el.querySelector('.relation-editor');
  const viewport = el.querySelector('[data-relation-viewport]'), scene = el.querySelector('[data-relation-scene]');
  const context = el.querySelector('[data-relation-context]');
  const browsing = () => doc.treeMode === 'browse';
  const selectedNode = () => doc.nodes.find(node => node.id === ui.selected);
  const control = command => editor.querySelector(`[data-tree-command="${command}"]`);
  let drag = null, suppressClick = false, width = 0, height = 0;
  const hideContext = () => { context.hidden = true; context.replaceChildren(); };

  function applyView(v = doc.view) {
    if (!v) return;
    scene.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.zoom})`;
    viewport.style.backgroundSize = `${24*v.zoom}px ${24*v.zoom}px`;
    viewport.style.backgroundPosition = `${v.x}px ${v.y}px`;
    el.querySelector('[data-zoom-label]').textContent = `${Math.round(v.zoom*100)}%`;
    viewport.classList.toggle('pan-mode',ui.tool === 'pan');
  }

  function fit() {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    const objects = [...doc.nodes.map(n => ({ x:n.x,y:n.y,...nodeSize(n) })),
      ...doc.annotations.map(a => ({ x:a.x,y:a.y,w:230,h:150 }))];
    const minX = objects.length ? Math.min(...objects.map(o => o.x)) : 0;
    const minY = objects.length ? Math.min(...objects.map(o => o.y)) : 0;
    const maxX = objects.length ? Math.max(...objects.map(o => o.x+o.w)) : NODE_W;
    const maxY = objects.length ? Math.max(...objects.map(o => o.y+o.h)) : NODE_H;
    const zoom = Math.max(.3,Math.min(1,(w-60)/(maxX-minX+60),(h-80)/(maxY-minY+80)));
    doc.view = { x:(w-(maxX+minX)*zoom)/2, y:(h-(maxY+minY)*zoom)/2, zoom };
    applyView();
  }

  function resize() {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h || (width === w && height === h)) return;
    if (!doc.view) fit();
    else {
      if (width && height && !drag) {
        doc.view.x += (w-width)/2;
        doc.view.y += (h-height)/2;
      }
      applyView();
    }
    width = w;
    height = h;
  }
  resize();
  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(viewport);
  ctx.signal.addEventListener('abort', () => { sizeObserver.disconnect(); cancelDrag(); }, { once:true });

  function updateSelection() {
    const node = selectedNode();
    const focus = browsing() ? node?.id : null;
    const direct = new Set();
    if (focus) for (const edge of doc.edges) {
      if (edge.from === focus) direct.add(edge.to);
      if (edge.to === focus) direct.add(edge.from);
    }
    for (const current of scene.querySelectorAll('[data-person]')) {
      const id = current.dataset.person, selected = ui.selected === id;
      current.classList.toggle('person-selected',selected);
      current.classList.toggle('tree-related',direct.has(id) && !selected);
      current.classList.toggle('tree-muted',Boolean(focus && !selected && !direct.has(id)));
      current.querySelector('.person-image').setAttribute('aria-pressed',String(selected));
      const toolbar = current.querySelector('.person-toolbar');
      if (selected && !browsing()) {
        if (!toolbar) {
          current.insertAdjacentHTML('afterbegin',personToolbar(node,resolvePerson(node,ctx.state)));
          ctx.labelUploads(current);
        }
      } else toolbar?.remove();
    }
    for (const current of scene.querySelectorAll('[data-annotation]')) {
      const selected = current.dataset.annotation === ui.selected;
      current.classList.toggle('annotation-selected',selected);
      const actions = current.querySelector('.annotation-actions');
      if (selected && !browsing()) {
        if (!actions) current.insertAdjacentHTML('beforeend',annotationActions(ui.selected));
      } else actions?.remove();
    }
    for (const current of scene.querySelectorAll('[data-edge]')) {
      current.classList.remove('tree-related','tree-muted');
    }
    if (focus) for (const edge of doc.edges) {
      const current = scene.querySelector(`[data-edge="${edge.id}"]`);
      current?.classList.add(edge.from === focus || edge.to === focus ? 'tree-related' : 'tree-muted');
    }
    const scaleGroup = el.querySelector('.relation-card-scale');
    scaleGroup.hidden = !node;
    if (node) {
      scaleGroup.querySelector('[data-card-scale]').textContent = `${Math.round(nodeScale(node)*100)}%`;
      control('card-smaller').disabled = nodeScale(node) <= .5;
      control('card-larger').disabled = nodeScale(node) >= 2;
    }
  }

  function selectItem(id) {
    if (ui.selected === id) return;
    ui.selected = id;
    updateSelection();
  }

  function paint() {
    scene.innerHTML = sceneContent(doc,ctx.state,portrait);
    ctx.labelUploads(scene);
    applyView();
    updateSelection();
  }

  function save() {
    ctx.touch(doc);
    paint();
    el.querySelector('.relation-variant').textContent = `${doc.nodes.length} 人物`;
    if (doc.nodes.length || doc.annotations.length) el.querySelector('.relation-welcome')?.remove();
  }
  updateSelection();

  function placeItem(item, element) {
    if (!element) return;
    element.style.left = `${item.x}px`;
    element.style.top = `${item.y}px`;
    if (!element.hasAttribute('data-person')) return;
    element.style.setProperty('--person-scale',nodeScale(item));
    for (const edge of doc.edges) {
      if (edge.from !== item.id && edge.to !== item.id) continue;
      const from = edge.from === item.id ? item : doc.nodes.find(node => node.id === edge.from);
      const to = edge.to === item.id ? item : doc.nodes.find(node => node.id === edge.to);
      const group = scene.querySelector(`[data-edge="${edge.id}"]`);
      if (!from || !to || !group) continue;
      const g = connectionGeometry(from,to,edge), rect = group.querySelector('rect'), text = group.querySelector('text');
      group.querySelectorAll('path').forEach(path => path.setAttribute('d',g.path));
      rect.setAttribute('x',String(g.x-Number(rect.getAttribute('width'))/2));
      rect.setAttribute('y',String(g.y-13));
      text.setAttribute('x',String(g.x));
      text.setAttribute('y',String(g.y+4));
    }
  }

  function scaleCard(step) {
    const node = selectedNode();
    if (!node || drag) return;
    const before = nodeScale(node);
    const scale = Math.max(.5,Math.min(2,Math.round((before+step)*100)/100));
    if (before === scale) return;
    node.x += (before-scale)*NODE_W/2;
    node.y += (before-scale)*NODE_H/2;
    node.scale = scale;
    placeItem(node,scene.querySelector(`[data-person="${node.id}"]`));
    updateSelection();
    ctx.touch(doc);
  }

  function switchMode(mode) {
    if ((doc.treeMode ?? 'edit') === mode) return;
    cancelDrag();
    hideContext();
    doc.treeMode = mode;
    ui.tool = 'select';
    ui.selected = null;
    editor.dataset.treeMode = mode;
    control('mode-edit').setAttribute('aria-pressed',String(mode === 'edit'));
    control('mode-browse').setAttribute('aria-pressed',String(mode === 'browse'));
    el.querySelector('.relation-tools').innerHTML = modeTools(ui,browsing());
    paint();
    ctx.touch(doc);
  }

  const centerPoint=()=>({x:(viewport.clientWidth/2-doc.view.x)/doc.view.zoom-NODE_W/2,y:(viewport.clientHeight/2-doc.view.y)/doc.view.zoom-NODE_H/2});
  const freePosition=()=>{const p=centerPoint();while([...doc.nodes,...doc.annotations].some(n=>Math.abs(n.x-p.x)<240&&Math.abs(n.y-p.y)<240))p.x+=270;return p;};
  const characterCards=()=>ctx.state.docs.filter(d=>d.kind==='card'&&d.category==='角色');
  const personName=n=>resolvePerson(n,ctx.state).name;
  function cardForm({node=null,source=null,port='bottom',relation='关联',position=null}={}) {
    hideContext();const cards=characterCards(),p=node?resolvePerson(node,ctx.state):null;
    ctx.formModal(node?'分配 / 替换角色卡片':source?`在${dirNames[port]}新增关系`:'添加角色卡片',`<label>角色卡片<select name="cardId"><option value="__new__">创建一张新角色卡片</option>${cards.map(c=>`<option value="${c.id}">${h(c.title)}</option>`).join('')}</select></label>`+ctx.labelField('人物名称','name','新角色')+(source?ctx.labelField('关系名称','relation','例如：伙伴'):'')+`<p class="field-hint">关联后会同步角色卡片的名称与图片。新建卡片将同时保存到左侧文档库。</p>`,v=>{
      let card=cards.find(c=>c.id===v.cardId);
      if(!card){if(!v.name.trim()){ctx.toast('请输入角色名称。');return false;}card=createDocument('card',{title:v.name.trim(),folderId:ctx.state.activeFolder});ctx.state.docs.push(card);}
      const person=node||addPerson(doc,{...(position||source&&relatedPosition(doc,source,port)||freePosition())});
      person.cardId=card.id;person.name=card.title;
      if(source)connectPeople(doc,source,person,v.relation.trim()||relation,port);
      ui.selected=person.id;if(!node&&doc.nodes.length===1)doc.view=null;ctx.touch(doc);ctx.render();
    },'保存',{cardId:p?.card?.id||(source?'__new__':cards[0]?.id||'__new__'),name:p?.name||cards[0]?.title||'新角色',relation});
    const form=ctx.scope.querySelector('.dialog-form'),select=form.elements.cardId,input=form.elements.name;
    const sync=()=>{const c=cards.find(c=>c.id===select.value);input.disabled=!!c;input.required=!c;input.value=c?.title||(node?.name||'');};sync();select.onchange=sync;
  }
  function independentForm(node=null,position=null) {
    hideContext();ctx.formModal(node?'编辑人物':'添加独立人物',ctx.labelField('人物名称','name','添加名称')+ctx.labelField('身份','role','例如：旅人',false)+`<label>人物备注<textarea name="note" rows="3" maxlength="1000" placeholder="记下关于 TA 的一些细节…"></textarea></label>`+(node?.cardId?'<p class="field-hint">此人物已关联角色卡片。修改名称会同步到对应卡片。</p>':'<p class="field-hint">独立人物可以之后创建或分配角色卡片。</p>'),v=>{
      if(!v.name.trim())return false;
      const n=node||addPerson(doc,position||freePosition());n.name=v.name.trim();n.role=v.role;n.note=v.note;
      const card=ctx.state.docs.find(d=>d.id===n.cardId);if(card){card.title=n.name;ctx.touch(card);}
      ui.selected=n.id;if(!node&&doc.nodes.length===1)doc.view=null;ctx.touch(doc);ctx.render();
    },'保存',node?{...node,name:personName(node)}:{});
  }
  function annotationForm(kind='note',annotation=null,node=null) {
    hideContext();ctx.formModal(annotation?'编辑'+(kind==='text'?'文本':'备注'):'添加'+(kind==='text'?'文本':'备注'),(kind==='note'?ctx.labelField('备注标题','title','例如：关系设想',false):'')+`<label>${kind==='text'?'文本内容':'备注内容'}<textarea name="content" rows="5" required maxlength="2000" placeholder="自由写下你的想法…"></textarea></label>`,v=>{
      if(!v.content.trim())return false;
      const a=annotation||{id:uid(),kind,...(node?{x:node.x+250,y:node.y+40}:freePosition()),nodeId:node?.id||null};a.title=v.title||'';a.content=v.content;
      if(!annotation)doc.annotations.push(a);ui.selected=a.id;if(!annotation)fit();save();
    },'保存',annotation||{});
  }
  function edgeForm(edge) {
    ctx.formModal('编辑关系',ctx.labelField('关系名称','label')+`<p class="field-hint">${h(personName(doc.nodes.find(n=>n.id===edge.from)))} → ${h(personName(doc.nodes.find(n=>n.id===edge.to)))}</p><button type="button" class="button danger" data-remove-edge>移除这条关系</button>`,v=>{if(!v.label.trim())return false;edge.label=v.label.trim();save();},'保存',edge);
    ctx.scope.querySelector('[data-remove-edge]').onclick=()=>{ctx.confirmDelete('移除关系', '这条关系连线会从画布中移除。', () => { doc.edges=doc.edges.filter(e=>e.id!==edge.id);save(); });};
  }
  function relationMenu(source,port) {
    ui.selected=source.id;paint();context.hidden=false;
    context.innerHTML=`<span class="small-label">${dirNames[port]} · 新增关系</span><div class="relationship-choices">${relations.map(label=>`<button data-relation-label="${label}">${icon('users')}${label}</button>`).join('')}</div><button data-custom-relation>${icon('plus')}创建自定义关系</button><button data-link-existing>${icon('link')}链接画布中的现有人物</button><button data-placeholder>${icon('user')}添加待分配的人物卡片</button><button data-context-close class="context-dismiss">取消</button>`;
    const vr=viewport.getBoundingClientRect(),er=editor.getBoundingClientRect();
    const px=doc.view.x+(source.x+nodeSize(source).w+25)*doc.view.zoom,py=doc.view.y+(source.y+40)*doc.view.zoom;
    context.style.left=`${Math.max(8,Math.min(editor.clientWidth-278,px))}px`;context.style.top=`${Math.max(45,Math.min(editor.clientHeight-400,py+vr.top-er.top))}px`;
    context.querySelectorAll('[data-relation-label]').forEach(b=>b.onclick=()=>cardForm({source,port,relation:b.dataset.relationLabel}));
    context.querySelector('[data-custom-relation]').onclick=()=>cardForm({source,port,relation:'自定义关系'});
    context.querySelector('[data-context-close]').onclick=hideContext;
    context.querySelector('[data-placeholder]').onclick=()=>{const n=addPerson(doc,{...relatedPosition(doc,source,port),name:''});connectPeople(doc,source,n,'关联',port);ui.selected=n.id;hideContext();fit();save();};
    context.querySelector('[data-link-existing]').onclick=()=>{
      const people=doc.nodes.filter(n=>n.id!==source.id);if(!people.length)return ctx.toast('画布中还没有其他人物，可以先新增一个。');
      hideContext();ctx.formModal('链接现有人物',`<label>目标人物<select name="to">${people.map(n=>`<option value="${n.id}">${h(personName(n))}</option>`).join('')}</select></label>`+ctx.labelField('关系名称','label','例如：伙伴'),v=>{if(!v.label.trim())return false;connectPeople(doc,source,people.find(n=>n.id===v.to),v.label.trim(),port);save();},'连接');
    };
  }
  function removeForm(type,item) {
    ctx.formModal(type==='person'?'移除人物':'移除'+(item.kind==='text'?'文本':'备注'),`<p>${type==='person'?'仅移除画布中的人物和连接，对应角色卡片仍保留在文档库。':'移除画布上的这项内容？'}</p>`,()=>{if(type==='person')removePerson(doc,item.id);else doc.annotations=doc.annotations.filter(a=>a.id!==item.id);ui.selected=null;ctx.touch(doc);ctx.render();},'移除');
  }
  editor.onclick=e=>{
    if (suppressClick && e.detail > 0 && viewport.contains(e.target)) { suppressClick = false; return; }
    const button=e.target.closest('[data-tree-command]');if(!button)return;
    const command=button.dataset.treeCommand,node=doc.nodes.find(n=>n.id===button.dataset.id),annotation=doc.annotations.find(a=>a.id===button.dataset.id);
    if(command==='add-card')cardForm();
    if(command==='independent')independentForm();
    if(command==='note'||command==='text')annotationForm(command);
    if(command==='edit-person')independentForm(node);
    if(command==='assign')cardForm({node});
    if(command==='create-card'){
      ctx.formModal('为人物创建角色卡片',ctx.labelField('卡片名称','name','新角色'),v=>{if(!v.name.trim())return false;const card=createDocument('card',{title:v.name.trim(),image:node.image||'',folderId:ctx.state.activeFolder});ctx.state.docs.push(card);node.cardId=card.id;node.name=card.title;ctx.touch(doc);ctx.render();},'创建',{name:node.name||'新角色'});
    }
    if(command==='open-card'&&node.cardId)ctx.openCard(node.cardId);
    if(command==='person-note')ctx.formModal('人物备注',`<label>备注内容<textarea name="note" rows="4" maxlength="1000"></textarea></label>`,v=>{node.note=v.note;save();},'保存',{note:node.note});
    if(command==='remove-person')removeForm('person',node);
    if(command==='edit-annotation')annotationForm(annotation.kind,annotation);
    if(command==='remove-annotation')removeForm('annotation',annotation);
    if (command === 'select-person') { selectItem(node.id); hideContext(); }
    if (command === 'add-relation') relationMenu(node,button.dataset.port);
    if (command === 'mode-edit' || command === 'mode-browse') switchMode(command.slice(5));
    if (command === 'card-smaller' || command === 'card-larger') scaleCard(command === 'card-larger' ? .1 : -.1);
    if (command === 'select' || command === 'pan') {
      ui.tool = command;
      hideContext();
      for (const name of ['select','pan']) {
        control(name).classList.toggle('active',name === command);
        control(name).setAttribute('aria-pressed',String(name === command));
      }
      applyView();
    }
    if (command === 'fit' && !drag) { fit(); ctx.touch(doc); hideContext(); }
    if (command === 'zoom-in' || command === 'zoom-out') {
      zoomAt(viewport.clientWidth/2,viewport.clientHeight/2,command === 'zoom-in' ? 1.15 : 1/1.15);
    }
  };

  function zoomAt(x,y,factor) {
    if (!doc.view || drag) return;
    const old = doc.view.zoom, next = Math.max(.3,Math.min(2,old*factor));
    if (next === old) return;
    doc.view.x = x-(x-doc.view.x)*next/old;
    doc.view.y = y-(y-doc.view.y)*next/old;
    doc.view.zoom = next;
    applyView();
    ctx.touch(doc);
    hideContext();
  }

  viewport.onwheel = event => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const delta = Math.max(-100,Math.min(100,event.deltaY*unit));
    if (!delta) return;
    if (event.ctrlKey) {
      scaleCard(-Math.sign(delta)*Math.max(.01,Math.abs(delta)*.001));
      return;
    }
    const rect = viewport.getBoundingClientRect();
    zoomAt(event.clientX-rect.left,event.clientY-rect.top,Math.exp(-delta*.0015));
  };
  viewport.ondragstart = event => { event.preventDefault(); };

  viewport.onpointerdown = event => {
    suppressClick = false;
    if (drag || !doc.view || ![0,1].includes(event.button) ||
      event.target.closest('.relation-welcome [data-tree-command]')) return;
    const middle = event.button === 1;
    if (!middle && event.target.closest('.person-port,.person-toolbar,.annotation-actions,header button')) return;
    const person = event.target.closest('[data-person]'), annotation = event.target.closest('[data-annotation]');
    const canMoveItem = !middle && (browsing() || ui.tool !== 'pan');
    const item = !canMoveItem ? null : person ? doc.nodes.find(n=>n.id===person.dataset.person) :
      !browsing() && annotation ? doc.annotations.find(a=>a.id===annotation.dataset.annotation) : null;
    hideContext();
    if (item) selectItem(item.id);
    drag = { item, preview:{ ...(item ?? doc.view) }, element:person ?? annotation,
      clearOnClick:!middle && !person && !annotation && !event.target.closest('[data-edge]'),
      pointer:event.pointerId, clientX:event.clientX, clientY:event.clientY,
      x:item?.x ?? doc.view.x, y:item?.y ?? doc.view.y, zoom:doc.view.zoom, moved:false };
    if (middle) event.preventDefault();
  };

  function moveDrag(event) {
    const dx = event.clientX-drag.clientX, dy = event.clientY-drag.clientY;
    if (!drag.moved && Math.hypot(dx,dy) < 3) return;
    if (!drag.moved) {
      viewport.setPointerCapture(event.pointerId);
      drag.moved = true;
      viewport.classList.add('tree-dragging');
      drag.element?.classList.toggle('tree-lifted',Boolean(drag.item));
    }
    const target = drag.preview;
    const zoom = drag.item ? drag.zoom : 1;
    target.x = drag.x+dx/zoom;
    target.y = drag.y+dy/zoom;
    if (drag.item) placeItem(target,drag.element); else applyView(target);
  }

  function endDrag() {
    const last = drag;
    drag = null;
    viewport.classList.remove('tree-dragging');
    last?.element?.classList.remove('tree-lifted');
    if (last && viewport.hasPointerCapture(last.pointer)) viewport.releasePointerCapture(last.pointer);
  }

  function cancelDrag() {
    if (!drag) return;
    if (drag.moved) {
      if (drag.item) placeItem(drag.item,drag.element); else applyView();
    }
    endDrag();
  }

  viewport.onpointermove = event => { if (drag?.pointer === event.pointerId) moveDrag(event); };
  viewport.onpointerup = event => {
    if (drag?.pointer !== event.pointerId) return;
    if (drag.moved) {
      moveDrag(event);
      Object.assign(drag.item ?? doc.view,{ x:drag.preview.x,y:drag.preview.y });
      suppressClick = true;
      ctx.touch(doc);
    } else if (drag.clearOnClick) selectItem(null);
    endDrag();
  };
  viewport.onpointercancel = viewport.onlostpointercapture = event => {
    if (drag?.pointer === event.pointerId) cancelDrag();
  };
  viewport.onpointerleave = event => {
    if (drag?.pointer === event.pointerId && !drag.moved) cancelDrag();
  };

  viewport.ondblclick = event => {
    if (browsing() || event.target.closest('.person-toolbar,.person-port,.person-name,.annotation-actions,header button')) return;
    const edge = event.target.closest('[data-edge]'), person = event.target.closest('[data-person]'), annotation = event.target.closest('[data-annotation]');
    if (edge) edgeForm(doc.edges.find(item => item.id === edge.dataset.edge));
    else if (person) independentForm(doc.nodes.find(item => item.id === person.dataset.person));
    else if (annotation) {
      const item = doc.annotations.find(a => a.id === annotation.dataset.annotation);
      annotationForm(item.kind,item);
    }
  };

  const arrows = { ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1] };
  viewport.onkeydown = event => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
      event.target.closest('input,textarea,select,[contenteditable]')) return;
    if (event.key === 'Escape') {
      if (drag) cancelDrag();
      else if (!context.hidden) hideContext();
      else selectItem(null);
      return;
    }
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault();
      zoomAt(viewport.clientWidth/2,viewport.clientHeight/2,event.key === '-' ? 1/1.15 : 1.15);
      return;
    }
    if (event.key === '0') { event.preventDefault(); if (!drag) { fit(); ctx.touch(doc); } return; }
    const card = event.target.closest('[data-person]');
    if (card && !event.target.closest('button') && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault(); selectItem(card.dataset.person); return;
    }
    const direction = arrows[event.key];
    if (direction && !drag && (card || event.target === viewport)) {
      if (!doc.view || event.target.closest('.person-toolbar,.person-port')) return;
      const [dx,dy] = direction;
      event.preventDefault();
      if (card) {
        const node = doc.nodes.find(item => item.id === card.dataset.person);
        selectItem(node.id);
        const step = event.shiftKey ? 30 : 8;
        node.x += dx*step;
        node.y += dy*step;
        placeItem(node,card);
      } else {
        doc.view.x -= dx*40;
        doc.view.y -= dy*40;
        applyView();
      }
      ctx.touch(doc);
    }
  };
  editor.addEventListener('keydown',event => { if (event.key === 'Escape' && !viewport.contains(event.target)) hideContext(); },{ signal:ctx.signal });
  editor.onchange=async e=>{const id=e.target.dataset.personImage;if(!id)return;const node=doc.nodes.find(n=>n.id===id);try{if(!e.target.files[0])return;const image=await ctx.track(imageData(e.target.files[0])),card=ctx.state.docs.find(d=>d.id===node.cardId);if(card){card.image=image;ctx.touch(card);}else node.image=image;ctx.touch(doc);ctx.render();}catch(error){ctx.toast(error.message);}};
}
