import { axisFor, calendarFor, colors, entityKind, entityKinds, escape, limits,
  registerTags, sharedEvents, titleOf, validYear, worldTimeline } from './timeline-model.js';
import { factionNames, usageNames } from './timeline-views.js';
import { uid } from './store.js';

const select = (label, name, entries) => `<label>${label}<select name="${name}">${entries.map(([id,text]) =>
  `<option value="${escape(id)}">${escape(text)}</option>`).join('')}</select></label>`;
const year = (label,name,required=false) => `<label>${label}<input type="number" name="${name}" step="1"
  min="${limits.min*2}" max="${limits.max*2}" ${required?'required':''}></label>`;
const check = (name,label,checked) => `<label class="timeline-check"><input type="checkbox" name="${name}" ${checked?'checked':''}>${escape(label)}</label>`;
const message = text => `<p class="timeline-form-note">${escape(text)}</p>`;
const action = (key, label) => `<button type="button" class="button compact" data-timeline-extra="${key}">${label}</button>`;

export function bindTimelineTools({ el, doc, ctx, formModal, view, change, paint, getModel, locate, openEvent }) {
  const state = ctx.state;
  const config = () => worldTimeline(state);
  const activeCalendar = () => calendarFor(state,axisFor(state,doc));
  const internalYear = value => value === '' ? null : Number(value)-activeCalendar().offset;
  const shown = value => validYear(value)?value+activeCalendar().offset:'';
  const form = () => ctx.scope.querySelector('.dialog-form');
  const inputs = name => Array.from(form().querySelectorAll(`[name="${name}"]:checked`),input=>input.value);
  const reject = text => { ctx.toast(text); return false; };
  const cardOptions = (kind) => [...getModel().cards.values()].filter(card=>!kind||entityKind(card)===kind)
    .map(card=>[card.id,card.title]);

  function settings() {
    const axis=axisFor(state,doc);
    const calendars=config().calendars??[];
    formModal('时间轴设置',select('显示纪年','calendarId',[['','世界默认纪年'],...calendars.map(item=>[item.id,item.name])])+
      action('calendars','管理纪年')+
      action('lifespans','编辑卡片存续期')+
      `<div class="form-two-col">${year('开始年（留空自动）','start')}${year('结束年（留空自动）','end')}</div>`+
      select('间距','spacing',[['linear','按时间'],['compressed','压缩空白段'],['equal','等距']])+
      '<div class="form-two-col"><label>小刻度（0 为自动）<input type="number" name="minor" min="0" max="2000000" required></label><label>主刻度（0 为自动）<input type="number" name="major" min="0" max="2000000" required></label></div>'+
      '<label>空白段保留年数<input type="number" name="gap" min="1" max="2000000" required></label>'+
      '<label>每年像素（留空为自动）<input type="number" name="pxPerYear" min="0.05" max="200" step="any"></label>'+
      '<label>缩放（%）<input type="number" name="zoom" min="15" max="1600" required></label>'+check('template','保存为世界模板',false),
      values=>{
        const next={ start:internalYear(values.start),end:internalYear(values.end),spacing:values.spacing,
          minor:Number(values.minor),major:Number(values.major),gap:Number(values.gap),calendarId:values.calendarId,
          pxPerYear:values.pxPerYear?Number(values.pxPerYear):null };
        if(next.start!=null&&next.end!=null&&next.start>=next.end) return reject('结束年份应晚于开始年份。');
        change(()=>{doc.axis=next;doc.zoom=Number(values.zoom)/100;if(values.template)config().axisTemplate={...next};});
      },'保存',{...axis,start:shown(axis.start),end:shown(axis.end),zoom:Math.round(doc.zoom*100)});
    form().querySelector('[data-timeline-extra=calendars]').onclick=calendarsDialog;
    form().querySelector('[data-timeline-extra=lifespans]').onclick=lifespansDialog;
  }

  function lifespansDialog() {
    const cards = cardOptions();
    if (!cards.length) return reject('当前世界还没有可以设置存续期的卡片。');
    formModal('编辑卡片存续期',select('卡片','cardId',cards),values => {
      const card = getModel().cards.get(values.cardId);
      if (!card) return reject('请选择一张卡片。');
      queueMicrotask(() => lifespanEdit(card));
    },'继续');
  }

  function lifespanEdit(card) {
    const [startLabel,endLabel] = {
      person:['出生年','去世年'], faction:['建立年','结束年'],
    }[entityKind(card)] ?? ['开始年','结束年'];
    const life = card.lifespan ?? {};
    formModal('存续期 · '+card.title,
      `<div class="form-two-col">${year(startLabel,'start')}${year(endLabel,'end')}</div>` +
      check('ongoing','至今',life.ongoing),values => {
        const start = internalYear(values.start), ongoing = Boolean(values.ongoing);
        const end = ongoing ? null : internalYear(values.end);
        if ([start,end].some(value => value != null && (!Number.isInteger(value) || value < limits.min || value > limits.max))) {
          return reject('请填写时间线范围内的有效年份。');
        }
        if (start != null && end != null && end < start) return reject('结束年份不能早于开始年份。');
        change(() => {
          if (start == null && end == null && !ongoing) delete card.lifespan;
          else card.lifespan = { start,end,ongoing };
          ctx.touch(card);
        },'已保存存续期');
      },'保存',{ start:shown(life.start),end:shown(life.end) });
    const { ongoing,end } = form().elements;
    const sync = () => { end.disabled = ongoing.checked; };
    ongoing.onchange = sync;
    sync();
  }

  function calendarEdit(item) {
    const current=item??{ name:'',offset:0,unit:'年',weekDays:7 };
    formModal(item?'编辑纪年':'新增纪年',ctx.labelField('纪年名称','name')+
      '<label>显示年偏移<input type="number" name="offset" min="-999999" max="999999" required></label>'+
      ctx.labelField('单位文字','unit','年')+
      '<label>每周天数<input type="number" name="weekDays" min="1" max="366" required></label>'+
      '<label>月份与天数（每行一个，格式「月名,天数」）<textarea name="months" rows="4"></textarea></label>'+
      check('primary','设为世界默认纪年',config().primaryCalendarId===item?.id&&Boolean(item)),
      values=>{
        const months=values.months.split('\n').filter(line=>line.trim()).map(line=>{
          const [name,days]=line.split(/[,，]/).map(item=>item.trim());return {name,days:Number(days)};
        });
        if(months.some(month=>!month.name||!Number.isSafeInteger(month.days)||month.days<1))return reject('请检查月份名称和天数。');
        if(!values.name.trim()||!values.unit.trim())return reject('请输入纪年名称与单位。');
        change(()=>{
          config().calendars??=[];
          const saved=item??{id:uid()};
          Object.assign(saved,{name:values.name.trim(),unit:values.unit.trim(),offset:Number(values.offset),weekDays:Number(values.weekDays),months});
          if(!item)config().calendars.push(saved);
          if(values.primary)config().primaryCalendarId=saved.id;
          else if(config().primaryCalendarId===saved.id)delete config().primaryCalendarId;
          doc.axis={...axisFor(state,doc),calendarId:saved.id};
        });
      },'保存',{...current,months:current.months?.map(month=>month.name+','+month.days).join('\n')??''});
  }

  function calendarsDialog() {
    const available=config().calendars??[];
    formModal('世界纪年',select('已有纪年','id',[['','新增纪年'],...available.map(item=>[item.id,item.name])]),
      values=>{queueMicrotask(()=>calendarEdit(available.find(item=>item.id===values.id)));},'继续');
  }

  function eraEdit(era,start,end) {
    const active=getModel().eras;
    const initial=era??{start:start??getModel().scale.min,end:end??(start??getModel().scale.min)+50,color:colors[active.length%colors.length]};
    formModal(era?'编辑时代':'新增时代',ctx.labelField('时代名称','name')+
      `<div class="form-two-col">${year('开始年','start',true)}${year('结束年','end',true)}</div>`+
      '<label>时代颜色<input type="color" name="color" list="time-era-colors"></label>'+
      `<datalist id="time-era-colors">${colors.map(color=>`<option value="${color}"></option>`).join('')}</datalist>`+
      select('适用范围','scope',[['world','整个世界'],['timeline','当前时间线']])+
      (era?action('delete-era','删除时代'):''),
      values=>{
        const from=internalYear(values.start), to=internalYear(values.end);
        if(from>=to||!values.name.trim())return reject('请输入时代名称，结束年份应晚于开始年份。');
        change(()=>{
          const saved=era??{id:uid()};
          Object.assign(saved,{name:values.name.trim(),start:from,end:to,color:values.color,timelineId:values.scope==='timeline'?doc.id:null});
          if(!era)(config().eras??=[]).push(saved);
        });
      },'保存',{...initial,start:shown(initial.start),end:shown(initial.end),scope:initial.timelineId?'timeline':'world'});
    if(era)form().querySelector('[data-timeline-extra=delete-era]').onclick=()=>{
      ctx.closeModal(); change(()=>{config().eras=config().eras.filter(item=>item!==era);},'已删除时代');
    };
  }

  function erasDialog() {
    const eras=getModel().eras;
    formModal('时代',select('时代','id',[['','新增时代'],...eras.map(item=>[item.id,item.name])]),
      values=>{queueMicrotask(()=>eraEdit(eras.find(item=>item.id===values.id)));},'继续');
  }

  function lineEdit(line) {
    const lines=doc.lines??[];
    formModal(line?'编辑故事线':'新增故事线',ctx.labelField('故事线名称','name')+
      '<label>故事线颜色<input type="color" name="color"></label>'+
      select('自动收录（可选）','entityId',[['','手动添加事件'],...cardOptions().filter(([id])=>entityKind(getModel().cards.get(id)))])+
      message('选择人物、地点或派系卡片后，关联该卡片的事件会自动出现在这条故事线。也可以在事件详情中手动指定故事线。')+
      (line?check('hidden','隐藏故事线',line.hidden)+action('delete-line',line.entityId?'隐藏来源故事线':'删除故事线'):''),
      values=>{
        if(!values.name.trim())return reject('请输入故事线名称。');
        change(()=>{
          const saved=line??{id:uid()};
          Object.assign(saved,{name:values.name.trim(),color:values.color,entityId:values.entityId||null,hidden:Boolean(values.hidden)});
          if(!line){
            (doc.lines??=[]).push(saved);
            if(view.mode==='metro')view.metroBy='line';
            else {
              view.group='line';
              doc.groupByTag=false;
            }
          }
        },line?'已保存故事线':'已添加故事线');
      },'保存',{name:line?.name??'',color:line?.color??colors[lines.length%colors.length],entityId:line?.entityId??''});
    if(line)form().querySelector('[data-timeline-extra=delete-line]').onclick=()=>{
      if(line.entityId){ctx.closeModal();change(()=>{line.hidden=true;},'已隐藏故事线');return;}
      const affected=sharedEvents(state).filter(({event})=>event.lineIds?.includes(line.id));
      const only=affected.filter(({event})=>event.lineIds.length===1).length;
      ctx.confirmDelete('删除故事线',`${only} 个只使用此故事线的事件将回到「世界线」。`,()=>{
        change(()=>{
          doc.lines=doc.lines.filter(item=>item!==line);
          for (const {event} of affected) event.lineIds=event.lineIds.filter(id=>id!==line.id);
          for (const filter of doc.filters??[]) filter.conditions=filter.conditions.filter(condition=>condition.id!==line.id);
          view.conditions=view.conditions.filter(condition=>condition.id!==line.id);
        },'已删除故事线');
      });
    };
  }

  function lineOrder(id,target,direction) {
    const lines=doc.lines??[];
    const from=lines.findIndex(line=>line.id===id);
    const to=target?lines.findIndex(line=>line.id===target):from+direction;
    if(from<0||to<0||to>=lines.length||to===from)return;
    change(()=>lines.splice(to,0,...lines.splice(from,1)));
    el.querySelector(`[data-line-id="${id}"]`)?.focus();
  }

  function filters() {
    const options=[...getModel().lines.map(line=>['line',line.id,line.name]), ...cardOptions().flatMap(([id,title])=>{
      const kind=entityKind(getModel().cards.get(id));return kind?[[kind,id,title]]:[];
    })];
    const saved=doc.filters??[];
    const selected=new Set(view.conditions.map(condition=>condition.kind+':'+condition.id));
    formModal('聚焦筛选',select('匹配方式','mode',[['any','满足任一'],['all','同时满足']])+
      select('已保存组合','filterId',[['','自定义'],...saved.map(item=>[item.id,item.name])])+
      `<div class="timeline-form-list">${options.map(([kind,id,title])=>`<label class="timeline-check">
      <input type="checkbox" name="condition" value="${kind}:${id}" ${selected.has(kind+':'+id)?'checked':''}>
      ${escape((kind==='line'?'故事线':entityKinds[kind])+' · '+title)}</label>`).join('')}</div>`+
      ctx.labelField('组合名称（可选）','name','填写即保存组合',false)+action('delete-filter','删除选中的组合'),
      values=>{
        const conditions=inputs('condition').map(value=>{const [kind,id]=value.split(':');return {kind,id};});
        view.conditions=conditions;view.focusMode=values.mode;
        if(values.name.trim()){
          const name=values.name.trim();
          change(()=>{
            const current=(doc.filters??=[]).find(item=>item.name===name);
            if(current)Object.assign(current,{conditions,mode:values.mode});
            else doc.filters.push({id:uid(),name,conditions,mode:values.mode});
          });
        } else paint();
      },'应用',{mode:view.focusMode});
    form().elements.filterId.onchange=event=>{
      const item=saved.find(item=>item.id===event.target.value);
      if(!item)return;
      const selected=new Set(item.conditions.map(condition=>condition.kind+':'+condition.id));
      form().elements.mode.value=item.mode;
      form().elements.name.value=item.name;
      for(const input of form().querySelectorAll('[name=condition]')) input.checked=selected.has(input.value);
    };
    form().querySelector('[data-timeline-extra=delete-filter]').onclick=()=>{
      const id=form().elements.filterId.value;
      if(id){ctx.closeModal();change(()=>{doc.filters=doc.filters.filter(item=>item.id!==id);},'已删除组合');}
    };
  }

  function tagsDialog() {
    const tags=config().tags??[];
    formModal('世界标签',select('选择标签','id',[['','新增标签'],...tags.map(tag=>[tag.id,tag.name])]),
      values=>{queueMicrotask(()=>editTag(tags.find(tag=>tag.id===values.id)));},'继续');
  }

  function editTag(tag) {
    formModal(tag?'编辑标签':'新增标签',ctx.labelField('标签名称','name')+
      '<label>颜色<input name="color" type="color"></label>'+(tag?action('delete-tag','删除标签'):''),
      values=>{
        const name=values.name.trim();
        if(!name||/[,，、]/.test(name)||config().tags?.some(item=>item!==tag&&item.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return reject('请输入单个且未使用的标签。');
        change(()=>{
          const item=tag??{id:registerTags(state,name)[0]};
          const saved=config().tags.find(value=>value.id===item.id);
          Object.assign(saved,{name,color:values.color});
          syncCardTags();
        });
      },'保存',{name:tag?.name??'',color:tag?.color??colors[0]});
    if(tag)form().querySelector('[data-timeline-extra=delete-tag]').onclick=()=>{
      ctx.closeModal();change(()=>{config().tags=config().tags.filter(item=>item!==tag);syncCardTags();},'已删除标签');
    };
  }

  function syncCardTags() {
    const tags=new Map((config().tags??[]).map(tag=>[tag.id,tag.name]));
    for(const card of state.docs)if(card.kind==='card'&&card.tagIds)card.tags=card.tagIds.map(id=>tags.get(id)).filter(Boolean).join('、');
    for(const {event} of sharedEvents(state))if(event.tagIds)event.lane=event.tagIds.map(id=>tags.get(id)).filter(Boolean)[0]??'';
  }

  function narrativeEdit(event, entry) {
    const model=getModel();
    formModal(entry?'编辑叙事条目':'加入叙事',
      select('事件','eventId',model.events.map(item=>[item.id,titleOf(item)]))+
      select('用途','usage',Object.entries(usageNames))+
      select('章节标签','chapterId',[['','未关联章节'],...model.chapters.map(chapter=>[chapter.id,chapter.title])]),
      values=>{
        if(!values.eventId)return reject('请先选择一个事件。');
        change(()=>{
          const entries=doc.narrative??=[];
          const saved=entry??{id:uid(),rank:entries.reduce((max,item)=>Math.max(max,item.rank),0)+1024};
          Object.assign(saved,{eventId:values.eventId,usage:values.usage,chapterId:values.chapterId||null});
          if(!entry)entries.push(saved);
        });
      },'保存',entry??{eventId:event?.id??'',usage:'main',chapterId:''});
  }

  function narrativeOrder(id,target,direction) {
    const entries=[...(doc.narrative??[])].sort((a,b)=>a.rank-b.rank);
    const from=entries.findIndex(item=>item.id===id);
    const to=target?entries.findIndex(item=>item.id===target):from+direction;
    if(from<0||to<0||to>=entries.length||from===to)return;
    const [entry]=entries.splice(from,1);
    const before=entries[to-1]?.rank, after=entries[to]?.rank;
    const next=before==null?after-1024:after==null?before+1024:(before+after)/2;
    change(()=>{
      if(next===before||next===after||!Number.isFinite(next)){entries.splice(to,0,entry);entries.forEach((item,i)=>{item.rank=i*1024;});}
      else entry.rank=next;
    },'已调整叙事顺序');
  }

  function roleEdit(event,cardId,roleName) {
    const card=getModel().cards.get(cardId);
    const existing=event?.roles?.find(item=>item.cardId===cardId&&item.role===roleName);
    if(!event||!card)return;
    formModal('关联角色 · '+card.title,ctx.labelField('角色说明','role','例如：见证者')+
      '<label>备注<textarea name="note" rows="2" maxlength="1000"></textarea></label>'+
      (existing?action('delete-role','删除角色说明'):''),
      values=>{
        const role=values.role.trim();
        if(!role)return reject('请输入角色说明。');
        if(event.roles?.some(item=>item!==existing&&item.cardId===cardId&&item.role===role))return reject('已存在同名角色。');
        change(()=>{
          if(existing)Object.assign(existing,{role,note:values.note});
          else (event.roles??=[]).push({cardId,role,note:values.note});
        });
      },'保存',existing??{});
    if(existing)form().querySelector('[data-timeline-extra=delete-role]').onclick=()=>{
      ctx.closeModal();change(()=>{event.roles=event.roles.filter(item=>item!==existing);},'已删除角色说明');
    };
  }

  function factions(relation) {
    const options=cardOptions('faction');
    const existing=config().factions??[];
    formModal(relation?'编辑派系关系':'派系关系',select('起点派系','a',options)+select('关系','type',Object.entries(factionNames))+
      select('终点派系','b',options)+year('起始年份','since',true)+
      (relation?action('delete-relation','删除派系关系'):'')+
      (!relation&&existing.length?`<div class="timeline-form-list">${existing.map(item=>`<button type="button" data-faction-edit="${item.id}">${escape(
        (getModel().cards.get(item.a)?.title??'卡片已移除')+' · '+factionNames[item.type]+' · '+(getModel().cards.get(item.b)?.title??'卡片已移除'))}</button>`).join('')}</div>`:''),
      values=>{
        if(!values.a||!values.b||values.a===values.b)return reject('请选择两个不同的派系。');
        change(()=>{
          const saved=relation??{id:uid()};
          Object.assign(saved,{a:values.a,b:values.b,type:values.type,since:internalYear(values.since)});
          if(!relation)(config().factions??=[]).push(saved);
        });
      },'保存',relation?{...relation,since:shown(relation.since)}:{b:options[1]?.[0],since:shown(500)});
    for(const item of form().querySelectorAll('[data-faction-edit]'))item.onclick=()=>factions(existing.find(relation=>relation.id===item.dataset.factionEdit));
    if(relation)form().querySelector('[data-timeline-extra=delete-relation]').onclick=()=>{
      ctx.closeModal();change(()=>{config().factions=config().factions.filter(item=>item!==relation);},'已删除派系关系');
    };
  }

  function conflicts() {
    const model=getModel();
    ctx.showModal(`<header class="modal-header"><h2>时间冲突</h2><button type="button" data-close class="icon-button" aria-label="关闭">×</button></header>
      <div class="dialog-form">${model.conflicts.map(({event,key,message,ignored})=>`<div class="timeline-conflict-row">
      <button type="button" data-conflict-event="${event?.id??''}">${escape(event?titleOf(event):'派系关系')}</button>
      <span>${escape(message)}</span><button type="button" data-conflict-ignore="${key}" data-event-id="${event?.id??''}">${ignored?'恢复':'忽略'}</button></div>`).join('')||message('当前没有时间冲突。')}</div>`,'small-modal timeline-dialog');
    for (const button of form().querySelectorAll('[data-conflict-event]')) button.onclick=()=>{
      const id=button.dataset.conflictEvent;
      ctx.closeModal();
      if(id){view.selectedId=id;locate();openEvent(id);}
      else factions();
    };
    for (const button of form().querySelectorAll('[data-conflict-ignore]')) button.onclick=()=>{
      const {conflictIgnore:key,eventId}=button.dataset;
      const event=model.events.find(item=>item.id===eventId);
      change(()=>{
        const target=event??config();
        target.ignoredConflicts=(target.ignoredConflicts??[]).includes(key)?target.ignoredConflicts.filter(id=>id!==key):[...(target.ignoredConflicts??[]),key];
      });
      conflicts();
    };
  }

  function batch(mode) {
    const model=getModel();
    const events=model.events.filter(event=>view.selection.has(event.id));
    if(!events.length)return reject('请先框选事件或用 Shift 点击多选。');
    const dates=events.filter(event=>validYear(event.year)&&!event.locked);
    formModal(mode==='move'?'批量移动事件':'批量加入故事线',
      mode==='move'?message(`已选 ${events.length} 个事件，可移动 ${dates.length} 个。锁定和待定日期事件会跳过。`)+year('偏移年数（负数为提前）','delta',true):
      select('故事线','lineId',[['','选择故事线'],...(doc.lines??[]).map(item=>[item.id,item.name])]),
      values=>{
        const delta=Number(values.delta);
        if(mode==='move' && (!dates.length||dates.some(event=>[event.year,event.endYear].some(time=>validYear(time)&&(time+delta<limits.min||time+delta>limits.max)))))
          return reject('没有可移动事件，或偏移超出日期范围。');
        if(mode==='line'&&!values.lineId)return reject('请选择故事线。');
        change(()=>{
          if(mode==='move')for(const event of dates){event.year+=delta;if(validYear(event.endYear))event.endYear+=delta;}
          else for(const event of events)event.lineIds=[...new Set([...(event.lineIds??[]),values.lineId])];
        },mode==='move'?'已批量移动事件':'已加入故事线');
      },'应用',{delta:0});
  }

  return {settings,erasDialog,eraEdit,lineEdit,lineOrder,filters,tagsDialog,narrativeEdit,narrativeOrder,
    roleEdit,factions,conflicts,batch};
}
