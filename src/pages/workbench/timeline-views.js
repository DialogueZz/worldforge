import { displayYear, escape, eventDate, eventAttributeLinks, eventAttributeKinds, tagNames, timelineConflicts,
  titleOf, validYear, worldLine } from './timeline-model.js';

export const viewNames = { track:'轨道', tree:'树形', metro:'地铁', narrative:'叙事', graph:'关系图', table:'表格' };
export const groupKinds = { line:'故事线', tag:'标签', single:'单轨' };
export const usageNames = { main:'正文', flashback:'回忆', prophecy:'预言' };
export const factionNames = { ally:'同盟', enemy:'敌对', vassal:'从属' };
const empty = message => `<p class="timeline-empty-message">${message}</p>`;
const eventButton = (event, text=titleOf(event), html='') =>
  `<button type="button" class="timeline-view-event" data-event="${event.id}" data-highlight-year="${escape(event.year)}">${escape(text)}${html}</button>`;

export function matchFocus(event, conditions, mode) {
  if (!conditions?.length) return true;
  return conditions[mode === 'all' ? 'every' : 'some'](({ kind,id }) =>
    (kind === 'line' ? event.lineIds : event.relatedCardIds)?.includes(id));
}

function grouped(events, keyFor) {
  const groups = new Map();
  for (const event of events) for (const key of keyFor(event)) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  return groups;
}

export function axisRows(events, kind, model) {
  const { cards, lines } = model;
  if (kind === 'single') return events.length?[{ key:'single',label:'单轨',events }]:[];
  if (kind === 'line') {
    const tracks=grouped(events,event=>[...new Set([...(event.lineIds??[]),...lines.filter(line=>line.entityId&&event.relatedCardIds?.includes(line.entityId)).map(line=>line.id)])]);
    const currentLines=new Set(model.doc.lines?.map(line=>line.id));
    const rows=lines.filter(line=>!line.hidden&&(currentLines.has(line.id)||tracks.has(line.id))).map(line=>({ key:line.id,label:line.name,lineId:line.id,
      color:line.color,lifespan:cards.get(line.entityId)?.lifespan,events:tracks.get(line.id)??[] }));
    const assigned=new Set(rows.flatMap(row=>row.events));
    return [{...worldLine,color:'var(--timeline-gold)',events:events.filter(event=>!assigned.has(event))},...rows];
  }
  const hidden = new Set(model.doc.hiddenEntities ?? []);
  const tracks = grouped(events,event => kind === 'tag'
    ? tagNames(model.state,event) : eventAttributeLinks(event,cards).filter(link=>link.attributeId===kind&&cards.has(link.cardId)&&!hidden.has(link.cardId)).map(link=>link.cardId));
  const rows = [...tracks].map(([id,items])=>({ key:id,label:kind==='tag'?id:cards.get(id)?.title,
    lifespan:cards.get(id)?.lifespan, events:items }));
  return rows;
}

export function ruler(scale, model) {
  const { calendar, calendars, eras } = model;
  const ticks = scale.ticks;
  const visible=eras.filter(era=>era.end>=scale.min&&era.start<=scale.max).sort((a,b)=>a.start-b.start);
  const rows=[];
  const markers=visible.map(era=>{
    let row=rows.findIndex(end=>end<=era.start);
    if(row===-1)row=rows.length;
    rows[row]=era.end;
    const left=scale.position(era.start);
    return `<div class="timeline-axis-era" style="--era:${era.color};--era-row:${row};left:${left}px;width:${Math.max(18,scale.position(era.end)-left-3)}px">
      <button type="button" data-era="${era.id}" data-era-handle="move" title="${escape(era.name)} · ${escape(displayYear(era.start,calendar))} – ${escape(displayYear(era.end,calendar))}">${escape(era.name)}</button>
      <button type="button" data-era="${era.id}" data-era-handle="start" aria-label="调整时代开始"></button>
      <button type="button" data-era="${era.id}" data-era-handle="end" aria-label="调整时代结束"></button>
      </div>`;
  });
  return `<div class="timeline-axis" data-axis-ruler style="--era-rows:${rows.length}" title="拖动空白刻度新增时代，右键时代编辑">
    ${ticks.map(([year,major])=>`<span class="timeline-tick" data-tick-year="${year}" ${major?'data-major':''}
      style="left:${scale.position(year)}px" title="${escape(calendars.map(c=>c.name+' '+displayYear(year,c)).join(' · '))}"><span>${year+calendar.offset}</span></span>`).join('')}
    ${markers.join('')}
    ${scale.omitted.map(({year,skipped})=>`<span class="timeline-omission" style="left:${scale.position(year)}px" title="省略 ${skipped} 年">≈ 省略 ${skipped} 年</span>`).join('')}
    </div>`;
}

