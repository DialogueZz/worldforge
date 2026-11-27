import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import path from 'path';
import fs from 'fs';
import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import db from './db';
import { copyMapImage, resolveMapPath, storeMapPath } from './storage';
import './workspace';
import { loadWorkbench, writeWorkbench } from './workbench';
import { loadWriting, saveWriting } from './writing';
import { exportWorldBackup, readWorldBackup, restoreWorldBackup } from './world-backup';

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, frame: false, backgroundColor: '#141a13',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, webSecurity: false },
  });
  if (process.env.VITE_DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
}

// ---------- 通用 CRUD ----------
const TABLES: Record<string, string[]> = {
  worlds: ['name', 'description'],
  entries: ['world_id', 'type', 'name', 'summary', 'content', 'tags', 'fields', 'is_public'],
  maps: ['world_id', 'name', 'image'],
  markers: ['map_id', 'x', 'y', 'label', 'color', 'entry_id'],
  relations: ['world_id', 'source_id', 'target_id', 'type', 'description'],
};
function check(t: string) { if (!TABLES[t]) throw new Error('非法表名 ' + t); }

function mapForRenderer(row: Record<string, SQLOutputValue>) {
  return typeof row.image === 'string' ? { ...row, image: resolveMapPath(row.image) } : row;
}
function valuesForStorage(table: string, data: Record<string, SQLInputValue>) {
  return table === 'maps' && typeof data.image === 'string' ? { ...data, image: storeMapPath(data.image) } : data;
}

ipcMain.handle('db:list', (_e, t: string, where: Record<string, SQLInputValue> = {}) => {
  check(t);
  const keys = Object.keys(where).filter(k => TABLES[t].includes(k));
  const sql = `SELECT * FROM ${t}` + (keys.length ? ' WHERE ' + keys.map(k => `${k} = @${k}`).join(' AND ') : '') + ' ORDER BY id';
  const rows = db.prepare(sql).all(valuesForStorage(t, where));
  return t === 'maps' ? rows.map(mapForRenderer) : rows;
});
ipcMain.handle('db:create', (_e, t: string, data: Record<string, SQLInputValue>) => {
  check(t);
  const keys = Object.keys(data).filter(k => TABLES[t].includes(k));
  const r = db.prepare(`INSERT INTO ${t} (${keys.join(',')}) VALUES (${keys.map(k => '@' + k).join(',')})`).run(valuesForStorage(t, data));
  const row = db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(r.lastInsertRowid);
  return t === 'maps' && row ? mapForRenderer(row) : row;
});
ipcMain.handle('db:update', (_e, t: string, id: number, data: Record<string, SQLInputValue>) => {
  check(t);
  const keys = Object.keys(data).filter(k => TABLES[t].includes(k));
  const extra = t === 'entries' ? ', updated_at = CURRENT_TIMESTAMP' : '';
  db.prepare(`UPDATE ${t} SET ${keys.map(k => `${k} = @${k}`).join(',')}${extra} WHERE id = @id`).run({ ...valuesForStorage(t, data), id });
  const row = db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id);
  return t === 'maps' && row ? mapForRenderer(row) : row;
});
ipcMain.handle('db:remove', (_e, t: string, id: number) => { check(t); db.prepare(`DELETE FROM ${t} WHERE id = ?`).run(id); return true; });

ipcMain.handle('workbench:load', (_event, worldId) => loadWorkbench(worldId));
ipcMain.handle('workbench:save', (_event, worldId, revision, state, deletedCards) =>
  writeWorkbench(worldId, revision, state, deletedCards));
