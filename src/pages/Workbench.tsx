import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { EmptyState, WindowChrome } from '../ui';
import type { World } from '../types';
import { worldArtworkThumbnail } from '../WorldArtwork';
import { mountWorkbench, type WorkbenchController } from './workbench/app.js';
import '@fontsource/noto-serif-sc/500.css';
import workbenchStyles from './workbench/workbench.css?inline';
import themeStyles from './workbench/theme.css?inline';
import entryPoolStyles from './workbench/entry-pool.css?inline';
import canvasStyles from './workbench/canvas.css?inline';
import mapStyles from './workbench/map.css?inline';
import timelineStyles from './workbench/timeline.css?inline';
import embeddedToolStyles from './workbench/embedded-tools.css?inline';
import ambientStyles from './ambient/radio.css?inline';
import moduleStyles from './module-shell.css?inline';
import inkStyles from '../components/InkSwitch/ink-switch.css?inline';

export default function Workbench({ world, onHome, onWriting, onAppearance, controller, libraryEntering }: {
  world: World;
  onHome: () => Promise<void>;
  onWriting: (trigger: HTMLElement) => Promise<void>;
  onAppearance: (theme: string, image: string | null) => void;
  controller: MutableRefObject<WorkbenchController | null>;
  libraryEntering: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = host.current!;
    const scope = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [workbenchStyles, themeStyles, entryPoolStyles, canvasStyles, mapStyles, timelineStyles, embeddedToolStyles, ambientStyles, moduleStyles, inkStyles].join('\n');
    const root = document.createElement('div');
    root.id = 'app';
    const modal = document.createElement('div');
    modal.id = 'modal-root';
    const toast = document.createElement('div');
    toast.id = 'toast-root';
    scope.replaceChildren(style, root, modal, toast);
    let mounted: WorkbenchController | undefined;
    let cancelled = false;

    void window.api.loadWorkbench(world.id).then(snapshot => {
      if (cancelled) return;
      mounted = mountWorkbench(scope, {
        ...snapshot,
        worldName: world.name,
        worldArtwork: worldArtworkThumbnail(world.id - 1),
        loadChapters: async () => (await window.api.loadWriting(world.id)).state.outline.chapters,
        onHome,
        onWriting,
        onAppearance,
        save: (revision, data, deletedCards) => window.api.saveWorkbench(world.id, revision, data, deletedCards),
      });
      controller.current = mounted;
      setReady(true);
    }).catch(cause => {
      if (!cancelled) setError(String(cause.message || cause));
    });

    return () => {
      cancelled = true;
      mounted?.destroy();
      if (controller.current === mounted) controller.current = null;
      scope.replaceChildren();
    };
  }, [world.id, world.name, attempt, controller, onHome, onWriting, onAppearance]);

  useEffect(() => {
    const element = host.current;
    if (ready && !libraryEntering && element && !element.closest('[inert]') &&
        document.activeElement === document.body) {
      element.shadowRoot?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"], .toolbar-new')
        ?.focus({ preventScroll: true });
    }
  }, [ready, libraryEntering]);

  return <>
    {!ready && <WindowChrome onHome={onHome} />}
    {!ready && (error
      ? <EmptyState icon="entries" title="无法读取工作台" detail={error}>
        <button className="btn-ghost" onClick={() => { setError(''); setAttempt(value => value + 1); }}>重新加载</button>
        <button className="text-button" onClick={onHome}>返回我的世界</button>
      </EmptyState>
      : <p className="loading" role="status">正在读取工作台…</p>)}
    <div ref={host} className="workbench-host" hidden={!ready} data-library-entry={libraryEntering ? '' : undefined} />
  </>;
}