export function eraBands(scale, eras) {
  return `<div class="timeline-era-bands" aria-hidden="true">${eras.filter(era=>era.end>=scale.min&&era.start<=scale.max).map(era=>
    `<i class="timeline-era-band" style="--era:${era.color};left:${scale.position(era.start)}px;width:${Math.max(2,scale.position(era.end)-scale.position(era.start))}px"></i>`).join('')}</div>`;
}

export function metro(events, rows, scale, model, bend) {
  const rowHeight=68;
  const height=rows.length*rowHeight+48;
  const y=i=>38+i*rowHeight;
  const stops=events.map(event=>{
    const indexes=rows.flatMap((row,i)=>row.events.includes(event)?[i]:[]);
    return {event,indexes,x:scale.position(event.year),center:(indexes[0]+indexes.at(-1))/2};
  }).filter(stop=>stop.indexes.length);
  const adjustment=(stop,index)=>bend&&stop.indexes.length>1?Math.sign(stop.center-index)*8:0;
  const rails=rows.map((row,index)=>{
    const from=scale.position(row.lifespan?.start??scale.min),to=scale.position(row.lifespan?.end??scale.max);
    const candidates=stops.filter(stop=>stop.indexes.includes(index)&&stop.x>=from+8&&stop.x<=to-8&&adjustment(stop,index));
    const bends=candidates.filter((stop,i)=>!i||stop.x-candidates[i-1].x>=16);
    return {from,to,bends};
  });
  return `<div class="timeline-metro" style="height:${height}px">
    <svg width="100%" height="${height}" aria-hidden="true">
      ${rows.map((row,index)=>{
        const {from,to,bends}=rails[index];
        return `<path d="M${from} ${y(index)}${bends.map(stop=>` H${stop.x-8} L${stop.x} ${y(index)+adjustment(stop,index)} L${stop.x+8} ${y(index)}`).join('')} H${to}"
          fill="none" style="stroke:${row.color??'var(--accent)'}" stroke-width="3"
          ${row.lifespan && (!validYear(row.lifespan.start)||(!validYear(row.lifespan.end)&&!row.lifespan.ongoing))?'stroke-dasharray="5 3"':''}/>`;
      }).join('')}
    </svg>
    ${rows.map((row,index)=>`<i data-rail-row="${index}" class="timeline-metro-rail-anchor" style="top:${y(index)-15}px;height:${rowHeight}px" aria-hidden="true"></i>`).join('')}
    ${stops.map((stop,index)=>{
      const {event,indexes,x}=stop;
      const stopY=rail=>y(rail)+(rails[rail].bends.includes(stop)?adjustment(stop,rail):0);
      const top=stopY(indexes[0]), bottom=stopY(indexes.at(-1)), warnings=timelineConflicts(event,model.cards).filter(([key])=>!event.ignoredConflicts?.includes(key));
      return `<button type="button" data-event="${event.id}" data-highlight-year="${event.year}" class="timeline-station"
        ${bottom>top?'data-transfer':''} ${warnings.length?'data-conflict':''} data-position="${index%2}"
        style="left:${x}px;top:${top}px;--station-span:${bottom-top}px" title="${escape(titleOf(event))}">
        <span>${warnings.length?'⚠ ':''}${escape(titleOf(event))}</span></button>`;
    }).join('')}</div>`;
}

