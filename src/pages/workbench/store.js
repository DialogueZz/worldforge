import { embeddedTools } from '../../../electron/workbench-tools';

export const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const toolInfo = {
  card: { label: '卡片', icon: 'card', title: '新卡片' },
  map: { label: '地图', icon: 'map', title: '新地图' },
  canvas: { label: '画布', icon: 'grid', title: '新画布' },
  timeline: { label: '时间线', icon: 'timeline', title: '新时间线' },
  tree: { label: '关系树', icon: 'tree', title: '新关系树' },
  note: { label: '笔记', icon: 'note', title: '未命名笔记' },
  'entry-pool': { label: '词条池', icon: 'book', title: '词条池' },
  ...embeddedTools,
};
const categorySeeds = [
  ['传闻', 'book', ['传闻', '传说', '魔法系统', '宗教', '历史']],
  ['地点', 'pin', ['地点', '城市', '地区', '建筑', '地标']],
  ['角色', 'user', ['角色', '主角', '配角', '神明', '历史人物']],
  ['派系', 'users', ['派系', '组织', '国家', '公会', '家族']],
  ['生态学', 'leaf', ['生态学', '生物群落', '气候', '植物', '自然现象']],
  ['事件', 'calendar', ['事件', '战争', '节日', '灾难', '发现']],
  ['物品', 'bag', ['物品', '武器', '遗物', '工具', '材料']],
  ['物种', 'dna', ['物种', '族群', '生物', '异兽', '亚种']]
];
export function createDocument(kind, extra = {}) {
  const base = { id: uid(), kind, title: toolInfo[kind].title, folderId: null, createdAt: Date.now(), updatedAt: Date.now() };
  if (kind === 'card') Object.assign(base, { category: '角色', subtype: '角色', aliases: '', properties: [], sections: [], modules: [], image: '' });
  if (kind === 'entry-pool') Object.assign(base, { poolTypes: [], activeTypeId: '' });
  if (kind === 'map') Object.assign(base, { mode: null, markers: [], image: '' });
  if (kind === 'canvas') Object.assign(base, { objects: [], color: '#f3f4e7', size: 3, tool: 'select' });
  if (kind === 'timeline') Object.assign(base, { events: [], zoom: 1 });
  if (kind === 'tree') Object.assign(base, { preset: null, nodes: [], edges: [], annotations: [], view: null });
  if (kind === 'note') Object.assign(base, { body: '', images: [] });
  if (kind === 'radar') base.axes = [
    ['力量', '#e5ae83'], ['敏捷', '#add2a5'], ['洞察', '#a6c6e5'], ['意志', '#cab6e8'], ['魅力', '#e5abc2'],
  ].map(([label, color]) => ({ id: uid(), label, color, value: 3, max: 5 }));
  if (kind === 'dialogue') base.lines = [];
  if (kind === 'table') Object.assign(base, {
    columns: ['名称', '备注'].map(label => ({ id: uid(), label, type: 'text' })),
    rows: [{ id: uid(), cells: ['', ''] }],
  });
  if (kind === 'model') base.asset = null;
  return Object.assign(base, extra);
}
export function initialState(worldName) {
  return {
    version: 1, worldName, docs: [], folders: [], openIds: [], activeDocId: null, sidebarOpen: true, activeFolder: null,
    workspaces: [{ id:'workspace-main',name:'默认',openIds:[],activeDocId:null }], activeWorkspaceId:'workspace-main', appearance:'pine',
    categories: categorySeeds.map(([name, icon, subtypes]) => ({ id: uid(), name, icon, subtypes })),
  };
}
export function openDocument(state, id) {
  if (!state.openIds.includes(id)) state.openIds.push(id);
  state.activeDocId = id;
}
export function closeDocument(state, id) {
  const index = state.openIds.indexOf(id);
  if (index === -1) return;
  state.openIds.splice(index, 1);
  if (state.activeDocId === id) state.activeDocId = state.openIds[index] ?? state.openIds[index - 1] ?? null;
}
export function searchableText(doc) {
  return [
    doc.title, doc.category, doc.subtype, doc.aliases, doc.summary, doc.tags, doc.body,
    ...(doc.properties || []).flatMap(p => [p.key, p.value]),
    ...(doc.sections || []).flatMap(s => [s.title, s.content]),
    ...(doc.modules || []).flatMap(m => [m.title, m.content, m.name]),
    ...(doc.events || []).flatMap(e => [e.title, e.description]),
    ...(doc.nodes || []).flatMap(n => [n.name, n.role, n.note]),
    ...(doc.annotations || []).flatMap(a => [a.title, a.content]),
    ...(doc.markers || []).flatMap(m => [m.title, m.description]),
    ...(doc.mapFeatures || []).flatMap(item => [item.title, item.description]),
    ...(doc.objects || []).map(o => o.text),
    ...(doc.axes || []).map(axis => axis.label),
    ...(doc.lines || []).flatMap(line => [line.speakerName, line.text]),
    ...(doc.columns || []).map(column => column.label),
    ...(doc.rows || []).flatMap(row => row.cells),
    ...(doc.poolTypes || []).flatMap(type => [type.name, ...type.grades.map(grade => grade.name),
      ...type.entries.flatMap(entry => [entry.name, entry.summary, entry.description])]),
    doc.asset?.name,
  ].join(' ').toLowerCase();
}
