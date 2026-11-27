import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import db from './db';
import { readManagedMapImage } from './storage';
import { loadWorkbench, workbenchCardLinks } from './workbench';
import { validateWorkbench } from './workbench-model';
import { loadWriting, saveWriting } from './writing';
import { validateWritingState } from './writing-model';

const format = 'worldforge-world';
const backupLimit = 256 * 1024 * 1024;
const portableImage = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

function imageFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
}

function invalid(section: string): never {
  throw new Error(`世界备份中的${section}无效。`);
}

function record(value: unknown, section: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(section);
  return value as Record<string, unknown>;
}

function integer(value: unknown, section: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) invalid(section);
  return value;
}

function identifier(value: unknown, section: string) {
  const id = integer(value, section);
  if (id < 1) invalid(section);
  return id;
}

function text(value: unknown, section: string) {
  if (typeof value !== 'string') invalid(section);
  return value;
}

function number(value: unknown, section: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(section);
  return value;
}

function rows<T extends { id: number }>(value: unknown, section: string, decode: (row: Record<string, unknown>, id: number) => T) {
  if (!Array.isArray(value)) invalid(section);
  const ids = new Set<number>();
  return value.map(value => {
    const row = record(value, section);
    const id = identifier(row.id, section);
    if (ids.has(id)) invalid(section);
    ids.add(id);
    return decode(row, id);
  });
}

function verifyImage(value: string, name: string) {
  if (!value) return value;
  const match = portableImage.exec(value);
  if (!match || match[2].length % 4 || imageFormat(Buffer.from(match[2].slice(0, 16), 'base64')) !== match[1]) {
    throw new Error(`地图「${name}」缺少有效的内嵌图片。请在原电脑上重新导出备份。`);
  }
  return value;
}

function worldRows(table: 'entries' | 'maps' | 'timeline_events' | 'relations', worldId: number) {
  return db.prepare(`SELECT * FROM ${table} WHERE world_id = ? ORDER BY id`).all(worldId);
}

