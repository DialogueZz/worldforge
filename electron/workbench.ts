import db from './db';
import { poolDocuments, resolvePoolType, selectedPoolEntries, type PoolDocument, type PoolReference } from './entry-pool-model';
import { validateWorkbench } from './workbench-model';

interface EntryRow {
  id: number;
  type: string;
  name: string;
  summary: string | null;
  content: string | null;
  tags: string | null;
  fields: string | null;
  is_public: number;
}

interface Property { id: string; key: string; value: string; type?: string }
interface PoolProperty extends Property, PoolReference { type: 'entry-pool' }
const isPoolProperty = (property: Property): property is PoolProperty => property.type === 'entry-pool';
interface Section { title: string; content: string }
interface Card {
  id: string;
  kind: 'card';
  title: string;
  category: string;
  subtype: string;
  aliases: string;
  folderId: string | null;
  image: string;
  entryType?: string;
  summary?: string;
  tags?: string;
  public?: boolean;
  body?: string;
  properties: Property[];
  sections: Section[];
  modules?: (Section & { type: string })[];
}
type Workbench = ReturnType<typeof validateWorkbench>;

const entryCategories: Record<string, string> = { 势力: '派系', 种族: '物种', 体系: '传闻' };
const categoryEntryTypes: Record<string, string> = { 派系: '势力', 物种: '种族' };
const referenceTypes = new Set(['item', 'lore', 'event', 'ecology', 'faction', 'species', 'place', 'character']);
const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const getWorld = db.prepare('SELECT name FROM worlds WHERE id = ?');
const getState = db.prepare('SELECT revision, state FROM workbenches WHERE world_id = ?');
const getEntries = db.prepare('SELECT * FROM entries WHERE world_id = ? ORDER BY id');
const getLinks = db.prepare('SELECT document_id, entry_id FROM workbench_cards WHERE world_id = ?');
const getLegacyTimeline = db.prepare('SELECT id, name, description, year, month, day, entry_id FROM timeline_events WHERE world_id = ? ORDER BY year, month, day, id');
const addLink = db.prepare('INSERT INTO workbench_cards (world_id, document_id, entry_id) VALUES (?, ?, ?)');
const removeEntry = db.prepare('DELETE FROM entries WHERE world_id = ? AND id = ?');
const addEntry = db.prepare(`
  INSERT INTO entries (world_id, type, name, summary, content, tags, fields, is_public)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
`);
const updateEntry = db.prepare(`
  UPDATE entries SET type=?, name=?, summary=?, content=?, tags=?, fields=?, is_public=?, updated_at=CURRENT_TIMESTAMP
  WHERE world_id=? AND id=?
`);
const saveState = db.prepare(`
  INSERT INTO workbenches (world_id, revision, state) VALUES (?, ?, ?)
  ON CONFLICT(world_id) DO UPDATE SET revision=excluded.revision, state=excluded.state
`);

function worldFor(worldId: unknown) {
  if (typeof worldId !== 'number' || !Number.isSafeInteger(worldId) || worldId < 1) throw new Error('无效的世界编号');
  const world = getWorld.get(worldId) as { name: string } | undefined;
  if (!world) throw new Error('世界不存在');
  return { id: worldId, name: world.name };
}

function cardSections(card: Card) {
  return [...card.sections, ...(card.modules || []).filter(module => module.type === 'text')]
    .filter(section => section.content.trim())
    .map(section => [section.title.trim(), section.content].filter(Boolean).join('\n')).join('\n\n');
}

function projectedPoolFields(card: Card, pools: ReadonlyMap<string, PoolDocument>) {
  const fields = new Map<string, Set<string>>();
  for (const property of card.properties) {
    if (!isPoolProperty(property)) continue;
    const type = resolvePoolType(property, pools);
    if (!type) continue;
    const entries = selectedPoolEntries(type, property.entryIds);
    if (!entries.length) continue;
    const values = fields.get(type.name) ?? new Set<string>();
    for (const entry of entries) values.add(entry.name);
    fields.set(type.name, values);
  }
  return [...fields].map(([key, values]) => [key, [...values].join('、')] as const);
}

