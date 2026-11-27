import { uid } from './store.js';
export const NODE_W = 150, NODE_H = 210;
export const nodeScale = node => node.scale ?? 1;
export const nodeSize = node => ({ w:NODE_W*nodeScale(node),h:NODE_H*nodeScale(node) });
export const directions = ['top', 'right', 'bottom', 'left'];
export const opposites = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };
export function normalizeTree(doc) {
  doc.annotations ??= [];
  doc.view ??= null;
  for (const n of doc.nodes) { n.cardId ??= null; n.image ??= ''; n.note ??= ''; }
  for (const e of doc.edges) { e.fromPort ??= 'bottom'; e.toPort ??= opposites[e.fromPort]; }
  return doc;
}
export function resolvePerson(node, state) {
  const card = state.docs.find(d => d.id === node.cardId && d.kind === 'card');
  return { name: card?.title || node.name || '添加名称', image: card?.image || node.image || '', card, role: node.role || card?.subtype || '独立人物' };
}
export function addPerson(doc, values = {}) {
  normalizeTree(doc);
  const node = { id: uid(), name: '', role: '', cardId: null, image: '', note: '', x: 0, y: 0, ...values };
  doc.nodes.push(node); return node;
}
export function relatedPosition(doc, source, direction) {
  const { w,h } = nodeSize(source);
  const offsets = { top: [(w-NODE_W)/2,-340], right: [w+160,(h-NODE_H)/2],
    bottom: [(w-NODE_W)/2,h+130], left: [-310,(h-NODE_H)/2] };
  const [dx,dy] = offsets[direction]; let x = source.x+dx, y = source.y+dy, shift = 0;
  while (doc.nodes.some(n => {
    const { w,h } = nodeSize(n);
    return x<n.x+w+30 && x+NODE_W>n.x-30 && y<n.y+h+35 && y+NODE_H>n.y-35;
  })) {
    shift++; if (direction === 'top' || direction === 'bottom') x = source.x+dx+shift*220; else y = source.y+dy+shift*270;
  }
  return { x,y };
}
export function connectPeople(doc, from, to, label, fromPort = 'bottom') {
  if (from.id === to.id) throw new Error('请选择两个不同的人物。');
  const existing = doc.edges.find(e => e.from === from.id && e.to === to.id && e.fromPort === fromPort);
  if (existing) { existing.label = label; return existing; }
  const edge = { id: uid(), from: from.id, to: to.id, label, fromPort, toPort: opposites[fromPort] };
  doc.edges.push(edge); return edge;
}
export function removePerson(doc, id) {
  doc.nodes = doc.nodes.filter(n => n.id !== id);
  doc.edges = doc.edges.filter(e => e.from !== id && e.to !== id);
  for (const a of doc.annotations || []) if (a.nodeId === id) a.nodeId = null;
}
export function portPoint(node, port) {
  const { w,h } = nodeSize(node);
  return ({top:[node.x+w/2,node.y],right:[node.x+w,node.y+h/2],bottom:[node.x+w/2,node.y+h],left:[node.x,node.y+h/2]})[port];
}
export function connectionGeometry(from, to, edge) {
  const a = portPoint(from,edge.fromPort), b = portPoint(to,edge.toPort);
  const vector = { top:[0,-1],right:[1,0],bottom:[0,1],left:[-1,0] };
  const va = vector[edge.fromPort], vb = vector[edge.toPort];
  const length = Math.max(45,Math.min(160,Math.hypot(b[0]-a[0],b[1]-a[1])*.4));
  const c = [a[0]+va[0]*length,a[1]+va[1]*length], d = [b[0]+vb[0]*length,b[1]+vb[1]*length];
  return { path:`M${a[0]} ${a[1]}C${c[0]} ${c[1]},${d[0]} ${d[1]},${b[0]} ${b[1]}`, x:(a[0]+3*c[0]+3*d[0]+b[0])/8,y:(a[1]+3*c[1]+3*d[1]+b[1])/8 };
}
