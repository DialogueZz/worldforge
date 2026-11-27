import type { WritingSnapshot } from '../electron/writing-model';

export interface World { id: number; name: string; description: string }
export interface Entry { id: number; world_id: number; type: string; name: string; summary: string; content: string; tags: string; fields: string; is_public: number; updated_at: string }
export interface MapRow { id: number; world_id: number; name: string; image: string }
export interface Marker { id: number; map_id: number; x: number; y: number; label: string; color: string; entry_id: number | null }
export interface Relation { id: number; world_id: number; source_id: number; target_id: number; type: string; description: string }
export interface TimelineDraft { name: string; description: string; year: number; month: number | null; day: number | null; entry_id: number | null }
export interface TimelineEvent extends TimelineDraft { id: number; world_id: number }
export interface CatalogItem { kind: 'entries' | 'map' | 'timeline'; id: number; name: string; label: string; summary: string }
export interface WorkbenchSnapshot { revision: number; state: unknown; docs: unknown[]; importedLegacyIds?: number[] }
export type WindowMenuCommand = 'close' | 'quit' | 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll' |
  'resetZoom' | 'zoomIn' | 'zoomOut' | 'fullscreen' | 'minimize' | 'maximize';

export const ENTRY_TYPES = ['角色', '地点', '势力', '物品', '事件', '种族', '体系'];
export const TYPE_COLORS: Record<string, string> = {
  角色: '#f59e0b', 地点: '#10b981', 势力: '#ef4444', 物品: '#8b5cf6', 事件: '#3b82f6', 种族: '#ec4899', 体系: '#14b8a6',
  派系: '#ef4444', 物种: '#ec4899', 传闻: '#a16838', 生态学: '#658748',
};
export const FIELD_TEMPLATES: Record<string, string[]> = {
  角色: ['性别', '年龄', '阵营', '能力', '来源世界'],
  地点: ['所属区域', '气候', '人口', '统治者'],
  势力: ['领袖', '总部', '理念'],
  物品: ['稀有度', '持有者', '效果'],
  事件: ['时间', '地点', '结果'],
};

type T = 'worlds' | 'entries' | 'maps' | 'markers' | 'relations';
declare global {
  interface Window {
    api: {
      list<R = any>(t: T, where?: object): Promise<R[]>;
      create<R = any>(t: T, data: object): Promise<R>;
      update<R = any>(t: T, id: number, data: object): Promise<R>;
      remove(t: T, id: number): Promise<boolean>;
      pickMapImage(): Promise<string | null>;
      exportJson(worldId: number): Promise<{ path: string } | { error: string } | null>;
      restoreWorldBackup(): Promise<{ world: World } | { error: string } | null>;
      searchWorld(worldId: number, query: string): Promise<CatalogItem[]>;
      listTimeline(worldId: number): Promise<TimelineEvent[]>;
      saveTimelineEvent(worldId: number, id: number | null, draft: TimelineDraft): Promise<TimelineEvent>;
      removeTimelineEvent(worldId: number, id: number): Promise<void>;
      loadWorkbench(worldId: number): Promise<WorkbenchSnapshot>;
      saveWorkbench(worldId: number, revision: number, state: unknown, deletedCards: string[]): Promise<number>;
      closeWorkbenchWindow(): void;
      loadWriting(worldId: number): Promise<WritingSnapshot>;
      saveWriting(worldId: number, revision: number, state: unknown): Promise<number>;
      windowAction(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
      showApplicationMenu(x: number, y: number): Promise<void>;
      runWindowMenuCommand(command: WindowMenuCommand): Promise<void>;
      exportWriting(text: string): Promise<string | null>;
    };
  }
}

