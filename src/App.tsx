import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import type { World } from './types';
import WorldWorkspace from './pages/WorldWorkspace';
import WorldLibrary from './pages/WorldLibrary';
import { Modal, TaskNotice, useTask } from './ui';

export default function App() {
  const [worlds, setWorlds] = useState<World[]>([]);
  const [current, setCurrent] = useState<World | null>(null);
  const [libraryEntering, setLibraryEntering] = useState(false);
  const [lastWorldId, setLastWorldId] = useState<number>();
  const [ready, setReady] = useState(false);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<World | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const libraryTask = useTask();
  const dialogTask = useTask();
  const backupTask = useTask();
  const [backupError, setBackupError] = useState('');

  const load = () => libraryTask.run(async () => {
    setWorlds(await window.api.list<World>('worlds'));
    setReady(true);
  }, '无法读取世界列表。');
  useEffect(() => { void load(); }, []);

  const finishEntry = useCallback(() => setLibraryEntering(false), []);
  useEffect(() => {
    if (!libraryEntering) return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const onPreferenceChange = () => { if (reducedMotion.matches) finishEntry(); };
    reducedMotion.addEventListener('change', onPreferenceChange);
    const timeout = window.setTimeout(finishEntry, 760);
    return () => {
      reducedMotion.removeEventListener('change', onPreferenceChange);
      window.clearTimeout(timeout);
    };
  }, [libraryEntering, finishEntry]);

  const open = (world: World, fromLibrary = false) => {
    if (current) return;
    setLibraryEntering(fromLibrary && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    setLastWorldId(world.id);
    setCurrent(world);
  };
  const home = useCallback(async () => {
    const showLibrary = () => {
      finishEntry();
      setCurrent(null);
    };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showLibrary();
      return;
    }
    await document.startViewTransition(() => flushSync(showLibrary)).updateCallbackDone;
  }, [finishEntry]);
  const startCreate = () => { dialogTask.clear(); setName(''); setDescription(''); setCreating(true); };
  const create = () => dialogTask.run(async () => {
    const world = await window.api.create<World>('worlds', { name: name.trim(), description: description.trim() });
    setWorlds(previous => [...previous, world]);
    setCreating(false);
    open(world);
  }, '未能创建世界，请重试。');
  const remove = () => dialogTask.run(async () => {
    if (!removing) return;
    await window.api.remove('worlds', removing.id);
    setWorlds(previous => previous.filter(world => world.id !== removing.id));
    setRemoving(null);
  }, '未能删除世界，请重试。');
  const exportBackup = (world: World) => backupTask.run(async () => {
    setBackupError('');
    const result = await window.api.exportJson(world.id);
    if (result && 'error' in result) setBackupError(result.error);
    if (result && 'path' in result) return '整世界备份已导出。';
  }, '未能导出世界备份。');
  const restoreBackup = () => backupTask.run(async () => {
    setBackupError('');
    const result = await window.api.restoreWorldBackup();
    if (!result) return;
    if ('error' in result) { setBackupError(result.error); return; }
    setWorlds(previous => [...previous, result.world]);
    setLastWorldId(result.world.id);
    return `已恢复「${result.world.name}」。`;
  }, '未能恢复世界备份。');
  return <div className="app-viewport">
    <div className="app-shell world-workbench">
    <main className="main-surface">
      {current && <WorldWorkspace key={current.id} world={current} onHome={home} libraryEntering={libraryEntering} />}
      {(!current || libraryEntering) && <WorldLibrary worlds={worlds} ready={ready} error={libraryTask.error} initialWorldId={lastWorldId}
        enteringWorld={libraryEntering ? current : null} onEntryFinished={finishEntry}
        onRetry={load} onCreate={startCreate} onOpen={world => open(world, true)}
        backupPending={backupTask.pending} backupError={backupError || backupTask.error} backupMessage={backupTask.message}
        onRestore={() => void restoreBackup()} onExport={world => void exportBackup(world)}
        onDelete={world => { dialogTask.clear(); setRemoving(world); }} />}
    </main>

    {creating && <Modal title="新建世界" className="home-create-modal" onClose={() => { if (!dialogTask.pending) setCreating(false); }}>
      <form className="form-stack" onSubmit={e => { e.preventDefault(); if (name.trim()) void create(); }}>
        <label className="field"><span>世界名称</span><input data-initial-focus className="input" value={name} onChange={e => setName(e.target.value)} required /></label>
        <label className="field"><span>简介 <span className="muted">（可选）</span></span><textarea className="input" rows={3} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <TaskNotice error={dialogTask.error} />
        <div className="modal-actions">
          <button type="button" className="btn-ghost" disabled={dialogTask.pending} onClick={() => setCreating(false)}>取消</button>
          <button className="btn" disabled={!name.trim() || dialogTask.pending}>{dialogTask.pending ? '正在创建…' : '创建世界'}</button>
        </div>
      </form>
    </Modal>}
    {removing && <Modal title="删除世界" onClose={() => { if (!dialogTask.pending) setRemoving(null); }}>
      <p className="modal-copy">「{removing.name}」及其中的工作台文档、写作稿件、条目、地图和关系将被删除。</p>
      <TaskNotice error={dialogTask.error} />
      <div className="modal-actions">
        <button data-initial-focus className="btn-ghost" disabled={dialogTask.pending} onClick={() => setRemoving(null)}>取消</button>
        <button className="btn-danger" disabled={dialogTask.pending} onClick={remove}>{dialogTask.pending ? '正在删除…' : '删除世界'}</button>
      </div>
    </Modal>}
    </div>
  </div>;
}
