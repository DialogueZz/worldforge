import { useState, type DragEvent } from 'react';
import { chapterStatuses, plotVolumeLimit, type Article, type PlotChapter, type PlotVolume, type WritingOutline } from '../../../electron/writing-model';
import { Icon } from '../../ui';
import { chapterHeading } from './OutlineBoard';
import type { OutlineEdit } from './ChapterOutline';

export type ArticleAction = 'goal' | 'group' | 'exclude' | 'rename' | 'trash';
export type DirectorySort = 'manual' | 'title' | 'recent';
const chapterMime = 'application/x-worldforge-directory-chapter';

export function orderedChapters(articles:Article[],outline:WritingOutline,sort:DirectorySort) {
  const byArticle = new Map(outline.chapters.map(chapter => [chapter.articleId,chapter]));
  const order = new Map(outline.volumes.map((volume,index) => [volume.id,index]));
  const visible = articles.filter(article => article.deletedAt === null);
  if (sort === 'title') visible.sort((a,b) => a.title.localeCompare(b.title,'zh'));
  if (sort === 'recent') visible.sort((a,b) => b.updatedAt - a.updatedAt);
  const volumeIndex = (chapter:PlotChapter) => order.get(chapter.volumeId ?? '') ?? order.size;
  return visible.flatMap(article => {
    const chapter = byArticle.get(article.id);
    return chapter ? [chapter] : [];
  }).sort((a,b) => volumeIndex(a)-volumeIndex(b));
}

