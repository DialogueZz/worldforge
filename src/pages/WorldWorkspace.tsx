import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import InkSwitch, { type InkSwitchHandle } from '../components/InkSwitch/InkSwitch';
import type { InkMode } from '../components/InkSwitch/inkTransition';
import type { WritingTheme } from '../../electron/writing-model';
import { pauseAmbientRadio } from './ambient/radio';
import forest from './workbench/art/forest.webp';
import Workbench from './Workbench';
import type { WorkbenchController } from './workbench/app.js';
import Writing from './Writing';
import type { WritingController } from './writing/useWriting';
import type { World } from '../types';
import { moduleSideWidths } from './module-layout';
import './module-shell.css';

export default function WorldWorkspace({ world, onHome, libraryEntering }: {
  world: World;
  onHome: () => Promise<void>;
  libraryEntering: boolean;
}) {
  const [mode, setMode] = useState<InkMode>('setting');
  const [appearance, setAppearance] = useState<{ theme: string; image: string | null }>({ theme: 'pine', image: forest });
  const [writingTheme, setWritingTheme] = useState<WritingTheme>('ivory-ink');
  const workbench = useRef<WorkbenchController | null>(null);
  const writer = useRef<WritingController | null>(null);
  const switcher = useRef<InkSwitchHandle>(null);
  const switching = useRef(false);

  const flushAll = useCallback(async () => {
    const sessions = [workbench.current, writer.current];
    return (await Promise.all(sessions.map(session => session?.hasPending() ? session.flush() : true))).every(Boolean);
  }, []);

  useEffect(() => {
    let closing = false;
    let mounted = true;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!workbench.current?.hasPending() && !writer.current?.hasPending()) return;
      event.preventDefault();
      event.returnValue = '';
      if (closing) return;
      closing = true;
      void flushAll().then(ok => {
        closing = false;
        if (mounted && ok) window.api.closeWorkbenchWindow();
      });
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      mounted = false;
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [flushAll]);

  const switchTo = useCallback(async (target: InkMode, trigger?: HTMLElement) => {
    if (switching.current || !switcher.current) return;
    switching.current = true;
    try {
      if (!await flushAll()) return;
      await switcher.current?.switchTo(target, trigger);
    } finally {
      switching.current = false;
    }
  }, [flushAll]);
  const openWriting = useCallback((trigger: HTMLElement) => switchTo('writing', trigger), [switchTo]);
  const openSetting = useCallback((trigger?: HTMLElement) => switchTo('setting', trigger), [switchTo]);
  const updateAppearance = useCallback((theme: string, image: string | null) => {
    setAppearance(current => current.theme === theme && current.image === image ? current : { theme, image });
  }, []);

  const closeWorkspace = useCallback(async () => {
    if (switching.current) return;
    switching.current = true;
    try {
      if (!await flushAll()) return;
      pauseAmbientRadio();
      await onHome();
    } finally {
      switching.current = false;
    }
  }, [flushAll, onHome]);

  const style = {
    '--module-left-width': `${moduleSideWidths.left}px`,
    '--module-right-width': `${moduleSideWidths.right}px`,
    '--module-artwork': appearance.image ? `url("${appearance.image}")` : undefined,
  } as CSSProperties;
  return <div className="module-shell" data-module={mode} data-setting-theme={appearance.theme} data-writing-theme={writingTheme}
    {...(libraryEntering ? { inert: '' } : {})}
    data-has-background={appearance.image ? '' : undefined} style={style}>
    <div className="module-backdrop" aria-hidden="true" />
    <InkSwitch ref={switcher} controls={false} onChange={setMode}
      setting={<Workbench world={world} onHome={closeWorkspace} onWriting={openWriting} onAppearance={updateAppearance}
        controller={workbench} libraryEntering={libraryEntering} />}
      writing={<Writing world={world} active={mode === 'writing'} onBack={openSetting} onHome={closeWorkspace} onTheme={setWritingTheme}
        settingTheme={appearance.theme} controller={writer} />} />
  </div>;
}
