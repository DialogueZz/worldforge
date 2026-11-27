import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const appDirectory = app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath();
const dataDirectory = path.join(appDirectory, 'cache');
export const databasePath = path.join(dataDirectory, 'worldforge.db');
const mapsDirectory = path.join(dataDirectory, 'maps');
const managedMapPath = /^maps\/[\da-f-]{36}(?:\.[^/\\]+)?$/i;

function isFile(filename: string) {
  return statSync(filename, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function copyMapImage(source: string) {
  const filename = path.join(mapsDirectory, randomUUID() + path.extname(source));
  mkdirSync(mapsDirectory, { recursive: true });
  copyFileSync(source, filename, constants.COPYFILE_EXCL);
  return filename;
}

export function storeMapPath(image: string) {
  if (!path.isAbsolute(image)) return image;
  const relative = 'maps/' + path.relative(mapsDirectory, image);
  return managedMapPath.test(relative) ? relative : image;
}

export function resolveMapPath(image: string) {
  return managedMapPath.test(image) ? path.join(dataDirectory, image) : image;
}

export function readManagedMapImage(image: string, limit: number) {
  const relative = storeMapPath(image);
  if (!managedMapPath.test(relative)) throw new Error('地图图片位于应用的地图目录之外。请重新导入该图片后再备份。');
  const root = realpathSync(mapsDirectory);
  const file = realpathSync(resolveMapPath(relative));
  if (path.relative(root, path.dirname(file))) throw new Error('地图图片路径无效。');
  const info = statSync(file);
  if (!info.isFile()) throw new Error('地图图片路径无效。');
  if (info.size > limit) throw new Error('地图图片使备份超过大小限制。');
  return readFileSync(file);
}

export function prepareStorage() {
  mkdirSync(dataDirectory, { recursive: true });
  const legacyDirectory = app.getPath('userData');
  const legacyDatabase = path.join(legacyDirectory, 'worldforge.db');
  if (isFile(databasePath) || !isFile(legacyDatabase)) return;

  const stagingDirectory = mkdtempSync(path.join(dataDirectory, '.migration-'));
  const stagedDatabase = path.join(stagingDirectory, 'worldforge.db');
  const copiedImages: string[] = [];
  try {
    const source = new DatabaseSync(legacyDatabase, { readOnly: true, timeout: 5000 });
    try {
      // SQLite takes a consistent snapshot, including committed data still in the WAL.
      source.prepare('VACUUM INTO ?').run(stagedDatabase);
    } finally {
      source.close();
    }

    const snapshot = new DatabaseSync(stagedDatabase);
    try {
      if (snapshot.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='maps'").get()) {
        const update = snapshot.prepare('UPDATE maps SET image=? WHERE image=?');
        const legacyMaps = path.join(legacyDirectory, 'maps');
        for (const { image } of snapshot.prepare('SELECT DISTINCT image FROM maps').all()) {
          if (typeof image !== 'string' || !path.isAbsolute(image)) continue;
          const relative = path.relative(legacyMaps, image);
          if (path.dirname(relative) !== '.' || relative === '..' || !isFile(image)) continue;
          const copied = copyMapImage(image);
          copiedImages.push(copied);
          update.run(storeMapPath(copied), image);
        }
      }
    } finally {
      snapshot.close();
    }
    renameSync(stagedDatabase, databasePath);
  } catch (error) {
    for (const image of copiedImages) rmSync(image, { force: true });
    throw error;
  } finally {
    rmSync(stagingDirectory, { recursive: true, force: true });
  }
}