ipcMain.on('workbench:close-window', event => BrowserWindow.fromWebContents(event.sender)?.close());
ipcMain.handle('writing:load', (_event, worldId) => loadWriting(worldId));
ipcMain.handle('writing:save', (_event, worldId, revision, state) => saveWriting(worldId, revision, state));
function windowAction(win: BrowserWindow, action: unknown) {
  if (action === 'minimize') win.minimize();
  if (action === 'maximize') {
    if (win.isFullScreen()) win.setFullScreen(false);
    else if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
  if (action === 'close') win.close();
}
ipcMain.handle('window:action', (event, action: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) windowAction(win, action);
});
ipcMain.handle('window:menu-command', (event, command: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || typeof command !== 'string') return;
  const view = event.sender;
  switch (command) {
    case 'close': case 'minimize': case 'maximize': windowAction(win, command); break;
    case 'quit': app.quit(); break;
    case 'undo': view.undo(); break;
    case 'redo': view.redo(); break;
    case 'cut': view.cut(); break;
    case 'copy': view.copy(); break;
    case 'paste': view.paste(); break;
    case 'selectAll': view.selectAll(); break;
    case 'resetZoom': view.setZoomLevel(0); break;
    case 'zoomIn': view.setZoomLevel(Math.min(3, view.getZoomLevel() + 1)); break;
    case 'zoomOut': view.setZoomLevel(Math.max(-3, view.getZoomLevel() - 1)); break;
    case 'fullscreen': win.setFullScreen(!win.isFullScreen()); break;
  }
});
ipcMain.handle('window:menu', (event, x: unknown, y: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const menu = Menu.buildFromTemplate([
    { label: '文件', submenu: [{ label: '关闭窗口', role: 'close' }, { label: '退出 WorldForge', role: 'quit' }] },
    { label: '编辑', submenu: [
      { label: '撤销', role: 'undo' }, { label: '重做', role: 'redo' }, { type: 'separator' },
      { label: '剪切', role: 'cut' }, { label: '复制', role: 'copy' }, { label: '粘贴', role: 'paste' }, { label: '全选', role: 'selectAll' },
    ] },
    { label: '视图', submenu: [
      { label: '实际大小', role: 'resetZoom' }, { label: '放大', role: 'zoomIn' }, { label: '缩小', role: 'zoomOut' },
      { type: 'separator' }, { label: '切换全屏', role: 'togglefullscreen' },
    ] },
    { label: '窗口', submenu: [
      { label: '最小化', role: 'minimize' },
      { label: win.isMaximized() || win.isFullScreen() ? '还原' : '最大化', click: () => windowAction(win, 'maximize') },
    ] },
  ]);
  const [width, height] = win.getContentSize();
  const zoom = event.sender.getZoomFactor();
  menu.popup({
    window: win,
    x: Math.max(0, Math.min(width - 1, Math.round(x * zoom))),
    y: Math.max(0, Math.min(height - 1, Math.round(y * zoom))),
  });
});
ipcMain.handle('writing:export', async (event, text: unknown) => {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 32 * 1024 * 1024) {
    throw new Error('无效的稿件');
  }
  const win = BrowserWindow.fromWebContents(event.sender);
  const options = { defaultPath: 'save.txt', filters: [{ name: '纯文本稿件', extensions: ['txt'] }] };
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return null;
  await fs.promises.writeFile(result.filePath, text, 'utf8');
  return result.filePath;
});

// ---------- 地图图片导入 ----------
ipcMain.handle('map:pickImage', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return copyMapImage(r.filePaths[0]);
});

const jsonFilters = [{ name: 'WorldForge 世界备份', extensions: ['json'] }];
function backupError(error: unknown, fallback: string) {
  return { error: error instanceof Error && !(error as NodeJS.ErrnoException).code ? error.message : fallback };
}

ipcMain.handle('world:exportJson', async (event, worldId: unknown) => {
  if (typeof worldId !== 'number' || !Number.isSafeInteger(worldId) || worldId < 1) throw new Error('无效的世界编号');
  const win = BrowserWindow.fromWebContents(event.sender);
  const options = { defaultPath: 'save.json', filters: jsonFilters };
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return null;
  try {
    await exportWorldBackup(worldId, result.filePath);
    return { path: result.filePath };
  } catch (error) {
    return backupError(error, '未能写入世界备份，请检查目标文件夹后重试。');
  }
});

ipcMain.handle('world:restoreBackup', async event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return null;
  const picked = await dialog.showOpenDialog(win, { title: '选择整世界备份', properties: ['openFile'], filters: jsonFilters });
  if (picked.canceled || !picked.filePaths[0]) return null;
  try {
    const backup = await readWorldBackup(picked.filePaths[0]);
    const confirmed = await dialog.showMessageBox(win, {
      title: '恢复世界备份', type: 'question', buttons: ['取消', '恢复为新世界'], defaultId: 0, cancelId: 0, noLink: true,
      message: `恢复「${backup.name}」为新世界？`,
      detail: `备份校验通过。包含 ${backup.workbench?.docs.length ?? 0} 份工作台文档、${backup.writing.articles.length} 篇稿件、${backup.entries.length} 条条目和 ${backup.maps.length} 张旧版地图。现有世界会保留。`,
    });
    if (confirmed.response !== 1) return null;
    return { world: restoreWorldBackup(backup) };
  } catch (error) {
    return backupError(error, '未能恢复世界，请检查备份文件和本地存储后重试。');
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
