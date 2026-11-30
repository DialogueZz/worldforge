import { createDocument, uid } from './store.js';

export function applyCardTemplate(state, card, template) {
  const source = structuredClone(template);
  const copies = new Map();
  source.modules ??= [];

  // Linked modules get fresh documents so editing the applied card cannot
  // change the template or another card that used it.
  for (const module of source.modules) {
    if (!module.docId || copies.has(module.docId)) continue;
    const linked = state.docs.find(doc => doc.id === module.docId && doc.kind === module.type);
    if (!linked) continue;
    const copy = createDocument(linked.kind);
    const { id, createdAt, updatedAt, ...content } = structuredClone(linked);
    Object.assign(copy, content, { folderId: card.folderId ?? null, pinned: false });
    copies.set(id, copy);
  }
  const remap = id => id === source.id ? card.id : copies.get(id)?.id ?? id;
  for (const copy of copies.values()) {
    if (copy.kind === 'canvas') {
      for (const object of copy.objects) if (object.type === 'document') object.docId = remap(object.docId);
    }
    if (copy.kind === 'dialogue') {
      for (const line of copy.lines) line.speakerId = remap(line.speakerId);
    }
    if (copy.kind === 'tree') {
      for (const node of copy.nodes) node.cardId = remap(node.cardId);
    }
  }

  for (const key of ['title', 'category', 'subtype', 'aliases', 'image', 'entryType', 'body', 'summary', 'tags', 'removedCardFields']) {
    if (source[key] === undefined) delete card[key];
    else card[key] = source[key];
  }
  card.properties = source.properties.map(property => ({ ...property, id: uid(),
    value: property.value === source.id && !['text', 'number', 'select', 'date', undefined].includes(property.type)
      ? card.id : property.value,
  }));
  card.sections = source.sections.map(section => ({ ...section, id: uid() }));
  card.modules = source.modules.map(module => ({
    ...module, id: uid(), ...(module.docId ? { docId: remap(module.docId) } : {}),
  }));
  state.docs.push(...copies.values());
}
