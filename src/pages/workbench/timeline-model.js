import { uid } from './store.js';

export const limits = { min: -999999, max: 999999 };
export const defaultAxis = { start: null, end: null, minor: 0, major: 0, spacing: 'linear', gap: 100, calendarId: '' };
export const entityKinds = { person: '人物', place: '地点', faction: '派系' };
export const worldLine = { key:'world', label:'世界线' };
export const colors = ['#a5b986', '#d4af76', '#87afbb', '#b9a4d0', '#ca9588', '#8fbea9', '#cbb081', '#9faecb'];
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const titleOf = event => event.title.trim() || '未命名事件';
export const validYear = year => year != null && Number.isFinite(year);
export const compareYears = (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.id.localeCompare(b.id);
export const timelineDocs = state => state.docs.filter(document => document.kind === 'timeline');
export const cardsById = state => new Map(state.docs.filter(doc => doc.kind === 'card' && !doc.isTemplate).map(card => [card.id, card]));
export const worldTimeline = state => state.timelineData ??= { version:1 };
export const axisFor = (_state, doc) => ({ ...defaultAxis, ...doc.axis });
export const calendarFor = (state, axis) => worldTimeline(state).calendars?.find(calendar =>
  calendar.id === (axis.calendarId||worldTimeline(state).primaryCalendarId)) ||
  { name:'世界纪年', offset:0, unit:'年' };

export function entityKind(card) {
  const kinds = [['person',['人物','角色']], ['place',['地点','城市','地区','建筑','地标']],
    ['faction',['派系','国家','组织','公会','家族']]];
  return kinds.find(([, values]) => values.includes(card?.category) || values.includes(card?.subtype))?.[0];
}

export function eventAttributeLinks(event, cards) {
  if (event.attributeLinks) return event.attributeLinks;
  return (event.relatedCardIds ?? []).map(cardId => ({ cardId, attributeId:entityKind(cards.get(cardId)) ?? 'legacy' }));
}

export function eventAttributeKinds(state) {
  return [...Object.entries(entityKinds), ...(state.timelineData?.attributes ?? []).map(item=>[item.id,item.name])];
}

export function sharedEvents(state, ids) {
  const wanted = ids && new Set(ids);
  return timelineDocs(state).flatMap(owner => owner.events
    .filter(event => !wanted || (event.timelineIds ?? [owner.id]).some(id => wanted.has(id)))
    .map(event => ({ event, owner })));
}

export function removeTimeline(state, doc) {
  const alternatives = new Map(timelineDocs(state).filter(item => item !== doc).map(item => [item.id, item]));
  for (const { event, owner } of sharedEvents(state)) {
    if (!event.timelineIds) continue;
    event.timelineIds = event.timelineIds.filter(id => id !== doc.id && alternatives.has(id));
    if (owner === doc && event.timelineIds.length) alternatives.get(event.timelineIds[0]).events.push(event);
  }
  const removed = new Set(doc.events.filter(event => !event.timelineIds?.length).map(event => event.id));
  for (const { event } of sharedEvents(state)) if (removed.has(event.parentId)) delete event.parentId;
  for (const timeline of alternatives.values()) {
    if (timeline.narrative) timeline.narrative = timeline.narrative.filter(entry => !removed.has(entry.eventId));
    if (timeline.compareIds) timeline.compareIds = timeline.compareIds.filter(id => id !== doc.id);
  }
}

export function detachEvent(state, owner, event, timelineId) {
  const next = (event.timelineIds ?? [owner.id]).filter(id => id !== timelineId);
  if (!next.length) return false;
  event.timelineIds = next;
  if (owner.id === timelineId) {
    const nextOwner = timelineDocs(state).find(doc => next.includes(doc.id));
    if (nextOwner) { owner.events = owner.events.filter(item => item !== event); nextOwner.events.push(event); }
  }
  return true;
}

export function tagNames(state, event) {
  return event.tagIds ? event.tagIds.map(id => worldTimeline(state).tags?.find(tag => tag.id === id)?.name).filter(Boolean)
    : [event.lane.trim()].filter(Boolean);
}

export function registerTags(state, input) {
  const registry = worldTimeline(state).tags ??= [];
  const names = [...new Set(input.split(/[,，、]/).map(name => name.trim()).filter(Boolean))];
  return [...new Set(names.map(name => {
    const existing = registry.find(tag => tag.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing.id;
    const tag = { id:uid(), name, color:colors[registry.length % colors.length] };
    registry.push(tag);
    return tag.id;
  }))];
}

export function displayYear(year, calendar) {
  return validYear(year) ? `${year + calendar.offset} ${calendar.unit}` : '待定日期';
}

export function eventDate(event, calendar) {
  const format=(year,month,day)=>{
    if(!validYear(year))return displayYear(year,calendar);
    const monthName=month?calendar.months?.[month-1]?.name??`${month} 月`:'';
    return [displayYear(year,calendar),monthName,day?`${day} 日`:''].filter(Boolean).join(' ');
  };
  return `${event.approximate && validYear(event.year) ? '约 ' : ''}${format(event.year,event.month,event.day)}${validYear(event.endYear) ?
    ' – ' + format(event.endYear,event.endMonth,event.endDay) : event.openEnded ? ' – 未定' : ''}`;
}

export function timelineConflicts(event, cards) {
  const warnings = [];
  if (!validYear(event.year)) return warnings;
  if (validYear(event.endYear) && (event.endYear < event.year || event.endYear===event.year &&
      validYear(event.month)&&validYear(event.endMonth)&&(event.endMonth<event.month||
        event.endMonth===event.month&&validYear(event.endDay)&&validYear(event.day)&&event.endDay<event.day)))
    warnings.push(['range','结束日期早于开始']);
  for (const id of event.relatedCardIds ?? []) {
    const card = cards.get(id);
    if (!card?.lifespan || !['person','faction'].includes(entityKind(card))) continue;
    const { start, end } = card.lifespan;
    if ((validYear(start) && event.year < start) || (validYear(end) && Math.max(event.year, event.endYear ?? event.year) > end)) {
      warnings.push([id,`${card.title}的参与日期超出存续期`]);
    }
  }
  return warnings;
}

export function validParent(events, eventId, parentId) {
  if (!parentId) return true;
  const parents = new Map(events.map(event => [event.id,event.parentId]));
  if (!parents.has(parentId)) return false;
  parents.set(eventId,parentId);
  for (const id of parents.keys()) {
    const path = new Set();
    for (let key=id; key; key=parents.get(key)) {
      if (path.has(key) || path.size >= 3) return false;
      path.add(key);
    }
  }
  return true;
}

const history = new WeakMap();
export const clearTimelineHistory = state => history.delete(state);
const timelineFields = ['events','axis','zoom','lines','narrative','filters','compareIds','compareMode','hiddenEntities'];
export function rememberTimeline(state) {
  let stack = history.get(state);
  if (!stack) history.set(state, stack = []);
  stack.push(structuredClone({
    timelineData:state.timelineData,
    docs:timelineDocs(state).map(doc => [doc.id,Object.fromEntries(timelineFields.map(field => [field,doc[field]]))]),
    tags:state.docs.filter(card=>card.kind==='card').map(card=>[card.id,card.tags,card.tagIds]),
    lifespans:state.docs.filter(card=>card.kind==='card').map(card=>[card.id,card.lifespan]),
  }));
  if (stack.length > 50) stack.shift();
}

export function undoTimeline(state) {
  const saved = history.get(state)?.pop();
  if (!saved) return false;
  state.timelineData = saved.timelineData;
  const byId = new Map(saved.docs);
  for (const doc of timelineDocs(state)) if (byId.has(doc.id)) Object.assign(doc, byId.get(doc.id));
  const savedTags=new Map(saved.tags.map(([id,tags,tagIds])=>[id,{tags,tagIds}]));
  for(const card of state.docs)if(savedTags.has(card.id)&&card.tagIds&&savedTags.get(card.id).tagIds &&
    card.tagIds.join(',')===savedTags.get(card.id).tagIds.join(','))card.tags=savedTags.get(card.id).tags;
  const lifespans = new Map(saved.lifespans);
  for (const card of state.docs) {
    if (!lifespans.has(card.id)) continue;
    const life = lifespans.get(card.id);
    if (life == null) delete card.lifespan;
    else card.lifespan = life;
  }
  return true;
}

export function buildScale(years, axis, width, offset=0) {
  const dated = [...new Set(years.filter(validYear))].sort((a,b) => a-b);
  const low = dated[0] ?? 500, high = dated.at(-1) ?? 500;
  const min = axis.start ?? Math.min(axis.end == null ? Infinity : axis.end - 50,Math.floor((low - 50) / 50) * 50);
  const max = axis.end ?? Math.max(min + 50, Math.ceil((high + 50) / 50) * 50);
  const points = [...new Set([min, ...dated.filter(year => year > min && year < max), max])].sort((a,b) => a-b);
  const cumulative = [0];
  for (let i=1;i<points.length;i++) {
    const gap = points[i]-points[i-1];
    cumulative.push(cumulative.at(-1) + (axis.spacing === 'equal' ? 1 :
      axis.spacing === 'compressed' ? Math.min(gap,axis.gap) : gap));
  }
  const total = cumulative.at(-1);
  const inset = 24, length = Math.max(1,width-2*inset);
  const interpolate = (value, from, to) => {
    let lower=0, upper=from.length-1;
    while (upper-lower > 1) {
      const middle = (upper+lower)>>1;
      if (value < from[middle]) upper=middle; else lower=middle;
    }
    return to[lower] + (to[upper]-to[lower]) * clamp((value-from[lower]) / (from[upper]-from[lower] || 1),0,1);
  };
  const position = year => inset+interpolate(year,points,cumulative)*length/(total||1);
  const inverse = x => interpolate((x-inset)*total/length,cumulative,points);
  const step = axis.minor || 10*Math.max(1,Math.ceil(total*6/length/10));
  const major = axis.major || 50*Math.max(1,Math.ceil(total*36/length/50));
  const ticks = new Map(dated.filter(year=>year>=min&&year<=max).map(year=>[year,false]));
  const boundsValid = Number.isSafeInteger(Math.floor(min)) && Number.isSafeInteger(Math.ceil(max));
  if (boundsValid && axis.spacing !== 'equal') {
    for(const [spacing, label] of [[step,false],[major,true]]) {
      const limited = spacing*Math.max(1,Math.ceil((max-min)/spacing/400));
      for(let year = Math.ceil((min+offset)/limited)*limited-offset; year<=max; year+=limited) ticks.set(year,label);
    }
  }
  if (500>=min && 500<=max) ticks.set(500,true);
  const omitted = axis.spacing === 'compressed' ? points.slice(1).flatMap((end,i) => {
    const start = points[i], skipped=end-start-axis.gap;
    return skipped > 0 ? [{ year:(start+end)/2, skipped }] : [];
  }) : [];
  const visibleDates=dated.filter(year=>year>=min&&year<=max);
  return { min,max,position,inverse,ticks:[...ticks].sort(([a],[b])=>a-b),omitted,step,dated,units:total,
    snap(x, fine) {
      const year = inverse(x);
      if (axis.spacing === 'equal' && visibleDates.length) return visibleDates.reduce((best, candidate) =>
        Math.abs(candidate-year) < Math.abs(best-year) ? candidate : best);
      return fine ? Math.round(year) : Math.round((year+offset)/step)*step-offset;
    } };
}