export async function exportWorldBackup(worldId: number, destination: string) {
  if (path.extname(destination).toLowerCase() !== '.json') throw new Error('请使用 .json 扩展名保存世界备份。');
  const world = db.prepare('SELECT * FROM worlds WHERE id = ?').get(worldId);
  if (!world) throw new Error('世界不存在。');
  let imageBudget = backupLimit;
  const maps = worldRows('maps', worldId).map(row => {
    const name = String(row.name), original = String(row.image);
    if (!original || original.startsWith('data:')) {
      imageBudget -= original.length;
      if (imageBudget < 0) throw new Error('世界备份超过 256 MB。请减少地图图片后重试。');
      return { ...row, image: verifyImage(original, name) };
    }
    try {
      const bytes = readManagedMapImage(original, Math.floor(imageBudget * 3 / 4));
      const mime = imageFormat(bytes);
      if (!mime) throw new Error('图片格式无效。');
      const image = `data:image/${mime};base64,${bytes.toString('base64')}`;
      imageBudget -= image.length;
      return { ...row, image };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const reason = code ? '无法读取原图，请确认图片文件仍在原位置。' : (error as Error).message;
      throw new Error(`无法备份地图「${name}」。${reason}`);
    }
  });
  const data = {
    format, version: 1, world, maps,
    entries: worldRows('entries', worldId), relations: worldRows('relations', worldId), timeline: worldRows('timeline_events', worldId),
    markers: db.prepare('SELECT markers.* FROM markers JOIN maps ON maps.id = markers.map_id WHERE maps.world_id = ? ORDER BY markers.id').all(worldId),
    cardLinks: workbenchCardLinks(worldId), workbench: loadWorkbench(worldId).state, writing: loadWriting(worldId).state,
  };
  validateBackup(data);
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > backupLimit) throw new Error('世界备份超过 256 MB。请减少媒体后重试。');
  const temporary = path.join(path.dirname(destination), `.worldforge-${randomUUID()}.tmp`);
  const output = await fs.open(temporary, 'wx');
  try {
    try {
      await output.writeFile(json, 'utf8');
      await output.sync();
    } finally {
      await output.close();
    }
    await fs.rename(temporary, destination);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function validateBackup(input: unknown) {
  const data = record(input, '文件内容');
  if (data.format !== format || data.version !== 1) {
    throw new Error('请选择新版导出的整世界备份。旧备份中的工作台或写作数据可在相应模块恢复。');
  }
  const world = record(data.world, '世界信息');
  const worldId = identifier(world.id, '世界编号');
  const name = text(world.name, '世界名称');
  if (!name.trim()) invalid('世界名称');
  const description = world.description == null ? '' : text(world.description, '世界简介');
  const createdAt = world.created_at == null ? null : text(world.created_at, '世界创建时间');
  const owner = (row: Record<string, unknown>, section: string) => { if (row.world_id !== worldId) invalid(section); };
  const entries = rows(data.entries, '条目', (row, id) => {
    owner(row, '条目归属');
    const detail = (key: string) => row[key] == null ? null : text(row[key], '条目内容');
    return { id, type: text(row.type, '条目类型'), name: text(row.name, '条目名称'), summary: detail('summary'),
      content: detail('content'), tags: detail('tags'), fields: detail('fields'), updatedAt: detail('updated_at'),
      public: row.is_public == null ? null : integer(row.is_public, '条目状态') };
  });
  const maps = rows(data.maps, '地图', (row, id) => {
    owner(row, '地图归属');
    const name = text(row.name, '地图名称');
    return { id, name, image: verifyImage(text(row.image, '地图图片'), name) };
  });
  const entryIds = new Set(entries.map(entry => entry.id)), mapIds = new Set(maps.map(map => map.id));
  const foreign = (value: unknown, ids: Set<number>, section: string) => {
    const id = identifier(value, section);
    if (!ids.has(id)) invalid(section);
    return id;
  };
  const optionalEntry = (value: unknown) => value === null ? null : foreign(value, entryIds, '关联条目');
  const markers = rows(data.markers, '地图标记', (row, id) => ({ id, map: foreign(row.map_id, mapIds, '标记所在地图'),
    x: number(row.x, '标记坐标'), y: number(row.y, '标记坐标'),
    label: row.label == null ? null : text(row.label, '标记名称'), color: row.color == null ? null : text(row.color, '标记颜色'),
    entry: optionalEntry(row.entry_id) }));
  const relations = rows(data.relations, '条目关系', (row, id) => {
    owner(row, '关系归属');
    return { id, source: foreign(row.source_id, entryIds, '关系来源'), target: foreign(row.target_id, entryIds, '关系目标'),
      type: text(row.type, '关系类型'), description: row.description == null ? null : text(row.description, '关系描述') };
  });
  const timeline = rows(data.timeline, '旧版时间线', (row, id) => {
    owner(row, '时间线归属');
    const month = row.month === null ? null : integer(row.month, '事件月份');
    const day = row.day === null ? null : integer(row.day, '事件日期');
    if ((month !== null && (month < 1 || month > 12)) || (day !== null && (day < 1 || day > 31 || month === null))) invalid('事件日期');
    return { id, name: text(row.name, '事件名称'), description: text(row.description, '事件描述'),
      year: integer(row.year, '事件年份'), month, day, entry: optionalEntry(row.entry_id) };
  });
  const documents = new Set<string>(), linkedEntries = new Set<number>();
  if (!Array.isArray(data.cardLinks)) invalid('卡片关联');
  const cardLinks = data.cardLinks.map(value => {
    const row = record(value, '卡片关联');
    const document = text(row.document_id, '卡片编号');
    const entry = foreign(row.entry_id, entryIds, '卡片关联条目');
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(document) || documents.has(document) || linkedEntries.has(entry)) invalid('卡片关联');
    documents.add(document);
    linkedEntries.add(entry);
    return { document, entry };
  });
  if (linkedEntries.size !== entryIds.size) invalid('卡片关联');
  const workbench = data.workbench === null ? null : validateWorkbench(data.workbench);
  const docs: { kind: string; id: string }[] = workbench?.docs ?? [];
  const workbenchCards = docs.filter(doc => doc.kind === 'card');
  if (workbench && (workbenchCards.length !== cardLinks.length || workbenchCards.some(doc => !documents.has(doc.id)))) invalid('工作台卡片关联');
  const writing = validateWritingState(data.writing);
  if ((workbench && Buffer.byteLength(JSON.stringify(workbench)) > 64 * 1024 * 1024) ||
      Buffer.byteLength(JSON.stringify(writing)) > 48 * 1024 * 1024) invalid('工作台或写作数据大小');
  return { name, description, createdAt, entries, maps, markers, relations, timeline, cardLinks, workbench, writing };
}

