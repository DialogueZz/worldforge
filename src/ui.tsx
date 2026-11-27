import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

const paths = {
  grip: <path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" strokeWidth="3" />,
  passage: <><path d="M4 20V9a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v11M8 20V9a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v11M3 20h18" /><path d="M12 11v4m-2-2 2 2 2-2" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></>,
  worlds: <><circle cx="12" cy="12" r="8.5" /><ellipse cx="12" cy="12" rx="3.5" ry="8.5" /><path d="M3.5 12h17" /></>,
  entries: <><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M9 8h6m-6 4h6m-6 4h3" /></>,
  map: <path d="m3.5 6.5 5.7-3 5.6 3 5.7-3v14l-5.7 3-5.6-3-5.7 3Zm5.7-3v14m5.6-11v14" />,
  graph: <><circle cx="5.5" cy="12" r="2.5" /><circle cx="17.5" cy="5.5" r="2.5" /><circle cx="17.5" cy="18.5" r="2.5" /><path d="m7.8 10.8 7.4-4m-7.4 6.4 7.4 4m2.3-9.2v8" /></>,
  edit: <path d="m4 16 11-11a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Zm9.5-9.5 3 3" />,
  check: <path d="m5 12 4 4L19 6" />,
  more: <path d="M5 12h.01m7 0h.01m7 0h.01" strokeWidth="3" />,
  book: <><path d="M12 6a9 9 0 0 0-9-1v13a9 9 0 0 1 9 1 9 9 0 0 1 9-1V5a9 9 0 0 0-9 1Zm0 0v13" /><path d="M6.5 9h2m7 0h2" /></>,
  overview: <><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M3.5 9h17m-10 0v11" /></>,
  canvas: <><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="m7 15 3-5 3 3 4-5" /></>,
  note: <path d="M6 3.5h8l4 4v13H6Zm8 0v4h4M9 12h6m-6 4h6" />,
  timeline: <><path d="M7 3v18m4-14h9m-9 5h6m-6 5h9" /><circle cx="7" cy="7" r="1.7" fill="var(--surface)" /><circle cx="7" cy="17" r="1.7" fill="var(--surface)" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  home: <path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3Z" />,
  undo: <path d="m8 5-5 5 5 5m-5-5h11a5 5 0 0 1 0 10h-3" />,
  spark: <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Zm7-1v4m-2-2h4" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4.5 4.5" /></>,
  trash: <><path d="M4 6h16m-14 0 1 14h10l1-14M9 6V3.5h6V6m-5 4v6m4-6v6" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  pin: <><path d="M18.5 10c0 4-6.5 9.5-6.5 9.5S5.5 14 5.5 10a6.5 6.5 0 1 1 13 0Z" /><circle cx="12" cy="10" r="2" /></>,
  upload: <path d="M12 15V4m-4 4 4-4 4 4M5 15v5h14v-5" />,
  download: <path d="M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4" />,
  storage: <><rect x="4" y="5" width="16" height="14" rx="3" /><path d="M4 13h16m-12 3h.01m3 0h.01" /></>,
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function ApplicationMenuButton() {
  return <button type="button" className="application-menu-button" aria-label="应用菜单" aria-haspopup="menu" title="应用菜单"
    onClick={event => {
      const anchor = event.currentTarget.getBoundingClientRect();
      void window.api.showApplicationMenu(anchor.left, anchor.bottom + 2);
    }}><Icon name="compass" size={19} /></button>;
}

export function WindowButtons({ className = '' }: { className?: string }) {
  return <div className={`window-controls ${className}`} role="group" aria-label="窗口控制">
    {(['minimize','maximize','close'] as const).map((action,index) => {
      const label = ['最小化','最大化或还原','关闭窗口'][index];
      return <button type="button" className={`window-button window-${action}`} key={action} aria-label={label} title={label}
        onClick={() => void window.api.windowAction(action)}>{['−','□','×'][index]}</button>;
    })}
  </div>;
}

export function WorkspaceHomeButton({ onHome }: { onHome: () => Promise<void> }) {
  return <button type="button" className="workspace-home-button" aria-label="返回首页" title="返回首页"
    onClick={() => void onHome()}><Icon name="home" size={19} /></button>;
}

export function WindowChrome({ onHome }: { onHome: () => Promise<void> }) {
  return <header className="window-chrome">
    <WorkspaceHomeButton onHome={onHome} /><strong>WorldForge</strong><WindowButtons />
  </header>;
}

export function EmptyState({ icon, title, detail, children }: { icon: keyof typeof paths; title: string; detail?: string; children?: ReactNode }) {
  return <div className="empty-state">
    <span className="empty-symbol"><Icon name={icon} size={24} /></span>
    <h2>{title}</h2>
    {detail && <p>{detail}</p>}
    {children}
  </div>;
}

export function Modal({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog.close();
  }, []);
  return <dialog className={`modal ${className}`} ref={ref} aria-labelledby="modal-title" onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="modal-header">
      <h2 id="modal-title">{title}</h2>
      <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
    </div>
    {children}
  </dialog>;
}

export function useTask() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const busy = useRef(false);

  async function run(action: () => Promise<string | void>, failure: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    setMessage('');
    try {
      setMessage((await action()) || '');
    } catch (cause) {
      console.error(failure, cause);
      setError(failure);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return { pending, error, message, run, clear: () => { setError(''); setMessage(''); } };
}

export function TaskNotice({ error, message }: { error?: string; message?: string }) {
  if (error) return <p className="notice notice-error" role="alert">{error}</p>;
  if (message) return <p className="notice notice-success" role="status">{message}</p>;
  return null;
}

export interface DraftNavigation {
  markDirty: (dirty: boolean) => void;
  beforeLeave: (navigate: () => void) => void;
}

export function useDraftStatus(dirty: boolean, markDirty: DraftNavigation['markDirty']) {
  useEffect(() => {
    markDirty(dirty);
    return () => markDirty(false);
  }, [dirty, markDirty]);
}
