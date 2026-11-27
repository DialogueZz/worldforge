import { timelineZoom } from '../../../electron/workbench-tools';
import { icon } from './icons.js';
import { searchableText, uid } from './store.js';
import { axisFor, buildScale, calendarFor, cardsById, compareYears, detachEvent, displayYear, entityKind,
  entityKinds, eventAttributeKinds, eventAttributeLinks, eventDate, limits, registerTags, rememberTimeline, sharedEvents, tagNames, timelineConflicts, timelineDocs,
  titleOf, undoTimeline, validParent, validYear, worldTimeline } from './timeline-model.js';
import { alternateView, axisRows, eraBands, factionNames, groupKinds, matchFocus, metro, ruler, tableColumns, viewNames } from './timeline-views.js';
import { bindTimelineTools } from './timeline-tools.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const views = new WeakMap();
const tagColors = ['--accent', '--timeline-tone', '--timeline-light', '--timeline-soft'];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const cardGap = 7;
const groupHeaderHeight = 34;
const groupHeaderGap = 5;
const rowGap = 16;
const collapseAt = 4;
const cardHeight = 38;
const eventEnd = event => validYear(event.endYear)&&event.endYear>event.year?event.endYear:event.year;
const withinScale = (event,scale) => validYear(event.year)&&event.year<=scale.max&&eventEnd(event)>=scale.min;

// Older workbenches store the event's category under "lane".
const tagOf = event => event.lane.trim();
const tagColor = (tag='') => {
  let hash = 0;
  for (const char of tag) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  return tag ? `var(${tagColors[hash % tagColors.length]})` : 'var(--accent)';
};

export function renderTimelineControls(doc) {
  return `<div class="timeline-controls">
    <span class="timeline-count" data-timeline-count>${doc.events.length} 个事件</span>
    <button type="button" class="button compact" data-timeline-action="settings" title="时间轴设置">时间轴</button>
    <button type="button" class="button compact" data-timeline-action="conflicts" title="时间冲突" hidden>冲突</button>
    <button type="button" class="button compact timeline-add-event" data-add-event aria-label="添加事件" title="添加事件">${icon('plus')}<span>添加事件</span></button>
  </div>`;
}

export function renderTimeline() {
  return `<div class="timeline-editor">
    <nav class="timeline-view-bar" aria-label="时间线视图">
      <div class="timeline-view-segments" role="group" aria-label="切换视图">
      ${Object.entries(viewNames).map(([key,label])=>`<button type="button" data-timeline-view="${key}" aria-pressed="${key==='track'}">${label}</button>`).join('')}</div>
      <button type="button" data-timeline-action="present">展示</button></nav>
    <div class="timeline-view-tools" data-timeline-tools></div>
    <div class="timeline-add-menu" popover="auto" role="group" aria-label="新增">
      <button type="button" data-timeline-action="era-new">新增时代</button>
      <button type="button" data-timeline-action="lineEdit">新增故事线</button>
    </div>
    <div class="timeline-body">
    <div class="timeline-workarea">
      <aside class="timeline-track-rail" aria-label="轨道"><div class="timeline-track-rail-heading"><strong>轨道</strong></div>
        <div class="timeline-track-rail-body"><div data-timeline-lines></div></div></aside>
      <div class="timeline-scroll" tabindex="0" aria-label="时间线，Ctrl 加滚轮缩放，Ctrl 加左键拖动画布"><div class="timeline-stage"></div></div>
    <div class="timeline-bottom-bar"><button type="button" class="timeline-minimap" aria-label="时间线小地图"></button>
    <div class="timeline-zoom" role="group" aria-label="时间线缩放">
      <button type="button" class="icon-button" data-timeline-zoom="-1" aria-label="缩小时间线">−</button>
      <button type="button" class="icon-button" data-timeline-zoom="1" aria-label="放大时间线">+</button>
      <output data-timeline-scale></output>
      <button type="button" class="button compact" data-timeline-fit>适应窗口</button>
      <button type="button" class="button compact" data-timeline-action="locate">定位到选中</button>
    </div></div>
    </div>
    <aside class="timeline-inspector" aria-label="事件详情" hidden></aside>
    </div>
    <output class="timeline-drag-status" hidden></output>
    <div class="timeline-present-heading" hidden></div>
    <button type="button" class="button compact timeline-exit-present" data-timeline-action="exit" hidden>退出展示</button>
  </div>`;
}

function renderEvent(event, view, model, layout) {
  const title = event.title.trim();
  const names = tagNames(model.state,event);
  const tag = names[0];
  const tint=model.tags.find(item=>item.name===tag)?.color??tagColor(tag);
  const main = event.importance === 'main';
  const warnings=model.conflicts.some(item=>item.event===event&&!item.ignored);
  const ages=(event.relatedCardIds??[]).flatMap(id=>{
    const card=model.cards.get(id);
    const start=card?.lifespan?.start;
    return entityKind(card)==='person'&&validYear(event.year)&&validYear(start)&&event.year>=start
      ? [card.title+' '+(event.year-start)+' 岁']:[];
  });
  const { width,kind }=layout??{};
  return `<button type="button" class="timeline-event" data-event="${event.id}" data-highlight-year="${event.year}"
    ${main ? 'data-main' : ''} ${event.importance==='detail'?'data-detail':''} ${kind?`data-${kind}`:''} ${warnings?'data-conflict':''}
    ${event.id === view.selectedId ? 'data-selected' : ''} ${view.selection.has(event.id)?'data-multiselect':''}
    style="--tag-color:${tint};${width==null?'':`width:${width}px`}" aria-label="${escape(titleOf(event)+' · '+eventDate(event,model.calendar))}"
    title="${escape([titleOf(event),eventDate(event,model.calendar),...ages,event.description].filter(Boolean).join('\n'))}">
    <strong ${title ? '' : 'class="timeline-untitled"'}>${main ? '<span aria-label="主线">★</span> ' : ''}${warnings?'⚠ ':''}${escape(titleOf(event))}</strong>
    <span class="timeline-event-meta"><span class="event-year">${escape(eventDate(event,model.calendar))}</span>
      ${tag ? `<span class="timeline-tag">${escape(names.join('、'))}</span>` : ''}
      ${ages.length?`<span title="${escape(ages.join('、'))}">${escape(ages[0])}</span>`:''}
      ${event.relatedCardIds?.some(id=>model.cards.has(id)) ? `<span class="timeline-link-count" title="关联卡片">${icon('link')}${event.relatedCardIds.filter(id=>model.cards.has(id)).length} 项</span>` : ''}</span>
  </button>`;
}

function renderTrack(row, index, width, scale, view, model) {
  const { label:lane,events,lifespan,key:rowKey }=row;
  const {position}=scale;
  const byYear = new Map();
  for (const event of events) {
    if (!byYear.has(event.year)) byYear.set(event.year, []);
    byYear.get(event.year).push(event);
  }
  const groups = [];
  let nearby = [];
  let trackHeight = 68;
  const sparseDots=(width-48)/Math.max(1,scale.max-scale.min)<5 && events.length>3;
  const dates=[...byYear.keys()];
  const crowded=dates.some((year,i)=>i>=4&&position(year)-position(dates[i-4])<170);
  const compact=!view.forceCards&&events.some(event=>eventEnd(event)===event.year)&&(sparseDots||crowded);
  const importance={main:3,normal:2,detail:1};
  for (const [year, items] of byYear) {
    const x = position(year);
    const key = JSON.stringify([rowKey, year]);
    const expandable = items.length >= collapseAt;
    const open = !expandable || view.expanded.has(key);
    const sorted=[...items].sort((a,b)=>(importance[b.importance]??2)-(importance[a.importance]??2));
    const cards=(open?sorted:sorted.slice(0,2)).map(event=>{
      const end=eventEnd(event);
      if(end===year)return {event,width:Math.min(width-x,compact?18:126),
        kind:compact?'dot':'point',height:23};
      const durationWidth=Math.max(1,position(end)-x);
      return {event,width:durationWidth,kind:durationWidth<42?'short-range':'range',
        height:durationWidth<42?16:cardHeight};
    });
    const heading = items.length > 1 ? groupHeaderHeight : 0;
    const headingWidth=heading?Math.min(width-x,compact?78:150):0;
    const groupWidth=Math.max(headingWidth,...cards.map(card=>card.width));
    const height = heading + cards.reduce((sum,card)=>sum+card.height,0) + (cards.length-1)*cardGap + (heading?groupHeaderGap:0);
    nearby = nearby.filter(group => group.right + 12 > x);
    let top = 15;
    for (const group of nearby) {
      if (top + height + rowGap <= group.top) break;
      top = Math.max(top, group.bottom + rowGap);
    }
    const bottom = top + height;
    nearby.push({ top, bottom, right: x + groupWidth });
    nearby.sort((a, b) => a.top - b.top);
    trackHeight = Math.max(trackHeight, bottom + rowGap);
    groups.push({ year, items, x, top, key, expandable, open, cards, headingWidth });
  }
  return `<section class="timeline-track" data-rail-row="${index}" ${compact?'data-dot-track':''}>
    <div class="timeline-track-content" style="height:${trackHeight}px">
    ${lifespan?`<i class="timeline-lifespan" aria-label="存续期" style="left:${position(lifespan.start??scale.min)}px;width:${Math.max(1,position(lifespan.end??scale.max)-position(lifespan.start??scale.min))}px"></i>`:''}
    ${groups.map(({ year, items, x, top, key, expandable, open, cards, headingWidth }) => {
      const heading = `${displayYear(year,model.calendar)} · ${items.length} 个事件`;
      const shortHeading=headingWidth<112;
      const header = expandable
        ? `<button type="button" class="timeline-group-heading" data-timeline-group="${escape(key)}"
          data-highlight-year="${year}" aria-expanded="${open}" aria-label="${escape(heading)}" title="${escape(heading)}" style="width:${headingWidth}px">
          <span>${shortHeading?(open?'收起':'+'+(items.length-2)):escape(heading)+' · '+(open?'收起':'+'+(items.length-2))}</span>${icon('chevron')}</button>`
        : items.length > 1 ? `<div class="timeline-group-heading" title="${escape(heading)}" style="width:${headingWidth}px"><span>${shortHeading?items.length+' 项':escape(heading)}</span></div>` : '';
      const color = row.color ?? tagColor(lane ?? (items.length === 1 ? tagOf(items[0]) : ''));
      return `<i class="timeline-guide" data-guide-year="${year}" style="--anchor-x:${x}px;--guide-height:${top}px" aria-hidden="true"></i>
        <div class="timeline-cluster" style="left:${x}px;top:${top}px;--tag-color:${color}">
          ${header}${cards.map(card=>renderEvent(card.event,view,model,card)).join('')}
        </div>`;
    }).join('')}
    </div></section>`;
}

