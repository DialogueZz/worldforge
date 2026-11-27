import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { World } from '../types';
import { ApplicationMenuButton, Icon, WindowButtons } from '../ui';
import forest from './home-art/forest-field.webp';
import cliff from './home-art/cliff-temple.webp';
import valley from './home-art/mist-valley.webp';
import redTemple from './home-art/red-temple.webp';
import river from './home-art/winding-river.webp';
import field from './home-art/golden-field.webp';
import clouds from './home-art/cloud-gates.webp';
import stone from './home-art/stone-wall.webp';
import moon from './home-art/red-moon.webp';
import gate from './home-art/distant-gate.webp';
import './world-library.css';

const backdrops = [forest, cliff, valley, redTemple, river, field, clouds, stone, moon, gate];
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
const timeFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

interface LibraryProps {
  worlds: World[];
  ready: boolean;
  error: string;
  backupPending: boolean;
  backupError: string;
  backupMessage: string;
  initialWorldId?: number;
  enteringWorld: World | null;
  onEntryFinished(): void;
  onRetry(): void;
  onCreate(): void;
  onRestore(): void;
  onExport(world: World): void;
  onOpen(world: World): void;
  onDelete(world: World): void;
}

export default function WorldLibrary({ worlds, ready, error, initialWorldId, enteringWorld, onEntryFinished,
  backupPending, backupError, backupMessage, onRetry, onCreate, onRestore, onExport, onOpen, onDelete }: LibraryProps) {
  const [previewId, setPreviewId] = useState(initialWorldId);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());
  const search = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<number, HTMLButtonElement>());
  const photosByWorld = new Map(worlds.map((world, index) => [world.id, backdrops[index % backdrops.length]]));
  const backgroundFor = (id: number) => photosByWorld.get(id) ?? forest;
  const term = query.trim().toLocaleLowerCase();
  const matches = worlds.filter(world => `${world.name} ${world.description}`.toLocaleLowerCase().includes(term));
  const preview = enteringWorld ?? matches.find(world => world.id === previewId) ?? matches[0] ?? worlds.find(world => world.id === previewId) ?? worlds[0];
  const activePhoto = preview ? backgroundFor(preview.id) : forest;
  const photos = [...new Set([activePhoto, ...matches.map(world => backgroundFor(world.id))])];

  useLayoutEffect(() => {
    if (enteringWorld || initialWorldId === undefined) return;
    const row = buttons.current.get(initialWorldId);
    if (row) { row.focus(); return; }
    setQuery('');
    const frame = requestAnimationFrame(() => buttons.current.get(initialWorldId)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [enteringWorld, initialWorldId]);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (enteringWorld) return;
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
      if (!search.current || search.current.disabled) return;
      event.preventDefault();
      search.current.focus();
      search.current.select();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [enteringWorld]);

  function navigate(event: KeyboardEvent, currentId?: number, focusRow = false) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (!matches.length) return;
    event.preventDefault();
    const current = matches.findIndex(world => world.id === currentId);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = matches[(current + step + matches.length) % matches.length];
    setPreviewId(next.id);
    if (focusRow) buttons.current.get(next.id)?.focus();
  }

  return <div className="world-library" data-entering={enteringWorld ? '' : undefined}
    {...(enteringWorld ? { inert: '' } : {})}>
    <div className="home-photos" aria-hidden="true" onAnimationEnd={event => {
      if (event.animationName === 'library-cover-push') onEntryFinished();
    }}>
      {photos.map(photo => <img key={photo} src={photo} alt="" decoding="async"
        data-active={photo === activePhoto ? '' : undefined} />)}
    </div>
    <header className="home-topbar">
      <div className="home-brand"><ApplicationMenuButton /><span>WorldForge</span></div>
      <form className="home-search" role="search" onSubmit={event => {
        event.preventDefault();
        if (!backupPending && preview && matches.some(world => world.id === preview.id)) onOpen(preview);
      }}>
        <Icon name="search" size={16} />
        <input ref={search} type="search" value={query} aria-label="搜索世界" placeholder="搜索世界…"
          disabled={!ready || backupPending} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); }
            else navigate(event, preview?.id);
          }} />
        <kbd aria-hidden="true">Ctrl K</kbd>
      </form>
      <WindowButtons className="home-window" />
    </header>
    <div className="home-main">
      <section className="home-hero" aria-labelledby="home-world-title">
        <div className="home-hero-content">
          <div className="home-hero-copy" key={preview?.id ?? 'empty'}>
            {preview && <span className="home-hero-label">世界设定</span>}
            <h1 id="home-world-title" title={preview?.name}>{preview?.name ?? '我的世界'}</h1>
            {preview?.description && <p>{preview.description}</p>}
            {!preview && ready && <p>新建一个世界，开始整理你的设定。</p>}
          </div>
          {preview && <div className="home-hero-actions">
            <button type="button" className="home-enter" disabled={backupPending} onClick={() => onOpen(preview)}>进入设定<Icon name="arrow" size={17} /></button>
            <button type="button" className="home-backup-export" disabled={backupPending} onClick={() => onExport(preview)}><Icon name="download" size={16} />导出世界备份</button>
          </div>}
        </div>
      </section>
      <aside className="home-worlds" aria-labelledby="home-worlds-title">
        <header className="home-worlds-heading"><h2 id="home-worlds-title">我的世界</h2>
          {ready && <span>{term ? `${matches.length} / ${worlds.length}` : `${worlds.length} 个世界`}</span>}
        </header>
        <div className="home-worlds-scroll">
          {(backupPending || backupError || backupMessage) && <p className="home-list-status home-backup-status" role={backupError ? 'alert' : 'status'}>
            {backupPending ? '正在处理世界备份…' : backupError || backupMessage}
          </p>}
          {!ready && <div className="home-list-status" role={error ? 'alert' : 'status'}>
            <p>{error || '正在读取世界…'}</p>
            {error && <button type="button" onClick={onRetry}>重新加载</button>}
          </div>}
          {ready && !matches.length && <p className="home-list-status" role="status">{term ? '没有匹配的世界。' : '还没有世界。'}</p>}
          {!!matches.length && <ul className="home-world-list" aria-label="世界列表">
            {matches.map(world => <li key={world.id} className="home-world-row" data-active={preview?.id === world.id ? '' : undefined}
              onPointerEnter={event => { if (event.pointerType !== 'touch') setPreviewId(world.id); }}>
              <button ref={element => {
                if (element) buttons.current.set(world.id, element);
                else buttons.current.delete(world.id);
              }} className="world-open" type="button" title={world.name}
                aria-label={`进入设定 · ${world.name}`} aria-current={preview?.id === world.id ? 'true' : undefined}
                onFocus={() => setPreviewId(world.id)}
                disabled={backupPending} onKeyDown={event => navigate(event, world.id, true)} onClick={() => onOpen(world)}>
                <img src={backgroundFor(world.id)} alt="" loading="lazy" />
                <span className="home-world-summary"><strong>{world.name}</strong>{world.description && <small>{world.description}</small>}</span>
              </button>
              <button className="home-delete" type="button" title="删除世界" aria-label={`删除世界 ${world.name}`} disabled={backupPending} onClick={() => onDelete(world)}>
                <Icon name="trash" size={15} />
              </button>
            </li>)}
          </ul>}
        </div>
        <div className="home-library-actions">
          <button type="button" className="home-create" onClick={onCreate} disabled={!ready || backupPending}><Icon name="plus" size={17} />新建世界</button>
          <button type="button" className="home-create" onClick={onRestore} disabled={!ready || backupPending}><Icon name="upload" size={17} />恢复世界备份</button>
        </div>
      </aside>
    </div>
    <footer className="home-footer">
      <time dateTime={now.toISOString()}>{dateFormat.format(now)}<span aria-hidden="true" />{timeFormat.format(now)}</time>
      <span className="home-local">本地存储</span>
    </footer>
  </div>;
}