function tree(events, model, treeBy) {
  const nested = new Map();
  const ids = new Set(events.map(event=>event.id));
  const roots = events.filter(event=>!ids.has(event.parentId));
  for (const event of events.filter(item=>ids.has(item.parentId))) {
    if(!nested.has(event.parentId)) nested.set(event.parentId,[]);
    nested.get(event.parentId).push(event);
  }
  const child = (event, depth=1) => {
    const children = depth < 3 ? nested.get(event.id) : null;
    const item = `<span draggable="true" data-tree-drag="${event.id}">${eventButton(event)}</span>`;
    return children?.length ? `<details open data-tree-key="${event.id}"><summary>${item}</summary><div>${children.map(e=>child(e,depth+1)).join('')}</div></details>` : item;
  };
  const groups = treeBy === 'era'
    ? [...grouped(roots,event=>model.eras.filter(era=>validYear(event.year)&&event.year>=era.start&&event.year<=era.end).map(era=>era.name).concat(
      model.eras.some(era=>validYear(event.year)&&event.year>=era.start&&event.year<=era.end)?[]:[worldLine.label])).entries()]
    : axisRows(roots,treeBy,model).map(row=>[row.label,row.events]);
  return `<div class="timeline-tree-view">${groups.map(([name,items])=>`<details open data-tree-key="group-${escape(name)}"><summary>${escape(name)} <small>${items.length}</small></summary><div>${items.map(event=>child(event)).join('')}</div></details>`).join('')}</div>`;
}

function narrative(events, model, view) {
  const byId=new Map(events.map(event=>[event.id,event]));
  const entries=(model.doc.narrative??[]).filter(entry=>byId.has(entry.eventId)).sort((a,b)=>a.rank-b.rank);
  const placed=new Set(entries.map(entry=>entry.eventId));
  if(view.scatter && entries.length) {
    const years=entries.map(entry=>byId.get(entry.eventId).year).filter(validYear);
    const low=Math.min(...years), high=Math.max(...years), width=Math.max(420,entries.length*54), height=245;
    const points=entries.flatMap((entry,index)=>{
      const event=byId.get(entry.eventId);
      return validYear(event.year)?[{ entry,event,x:32+index*(width-64)/Math.max(1,entries.length-1),y:24+(high-event.year)*188/Math.max(1,high-low) }]:[];
    });
    let largest;
    for(let i=1;i<points.length;i++) if(!largest || Math.abs(points[i].event.year-points[i-1].event.year)>largest.size)
      largest={ point:points[i],size:Math.abs(points[i].event.year-points[i-1].event.year) };
    return `<div class="timeline-scatter" style="width:${width}px;height:${height}px">
      <svg width="${width}" height="${height}" aria-hidden="true"><polyline points="${points.map(p=>p.x+','+p.y).join(' ')}" fill="none" stroke="currentColor"/></svg>
      ${points.map((p,i)=>`<button type="button" class="timeline-scatter-dot" data-event="${p.event.id}"
        ${p.entry.usage==='flashback'||i>0&&p.event.year<points[i-1].event.year?'data-flashback':''}
        style="left:${p.x}px;top:${p.y}px" title="${escape(titleOf(p.event)+' · '+eventDate(p.event,model.calendar))}"></button>`).join('')}
      ${largest?`<p>最大时间跳跃 ${largest.size} ${escape(model.calendar.unit)}</p>`:''}</div>`;
  }
  let high=-Infinity;
  return `<div class="timeline-table-wrap"><table><thead><tr><th>顺序</th><th>事件</th><th>用途</th><th>章节</th><th>操作</th></tr></thead><tbody>
    ${entries.map((entry,i)=>{
      const event=byId.get(entry.eventId);
      const reverse=validYear(event.year)&&event.year<high;
      if(validYear(event.year)) high=Math.max(high,event.year);
      return `<tr draggable="true" data-narr-drag="${entry.id}"><td>${i+1}${reverse?' · 倒叙':''}</td>
        <td>${eventButton(event)} <small>${escape(eventDate(event,model.calendar))}</small></td>
        <td>${usageNames[entry.usage]}</td><td>${escape(model.chapters.find(c=>c.id===entry.chapterId)?.title || '—')}</td><td>
        <button type="button" data-narr-up="${entry.id}" aria-label="上移">↑</button>
        <button type="button" data-narr-down="${entry.id}" aria-label="下移">↓</button>
        <button type="button" data-narr-edit="${entry.id}">编辑</button><button type="button" data-narr-remove="${entry.id}">移除</button></td></tr>`;
    }).join('')}</tbody></table><h3>未安排的事件</h3>
    ${events.filter(event=>!placed.has(event.id)).map(event=>`<p>${eventButton(event)}</p>`).join('') || '<p>暂无未安排事件</p>'}</div>`;
}