function fieldsFor(card: Card, names: Map<string, string>, pools: ReadonlyMap<string, PoolDocument>) {
  const ordinary = card.properties.filter(property => !isPoolProperty(property) && property.key.trim()).map(property => [
    property.key, referenceTypes.has(property.type || '') ? names.get(property.value) ?? '' : property.value,
  ] as const);
  return Object.fromEntries([...projectedPoolFields(card, pools), ...ordinary]);
}

function entryValues(card: Card, names: Map<string, string>, pools: ReadonlyMap<string, PoolDocument>) {
  return [
    card.entryType || (own(categoryEntryTypes, card.category) ? categoryEntryTypes[card.category] : card.category),
    card.title.trim() || '未命名卡片', card.summary ?? '', [card.body, cardSections(card)].filter(Boolean).join('\n\n'),
    card.tags ?? '', JSON.stringify(fieldsFor(card, names, pools)), card.public ? 1 : 0,
  ] as const;
}

function inventory(worldId: number) {
  const entries = getEntries.all(worldId) as unknown as EntryRow[];
  const links = getLinks.all(worldId) as unknown as { document_id: string; entry_id: number }[];
  const byEntry = new Map(links.map(link => [link.entry_id, link.document_id]));
  const documentIds = new Set(links.map(link => link.document_id));
  const byDocument = new Map<string, EntryRow>();
  for (const entry of entries) {
    let id = byEntry.get(entry.id);
    if (!id) {
      id = `entry-${entry.id}`;
      while (documentIds.has(id)) id += '-legacy';
    }
    byDocument.set(id, entry);
  }
  return { links, byDocument };
}

export function workbenchCardLinks(worldId: number) {
  return [...inventory(worldId).byDocument].map(([document_id, entry]) => ({ document_id, entry_id: entry.id }));
}

function readFields(value: string | null) {
  try {
    const fields: unknown = JSON.parse(value || '{}');
    return fields && typeof fields === 'object' && !Array.isArray(fields)
      ? Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value ?? '')]))
      : {};
  } catch { return {}; }
}

export function loadWorkbench(worldId: unknown) {
  const world = worldFor(worldId);
  const stored = getState.get(world.id) as { revision: number; state: string } | undefined;
  const state: Workbench | null = stored ? validateWorkbench(JSON.parse(stored.state)) : null;
  const { links, byDocument } = inventory(world.id);
  const linkedIds = new Set(links.map(link => link.document_id));
  const docs = (state?.docs ?? []).filter((doc: any) => doc.kind !== 'card' || linkedIds.has(doc.id));
  const pools = poolDocuments(docs);
  const cards = new Map<string, Card>(docs.filter((doc: any) => doc.kind === 'card').map((doc: Card) => [doc.id, doc]));
  const names = new Map([...byDocument].map(([id, entry]) => [id, entry.name]));
  for (const doc of state?.docs ?? []) {
    if (doc.kind === 'card') names.set(doc.id, doc.title);
  }

  for (const [id, entry] of byDocument) {
    const category = own(entryCategories, entry.type) ? entryCategories[entry.type] : entry.type;
    const card: Card = cards.get(id) ?? {
      id, kind: 'card', title: entry.name, category, subtype: category, aliases: '',
      folderId: null, image: '', properties: [], sections: [], modules: [],
    };
    if (!cards.has(id)) docs.push(card);
    if (card.entryType && card.entryType !== entry.type) {
      card.category = category;
      Object.assign(card, { subtype: category });
    }
    const projection = entryValues(card, names, pools);
    const body = entry.content ?? '';
    if (projection[3] !== body) {
      const suffix = cardSections(card);
      card.body = suffix && body.endsWith(`\n\n${suffix}`) ? body.slice(0, -suffix.length - 2) : body;
    }
    const coreFields = readFields(entry.fields);
    const projectedFields = fieldsFor(card, names, pools);
    if (JSON.stringify(coreFields) !== JSON.stringify(projectedFields)) {
      const unmatched = new Set(Object.keys(coreFields));
      card.properties = card.properties.filter(property => {
        if (isPoolProperty(property) || !property.key.trim()) return true;
        if (!unmatched.delete(property.key)) return own(coreFields, property.key);
        if (coreFields[property.key] !== projectedFields[property.key]) {
          property.value = coreFields[property.key];
          property.type = 'text';
        }
        return true;
      });
      for (const [key] of projectedPoolFields(card, pools)) unmatched.delete(key);
      for (const key of unmatched) {
        card.properties.push({ id: crypto.randomUUID(), key, value: coreFields[key], type: 'text' });
      }
    }
    Object.assign(card, {
      title: entry.name, entryType: entry.type, summary: entry.summary ?? '', tags: entry.tags ?? card.tags ?? '',
      public: Boolean(entry.is_public),
    });
  }

  const importedLegacyIds = new Set<number>(state?.timelineData?.importedLegacyIds ?? []);
  const cardIds = new Map([...byDocument].map(([docId, entry]) => [entry.id, docId]));
  const legacy = (getLegacyTimeline.all(world.id) as {
    id: number; name: string; description: string; year: number; month: number | null; day: number | null; entry_id: number | null;
  }[]).filter(row => !importedLegacyIds.has(row.id));
  if (legacy.length) {
    const ids = new Set(docs.map((doc: any) => doc.id));
    let timelineId = 'legacy-world-history';
    while (ids.has(timelineId)) timelineId += '-import';
    const eventIds = new Set(docs.filter((doc: any) => doc.kind === 'timeline').flatMap((doc: any) => doc.events.map((event: any) => event.id)));
    const events = legacy.map(row => {
      let id = 'legacy-event-' + row.id;
      while (eventIds.has(id)) id += '-import';
      eventIds.add(id);
      importedLegacyIds.add(row.id);
      const cardId = row.entry_id == null ? undefined : cardIds.get(row.entry_id);
      return { id, title: row.name, description: row.description, year: row.year, month: row.month, day: row.day,
        relatedCardIds: cardId ? [cardId] : [] };
    });
    docs.push({ id:timelineId, kind:'timeline', title:'旧版世界历史', folderId:null, zoom:1, events });
  }
  if (state) {
    state.worldName = world.name;
    state.docs = docs;
    if (legacy.length) state.timelineData = { ...state.timelineData, importedLegacyIds:[...importedLegacyIds] };
    validateWorkbench(state);
  }
  return { revision: stored?.revision ?? 0, state, docs, importedLegacyIds:[...importedLegacyIds] };
}