export function Directory({outline,chapters,activeId,activeVolume,outlineMode,sort,setSort,onSelect,onEdit,onMove,onArticleAction}:{
  outline:WritingOutline;
  chapters:PlotChapter[];
  activeId?:string;
  activeVolume:string|null;
  outlineMode:boolean;
  sort:DirectorySort;
  setSort(sort:DirectorySort):void;
  onSelect(chapterId:string|null,volumeId:string|null):void;
  onEdit(edit:OutlineEdit):void;
  onMove(articleId:string,volumeId:string|null,before?:string):void;
  onArticleAction(id:string,action:ArticleAction):void;
}) {
  const [closed,setClosed] = useState<Set<string|null>>(new Set());
  const [query,setQuery] = useState('');
  const [menu,setMenu] = useState<string|null>(null);
  const rows = new Map<string|null,{chapter:PlotChapter;index:number}[]>([[null,[]]]);
  const title = outlineMode ? '大纲结构' : '文章目录';
  chapters.forEach((chapter,index) => {
    const items = rows.get(chapter.volumeId) ?? [];
    items.push({chapter,index});
    rows.set(chapter.volumeId,items);
  });
  const volumes:{id:string|null;name:string;volume?:PlotVolume}[] =
    [...outline.volumes.map(volume => ({...volume,volume})),{id:null,name:'未分卷'}];
  const needle = query.trim().toLowerCase();
  const matches = (name:string) => name.toLowerCase().includes(needle);
  const actions:[ArticleAction,string][] = [['goal','设置目标'],['group','移动到卷'],['exclude','切换全书进度统计'],['rename','重命名'],['trash','删除文章']];
  function drop(event:DragEvent,volumeId:string|null,before?:string) {
    const id = event.dataTransfer.getData(chapterMime);
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    if (id !== before) {onMove(id,volumeId,before);setSort('manual');}
  }
  function allowDrop(event:DragEvent) {
    if (!event.dataTransfer.types.includes(chapterMime)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }
  function toggle(id:string|null) {
    setClosed(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return <nav className="writing-directory outline-directory" aria-label={title}>
    <header className="writing-side-header"><h2>{title}</h2><small>{outlineMode ? '卷 / 章 / 情节' : '卷 / 章'}</small>
      {!outlineMode && <button type="button" className="write-icon" aria-label="新建章节" title="新建章节"
        onClick={() => onEdit({kind:'chapter',volumeId:activeVolume})}><Icon name="plus" size={17}/></button>}
    </header>
    {!outlineMode && <div className="directory-filters">
      <label className="writing-search"><Icon name="search" size={15}/><input aria-label="搜索卷或章节" placeholder="搜卷或章节…" value={query}
        onChange={event => setQuery(event.target.value)}/></label>
      <select aria-label="目录排序" value={sort} onChange={event => setSort(event.target.value as DirectorySort)}>
        <option value="manual">手动</option><option value="title">标题</option><option value="recent">最近</option>
      </select>
    </div>}
    <div className="article-tree" onDragOver={allowDrop} onDrop={event => drop(event,null)}>
      <ul>{volumes.map(({id,name,volume}) => {
        const all = rows.get(id) ?? [];
        const visible = outlineMode || matches(name) ? all : all.filter(({chapter}) => matches(chapter.title));
        if ((!id && !all.length) || (!outlineMode && needle && !matches(name) && !visible.length)) return null;
        const expanded = !closed.has(id) || (!outlineMode && Boolean(needle));
        return <li key={id ?? 'unassigned'} className="outline-volume" onDragOver={allowDrop} onDrop={event => drop(event,id)}>
          <div className="outline-volume-heading" data-active={!activeId && activeVolume === id}>
            <button type="button" className="write-icon outline-disclosure" aria-expanded={expanded}
              aria-label={`${expanded ? '折叠' : '展开'} ${name}`} onClick={() => toggle(id)}><Icon name="chevron" size={12}/></button>
            <button type="button" className="outline-volume-select" title={name} onClick={() => {
              if (!expanded) toggle(id);
              onSelect(all.find(({chapter}) => chapter.id === activeId)?.chapter.id ?? visible[0]?.chapter.id ?? null,id);
            }}><strong>{name}</strong><small>{all.filter(({chapter}) => chapter.status === 'written').length}/{all.length}</small></button>
            {volume && <button type="button" className="write-icon" aria-label={`编辑卷 ${name}`} title="编辑卷"
              onClick={() => onEdit({kind:'volume',volume})}><Icon name="edit" size={13}/></button>}
            {!outlineMode && <button type="button" className="write-icon" aria-label={`在 ${name} 新建章节`} title="新建章节"
              onClick={() => onEdit({kind:'chapter',volumeId:id})}><Icon name="plus" size={13}/></button>}
          </div>
          {expanded && <ul>{visible.map(({chapter,index}) => {
            const articleId = chapter.articleId!;
            const active = chapter.id === activeId;
            const label = chapterHeading(chapter,index);
            const beats = outlineMode && active ? outline.beats.filter(beat => beat.chapterId === chapter.id) : [];
            return <li key={chapter.id} onDragOver={allowDrop} onDrop={event => drop(event,id,articleId)}>
              <div className="outline-chapter-line" data-active={active}>
                <button type="button" className="outline-chapter-row" aria-current={active ? 'true' : undefined} title={label}
                  draggable onDragStart={event => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData(chapterMime,articleId);
                  }} onClick={() => {setMenu(null);onSelect(chapter.id,id);}}
                  onContextMenu={outlineMode ? undefined : event => {event.preventDefault();setMenu(articleId);}}>
                  <i data-chapter-status={chapter.status}/><span>{label}</span><small>{chapterStatuses[chapter.status]}</small>
                </button>
                {!outlineMode && <button type="button" className="write-icon" title="章节操作" aria-label={`管理 ${label}`}
                  aria-expanded={menu === articleId} onClick={() => setMenu(menu === articleId ? null : articleId)}>⋯</button>}
                {!outlineMode && menu === articleId && <div className="article-menu" role="group" aria-label="章节操作"
                  onKeyDown={event => {if (event.key === 'Escape') setMenu(null);}}>
                  {actions.map(([action,text]) => <button key={action} type="button" className={action === 'trash' ? 'writing-danger' : undefined}
                    onClick={() => {setMenu(null);onArticleAction(articleId,action);}}>{text}</button>)}
                </div>}
              </div>
              {beats.length > 0 && <ul className="outline-beat-list">{beats.map(beat => <li key={beat.id}>
                <button type="button" aria-haspopup="dialog" onClick={() => onEdit({kind:'beat',beat,chapterId:chapter.id,lineId:beat.lineId})}>
                  {beat.title || '未命名情节'}
                </button>
              </li>)}</ul>}
            </li>;
          })}</ul>}
        </li>;
      })}</ul>
      <button type="button" className="outline-new-volume" disabled={outline.volumes.length >= plotVolumeLimit}
        onClick={() => onEdit({kind:'volume'})}><Icon name="plus" size={14}/>新建卷</button>
    </div>
  </nav>;
}