function table(events, model, view) {
  const columns=tableColumns(model.state);
  const entries=(model.doc.narrative??[]).slice().sort((a,b)=>a.rank-b.rank);
  const rows=events.map(event=>{
    const links=eventAttributeLinks(event,model.cards);
    const value={ title:titleOf(event), year:eventDate(event,model.calendar),
      lines:model.lines.filter(line=>event.lineIds?.includes(line.id)).map(line=>line.name).join('、'),
      tags:tagNames(model.state,event).join('、'),
      ...Object.fromEntries(eventAttributeKinds(model.state).map(([kind])=>[kind,links.filter(link=>link.attributeId===kind)
        .map(link=>model.cards.get(link.cardId)?.title).filter(Boolean).join('、')])),
      chapters:[...new Set(entries.filter(entry=>entry.eventId===event.id).map(entry=>model.chapters.find(chapter=>chapter.id===entry.chapterId)?.title).filter(Boolean))].join('、'),
      status:timelineConflicts(event,model.cards).some(([key])=>!event.ignoredConflicts?.includes(key))?'⚠ 冲突':'正常' };
    return { event,value };
  });
  const key=view.sort??'year';
  const keys=(view.columns??Object.keys(columns)).filter(column=>Object.hasOwn(columns,column));
  rows.sort((a,b)=>(view.desc?-1:1)*(key==='year'?(a.event.year??Infinity)-(b.event.year??Infinity):
    a.value[key].localeCompare(b.value[key],'zh-CN',{numeric:true})));
  const terms=(view.tableSearch??'').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible=rows.filter(({value})=>terms.every(term=>Object.values(value).some(text=>text.toLowerCase().includes(term))));
  return `<div class="timeline-table-wrap"><table><thead><tr>${keys.map(id=>`<th scope="col" aria-sort="${key===id?(view.desc?'descending':'ascending'):'none'}">
    <button type="button" data-timeline-sort="${id}">${columns[id]}${key===id?(view.desc?' ↓':' ↑'):''}</button></th>`).join('')}</tr></thead>
    <tbody>${visible.map(({event,value})=>`<tr>${keys.map(id=>{
      const field={title:'title',year:'year',tags:'lane'}[id];
      return `<td ${field&&!view.present?`tabindex="0" data-table-edit="${field}" data-table-event="${event.id}" title="双击或按 Enter 编辑"`:''}>
        ${id==='title'?eventButton(event):escape(value[id]||'—')}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function tableColumns(state) {
  return {title:'事件',year:'起止日期',lines:'故事线',tags:'标签',...Object.fromEntries(eventAttributeKinds(state)),chapters:'章节',status:'状态'};
}

function graph(events, model, view) {
  const event=events.find(item=>item.id===view.selectedId)??events[0];
  if(!event) return empty('没有可查看的事件。');
  const links=[...new Set(eventAttributeLinks(event,model.cards).filter(link=>!view.graphKind||link.attributeId===view.graphKind)
    .map(link=>model.cards.get(link.cardId)).filter(Boolean))];
  return `<div class="timeline-graph-view"><div class="timeline-graph-center">${eventButton(event)}</div>
    <ul>${links.map(card=>`<li><div>${(event.roles??[]).filter(item=>item.cardId===card.id).map(item=>`<button type="button" data-role-card="${card.id}" data-role-name="${escape(item.role)}" title="${escape(item.note)}">${escape(item.role)}</button>`).join('') ||
      `<button type="button" data-role-card="${card.id}">关联</button>`}</div><button type="button" data-view-card="${card.id}">${escape(card.title)}</button>
      ${view.graphExpanded===card.id?`<ul>${events.filter(item=>item!==event&&item.relatedCardIds?.includes(card.id)).map(item=>`<li>${eventButton(item)}</li>`).join('')}</ul>`:''}
      <button type="button" data-graph-expand="${card.id}">${view.graphExpanded===card.id?'收起':'展开相关事件'}</button></li>`).join('')}</ul></div>`;
}

export function alternateView(mode, events, model, view) {
  if (mode==='tree') return tree(events,model,view.treeBy??'era');
  if (mode==='narrative') return narrative(events,model,view);
  if (mode==='graph') return graph(events,model,view);
  return table(events,model,view);
}
