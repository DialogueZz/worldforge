import { embeddedKinds, timelineZoom, validEmbeddedDocument, validRadarPresets } from './workbench-tools';
import { mapTemplates, validMapWorkspace } from './map-model';

const linkedKinds = ['map', 'canvas', 'timeline', 'tree', 'note', ...embeddedKinds];

export function validateWorkbench(value: any) {
  if (!value || value.version !== 1 || !Array.isArray(value.docs) || !Array.isArray(value.categories) || !Array.isArray(value.folders) || !Array.isArray(value.openIds)) throw new Error('这不是有效的工作台备份文件。');
  const safeId = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const string = (v: unknown): v is string => typeof v === 'string';
  const color = (v: unknown) => typeof v === 'string' && /^#[a-fA-F0-9]{6}$/.test(v);
  const fail = () => { throw new Error('备份中的字段格式不正确。'); };
  const isList = (v: unknown, check: (item: any) => boolean) => Array.isArray(v) && v.every(check);
  const idList = (v: unknown) => isList(v, safeId) && new Set(v as string[]).size === (v as string[]).length;
  const short = (v: unknown) => string(v) && v.length <= 120;
  const optionalYear = (v: unknown) => v == null || number(v);
  const optionalBool = (v: unknown) => v == null || typeof v === 'boolean';
  const record = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v);
  const axis = (v: any) => record(v) && optionalYear(v.start) && optionalYear(v.end) &&
    (v.start == null || v.end == null || v.start < v.end) &&
    ['linear','compressed','equal'].includes(v.spacing) &&
    [v.minor,v.major,v.gap].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2000000) && v.gap > 0 &&
    (v.calendarId === '' || safeId(v.calendarId)) && (v.pxPerYear == null || number(v.pxPerYear) && v.pxPerYear>=.05 && v.pxPerYear<=200);
  const namedColor = (v: any) => record(v) && safeId(v.id) && short(v.name) && color(v.color);
  const distinct = (v: unknown, check: (item: any) => boolean) =>
    isList(v, check) && new Set((v as { id: string }[]).map(item => item.id)).size === (v as unknown[]).length;
  let timelineData = value.timelineData;
  if (timelineData != null && (!record(timelineData) ||
      (timelineData.version != null && timelineData.version !== 1) ||
      (timelineData.importedLegacyIds != null && !isList(timelineData.importedLegacyIds, id=>Number.isSafeInteger(id) && id>0)) ||
      (timelineData.ignoredConflicts != null && !idList(timelineData.ignoredConflicts)) ||
      (timelineData.primaryCalendarId != null && !safeId(timelineData.primaryCalendarId)) ||
      (timelineData.attributes != null && !distinct(timelineData.attributes, item=>record(item)&&safeId(item.id)&&short(item.name)&&item.name.trim())) ||
      (timelineData.axisTemplate != null && !axis(timelineData.axisTemplate)) ||
      (timelineData.tags != null && !distinct(timelineData.tags, tag=>record(tag)&&safeId(tag.id)&&string(tag.name)&&color(tag.color)&&optionalBool(tag.public))) ||
      (timelineData.calendars != null && !distinct(timelineData.calendars, c =>
        record(c) && safeId(c.id) && short(c.name) && short(c.unit) && Number.isSafeInteger(c.offset) &&
        (c.months == null || isList(c.months, (m: any) => record(m) && short(m.name) &&
          Number.isSafeInteger(m.days) && m.days > 0)) &&
        (c.weekDays == null || (Number.isSafeInteger(c.weekDays) && c.weekDays > 0)))) ||
      (timelineData.eras != null && !distinct(timelineData.eras, era => namedColor(era) &&
        number(era.start) && number(era.end) && era.start < era.end && (era.timelineId == null || safeId(era.timelineId)))) ||
      (timelineData.factions != null && !distinct(timelineData.factions, relation => record(relation) && safeId(relation.id) &&
        safeId(relation.a) && safeId(relation.b) && relation.a !== relation.b && number(relation.since) &&
        ['ally','enemy','vassal'].includes(relation.type))))) fail();
  const image = (v: unknown) => v === '' || string(v) && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
  if (!string(value.worldName) || !value.categories.length) fail();
  if (!validRadarPresets(value.radarPresets)) fail();
  const ids = new Set<unknown>();
  for (const d of value.docs) {
    if (!d || !safeId(d.id) || ids.has(d.id) || !['card', ...linkedKinds].includes(d.kind) || typeof d.title !== 'string') throw new Error('备份中的文档数据不完整。');
    ids.add(d.id);
    if (d.pinned != null && typeof d.pinned !== 'boolean') fail();
    if (embeddedKinds.includes(d.kind) && !validEmbeddedDocument(d)) fail();
    if (d.kind === 'card' && (!Array.isArray(d.sections) || !Array.isArray(d.properties) || d.modules != null && !Array.isArray(d.modules))) throw new Error('卡片数据不完整。');
    if (d.kind === 'map' && !Array.isArray(d.markers)) throw new Error('地图数据不完整。');
    if (d.kind === 'canvas' && !Array.isArray(d.objects)) throw new Error('画布数据不完整。');
    if (d.kind === 'timeline' && !Array.isArray(d.events)) throw new Error('时间线数据不完整。');
    if (d.kind === 'tree' && (!Array.isArray(d.nodes) || !Array.isArray(d.edges))) throw new Error('关系树数据不完整。');
    if (d.kind === 'note' && (!string(d.body) || d.images != null && !Array.isArray(d.images))) throw new Error('笔记数据不完整。');
    if (d.kind === 'card') {
      if (!string(d.category) || !string(d.subtype) || !string(d.aliases) || !image(d.image)) fail();
      if (d.tagIds != null && !idList(d.tagIds)) fail();
      if (d.lifespan != null && (!record(d.lifespan) || !optionalYear(d.lifespan.start) ||
          !optionalYear(d.lifespan.end) || !optionalBool(d.lifespan.ongoing))) fail();
      for (const s of d.sections) if (!s || !safeId(s.id) || !string(s.title) || !string(s.content)) fail();
      for (const p of d.properties) {
        if (!p || !safeId(p.id) || !string(p.key) || !string(p.value)) fail();
        if (p.type != null && !['text','number','select','date','item','lore','event','ecology','faction','species','place','character'].includes(p.type)) fail();
        if (p.options != null && (!Array.isArray(p.options) || !p.options.every(string))) fail();
      }
      for (const m of d.modules || []) {
        if (!m || !safeId(m.id) || !['text', 'media', ...linkedKinds].includes(m.type) || !string(m.title)) fail();
        if (m.type === 'text' && !string(m.content)) fail();
        if (m.type === 'media' && (!string(m.name) || !string(m.mime) || !string(m.data) || !/^data:(image|audio|video)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(m.data))) fail();
        if (linkedKinds.includes(m.type) && !safeId(m.docId)) fail();
        if (!optionalBool(m.titleHidden)) fail();
        if (m.widthPercent != null && (!Number.isInteger(m.widthPercent) || m.widthPercent < 1 || m.widthPercent > 100)) fail();
        if (m.heightPx != null && (!Number.isSafeInteger(m.heightPx) || m.heightPx < 1)) fail();
      }
    }
    if (d.kind === 'map') {
      if (![null, 'blank', 'island', 'archipelago', 'image', ...Object.keys(mapTemplates)].includes(d.mode) || !image(d.image)) fail();
      for (const m of d.markers) if (!m || !safeId(m.id) || !number(m.x) || !number(m.y) || !string(m.title) || !string(m.description)) fail();
      if (!validMapWorkspace(d)) fail();
    }
    if (d.kind === 'canvas') {
      if (!color(d.color) || !number(d.size) || !['pen', 'marker', 'select', 'pan', 'rect', 'shape', 'note', 'text', 'eraser'].includes(d.tool)) fail();
      if (d.view != null && (!number(d.view.x) || !number(d.view.y) || !number(d.view.zoom) || d.view.zoom < .15 || d.view.zoom > 4)) fail();
      const elementIds = new Set();
      for (const o of d.objects) {
        if (!o || !safeId(o.id) || elementIds.has(o.id) || !color(o.color) || !['path', 'rect', 'note', 'shape', 'document', 'text'].includes(o.type)) fail();
        elementIds.add(o.id);
        if (o.type === 'path' && (!number(o.size) || !Array.isArray(o.points) || !o.points.every((p: unknown) => Array.isArray(p) && p.length === 2 && p.every(number)))) fail();
        if (o.brush != null && !['pen', 'marker'].includes(o.brush)) fail();
        if (o.type !== 'path' && (!number(o.x) || !number(o.y))) fail();
        if (['rect', 'shape', 'document', 'text'].includes(o.type) && (!number(o.w) || !number(o.h) || o.w < 0 || o.h < 0)) fail();
        if (o.type === 'note' && (o.w != null && (!number(o.w) || o.w <= 0) || o.h != null && (!number(o.h) || o.h <= 0))) fail();
        if (['note', 'text'].includes(o.type) && !string(o.text) || o.title != null && !string(o.title)) fail();
        if (o.type === 'document' && !safeId(o.docId)) fail();
        if (o.paper != null && !['ruled', 'dotted', 'grid'].includes(o.paper)) fail();
        if (o.type === 'shape' && !['arrow','line','rectangle','circle','rounded','triangle','diamond','parallelogram','pentagon','hexagon','octagon','star','heart','cloud'].includes(o.shape)) fail();
        for (const flag of ['fill', 'flipX', 'flipY']) if (o[flag] != null && typeof o[flag] !== 'boolean') fail();
        if (o.format != null) {
          const f = o.format;
          if (typeof f !== 'object' || Array.isArray(f) || f.font != null && !['default', 'serif', 'mono'].includes(f.font)) fail();
          if (f.size != null && (!number(f.size) || f.size < 10 || f.size > 72)) fail();
          if (f.ink != null && !color(f.ink) || f.background != null && !color(f.background)) fail();
          for (const flag of ['bold', 'italic', 'underline', 'strike']) if (f[flag] != null && typeof f[flag] !== 'boolean') fail();
        }
        if (o.comments != null && (!Array.isArray(o.comments) || !o.comments.every((c: any) => c && safeId(c.id) && string(c.text) && c.text.length <= 1000))) fail();
      }
    }
    if (d.kind === 'timeline') {
      if (!number(d.zoom) || d.zoom < timelineZoom.min || d.zoom > timelineZoom.max) fail();
      if (d.groupByTag != null && typeof d.groupByTag !== 'boolean') fail();
      if ((d.axis != null && !axis(d.axis)) ||
          (d.lines != null && !distinct(d.lines, line => namedColor(line) && optionalBool(line.hidden) &&
            (line.entityId == null || safeId(line.entityId)))) ||
          (d.compareIds != null && !idList(d.compareIds)) ||
          (d.compareMode != null && !['merge','side'].includes(d.compareMode)) ||
          (d.hiddenEntities != null && !idList(d.hiddenEntities)) ||
          (d.narrative != null && !distinct(d.narrative, entry => record(entry) && safeId(entry.id) && safeId(entry.eventId) &&
            number(entry.rank) && ['main','flashback','prophecy'].includes(entry.usage) && (entry.chapterId == null || safeId(entry.chapterId)))) ||
          (d.filters != null && !distinct(d.filters, filter => record(filter) && safeId(filter.id) && short(filter.name) &&
            ['any','all'].includes(filter.mode) && isList(filter.conditions, c => record(c) && safeId(c.id) &&
              ['line','person','place','faction'].includes(c.kind))))) fail();
      for (const e of d.events) {
        if (!e || !safeId(e.id) || !optionalYear(e.year) || !string(e.title) || !string(e.lane) || !string(e.description)) fail();
        if (e.importance != null && !['main', 'normal', 'detail'].includes(e.importance)) fail();
        if (![e.relatedCardIds,e.timelineIds,e.lineIds,e.tagIds,e.ignoredConflicts,e.attributeIds].every(list => list == null || idList(list)) ||
            !optionalYear(e.endYear) || !optionalBool(e.approximate) || !optionalBool(e.openEnded) ||
            !optionalBool(e.locked) || !optionalBool(e.public) || (e.parentId != null && !safeId(e.parentId)) ||
            (e.roles != null && !isList(e.roles, role => record(role) && safeId(role.cardId) &&
              short(role.role) && string(role.note) && role.note.length <= 1000))) fail();
        if (e.attributeLinks != null && (!isList(e.attributeLinks, link=>record(link)&&safeId(link.attributeId)&&safeId(link.cardId)) ||
            new Set(e.attributeLinks.map((link: any)=>`${link.attributeId}:${link.cardId}`)).size !== e.attributeLinks.length)) fail();
        if ([e.month,e.day,e.endMonth,e.endDay].some(part => part != null && (!Number.isSafeInteger(part) || part < 1))) fail();
      }
    }
    if (d.kind === 'tree') {
      if (![null, 'blank', 'family', 'company', 'military', 'royal'].includes(d.preset)) fail();
      if (d.treeMode != null && !['edit','browse'].includes(d.treeMode)) fail();
      for (const n of d.nodes) if (!n || !safeId(n.id) || !number(n.x) || !number(n.y) || !string(n.name) || !string(n.role)) fail();
      for (const e of d.edges) if (!e || !safeId(e.id) || !safeId(e.from) || !safeId(e.to) || !string(e.label)) fail();
      for (const n of d.nodes) {
        if (n.cardId != null && !safeId(n.cardId) || n.image != null && !image(n.image) || n.note != null && !string(n.note)) fail();
        if (n.scale != null && (!number(n.scale) || n.scale < .5 || n.scale > 2)) fail();
      }
      for (const e of d.edges) {
        if (e.fromPort != null && !['top','right','bottom','left'].includes(e.fromPort) || e.toPort != null && !['top','right','bottom','left'].includes(e.toPort)) fail();
      }
      if (d.annotations != null && !Array.isArray(d.annotations)) fail();
      for (const a of d.annotations || []) if (!a || !safeId(a.id) || !['note','text'].includes(a.kind) || !number(a.x) || !number(a.y) || !string(a.content) || !string(a.title) || a.nodeId != null && !safeId(a.nodeId)) fail();
      if (d.view != null && (!number(d.view.x) || !number(d.view.y) || !number(d.view.zoom) || d.view.zoom < .3 || d.view.zoom > 2)) fail();
    }
    if (d.kind === 'note') {
      for (const item of d.images || []) if (!item || !safeId(item.id) || !string(item.name) || !image(item.data)) fail();
    }
  }
  if (value.docs.some((doc: any) => doc.kind === 'timeline')) {
    const tags: {id: string; name: string; color: string}[] = timelineData?.tags ?? [];
    const byName = new Map(tags.map(tag => [tag.name.toLocaleLowerCase(),tag.id]));
    const usedTagIds = new Set(tags.map(tag=>tag.id));
    const seenEvents = new Set<string>();
    let serial = 0;
    const getTag = (name: string) => {
      const normalized = name.toLocaleLowerCase();
      const existing = byName.get(normalized);
      if(existing) return existing;
      let id: string;
      do { id = `legacy-tag-${++serial}`; } while(usedTagIds.has(id));
      tags.push({id,name,color:'#a5b986'});
      byName.set(normalized,id);
      usedTagIds.add(id);
      return id;
    };
    for (const doc of value.docs) {
      if (doc.kind === 'card' && doc.tagIds == null && string(doc.tags) && doc.tags.trim()) {
        doc.tagIds = [...new Set(doc.tags.split(/[,，、]/).map((name: string)=>name.trim()).filter(Boolean).map(getTag))];
      }
      if (doc.kind !== 'timeline') continue;
      const changes = new Map<string,string>();
      for (const event of doc.events) {
        const oldId = event.id;
        if (seenEvents.has(oldId)) {
          do { event.id = `legacy-copy-${++serial}`; } while(seenEvents.has(event.id));
          changes.set(oldId,event.id);
        }
        seenEvents.add(event.id);
        if (event.tagIds == null && event.lane.trim()) event.tagIds = [getTag(event.lane.trim())];
      }
      for (const event of doc.events) if (changes.has(event.parentId)) event.parentId = changes.get(event.parentId);
      for (const entry of doc.narrative ?? []) if (changes.has(entry.eventId)) entry.eventId = changes.get(entry.eventId);
    }
    if(tags.length) timelineData={...timelineData,tags};
  }
  const folderIds = new Set<string>();
  const categoryIds = new Set<string>();
  for (const c of value.categories) if (!c || !safeId(c.id) || typeof c.name !== 'string' || !Array.isArray(c.subtypes) || !c.subtypes.every((x: unknown) => typeof x === 'string')) throw new Error('分类数据不完整。');
  for (const f of value.folders) if (!f || !safeId(f.id) || typeof f.name !== 'string') throw new Error('文件夹数据不完整。');
  for (const c of value.categories) {
    if (categoryIds.has(c.id) || !c.subtypes.length || typeof c.icon !== 'string') fail();
    categoryIds.add(c.id);
  }
  for (const f of value.folders) {
    if (folderIds.has(f.id) || f.parentId != null && !safeId(f.parentId)) fail();
    folderIds.add(f.id);
  }
  const parents = new Map<string, string | null>(value.folders.map((f: any) => [f.id, f.parentId ?? null]));
  for (const f of value.folders) {
    const path = new Set<string>();
    let id: string | null = f.id;
    while (id && parents.has(id)) {
      if (path.has(id) || path.size >= 100) fail();
      path.add(id);
      id = parents.get(id) ?? null;
    }
    if (!folderIds.has(f.parentId)) f.parentId = null;
  }
  const byId = new Map<string, any>(value.docs.map((d: any) => [d.id, d]));
  for (const d of value.docs) {
    if (!folderIds.has(d.folderId)) d.folderId = null;
    if (d.kind === 'dialogue') {
      for (const line of d.lines) {
        const speaker = byId.get(line.speakerId);
        if (speaker && speaker.kind !== 'card') fail();
      }
    }
    if (d.kind === 'card') {
      if ([d.body, d.summary, d.tags, d.entryType].some(field => field != null && !string(field))) fail();
      if (d.public != null && typeof d.public !== 'boolean') fail();
      if (d.isTemplate != null && typeof d.isTemplate !== 'boolean') fail();
      for (const m of d.modules || []) {
        if (m.type === 'media' && !/^(image|audio|video)\/[a-zA-Z0-9.+-]+$/.test(m.mime)) fail();
        const target = byId.get(m.docId);
        if (target && target.kind !== m.type) fail();
      }
    }
    if (d.kind === 'tree') {
      const nodes = new Set(d.nodes.map((node: any) => node.id));
      d.edges = d.edges.filter((edge: any) => nodes.has(edge.from) && nodes.has(edge.to) && edge.from !== edge.to);
      for (const node of d.nodes) {
        if (node.cardId && byId.get(node.cardId)?.kind !== 'card') node.cardId = null;
      }
    }
  }
  value.sidebarOpen = value.sidebarOpen !== false;
  if (!folderIds.has(value.activeFolder)) value.activeFolder = null;
  const session = (opened: unknown[], active: unknown) => {
    const openIds = [...new Set(opened)].filter(id => ids.has(id));
    return { openIds, activeDocId: openIds.includes(active) ? active : openIds[0] ?? null };
  };
  const legacy = session(value.openIds, value.activeDocId);
  const groups = new Set<string>();
  const workspaces = Array.isArray(value.workspaces) ? value.workspaces.slice(0,20).flatMap((item: any) => {
    if (!item || !safeId(item.id) || groups.has(item.id) || typeof item.name !== 'string' ||
        !item.name.trim() || !Array.isArray(item.openIds)) return [];
    groups.add(item.id);
    return [{ id:item.id, name:item.name.trim().slice(0,40), ...session(item.openIds,item.activeDocId) }];
  }) : [];
  if (!workspaces.length) workspaces.push({ id:'workspace-main', name:'默认', ...legacy });
  const activeWorkspace = workspaces.find((item: { id: string }) => item.id === value.activeWorkspaceId) ?? workspaces[0];
  value.workspaces = workspaces;
  value.activeWorkspaceId = activeWorkspace.id;
  value.openIds = activeWorkspace.openIds;
  value.activeDocId = activeWorkspace.activeDocId;
  value.appearance = ['pine','violet','ocean','amber'].includes(value.appearance) ? value.appearance : 'pine';
  return { version: 1, worldName: value.worldName, categories: value.categories, folders: value.folders,
    docs: value.docs, openIds: value.openIds, activeDocId: value.activeDocId, sidebarOpen: value.sidebarOpen, activeFolder: value.activeFolder,
    workspaces: value.workspaces, activeWorkspaceId: value.activeWorkspaceId, appearance: value.appearance,
    ...(timelineData ? { timelineData: { ...timelineData, version: 1 } } : {}),
    ...(value.radarPresets != null ? { radarPresets:value.radarPresets } : {}) };
}
