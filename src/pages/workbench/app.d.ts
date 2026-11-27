import type { WorkbenchSnapshot } from '../../types';

export interface WorkbenchController {
  flush(): Promise<boolean>;
  hasPending(): boolean;
  destroy(): void;
}

interface WorkbenchOptions extends WorkbenchSnapshot {
  worldName: string;
  worldArtwork: string;
  loadChapters(): Promise<{id: string; title: string}[]>;
  onHome(): Promise<void>;
  onWriting(trigger: HTMLElement): Promise<void>;
  onAppearance(theme: string, image: string | null): void;
  save(revision: number, snapshot: unknown, deletedCards: string[]): Promise<number>;
}

export function mountWorkbench(scope: ShadowRoot, options: WorkbenchOptions): WorkbenchController;
