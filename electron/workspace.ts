import { ipcMain } from 'electron';
import db from './db';

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const listEvents = db.prepare('SELECT * FROM timeline_events WHERE world_id = ? ORDER BY year, month, day, id');
export function timelineForWorld(worldId: number) {
  if (!isId(worldId)) throw new Error('无效的世界编号');
  return listEvents.all(worldId);
}

ipcMain.handle('timeline:list', (_event, worldId: number) => timelineForWorld(worldId));
ipcMain.handle('timeline:save', (_event, worldId, id, draft) => {
  if (!isId(worldId) || (id !== null && !isId(id)) || !draft || typeof draft !== 'object') throw new Error('无效的事件');
  const { name, description, year, month, day, entry_id } = draft;
  if (typeof name !== 'string' || !name.trim() || typeof description !== 'string' ||
      !Number.isInteger(year) || Math.abs(year) > 999999 ||
      (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) ||
      (day !== null && (month === null || !Number.isInteger(day) || day < 1 || day > 31))) {
    throw new Error('无效的事件名称或日期');
  }
  if (entry_id !== null && (!isId(entry_id) ||
      !db.prepare('SELECT id FROM entries WHERE id = ? AND world_id = ?').get(entry_id, worldId))) {
    throw new Error('关联条目必须属于当前世界');
  }
  const values = [name.trim(), description.trim(), year, month, day, entry_id];
  const saved = id === null
    ? db.prepare('INSERT INTO timeline_events (name,description,year,month,day,entry_id,world_id) VALUES (?,?,?,?,?,?,?) RETURNING *').get(...values, worldId)
    : db.prepare('UPDATE timeline_events SET name=?,description=?,year=?,month=?,day=?,entry_id=? WHERE world_id=? AND id=? RETURNING *').get(...values, worldId, id);
  if (!saved) throw new Error('事件不存在');
  return saved;
});
ipcMain.handle('timeline:remove', (_event, worldId, id) => {
  if (!isId(worldId) || !isId(id)) throw new Error('无效的事件');
  db.prepare('DELETE FROM timeline_events WHERE world_id = ? AND id = ?').run(worldId, id);
});

const searchCatalog = db.prepare(`
  WITH catalog AS (
    SELECT 'entries' AS kind, id, name, type AS label, COALESCE(summary,'') AS summary,
      COALESCE(content,'') || ' ' || COALESCE(tags,'') AS extra
      FROM entries WHERE world_id = @worldId
    UNION ALL
    SELECT 'map', id, name, '地图', '', '' FROM maps WHERE world_id = @worldId
    UNION ALL
    SELECT 'timeline', id, name, '时间线', description, CAST(year AS TEXT)
      FROM timeline_events WHERE world_id = @worldId
  )
  SELECT kind,id,name,label,summary FROM catalog
    WHERE @query = '' OR instr(lower(name || ' ' || label || ' ' || summary || ' ' || extra), lower(@query)) > 0
    ORDER BY CASE WHEN @query != '' AND instr(lower(name),lower(@query)) = 1 THEN 0 ELSE 1 END, id DESC, kind
    LIMIT 40
`);
ipcMain.handle('world:search', (_event, worldId, query) => {
  if (!isId(worldId) || typeof query !== 'string' || query.length > 200) throw new Error('无效的搜索参数');
  return searchCatalog.all({ worldId, query: query.trim() });
});