function renderStage(width, view, model) {
  if (!['track','metro'].includes(view.mode)) return alternateView(view.mode,model.events,model,view);
  const { scale }=model, {position}=scale;
  const dated=model.projectedEvents.filter(event=>validYear(event.year)&&!event.parentId);
  const events=dated.filter(event=>withinScale(event,scale));
  const edgeCounts=[dated.filter(e=>eventEnd(e)<scale.min).length,dated.filter(e=>e.year>scale.max).length];
  const gridYears=new Map(scale.ticks);
  for(const event of events)for(const year of [event.year,eventEnd(event)]){
    if(year>=scale.min&&year<=scale.max&&!gridYears.has(year))gridYears.set(year,false);
  }
  return ruler(scale,model)+(view.showEraRange?eraBands(scale,model.eras):'')+
    (edgeCounts.some(Boolean)?`<div class="timeline-edge-counts">左侧还有 ${edgeCounts[0]} 个 · 右侧还有 ${edgeCounts[1]} 个</div>`:'')+`
    <div class="timeline-grid" aria-hidden="true">${[...gridYears].map(([year,major]) =>
    `<i data-guide-year="${year}" ${major?'data-grid-major':''} style="left:${position(year)}px"></i>`).join('')}</div>
    ${model.group==='faction'&&model.factions.length ? renderFactionLinks(model,model.rows,view) : ''}
    ${view.mode==='metro'?metro(events,model.rows,scale,model,view.metroBend):model.rows.map((row,index)=>renderTrack(row,index,width,scale,view,model)).join('')}
    ${model.projectedEvents.filter(event=>!validYear(event.year)).map(event=>`<p class="timeline-undated">待定日期 · ${renderEvent(event,view,model)}</p>`).join('')}
    ${model.events.length?'':'<p class="timeline-empty-message">还没有事件。点击「添加事件」开始编排。</p>'}`;
}

function renderFactionLinks(model,rows,view) {
  const ids=rows.filter(row=>model.cards.has(row.key)).map(row=>row.key);
  const links=model.factions.filter(item=>ids.includes(item.a)&&ids.includes(item.b)&&item.since>=model.scale.min&&item.since<=model.scale.max)
    .sort((a,b)=>a.since-b.since);
  const visible=view.allFactions?links:links.slice(0,6);
  if(!links.length)return '';
  const height=ids.length*19+14;
  return `<div class="timeline-faction-links"><svg width="48" height="${height}" aria-hidden="true">
    ${visible.map(link=>{
      const from=13+ids.indexOf(link.a)*19,to=13+ids.indexOf(link.b)*19;
      return `<path d="M 44 ${from} C 4 ${from}, 4 ${to}, 44 ${to}" fill="none" stroke="currentColor" ${link.type==='vassal'?'stroke-dasharray="4 3"':''}/>`;
    }).join('')}</svg><div>${visible.map(link=>`<div>${escape(model.cards.get(link.a).title+' · '+factionNames[link.type]+' · '+model.cards.get(link.b).title)} · ${escape(displayYear(link.since,model.calendar))}</div>`).join('')}
    ${links.length>6?`<button type="button" data-timeline-action="more-factions">${view.allFactions?'收起':'+ '+(links.length-6)+' 条关系'}</button>`:''}</div></div>`;
}

const attributeIcons = { person:'user', place:'pin', faction:'users' };

function bindRelatedCards(form, state, links, attributes, activeAttributes, openCard) {
  const groups = form.querySelector('[data-related-selected]');
  const input = form.querySelector('[data-related-search]');
  const picker = form.querySelector('[data-related-attribute]');
  const choices = form.querySelector('[data-related-results]');
  const notice = form.querySelector('[data-related-status]');
  const create = form.querySelector('[data-new-attribute]');
  const nameField = create.querySelector('input');
  const cards = cardsById(state);
  const folders = new Map(state.folders.map(folder => [folder.id, folder.name]));
  const searchable = [...cards.values()].map(card => ({ card, text:searchableText(card) }));

  function paintOptions(selected=picker.value) {
    picker.innerHTML='<option value="">按卡片类型匹配</option>'+attributes.map(({id,name})=>
      '<option value="'+id+'">'+escape(name)+'</option>').join('');
    picker.value=selected;
  }

  function paintSelected() {
    const names=attributes.filter(item=>Object.hasOwn(entityKinds,item.id)||activeAttributes.has(item.id));
    if([...links.keys()].some(key=>key.startsWith('legacy:')))names.push({id:'legacy',name:'已有链接'});
    groups.innerHTML=names.map(({id,name})=>{
      const linked=[...links.values()].filter(link=>link.attributeId===id);
      return '<div class="timeline-related-group"><button type="button" data-choose-attribute="'+id+'" title="搜索'+escape(name)+'卡片">'+
        icon(attributeIcons[id]??'card')+escape(name)+'</button><div class="timeline-related-items">'+linked.map(({cardId})=>{
          const card=cards.get(cardId);
          const title=card?.title||'卡片已移除';
          return '<span class="timeline-related-chip">'+(card?
            '<button type="button" data-related-open="'+cardId+'" title="打开 '+escape(title)+'">'+escape(title)+icon('newTab')+'</button>':
            '<span>'+title+'</span>')+'<button type="button" data-related-remove="'+id+':'+cardId+'" aria-label="取消关联 '+escape(title)+'">'+
            icon('close')+'</button></span>';
        }).join('')+(!linked.length?'<small>暂无关联</small>':'')+'</div></div>';
    }).join('');
  }

  function paintChoices() {
    const terms=input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const kind=picker.value;
    const items=terms.length?searchable.flatMap(({card,text})=>{
      const type=entityKind(card);
      const attribute=kind||type;
      if(!attribute||Object.hasOwn(entityKinds,kind)&&type!==kind||links.has(attribute+':'+card.id))return [];
      const name=attributes.find(item=>item.id===attribute)?.name??'';
      if(!terms.every(term=>(text+' '+name).includes(term)))return [];
      return [{card,attribute}];
    }):[];
    choices.hidden=!items.length;
    choices.innerHTML=items.slice(0,12).map(({card,attribute})=>{
      const detail=[card.subtype||card.category,card.aliases,folders.get(card.folderId)].filter(Boolean).join(' · ');
      return '<li><button type="button" data-related-add="'+card.id+'" data-link-attribute="'+attribute+'">'+
        icon(attributeIcons[attribute]??'card')+'<span><strong>'+escape(card.title)+'</strong><small>'+escape(detail)+
        '</small></span>'+icon('plus')+'</button></li>';
    }).join('');
    notice.textContent=!terms.length?'':!items.length?'没有匹配的卡片':items.length>12?'找到 '+items.length+' 张卡片，继续输入可缩小范围':'找到 '+items.length+' 张卡片';
  }

  groups.onclick=event=>{
    const link=event.target.closest('[data-related-open]');
    if(link){openCard(link.dataset.relatedOpen);return;}
    const field=event.target.closest('[data-choose-attribute]');
    if(field&&field.dataset.chooseAttribute!=='legacy'){
      picker.value=field.dataset.chooseAttribute;paintChoices();input.focus();return;
    }
    const remove=event.target.closest('[data-related-remove]');
    if(remove){links.delete(remove.dataset.relatedRemove);paintSelected();paintChoices();input.focus();}
  };
  choices.onclick=event=>{
    const add=event.target.closest('[data-related-add]');
    if(!add)return;
    const cardId=add.dataset.relatedAdd, attributeId=add.dataset.linkAttribute;
    links.set(attributeId+':'+cardId,{attributeId,cardId});
    if(!Object.hasOwn(entityKinds,attributeId))activeAttributes.add(attributeId);
    input.value='';paintSelected();paintChoices();input.focus();
  };
  form.querySelector('[data-related-create]').onclick=()=>{create.hidden=!create.hidden;if(!create.hidden)nameField.focus();};
  const addAttribute=()=>{
    const name=nameField.value.trim();
    if(!name){nameField.focus();return;}
    const match=attributes.find(item=>item.name.toLowerCase()===name.toLowerCase());
    const attribute=match??{id:uid(),name};
    if(!match)attributes.push(attribute);
    if(!Object.hasOwn(entityKinds,attribute.id))activeAttributes.add(attribute.id);
    nameField.value='';create.hidden=true;
    paintOptions(attribute.id);paintSelected();paintChoices();input.focus();
  };
  create.querySelector('button').onclick=addAttribute;
  nameField.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();addAttribute();}};
  input.oninput=paintChoices;
  picker.onchange=paintChoices;
  input.onkeydown=event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    if(choices.children.length===1)choices.querySelector('button')?.click();
    else choices.querySelector('button')?.focus();
  };
  paintOptions();
  paintSelected();
}