export function writeWorkbench(worldId: unknown, revision: unknown, input: unknown, deletedCards: unknown) {
  const world = worldFor(worldId);
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) throw new Error('无效的工作台版本');
  const state = validateWorkbench(input);
  if (!Array.isArray(deletedCards) || deletedCards.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id))) {
    throw new Error('无效的删除列表');
  }
  state.worldName = world.name;
  const json = JSON.stringify(state);
  if (Buffer.byteLength(json) > 64 * 1024 * 1024) throw new Error('工作台超过 64 MB，请先导出备份并减少媒体。');
  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = getState.get(world.id) as { revision: number } | undefined;
    if ((previous?.revision ?? 0) !== revision) throw new Error('工作台已在其他窗口修改，请先导出当前内容。');
    const { links, byDocument } = inventory(world.id);
    const linkedIds = new Set(links.map(link => link.document_id));
    const pools = poolDocuments(state.docs);
    const cards = new Map<string, Card>(state.docs.filter((doc: any) => doc.kind === 'card').map((doc: Card) => [doc.id, doc]));
    const names = new Map([...cards].map(([id, card]) => [id, card.title.trim() || '未命名卡片']));
    for (const id of new Set(deletedCards)) {
      const entry = byDocument.get(id);
      if (entry && !cards.has(id)) removeEntry.run(world.id, entry.id);
    }
    for (const [id, card] of cards) {
      const entry = byDocument.get(id);
      const values = entryValues(card, names, pools);
      if (entry) {
        const previous = [entry.type, entry.name, entry.summary ?? '', entry.content ?? '', entry.tags ?? '', entry.fields ?? '{}', entry.is_public];
        if (values.some((value, index) => value !== previous[index])) updateEntry.run(...values, world.id, entry.id);
        if (!linkedIds.has(id)) addLink.run(world.id, id, entry.id);
      } else {
        const created = addEntry.get(world.id, ...values) as { id: number };
        addLink.run(world.id, id, created.id);
      }
    }
    saveState.run(world.id, revision + 1, json);
    db.exec('COMMIT');
    return revision + 1;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
