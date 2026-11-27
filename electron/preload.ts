import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('api', {
  list: (t: string, where?: object) => ipcRenderer.invoke('db:list', t, where),
  create: (t: string, data: object) => ipcRenderer.invoke('db:create', t, data),
  update: (t: string, id: number, data: object) => ipcRenderer.invoke('db:update', t, id, data),
  remove: (t: string, id: number) => ipcRenderer.invoke('db:remove', t, id),
  pickMapImage: () => ipcRenderer.invoke('map:pickImage'),
  exportJson: (worldId: number) => ipcRenderer.invoke('world:exportJson', worldId),
  restoreWorldBackup: () => ipcRenderer.invoke('world:restoreBackup'),
  searchWorld: (worldId: number, query: string) => ipcRenderer.invoke('world:search', worldId, query),
  listTimeline: (worldId: number) => ipcRenderer.invoke('timeline:list', worldId),
  saveTimelineEvent: (worldId: number, id: number | null, draft: object) => ipcRenderer.invoke('timeline:save', worldId, id, draft),
  removeTimelineEvent: (worldId: number, id: number) => ipcRenderer.invoke('timeline:remove', worldId, id),
  loadWorkbench: (worldId: number) => ipcRenderer.invoke('workbench:load', worldId),
  saveWorkbench: (worldId: number, revision: number, state: unknown, deletedCards: string[]) =>
    ipcRenderer.invoke('workbench:save', worldId, revision, state, deletedCards),
  closeWorkbenchWindow: () => ipcRenderer.send('workbench:close-window'),
  loadWriting: (worldId: number) => ipcRenderer.invoke('writing:load', worldId),
  saveWriting: (worldId: number, revision: number, state: unknown) => ipcRenderer.invoke('writing:save', worldId, revision, state),
  windowAction: (action: string) => ipcRenderer.invoke('window:action', action),
  showApplicationMenu: (x: number, y: number) => ipcRenderer.invoke('window:menu', x, y),
  runWindowMenuCommand: (command: string) => ipcRenderer.invoke('window:menu-command', command),
  exportWriting: (text: string) => ipcRenderer.invoke('writing:export', text),
});