export async function readWorldBackup(filename: string) {
  const file = await fs.open(filename, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > backupLimit) throw new Error('请选择 256 MB 以内的世界备份文件。');
    const raw = await file.readFile();
    if (raw.length > backupLimit) throw new Error('世界备份超过 256 MB。');
    let data: unknown;
    try { data = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')); }
    catch { throw new Error('无法解析备份文件。请选择完整的 JSON 备份。'); }
    return validateBackup(data);
  } finally {
    await file.close();
  }
}

export function restoreWorldBackup(backup: Awaited<ReturnType<typeof readWorldBackup>>) {
  const { description } = backup;
  const insertWorld = db.prepare('INSERT INTO worlds (name, description, created_at) VALUES (?, ?, ?)');
  const insertEntry = db.prepare('INSERT INTO entries (world_id, type, name, summary, content, tags, fields, is_public, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const insertMap = db.prepare('INSERT INTO maps (world_id, name, image) VALUES (?, ?, ?)');
  const insertMarker = db.prepare('INSERT INTO markers (map_id, x, y, label, color, entry_id) VALUES (?, ?, ?, ?, ?, ?)');
  const insertRelation = db.prepare('INSERT INTO relations (world_id, source_id, target_id, type, description) VALUES (?, ?, ?, ?, ?)');
  const insertEvent = db.prepare('INSERT INTO timeline_events (world_id, entry_id, name, description, year, month, day) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insertCardLink = db.prepare('INSERT INTO workbench_cards (world_id, document_id, entry_id) VALUES (?, ?, ?)');
  const lookup = (ids: Map<number, number>, original: number | null): SQLInputValue => original === null ? null : ids.get(original)!;
  db.exec('BEGIN IMMEDIATE');
  try {
    const existingName = db.prepare('SELECT 1 FROM worlds WHERE name = ?');
    let name = backup.name;
    for (let copy = 1; existingName.get(name); copy++) name = `${backup.name}（恢复${copy === 1 ? '' : ` ${copy}`}）`;
    const id = Number(insertWorld.run(name, description, backup.createdAt).lastInsertRowid);
    const entries = new Map(backup.entries.map(row => [row.id, Number(insertEntry.run(id, row.type, row.name,
      row.summary, row.content, row.tags, row.fields, row.public, row.updatedAt).lastInsertRowid)]));
    const maps = new Map(backup.maps.map(row => [row.id, Number(insertMap.run(id, row.name, row.image).lastInsertRowid)]));
    for (const row of backup.markers) insertMarker.run(lookup(maps, row.map), row.x, row.y, row.label, row.color, lookup(entries, row.entry));
    for (const row of backup.relations) insertRelation.run(id, lookup(entries, row.source), lookup(entries, row.target), row.type, row.description);
    const events = new Map(backup.timeline.map(row => [row.id, Number(insertEvent.run(id, lookup(entries, row.entry), row.name,
      row.description, row.year, row.month, row.day).lastInsertRowid)]));
    for (const link of backup.cardLinks) insertCardLink.run(id, link.document, lookup(entries, link.entry));
    if (backup.workbench) {
      const state = { ...backup.workbench, worldName: name };
      if (state.timelineData?.importedLegacyIds) {
        state.timelineData = { ...state.timelineData, importedLegacyIds: (state.timelineData.importedLegacyIds as number[])
          .flatMap(oldId => events.has(oldId) ? [events.get(oldId)!] : []) };
      }
      db.prepare('INSERT INTO workbenches (world_id, revision, state) VALUES (?, 1, ?)').run(id, JSON.stringify(state));
    }
    saveWriting(id, 0, backup.writing);
    db.exec('COMMIT');
    return { id, name, description };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
