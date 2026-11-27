import db from './db';
import { databasePath } from './storage';
import { blankWritingState, validateWritingState, type WritingSnapshot } from './writing-model';

const findWorld = db.prepare('SELECT id FROM worlds WHERE id=?');
const get = db.prepare('SELECT revision,state FROM writing_projects WHERE world_id=?');
const save = db.prepare(`
  INSERT INTO writing_projects (world_id, revision, state) VALUES (?, 1, ?)
  ON CONFLICT(world_id) DO UPDATE SET revision=revision+1, state=excluded.state WHERE revision=?
  RETURNING revision
`);

function checkWorld(worldId: unknown): asserts worldId is number {
  if (typeof worldId !== 'number' || !Number.isSafeInteger(worldId) || worldId < 1 || !findWorld.get(worldId)) {
    throw new Error('世界不存在');
  }
}

export function loadWriting(worldId: unknown): WritingSnapshot {
  checkWorld(worldId);
  const row = get.get(worldId) as { revision: number; state: string } | undefined;
  return { revision: row?.revision ?? 0, state: row ? validateWritingState(JSON.parse(row.state)) : blankWritingState(),
    location: databasePath };
}

export function saveWriting(worldId: unknown, revision: unknown, state: unknown) {
  checkWorld(worldId);
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) throw new Error('无效的写作版本');
  const json = JSON.stringify(validateWritingState(state));
  if (Buffer.byteLength(json) > 48 * 1024 * 1024) throw new Error('文集超过 48 MB，请减少长篇中的嵌入图片或历史版本。');
  const current = get.get(worldId) as { revision: number } | undefined;
  if ((current?.revision ?? 0) !== revision) throw new Error('文集已被其他窗口修改，请先导出当前草稿。');
  const result = save.get(worldId, json, revision) as { revision: number } | undefined;
  if (!result) throw new Error('文集已被其他窗口修改，请先导出当前草稿。');
  return result.revision;
}