export function bindTimeline(el, doc, ctx) {
  const view = views.get(doc) ?? { left:0, top:0, expanded:new Set(), mode:'track', conditions:[],
    focusMode:'any', metroBy:'line', selection:new Set(), offsets:new Map(), chapters:[] };
  views.set(doc, view);
  const viewport = el.querySelector('.timeline-scroll');
  const stage = viewport.querySelector('.timeline-stage');
  const count = el.querySelector('[data-timeline-count]');
  const output = el.querySelector('[data-timeline-scale]');
  const [minus, plus] = el.querySelectorAll('[data-timeline-zoom]');
  const add = el.querySelector('[data-add-event]');
  const editor=el.querySelector('.timeline-editor');
  const inspector=el.querySelector('.timeline-inspector');
  const lineBar=el.querySelector('[data-timeline-lines]');
  const trackRail=el.querySelector('.timeline-track-rail');
  const viewTools=el.querySelector('[data-timeline-tools]');
  const addMenu=el.querySelector('.timeline-add-menu');
  addMenu.addEventListener('toggle',()=>viewTools.querySelector('[data-timeline-action=add-menu]')?.setAttribute('aria-expanded',String(addMenu.matches(':popover-open'))));
  const minimap=el.querySelector('.timeline-minimap');
  const dragStatus=el.querySelector('.timeline-drag-status');
  const exitPresent=el.querySelector('.timeline-exit-present');
  const presentHeading=el.querySelector('.timeline-present-heading');
  const conflictsButton=el.querySelector('[data-timeline-action=conflicts]');
  let model;
  let gesture;
  let ignoreClick=false;
  let draggedLine;
  let draggedTrack;
  let draggedRow;
  let lastWidth = 0;
  let yearUnderPointer;
  let yearWithFocus;
  let highlightedYear;
  const currentZoom=()=>view.present?view.presentZoom:doc.zoom;
  stage.style.setProperty('--card-gap', `${cardGap}px`);
  stage.style.setProperty('--event-height', `${cardHeight}px`);
  stage.style.setProperty('--group-header-height', `${groupHeaderHeight}px`);
  stage.style.setProperty('--group-header-gap', `${groupHeaderGap}px`);

  function buildModel(width) {
    const pairs=sharedEvents(ctx.state,[doc.id]);
    const cards=cardsById(ctx.state);
    const events=pairs.map(item=>item.event).sort(compareYears);
    const owners=new Map(pairs.map(({event,owner})=>[event.id,owner]));
    const axis=axisFor(ctx.state,doc);
    const calendar=calendarFor(ctx.state,axis);
    const data=worldTimeline(ctx.state);
    const eras=(data.eras??[]).filter(era=>!era.timelineId||era.timelineId===doc.id);
    const lines=doc.lines??[];
    const years=[...events.flatMap(event=>[event.year,event.endYear]),...eras.flatMap(era=>[era.start,era.end])];
    const conflicts=events.flatMap(event=>timelineConflicts(event,cards).map(([key,message])=>
      ({event,key,message,ignored:event.ignoredConflicts?.includes(key)})));
    const factions=(data.factions??[]).filter(relation=>cards.has(relation.a)&&cards.has(relation.b));
    for(const relation of factions) {
      if([relation.a,relation.b].some(id=>{
        const life=cards.get(id).lifespan;
        return (validYear(life?.start)&&relation.since<life.start)||(validYear(life?.end)&&relation.since>life.end);
      })) conflicts.push({key:relation.id,message:'派系关系日期超出存续期',ignored:data.ignoredConflicts?.includes(relation.id)});
    }
    return {doc,state:ctx.state,events,owners,cards,axis,calendar,years,calendars:data.calendars??[],tags:data.tags??[],
      eras,factions,lines,chapters:view.chapters,conflicts,scale:buildScale(years,axis,width,calendar.offset)};
  }

  function change(update, message='已更新事件时间线') {
    rememberTimeline(ctx.state);
    update();
    ctx.touch(doc);
    paint();
    ctx.refreshTimelines?.(el);
    ctx.toast(message, 4500, undo);
  }

  function undo() {
    if (!undoTimeline(ctx.state)) {ctx.toast('没有可撤销的时间线修改。');return;}
    ctx.touch(doc);
    paint();
    ctx.refreshTimelines?.(el);
    ctx.toast('已撤销修改');
  }

  const formModal=(...args)=>{
    ctx.formModal(...args);
    ctx.scope.querySelector('.dialog-form')?.closest('.modal')?.classList.add('timeline-dialog');
  };
  const tools=bindTimelineTools({el,doc,ctx,formModal,view,change,paint,getModel:()=>model,locate,openEvent});
  const action=(key,text)=>`<button type="button" class="button compact" data-timeline-action="${key}">${text}</button>`;
  const picker=(key,label,items,value)=>`<label>${label}<select data-view-option="${key}">${items.map(([id,text])=>
    `<option value="${id}" ${id===value?'selected':''}>${escape(text)}</option>`).join('')}</select></label>`;
  const isTimeView=()=>['track','metro'].includes(view.mode);
  const selectedTrackKind=()=>view.group??(doc.groupByTag?'tag':'line');
  const activeTrackKind=()=>view.mode==='metro'?view.metroBy:selectedTrackKind();

  function orderTrack(key,target,direction) {
    const order=model.rows.map(row=>row.key);
    const from=order.indexOf(key);
    const to=target?order.indexOf(target):from+direction;
    if(from<0||to<0||to>=order.length||to===from)return;
    order.splice(to,0,...order.splice(from,1));
    view.trackOrders??=new Map();
    view.trackOrders.set(model.group,order);
    paint();
    lineBar.querySelector(`[data-rail-key="${CSS.escape(key)}"] [data-rail-handle]`)?.focus({preventScroll:true});
  }

  function paintRail() {
    trackRail.hidden=!isTimeView();
    if(trackRail.hidden)return;
    const axisHeight=stage.querySelector('[data-axis-ruler]').offsetHeight;
    const stageTop=stage.getBoundingClientRect().top;
    stage.style.setProperty('--timeline-ruler-height',axisHeight+'px');
    trackRail.style.setProperty('--timeline-ruler-height',axisHeight+'px');
    lineBar.style.height=Math.max(stage.offsetHeight-axisHeight,0)+'px';
    lineBar.innerHTML=[...stage.querySelectorAll('[data-rail-row]')].map(el=>{
      const row=model.rows[Number(el.dataset.railRow)];
      const rect=el.getBoundingClientRect();
      const top=rect.top-stageTop-axisHeight;
      const count=row.eventCount;
      const {start,end}=row.lifespan??{};
      const hasStart=validYear(start),hasEnd=validYear(end);
      const offset=model.calendar.offset;
      const span=hasStart||hasEnd?`${hasStart?start+offset:'…'}–${hasEnd?end+offset:''}`:'';
      const movable=!view.present&&(row.lineId&&doc.lines?.some(line=>line.id===row.lineId)||model.group!=='line'&&model.rows.length>1);
      return `<div class="timeline-rail-row" ${movable?`data-rail-key="${escape(row.key)}"`:''} style="top:${top}px;height:${rect.height}px;--rail-tint:${row.color??tagColor(row.label)}">
        <button type="button" class="timeline-rail-label" data-focus-row="${escape(row.key)}" title="${escape(row.label)}">${escape(row.label)}</button>
        <div class="timeline-rail-meta">${span?`<span class="timeline-rail-period">${span}</span> <span aria-hidden="true">·</span> `:''}<span class="timeline-rail-count">${count} 个事件</span></div>
        ${movable?`<button type="button" class="timeline-rail-edit" data-rail-handle ${row.lineId?`data-line-id="${row.lineId}"`:''} draggable="true" aria-label="${row.lineId?'编辑或排序':'排序'} ${escape(row.label)}" title="拖动或用上下方向键排序">⋮⋮</button>`:''}</div>`;
    }).join('');
    lineBar.style.transform=`translateY(-${viewport.scrollTop}px)`;
  }

  function paintControls() {
    if(addMenu.matches(':popover-open'))addMenu.hidePopover();
    for(const button of el.querySelectorAll('[data-timeline-view]')) button.setAttribute('aria-pressed',String(button.dataset.timelineView===view.mode));
    const count=model.conflicts.filter(item=>!item.ignored).length;
    conflictsButton.hidden=!model.conflicts.length;
    conflictsButton.textContent=`⚠ 冲突 ${count}`;
    const entities=eventAttributeKinds(ctx.state);
    const groups=[...Object.entries(groupKinds),...entities];
    const filters=(view.conditions.length?`<span>已聚焦 ${view.conditions.length} 项</span>`+action('clear-focus','清除聚焦'):'')+
      action('filters','聚焦')+action('tagsDialog','标签');
    viewTools.innerHTML=filters+({
      track:picker('group','分轨',groups,selectedTrackKind())+(selectedTrackKind()==='faction'?action('factions','派系关系'):''),
      metro:picker('metroBy','线路来源',[['line','故事线'],...entities],view.metroBy)+action('entities','显示或隐藏实体')+action('spacing','切换等距')+
        action('metro-bend',view.metroBend?'水平走线':'45° 走线'),
      tree:picker('treeBy','分组',[['era','时代'],...groups.filter(([key])=>key!=='single')],view.treeBy??'era'),
      narrative:action('narrativeEdit','加入叙事')+action('scatter',view.scatter?'叙事列表':'散点对照'),
      graph:picker('graphKind','显示类型',[['','所有类型'],...entities],view.graphKind??''),
      table:action('columns','显示列')+`<label>搜索表格<input data-timeline-table-search value="${escape(view.tableSearch??'')}" placeholder="搜索事件、词条或标签"></label>`,
    }[view.mode]??'')+(isTimeView()?
      `<button type="button" class="button compact" data-timeline-action="add-menu" aria-expanded="false">＋ 新增 <span aria-hidden="true">⌄</span></button>
      <button type="button" class="button compact" aria-pressed="${Boolean(view.showEraRange)}" data-timeline-action="era-range">显示时代范围</button>`:'' )+
      (view.selection.size?`<span>已选 ${view.selection.size} 项</span>`+action('batch-move','批量移动')+action('batch-line','批量加入故事线'):'')+
      (stage.querySelector('[data-dot-track]')?'<span>事件密集，部分单点事件已收起标题</span>'+action('cards','显示标题')+action('magnify','放大查看'):
        view.forceCards?action('cards','恢复自动圆点'):'');
  }

  function paintInspector() {
    const event=model.events.find(item=>item.id===view.selectedId);
    inspector.hidden=!event||view.inspectorClosed;
    if(inspector.hidden)return;
    const parent=model.events.find(item=>item.id===event.parentId);
    const children=model.events.filter(item=>item.parentId===event.id);
    const warnings=model.conflicts.filter(item=>item.event===event);
    const links=eventAttributeLinks(event,model.cards);
    const groups=eventAttributeKinds(ctx.state).filter(([id])=>Object.hasOwn(entityKinds,id)||
      event.attributeIds?.includes(id)||links.some(link=>link.attributeId===id));
    if(links.some(link=>link.attributeId==='legacy'))groups.push(['legacy','已有链接']);
    inspector.innerHTML=`<div class="timeline-inspector-title"><span>${escape(eventDate(event,model.calendar))}</span>
      ${action('close-inspector','关闭')}</div><h3>${escape(titleOf(event))}</h3>
      ${event.description?`<p>${escape(event.description)}</p>`:''}
      ${tagNames(ctx.state,event).map(tag=>`<span class="timeline-tag">${escape(tag)}</span>`).join(' ')}
      ${parent?`<p>父事件 <button type="button" data-inspect-event="${parent.id}">${escape(titleOf(parent))}</button></p>`:''}
      ${children.length?`<h4>子事件</h4>${children.map(child=>`<button type="button" data-inspect-event="${child.id}">${escape(titleOf(child))}</button>`).join(' ')}`:''}
      <h4>事件属性</h4>
      ${groups.map(([kind,label])=>`<section class="timeline-inspector-attribute"><h5>${escape(label)}</h5>${
        links.filter(link=>link.attributeId===kind).map(({cardId:id})=>{
        const card=model.cards.get(id), kind=entityKind(card), life=card?.lifespan;
        const roles=event.roles?.filter(role=>role.cardId===id).map(role=>role.role).join('、');
        const age=kind==='person'&&validYear(event.year)&&validYear(life?.start)?
          event.year<life.start?'未出生':validYear(life.end)&&event.year>life.end?'已去世':(event.year-life.start)+' 岁':'';
        return `<div class="timeline-inspector-link">${card?`<button type="button" data-view-card="${id}">${escape(card.title)} ↗</button>`:'<span>卡片已移除</span>'}
          <small>${escape([roles,age].filter(Boolean).join(' · '))}</small>
          ${card&&!view.present?`<button type="button" data-role-card="${id}" title="添加角色说明">＋</button>`:''
          }</div>`;
      }).join('') || '<small>暂无关联</small>'}</section>`).join('')}
      ${warnings.map(item=>`<div class="timeline-warning">⚠ ${escape(item.message)}
      ${view.present?'':`<button type="button" data-ignore-warning="${item.key}">${item.ignored?'恢复提示':'忽略'}</button>`}</div>`).join('')}
      ${view.present?'':`<div class="timeline-inspector-actions">${action('edit','编辑事件')}${action('event-membership','时间线与故事线')}${action('remove-event','删除事件')}</div>`}`;
  }

  function paintMini() {
    minimap.parentElement.hidden=!isTimeView();
    if(!isTimeView())return;
    const scale=model.scale;
    const all=buildScale([...model.events.map(event=>event.year),...model.eras.flatMap(era=>[era.start,era.end])],
      {...model.axis,start:null,end:null},1048);
    const globalX=year=>clamp((all.position(year)-24)/10,0,100);
    const min=globalX(scale.inverse(viewport.scrollLeft)),max=globalX(scale.inverse(viewport.scrollLeft+viewport.clientWidth));
    minimap.innerHTML=model.eras.map(era=>`<i style="left:${globalX(era.start)}%;width:${Math.max(1,globalX(era.end)-globalX(era.start))}%;background:${era.color}"></i>`).join('')+
      model.projectedEvents.filter(event=>validYear(event.year)).map(event=>`<b style="left:${globalX(event.year)}%"></b>`).join('')+
      `<span style="left:${min}%;width:${Math.max(2,max-min)}%"></span>`;
  }

  function highlight() {
    const selected = yearUnderPointer ?? yearWithFocus;
    if (selected === highlightedYear) return;
    highlightedYear = selected;
    for (const mark of stage.querySelectorAll('[data-tick-year],[data-guide-year]')) {
      mark.toggleAttribute('data-active', (mark.dataset.tickYear ?? mark.dataset.guideYear) === selected);
    }
  }

  function paint() {
    const focused = ctx.scope.activeElement;
    const restore = focused && stage.contains(focused) &&
      (focused.dataset.event ? ['event', focused.dataset.event] : ['timelineGroup', focused.dataset.timelineGroup]);
    lastWidth = viewport.clientWidth;
    let width = Math.max(190, Math.round(lastWidth * (isTimeView()?currentZoom():1)));
    model=buildModel(width);
    if(isTimeView()&&model.axis.pxPerYear&&!(view.present&&view.presentationFit)) {
      width=Math.round(clamp(model.scale.units*model.axis.pxPerYear*currentZoom()+48,190,65536));
      model.scale=buildScale(model.years,model.axis,width,model.calendar.offset);
    }
    if (isTimeView()) {
      model.group=activeTrackKind();
      const tracks=axisRows(model.events,model.group,model);
      const groupedEvents=new Set(tracks.flatMap(row=>row.events));
      model.projectedEvents=model.events.filter(event=>groupedEvents.has(event));
      model.rows=tracks.map(row=>({...row,eventCount:row.events.length,events:row.events.filter(event=>
        !event.parentId&&withinScale(event,model.scale)
      )}));
      const order=view.trackOrders?.get(model.group);
      if(order){
        const rank=new Map(order.map((key,index)=>[key,index]));
        model.rows.sort((a,b)=>(rank.get(a.key)??Infinity)-(rank.get(b.key)??Infinity));
      }
      for(const row of model.rows)row.color??=(model.group==='tag'&&model.tags.find(tag=>tag.name===row.label)?.color)||tagColor(row.label);
    }
    stage.style.width = `${width}px`;
    stage.innerHTML = renderStage(width, view, model);
    for(const event of stage.querySelectorAll('[data-event]')){
      const item=model.events.find(item=>item.id===event.dataset.event);
      event.toggleAttribute('data-selected',event.dataset.event===view.selectedId);
      event.toggleAttribute('data-focused-out',Boolean(item&&!matchFocus(item,view.conditions,view.focusMode)));
      event.toggleAttribute('data-multiselect',view.selection.has(event.dataset.event));
    }
    for(const details of stage.querySelectorAll('[data-tree-key]')) if(view.closedTree?.has(details.dataset.treeKey)) details.open=false;
    yearUnderPointer = undefined;
    yearWithFocus = undefined;
    highlightedYear = undefined;
    viewport.scrollLeft = view.left;
    viewport.scrollTop = view.top;
    count.textContent = `${model.events.length} 个事件`;
    output.textContent = `${Math.round(currentZoom() * 100)}%`;
    minus.disabled = currentZoom() <= timelineZoom.min;
    plus.disabled = currentZoom() >= timelineZoom.max;
    presentHeading.textContent=`${doc.title} · ${model.events.length} 个事件`;
    paintControls();
    paintInspector();
    paintRail();
    paintMini();
    if (restore) {
      [...stage.querySelectorAll('[data-event],[data-timeline-group]')]
        .find(node => node.dataset[restore[0]] === restore[1])?.focus({ preventScroll: true });
    }
  }

  function zoom(next, pointer = viewport.clientWidth / 2) {
    const value = clamp(next, timelineZoom.min, timelineZoom.max);
    if (value === currentZoom()) return;
    const offset = stage.offsetLeft;
    const anchor=model.scale.inverse(viewport.scrollLeft + pointer-offset);
    if(view.present)view.presentZoom=value;else doc.zoom=value;
    paint();
    viewport.scrollLeft = stage.offsetLeft + model.scale.position(anchor) - pointer;
    view.left = viewport.scrollLeft;
    if(!view.present)ctx.touch(doc);
  }

  function locate() {
    const event=model.events.find(item=>item.id===view.selectedId);
    if(!event)return;
    if(isTimeView()&&validYear(event.year)) {
      if(event.year<model.scale.min||event.year>model.scale.max) {
        if(view.present)return;
        view.conditions=[];
        change(()=>{doc.axis={...model.axis,start:null,end:null};},'已切换到自动范围');
      }
      viewport.scrollLeft=model.scale.position(event.year)-viewport.clientWidth/2;
    }
    stage.querySelector(`[data-event="${event.id}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});
  }

  function openEvent(id) {
    if(!model.events.some(item=>item.id===id)) return;
    view.selectedId=id;
    view.inspectorClosed=false;
    for(const button of stage.querySelectorAll('[data-event]')) button.toggleAttribute('data-selected',button.dataset.event===id);
    if(view.mode==='graph')paint();else paintInspector();
  }

  function eventForm(event, proposedYear, focusField) {
    const calendar=model.calendar;
    const offset=calendar.offset;
    const selectedOwner=event&&model.owners.get(event.id);
    const fieldYear=value=>validYear(value)?value+offset:'';
    const fromField=value=>value?.trim()?Number(value)-offset:null;
    const originalLinks = new Map((event?eventAttributeLinks(event,model.cards):[]).map(link=>[link.attributeId+':'+link.cardId,link]));
    const linked = new Map(originalLinks);
    const attributes=eventAttributeKinds(ctx.state).map(([id,name])=>({id,name}));
    const originalAttributes=new Set(event?.attributeIds??[...originalLinks.values()].map(link=>link.attributeId)
      .filter(id=>!Object.hasOwn(entityKinds,id)&&id!=='legacy'));
    const activeAttributes=new Set(originalAttributes);
    let jumpAfterSave;
    const tags = [...new Set(['世界','角色','事件', ...model.tags.map(tag=>tag.name), ...model.events.map(tagOf).filter(Boolean)])];
    const titles = ctx.labelField('事件名称', 'title', '例如：星落之夜', !event);
    const min = Math.min(limits.min, event?.year ?? 0, event?.endYear ?? 0)+offset;
    const max = Math.max(limits.max, event?.year ?? 0, event?.endYear ?? 0)+offset;
    const lock = (name,label,checked)=>`<label class="timeline-check"><input type="checkbox" name="${name}" ${checked?'checked':''}>${label}</label>`;
    const affected=event?.timelineIds?.length>1?timelineDocs(ctx.state).filter(item=>event.timelineIds.includes(item.id)).map(item=>item.title):[];
    const usesMonths=Boolean(calendar.months?.length || event?.month || event?.endMonth);
    const dateFields=(prefix,label)=>{
      const fields=calendar.months?.length?calendar.months.map((month,i)=>`<option value="${i+1}">${escape(month.name)}</option>`).join(''):
        Array.from({length:12},(_,i)=>`<option value="${i+1}">${i+1} 月</option>`).join('');
      const month=prefix?'endMonth':'month', day=prefix?'endDay':'day';
      return `<div class="form-two-col"><label>${label}月<select name="${month}"><option value="">未指定</option>${fields}</select></label>
         <label>${label}日<input type="number" name="${day}" min="1" step="1" placeholder="选填"></label></div>`;
    };
    const fields = `${titles}<div class="form-two-col">
      <label>开始（${escape(calendar.name)}）<input type="number" name="year" min="${min}" max="${max}" step="any" placeholder="留空为待定日期"></label>
      <label>结束<input type="number" name="endYear" min="${min}" max="${max}" step="any" placeholder="选填"></label></div>
      ${affected.length?`<p class="timeline-shared-note">改期会同步至 ${escape(affected.join('、'))}</p>`:''}
      ${usesMonths?dateFields('','开始')+dateFields('end','结束'):''}
      <div class="timeline-form-checks">${lock('approximate','约',event?.approximate)}${lock('openEnded','结束未定',event?.openEnded)}
      ${lock('locked','锁定日期',event?.locked)}</div>
      <label>标签（多个标签以逗号分隔）<input name="lane" list="timeline-tag-options" maxlength="500" placeholder="例如：世界、战争">
        <datalist id="timeline-tag-options">${tags.map(tag => `<option value="${escape(tag)}"></option>`).join('')}</datalist></label>
      <div class="form-two-col"><label>重要度<select name="importance"><option value="normal">一般</option><option value="main">★ 主线</option><option value="detail">细节</option></select></label>
      <label>父事件<select name="parentId"><option value="">无</option>${model.events.filter(item=>item!==event).map(item=>`<option value="${item.id}">${escape(titleOf(item))}</option>`).join('')}</select></label></div>
      <label>事件描述<textarea name="description" rows="2" maxlength="1000"></textarea></label>
      <section class="timeline-related" aria-labelledby="timeline-related-heading">
        <div class="timeline-related-heading"><h3 id="timeline-related-heading">事件属性</h3>
          <button type="button" class="button compact" data-related-create>＋ 新增属性</button></div>
        <div class="timeline-attribute-create" data-new-attribute hidden>
          <label>属性名称<input maxlength="120" placeholder="例如：道具"></label>
          <button type="button" class="button compact">添加</button>
        </div>
        <div data-related-selected></div>
        <label>关联到<select data-related-attribute></select></label>
        <label>搜索卡片<input data-related-search placeholder="名称、别名、类型或标签" autocomplete="off"></label>
        <div data-related-status role="status"></div>
        <ul class="timeline-related-results" data-related-results hidden></ul>
        <div class="timeline-related-confirm" data-related-confirm hidden>
          <span>保存本次编辑后打开卡片？</span>
          <button type="button" class="button compact" data-related-save-open>保存并打开</button>
          <button type="button" class="button compact" data-related-continue>继续编辑</button>
        </div>
      </section>
      ${event ? '<button type="button" class="button danger" data-delete-event>删除事件</button>' : ''}`;
    const editPayload = values => ({
      title:values.title.trim(), year:fromField(values.year), endYear:fromField(values.endYear), lane:values.lane.trim(),
      description:values.description, importance:values.importance, approximate:Boolean(values.approximate), locked:Boolean(values.locked),
      public:event?.public ?? false, openEnded:Boolean(values.openEnded)&&!values.endYear, parentId:values.parentId||null,
      month:values.month?Number(values.month):null,day:values.day?Number(values.day):null,
      endMonth:values.endMonth?Number(values.endMonth):null,endDay:values.endDay?Number(values.endDay):null,
    });
    const displayTags=event?tagNames(ctx.state,event).join('、'):'';
    formModal(event ? '编辑事件' : '添加时间线事件', fields, values => {
      const saved = event ?? { id: uid() };
      const payload=editPayload(values);
      if(!event&&!payload.title)return false;
      for(const [year,month,day] of [[payload.year,payload.month,payload.day],[payload.endYear,payload.endMonth,payload.endDay]]) {
        if((month&&!validYear(year)) || (day&&(!month||day>(calendar.months?.[month-1]?.days??31)))) {
          ctx.toast('请先填写对应的年份和月份，并检查日期。');return false;
        }
      }
      const allEvents=sharedEvents(ctx.state).map(item=>item.event);
      if(!validParent(allEvents,saved.id,payload.parentId)){ctx.toast('父子事件最多三层，且不能形成循环。');return false;}
      const target=selectedOwner??doc;
      view.selectedId = saved.id;
      change(()=>{
        const relatedCardIds=[...new Set([...linked.values()].map(link=>link.cardId))];
        const registry=worldTimeline(ctx.state).attributes??=[];
        for(const attribute of attributes) if(activeAttributes.has(attribute.id)&&!registry.some(item=>item.id===attribute.id))registry.push(attribute);
        Object.assign(saved,payload,{ lane:payload.lane.split(/[,，、]/)[0]??'',
          tagIds:registerTags(ctx.state,payload.lane),relatedCardIds,attributeLinks:[...linked.values()],attributeIds:[...activeAttributes] });
        if(saved.roles)saved.roles=saved.roles.filter(role=>relatedCardIds.includes(role.cardId));
        if(!event)target.events.push(saved);
      },event?'已保存事件':'已添加事件');
      queueMicrotask(() => {
        if (!stage.isConnected) return;
        if (jumpAfterSave) { ctx.openCardFromTimeline(jumpAfterSave,doc.id,saved.id); return; }
        const control = stage.querySelector(`[data-event="${saved.id}"]`);
        const group = [...stage.querySelectorAll('[data-timeline-group]')].find(item => item.dataset.highlightYear===String(saved.year));
        (control ?? group ?? add).focus();
      });
    }, '保存', {...event,year:event?fieldYear(event.year):(proposedYear??500)+offset,endYear:fieldYear(event?.endYear),lane:displayTags,
      importance:event?.importance??'normal',parentId:event?.parentId??'' });
    const form = ctx.scope.querySelector('.dialog-form');
    form.closest('.modal').classList.add('timeline-event-dialog');
    if(focusField)form.elements.namedItem(focusField)?.focus();
    const confirm = form.querySelector('[data-related-confirm]');
    const saveAndOpen = confirm.querySelector('[data-related-save-open]');
    bindRelatedCards(form, ctx.state, linked, attributes, activeAttributes, id => {
      const values = editPayload(Object.fromEntries(new FormData(form)));
      const dirty = !event || Object.entries(values).some(([field, value]) => {
        const defaults={importance:'normal',parentId:null,year:null,endYear:null,month:null,day:null,endMonth:null,endDay:null,approximate:false,locked:false,public:false,openEnded:false};
        return value !== (field==='lane'?displayTags:event[field]??defaults[field]);
      }) ||
      linked.size !== originalLinks.size || [...linked.keys()].some(key => !originalLinks.has(key)) ||
      activeAttributes.size!==originalAttributes.size || [...activeAttributes].some(id=>!originalAttributes.has(id));
      if (!dirty) { ctx.closeModal(); ctx.openCardFromTimeline(id,doc.id,event.id); return; }
      confirm.hidden = false;
      saveAndOpen.onclick = () => {
        if (!form.reportValidity()) return;
        jumpAfterSave = id;
        form.requestSubmit();
      };
      confirm.querySelector('[data-related-continue]').onclick = () => {
        confirm.hidden = true;
        form.querySelector('[data-related-search]').focus();
      };
      saveAndOpen.focus();
    });
    if (event) ctx.scope.querySelector('[data-delete-event]').onclick=()=>removeEvent(event);
  }

  function removeEvent(event) {
    if(!event||view.present)return;
    const owner=model.owners.get(event.id);
    const ids=event.timelineIds??[owner.id];
    const chapters=timelineDocs(ctx.state).flatMap(item=>(item.narrative??[]).filter(entry=>entry.eventId===event.id));
    ctx.confirmDelete('删除事件',`「${titleOf(event)}」会从 ${ids.length} 条时间线和 ${chapters.length} 条叙事记录中移除。可以撤销。`,()=>{
      change(()=>{
        owner.events=owner.events.filter(item=>item!==event);
        for (const {event:item} of sharedEvents(ctx.state)) if(item.parentId===event.id) delete item.parentId;
        for (const timeline of timelineDocs(ctx.state)) if(timeline.narrative)timeline.narrative=timeline.narrative.filter(entry=>entry.eventId!==event.id);
        if(view.selectedId===event.id)view.selectedId=undefined;
        view.selection.delete(event.id);
      },'已删除事件');
      queueMicrotask(()=>add.focus());
    });
  }

  function membership(event) {
    if(!event)return;
    const owner=model.owners.get(event.id);
    const current=event.timelineIds??[owner.id];
    const timelines=timelineDocs(ctx.state);
    const options=(name,items,selected)=>items.map(item=>`<label class="timeline-check"><input name="${name}" type="checkbox" value="${item.id}"
      ${selected.includes(item.id)?'checked':''}>${escape(item.name??item.title)}</label>`).join('');
    formModal('归属时间线与故事线','<h3>归属时间线</h3>'+options('timeline',timelines,current)+'<h3>故事线</h3>'+
     (options('storyline',model.lines,event.lineIds??[])||'<p>可在轨道或地铁视图新增故事线。</p>'),()=>{
      const form=ctx.scope.querySelector('.dialog-form');
      const read=name=>[...form.querySelectorAll(`[name="${name}"]:checked`)].map(input=>input.value);
      const next=read('timeline'), newLines=read('storyline');
      if(!next.length){ctx.toast('事件至少需要归属一条时间线。');return false;}
      change(()=>{
        event.timelineIds=[...new Set([...current,...next])];
        for(const id of current)if(id!==owner.id&&!next.includes(id)) detachEvent(ctx.state,owner,event,id);
        if(!next.includes(owner.id))detachEvent(ctx.state,owner,event,owner.id);
        event.lineIds=[...(event.lineIds??[]).filter(id=>!model.lines.some(line=>line.id===id)),...newLines];
      },'已保存归属');
    },'保存');
  }

  function previewCard(id) {
    const card=model.cards.get(id);
    if(!card)return;
    if(!view.present){ctx.openCardFromTimeline(id,doc.id,view.selectedId);return;}
    const preview=document.createElement('dialog');
    preview.className='timeline-present-card';
    preview.setAttribute('aria-label',card.title);
    preview.innerHTML=`<h2>${escape(card.title)}</h2><p>${escape(card.subtype??card.category)}</p><p>${escape(card.summary)}</p>
      <form method="dialog"><button class="button compact">关闭</button></form>`;
    editor.append(preview);
    preview.addEventListener('close',()=>{preview.remove();viewport.focus({preventScroll:true});},{once:true});
    preview.showModal();
  }

  function switchView(mode) {
    if(mode===view.mode)return;
    view.offsets.set(view.mode,{left:viewport.scrollLeft,top:viewport.scrollTop});
    const previous=isTimeView();
    view.mode=mode;
    if(!(previous&&isTimeView()))Object.assign(view,view.offsets.get(mode)??{left:0,top:0});
    paint();
    if(mode==='narrative')void ctx.loadChapters?.().then(chapters=>{
      if(!ctx.signal.aborted){view.chapters=chapters;if(view.mode==='narrative')paint();}
    }).catch(()=>ctx.toast('无法读取写作章节。'));
  }

  function presentation(mode) {
    if(mode==='exit'){
      Object.assign(view,view.presentationOrigin??{});
      view.present=false;
      if(editor.matches(':fullscreen'))void document.exitFullscreen().catch(()=>{});
    }else{
      view.presentationOrigin={left:view.left,top:view.top,selectedId:view.selectedId,inspectorClosed:view.inspectorClosed,mode:view.mode};
      view.present=true;view.presentZoom=doc.zoom;view.presentationFit=false;
    }
    paint();
    editor.toggleAttribute('data-present',view.present);
    exitPresent.hidden=!view.present;
    presentHeading.hidden=!view.present;
    if(view.present)void editor.requestFullscreen?.().catch(()=>{});
    viewport.focus({preventScroll:true});
  }
  editor.addEventListener('fullscreenchange',()=>{if(view.present&&!editor.matches(':fullscreen'))presentation('exit');});

  function settingsDialog(kind) {
    if(kind==='columns') {
      const choices=tableColumns(ctx.state);
      const chosen=view.columns??Object.keys(choices);
      formModal('选择表格列',Object.entries(choices).map(([id,name])=>`<label class="timeline-check">
        <input value="${id}" type="checkbox" name="column" ${chosen.includes(id)?'checked':''} ${id==='title'?'disabled':''}>${name}</label>`).join(''),
      ()=>{view.columns=['title',...[...ctx.scope.querySelectorAll('[name=column]:checked')].map(input=>input.value).filter(id=>id!=='title')];paint();},'应用');
      return;
    }
    const entity=view.mode==='metro'?view.metroBy:selectedTrackKind();
    const used=new Set(model.events.flatMap(event=>eventAttributeLinks(event,model.cards).filter(link=>link.attributeId===entity).map(link=>link.cardId)));
    const cards=[...model.cards.values()].filter(card=>used.has(card.id));
    formModal('显示或隐藏实体',cards.map(card=>`<label class="timeline-check"><input type="checkbox" name="entity" value="${card.id}"
      ${doc.hiddenEntities?.includes(card.id)?'':'checked'}>${escape(card.title)}</label>`).join('')||'<p>此类型暂无关联卡片。</p>',
      ()=>change(()=>{
        const visible=new Set([...ctx.scope.querySelectorAll('[name=entity]:checked')].map(input=>input.value));
        doc.hiddenEntities=[...(doc.hiddenEntities??[]).filter(id=>!cards.some(card=>card.id===id)),...cards.filter(card=>!visible.has(card.id)).map(card=>card.id)];
      }),'应用');
  }

  add.onclick = () => eventForm();
  function clickEditor(event) {
    if(ignoreClick)return;
    const button=event.target.closest('button');
    if(!button)return;
    const { timelineAction:command, timelineView:mode, event:eventId, viewCard, inspectEvent, lineId, era,
      timelineSort, focusRow,narrUp,narrDown,narrEdit,narrRemove,graphExpand,roleCard,roleName,ignoreWarning }=button.dataset;
    const selected=model.events.find(item=>item.id===view.selectedId);
    if(viewCard){previewCard(viewCard);return;}
    if(inspectEvent){openEvent(inspectEvent);return;}
    if(eventId){
      if(event.shiftKey&&!view.present){
        if(!view.selection.delete(eventId))view.selection.add(eventId);
        paint();
      }else openEvent(eventId);
      return;
    }
    if(command==='exit'){presentation('exit');return;}
    if(command==='close-inspector'){view.inspectorClosed=true;paintInspector();return;}
    if(view.present){if(command==='locate')locate();return;}
    if(command==='add-menu'){
      if(addMenu.matches(':popover-open'))addMenu.hidePopover();
      else {
        const rect=button.getBoundingClientRect();
        addMenu.style.left=clamp(rect.left,8,window.innerWidth-160)+'px';
        addMenu.style.top=Math.min(rect.bottom+4,window.innerHeight-86)+'px';
        addMenu.showPopover({source:button});
      }
      return;
    }
    if(addMenu.contains(button))addMenu.hidePopover();
    if(mode){switchView(mode);return;}
    if(lineId){tools.lineEdit(doc.lines.find(item=>item.id===lineId));return;}
    if(era){if(event.detail===0)tools.eraEdit(model.eras.find(item=>item.id===era));return;}
    if(focusRow) {
      const kind=model.group;
      if(kind==='line'&&focusRow!=='world'||model.cards.has(focusRow)){
        view.conditions=view.conditions.some(item=>item.id===focusRow)?[]:[{kind:kind==='line'?'line':'person',id:focusRow}]; paint();
      }
      return;
    }
    if(timelineSort){view.desc=view.sort===timelineSort?!view.desc:false;view.sort=timelineSort;paint();return;}
    if(graphExpand){view.graphExpanded=view.graphExpanded===graphExpand?'':graphExpand;paint();return;}
    if(roleCard){tools.roleEdit(selected??model.events[0],roleCard,roleName);return;}
    if(ignoreWarning&&selected){change(()=>{const list=selected.ignoredConflicts??[];
      selected.ignoredConflicts=list.includes(ignoreWarning)?list.filter(item=>item!==ignoreWarning):[...list,ignoreWarning];});return;}
    if(narrUp||narrDown){tools.narrativeOrder(narrUp||narrDown,null,narrUp?-1:1);return;}
    if(narrEdit){tools.narrativeEdit(null,doc.narrative.find(item=>item.id===narrEdit));return;}
    if(narrRemove){change(()=>{doc.narrative=doc.narrative.filter(item=>item.id!==narrRemove);},'已移除叙事条目');return;}
    const group = event.target.closest('[data-timeline-group]');
    if (group) {
      const key = group.dataset.timelineGroup;
      if (!view.expanded.delete(key)) view.expanded.add(key);
      paint();
      return;
    }
    if(command==='edit'&&selected)eventForm(selected);
    if(command==='event-membership')membership(selected);
    if(command==='remove-event')removeEvent(selected);
    if(command==='era-new')tools.eraEdit();
    if(command==='era-range'){view.showEraRange=!view.showEraRange;paint();}
    if(command==='clear-focus'){view.conditions=[];paint();}
    if(command==='locate')locate();
    if(command==='scatter'){view.scatter=!view.scatter;paint();}
    if(command==='metro-bend'){view.metroBend=!view.metroBend;paint();}
    if(command==='more-factions'){view.allFactions=!view.allFactions;paint();}
    if(command==='spacing')change(()=>{doc.axis={...model.axis,spacing:model.axis.spacing==='equal'?'linear':'equal'};});
    if(command==='cards'){view.forceCards=!view.forceCards;paint();}
    if(command==='magnify')zoom(doc.zoom*1.8);
    if(command==='columns'||command==='entities')settingsDialog(command);
    if(command==='present')presentation(command);
    if(command==='batch-move'||command==='batch-line')tools.batch(command==='batch-move'?'move':'line');
    if(['settings','conflicts','filters','tagsDialog','lineEdit','narrativeEdit','factions'].includes(command))tools[command]();
  }
  el.addEventListener('click',clickEditor);
  el.addEventListener('change',event=>{
    const key=event.target.dataset.viewOption;
    if(key){view[key]=event.target.value;paint();}
  });
  el.addEventListener('input',event=>{
    if(!event.target.hasAttribute('data-timeline-table-search'))return;
    view.tableSearch=event.target.value;
    stage.innerHTML=renderStage(stage.clientWidth,view,model);
  });
  stage.onpointerover = event => {
    yearUnderPointer = event.target.closest('[data-highlight-year]')?.dataset.highlightYear;
    highlight();
  };
  stage.onpointerleave = () => { yearUnderPointer = undefined; highlight(); };
  stage.addEventListener('focusin', event => {
    yearWithFocus = event.target.closest('[data-highlight-year]')?.dataset.highlightYear;
    highlight();
  });
  stage.addEventListener('focusout', () => { yearWithFocus = undefined; highlight(); });
  viewport.onscroll = () => {
    view.left=viewport.scrollLeft;view.top=viewport.scrollTop;
    lineBar.style.transform=`translateY(-${view.top}px)`;
    if(model)paintMini();
  };
  trackRail.addEventListener('wheel',event=>{
    if(event.ctrlKey||event.metaKey||!event.deltaY)return;
    const before=viewport.scrollTop;
    viewport.scrollTop+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1);
    if(viewport.scrollTop!==before)event.preventDefault();
  },{passive:false});
  stage.oncontextmenu=event=>{
    const marker=event.target.closest('[data-era]');
    if(!marker||view.present)return;
    event.preventDefault();
    const era=model.eras.find(item=>item.id===marker.dataset.era);
    if(era)tools.eraEdit(era);
  };
  const xAt=event=>event.clientX-stage.getBoundingClientRect().left;
  stage.ondblclick=event=>{
    const cell=event.target.closest('[data-table-edit]');
    if(!view.present&&cell){
      const item=model.events.find(item=>item.id===cell.dataset.tableEvent);
      if(item)eventForm(item,undefined,cell.dataset.tableEdit);
      return;
    }
    if(!view.present&&isTimeView()&&!event.ctrlKey&&!event.metaKey&&!event.target.closest('button,[data-axis-ruler]'))eventForm(undefined,model.scale.snap(xAt(event),true));
  };
  stage.onpointerdown=event=>{
    if(event.button!==0||!isTimeView())return;
    const pan=event.ctrlKey||event.metaKey||view.space;
    if(view.present&&!pan)return;
    const item=event.target.closest('[data-event]');
    const era=event.target.closest('[data-era]');
    const ruler=event.target.closest('[data-axis-ruler]');
    if(!pan&&!item&&!era&&!ruler&&event.target.closest('button'))return;
    const kind=pan?'pan':era?'era':ruler?'range':item?'move':'select';
    if(kind==='move'&&view.mode==='metro')return;
    const rect=stage.getBoundingClientRect();
    gesture={kind,item,era,id:event.pointerId,x:event.clientX,y:event.clientY,from:xAt(event),top:event.clientY-rect.top,
      scrollX:viewport.scrollLeft,scrollY:viewport.scrollTop,active:false};
  };
  stage.onpointermove=event=>{
    if(!gesture||event.pointerId!==gesture.id)return;
    if(!gesture.active){
      if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<4)return;
      gesture.active=true;
      stage.setPointerCapture(event.pointerId);
    }
    const x=xAt(event);
    if(gesture.kind==='pan'){
      stage.setAttribute('data-panning','');
      viewport.scrollLeft=gesture.scrollX+gesture.x-event.clientX;
      viewport.scrollTop=gesture.scrollY+gesture.y-event.clientY;
      return;
    }
    dragStatus.hidden=false;
    if(gesture.kind==='select'){
      const y=event.clientY-stage.getBoundingClientRect().top;
      stage.style.setProperty('--marquee-left',Math.min(x,gesture.from)+'px');
      stage.style.setProperty('--marquee-top',Math.min(y,gesture.top)+'px');
      stage.style.setProperty('--marquee-width',Math.abs(x-gesture.from)+'px');
      stage.style.setProperty('--marquee-height',Math.abs(y-gesture.top)+'px');
      stage.setAttribute('data-marquee','');
      dragStatus.textContent='框选事件';
    }else{
      const year=model.scale.snap(x,event.shiftKey||event.altKey);
      stage.style.setProperty('--drag-x',model.scale.position(year)+'px');
      stage.setAttribute('data-drag-guide','');
      const eventId=gesture.item?.dataset.event;
      const moved=eventId&&model.events.find(item=>item.id===eventId);
      const affected=moved?.timelineIds?.length>1?moved.timelineIds.length:0;
      dragStatus.textContent=displayYear(year,model.calendar)+(affected?` · 同步 ${affected} 条时间线`:'');
    }
  };
  function endGesture(event) {
    if(!gesture)return;
    const current=gesture;
    gesture=null;
    dragStatus.hidden=true;
    stage.removeAttribute('data-drag-guide');
    stage.removeAttribute('data-marquee');
    stage.removeAttribute('data-panning');
    if(!event||event.type==='pointercancel')return;
    if(!current.active)return;
    ignoreClick=true;
    setTimeout(()=>{ignoreClick=false;},0);
    if(current.kind==='pan')return;
    if(current.kind==='select'){
      if(!event.shiftKey)view.selection.clear();
      const bounds=[Math.min(current.x,event.clientX),Math.min(current.y,event.clientY),Math.max(current.x,event.clientX),Math.max(current.y,event.clientY)];
      for (const node of stage.querySelectorAll('[data-event]')){
        const rect=node.getBoundingClientRect();
        if(rect.right>=bounds[0]&&rect.bottom>=bounds[1]&&rect.left<=bounds[2]&&rect.top<=bounds[3])view.selection.add(node.dataset.event);
      }
      paint();return;
    }
    const fine=event.shiftKey||event.altKey;
    const end=model.scale.snap(xAt(event),fine);
    const start=model.scale.snap(current.from,fine);
    if(current.kind==='range'){
      tools.eraEdit(undefined,Math.min(start,end),Math.max(start,end)+Number(start===end));return;
    }
    if(current.kind==='era'){
      const era=model.eras.find(era=>era.id===current.era.dataset.era);
      if(!era||end===start)return;
      const edge=current.era.dataset.eraHandle;
      const nextStart=edge==='start'?end:edge==='move'?era.start+end-start:era.start;
      const nextEnd=edge==='end'?end:edge==='move'?era.end+end-start:era.end;
      if(nextStart>=nextEnd){ctx.toast('时代结束应晚于开始。');return;}
      change(()=>Object.assign(era,{start:nextStart,end:nextEnd}),'已调整时代');return;
    }
    if(current.kind!=='move')return;
    const picked=model.events.find(item=>item.id===current.item.dataset.event);
    if(!picked||!validYear(picked.year)){ctx.toast('待定日期事件可在详情中填写日期。');return;}
    const delta=end-start;
    if(!delta)return;
    const items=(view.selection.has(picked.id)?model.events.filter(item=>view.selection.has(item.id)):[picked]);
    const movable=items.filter(item=>!item.locked&&validYear(item.year));
    if(!movable.length||movable.some(item=>[item.year,item.endYear].some(time=>validYear(time)&&(time+delta<limits.min||time+delta>limits.max)))){
      ctx.toast('没有可移动事件，或偏移超出日期范围。');return;
    }
    change(()=>{for(const item of movable){item.year+=delta;if(validYear(item.endYear))item.endYear+=delta;}},
      `已移动 ${movable.length} 个事件${items.length>movable.length?'，已跳过锁定或待定事件':''}`);
  }
  stage.onpointerup=endGesture;
  stage.onpointercancel=endGesture;
  stage.onlostpointercapture=()=>endGesture();
  stage.addEventListener('toggle',event=>{
    const key=event.target.dataset.treeKey;
    if(!key)return;
    view.closedTree??=new Set();
    if(event.target.open)view.closedTree.delete(key);else view.closedTree.add(key);
  },true);
  editor.ondragstart=event=>{
    if(view.present){event.preventDefault();return;}
    const source=event.target.closest('[data-rail-handle],[data-narr-drag],[data-tree-drag]');
    if(!source)return;
    const {lineId,narrDrag,treeDrag}=source.dataset;
    draggedLine=lineId;
    draggedTrack=!lineId&&source.closest('[data-rail-key]')?.dataset.railKey;
    draggedRow=narrDrag??treeDrag;
    event.dataTransfer.setData('text/plain',lineId||draggedTrack||draggedRow);
  };
  editor.ondragover=event=>{
    if((draggedLine||draggedTrack)&&event.target.closest('[data-rail-key]')||
      draggedRow&&event.target.closest('[data-narr-drag],[data-tree-drag]'))event.preventDefault();
  };
  editor.ondrop=event=>{
    const target=event.target.closest('[data-rail-key],[data-narr-drag],[data-tree-drag]');
    if(!target)return;
    event.preventDefault();
    if(draggedLine&&target.dataset.railKey)tools.lineOrder(draggedLine,target.dataset.railKey);
    if(draggedTrack&&target.dataset.railKey)orderTrack(draggedTrack,target.dataset.railKey);
    if(draggedRow&&target.dataset.narrDrag)tools.narrativeOrder(draggedRow,target.dataset.narrDrag);
    if(draggedRow&&target.dataset.treeDrag){
      const all=sharedEvents(ctx.state).map(item=>item.event);
      const event=all.find(event=>event.id===draggedRow);
      if(event&&validParent(all,event.id,target.dataset.treeDrag))change(()=>{event.parentId=target.dataset.treeDrag;});
      else ctx.toast('父子事件最多三层，且不能形成循环。');
    }
    draggedLine=draggedTrack=draggedRow=undefined;
  };
  editor.ondragend=()=>{draggedLine=draggedTrack=draggedRow=undefined;};
  minimap.onpointerdown=event=>{
    if(event.button!==0)return;
    minimap.setPointerCapture(event.pointerId);
    const move=event=>{
      const rect=minimap.getBoundingClientRect();
      const ratio=clamp((event.clientX-rect.left)/rect.width,0,1);
      const all=buildScale([...model.events.map(event=>event.year),...model.eras.flatMap(era=>[era.start,era.end])],{...model.axis,start:null,end:null},1048);
      viewport.scrollLeft=model.scale.position(all.inverse(24+ratio*1000))-viewport.clientWidth/2;
    };
    move(event);
    minimap.onpointermove=move;
    minimap.onlostpointercapture=()=>{minimap.onpointermove=null;};
  };
  minimap.onkeydown=event=>{
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();
    viewport.scrollLeft+=(event.key==='ArrowLeft'?-1:1)*viewport.clientWidth*.5;
  };
  el.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&addMenu.matches(':popover-open'))return;
    const preview=editor.querySelector('.timeline-present-card[open]');
    if(preview){
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();preview.close();}
      return;
    }
    if(event.target.matches('input,textarea,select,[contenteditable]'))return;
    const key=event.key.toLowerCase();
    const cell=event.target.closest('[data-table-edit]');
    if(!view.present&&key==='enter'&&cell&&event.target===cell){
      const item=model.events.find(item=>item.id===cell.dataset.tableEvent);
      if(item){event.preventDefault();eventForm(item,undefined,cell.dataset.tableEdit);}
      return;
    }
    const handle=event.target.closest('[data-rail-handle]');
    if(handle&&(key==='arrowup'||key==='arrowdown')){
      event.preventDefault();event.stopPropagation();
      const direction=key==='arrowup'?-1:1;
      if(handle.dataset.lineId){
        const tracks=[...lineBar.querySelectorAll('[data-line-id]')];
        const target=tracks[tracks.indexOf(handle)+direction];
        if(target)tools.lineOrder(handle.dataset.lineId,target.dataset.lineId);
      }else orderTrack(handle.closest('[data-rail-key]').dataset.railKey,null,direction);
      return;
    }
    const selected=model.events.find(item=>item.id===view.selectedId);
    if(key==='escape'){if(gesture)endGesture();else if(view.present)presentation('exit');else if(view.selection.size){view.selection.clear();paint();}
      else {view.inspectorClosed=true;paintInspector();}return;}
    if(key===' '&&event.target===viewport){event.preventDefault();view.space=true;return;}
    if(key==='arrowleft'||key==='arrowright'){
      const index=model.events.indexOf(selected);
      const next=model.events[clamp(index+(key==='arrowleft'?-1:1),0,model.events.length-1)];
      if(next){event.preventDefault();event.stopPropagation();openEvent(next.id);locate();}return;
    }
    if(key==='f'){event.preventDefault();event.stopPropagation();locate();return;}
    if(view.present)return;
    if((event.ctrlKey||event.metaKey)&&key==='z'){event.preventDefault();event.stopPropagation();undo();return;}
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    if(/^\d$/.test(key)&&Object.keys(viewNames)[Number(key)-1]){
      event.preventDefault();switchView(Object.keys(viewNames)[Number(key)-1]);return;
    }
    if(key==='n'||key==='delete'){event.preventDefault();event.stopPropagation();if(key==='n')eventForm();else removeEvent(selected);}
  });
  el.addEventListener('keyup',event=>{if(event.key===' ')view.space=false;});
  el.addEventListener('timeline-open-event',event=>{
    const {eventId}=event.detail;
    openEvent(eventId);locate();
  });
  el.addEventListener('timeline-refresh',()=>paint());
  minus.onclick = () => zoom(currentZoom() / 1.25);
  plus.onclick = () => zoom(currentZoom() * 1.25);
  el.querySelector('[data-timeline-fit]').onclick = () => {
    if(view.present)view.presentationFit=true;
    else if(model.axis.start!=null||model.axis.end!=null||model.axis.pxPerYear)change(()=>{
      doc.axis={...model.axis,start:null,end:null,pxPerYear:null};
    },'已适应全部事件');
    zoom(1);
    if(view.present)paint();
    viewport.scrollLeft = 0;
    view.left = 0;
  };
  viewport.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    if(event.shiftKey&&!event.ctrlKey&&!event.metaKey){
      event.preventDefault();viewport.scrollLeft+=event.deltaY*(event.deltaMode===1?16:1);return;
    }
    if(!(event.ctrlKey||event.metaKey)||!isTimeView())return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    zoom(currentZoom() * Math.exp(-clamp(event.deltaY * units, -200, 200) * .003), event.clientX - viewport.getBoundingClientRect().left);
  }, { passive: false, signal: ctx.signal });
  const resize = new ResizeObserver(() => { if (viewport.clientWidth !== lastWidth) paint(); });
  resize.observe(viewport);
  ctx.signal.addEventListener('abort', () => resize.disconnect(), { once: true });
  paint();
}
