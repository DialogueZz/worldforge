import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { plotActLimit, plotBeatLimit, plotChapterLimit, plotColors, plotLineKinds, plotLineLimit, plotStatuses,
  type PlotBeat, type PlotChapter, type PlotLine, type WritingOutline } from '../../../electron/writing-model';
import { Icon, Modal } from '../../ui';
import { RouteMap } from './RouteMap';
import './outline.css';

const beatMime = 'application/x-worldforge-plot-beat';
const chapterMime = 'application/x-worldforge-plot-chapter';
const chaptersPerPage = 36;
const removalLabels = {line:'故事线',act:'幕次'};
type Removal = { kind:keyof typeof removalLabels; id:string; name:string };

export function chapterHeading(chapter:PlotChapter,index:number) {
  const title = chapter.title || '未命名文章';
  return /^第\s*[\d０-９一二三四五六七八九十百千万零〇两]+\s*章/.test(title) ? title : `第${index+1}章 ${title}`;
}

function NameField({ name, label, onChange }: { name: string; label: string; onChange(name: string): void }) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    if (!editing) return;
    field.current?.focus();
    field.current?.select();
  },[editing]);
  function finish(input:string) {
    if (finished.current) return;
    finished.current = true;
    const value = input.trim();
    if (value && value !== name) onChange(value);
    setEditing(false);
  }
  if (!editing) return <button ref={trigger} type="button" className="plot-name" title={name}
    aria-label={`修改${label} ${name}`} onClick={() => {finished.current = false; setEditing(true);}}>{name}</button>;
  return <input className="plot-name-input" aria-label={`修改${label}`} defaultValue={name} maxLength={180}
    ref={field} onBlur={event => finish(event.currentTarget.value)}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Enter' ? event.currentTarget.value : '');
      requestAnimationFrame(() => trigger.current?.focus({preventScroll:true}));
    }} />;
}

export function OutlineBoard({ outline, chapters, activeChapter, chapterActions, onSelectChapter, onEditBeat, onAddChapter, onUpdate }: {
  outline: WritingOutline;
  chapters: PlotChapter[];
  activeChapter?: PlotChapter;
  chapterActions?: ReactNode;
  onSelectChapter(chapter:PlotChapter): void;
  onEditBeat(chapterId: string, lineId: string, beat?: PlotBeat): void;
  onAddChapter(): void;
  onUpdate(transform: (outline: WritingOutline) => WritingOutline): void;
}) {
  const actsById = new Map(outline.acts.map((act,index) => [act.id,{...act,index}]));
  const [routes, setRoutes] = useState(false);
  const [routeZoom, setRouteZoom] = useState(1);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [structureEditing, setStructureEditing] = useState(false);
  const [lineKinds, setLineKinds] = useState<PlotLine['kind'][]>(['main','side','hidden']);
  const [proportional, setProportional] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [removing, setRemoving] = useState<Removal|null>(null);
  const [page, setPage] = useState(0);
  const [dropTarget, setDropTarget] = useState('');
  const tableScroll = useRef<HTMLDivElement>(null);
  const activeHeading = useRef<HTMLButtonElement>(null);
  const structureList = useRef<HTMLDivElement>(null);
  const chapterIndices = new Map(chapters.map((chapter, index) => [chapter.id, index]));
  const visibleLines = outline.lines.filter(line => !line.hidden);
  const pageCount = Math.max(1, Math.ceil(chapters.length / chaptersPerPage));
  const currentPage = Math.min(page, pageCount - 1);
  const first = currentPage * chaptersPerPage;
  const visibleChapters = chapters.slice(first, first + chaptersPerPage);
  const chapterBeats = outline.beats.filter(beat => chapterIndices.has(beat.chapterId));
  const activeIndex = activeChapter ? chapterIndices.get(activeChapter.id) : undefined;
  const activePage = activeIndex === undefined ? undefined : Math.floor(activeIndex / chaptersPerPage);
  useEffect(() => {
    if (activePage !== undefined) setPage(activePage);
  },[activePage,activeChapter?.id]);
  useEffect(() => {
    const scroll = tableScroll.current, heading = activeHeading.current;
    if (!scroll || !heading || currentPage !== activePage) return;
    const frame = requestAnimationFrame(() => {
      const viewport = scroll.getBoundingClientRect(), target = heading.getBoundingClientRect();
      const gutter = scroll.querySelector('.plot-sticky')?.getBoundingClientRect().width ?? 0;
      if (target.right > viewport.right) scroll.scrollLeft += target.right - viewport.right + 8;
      else if (target.left < viewport.left + gutter) scroll.scrollLeft -= viewport.left + gutter - target.left + 8;
    });
    return () => cancelAnimationFrame(frame);
  },[activeIndex,activePage,currentPage,routes]);
  const lineCells = new Map<string, Map<string, PlotBeat[]>>();
  const chapterCounts = new Map<string, number>();
  for (const beat of chapterBeats) {
    const cells = lineCells.get(beat.lineId) ?? new Map<string, PlotBeat[]>();
    const cell = cells.get(beat.chapterId) ?? [];
    cell.push(beat);
    cells.set(beat.chapterId, cell);
    lineCells.set(beat.lineId, cells);
    chapterCounts.set(beat.chapterId, (chapterCounts.get(beat.chapterId) ?? 0) + 1);
  }

  function addLine() {
    onUpdate(current => {
      if (current.lines.length >= plotLineLimit) return current;
      const counts = new Map<PlotLine['color'],number>();
      for (const line of current.lines) counts.set(line.color,(counts.get(line.color) ?? 0) + 1);
      const color = plotColors.reduce((least,candidate) => (counts.get(candidate) ?? 0) < (counts.get(least) ?? 0) ? candidate : least);
      return { ...current, lines: [...current.lines, {
        id: crypto.randomUUID(), name: `故事线 ${current.lines.length + 1}`,
        color, hidden: false, kind: current.lines.length ? 'side' : 'main',
      }] };
    });
  }

  function editLineKind(lineId: string, kind: PlotLine['kind']) {
    onUpdate(current => ({ ...current, lines: current.lines.map(line => line.id === lineId ? { ...line, kind } : line) }));
  }

  function drop(event: DragEvent, chapterId: string, lineId: string, before?: string) {
    const id = event.dataTransfer.getData(beatMime);
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTarget('');
    if (id === before) return;
    onUpdate(current => {
      const beat = current.beats.find(beat => beat.id === id);
      if (!beat) return current;
      const beats = current.beats.filter(beat => beat.id !== id);
      const target = before ? beats.findIndex(beat => beat.id === before) : -1;
      beats.splice(target === -1 ? beats.length : target, 0, {
        ...beat, chapterId, lineId, relatedLineIds:beat.relatedLineIds.filter(id => id !== lineId),
      });
      return { ...current, beats };
    });
  }

  function changePage(next: number) {
    setPage(next);
    if (tableScroll.current) tableScroll.current.scrollLeft = 0;
  }

  function setStructureVisible(showActs: boolean) {
    onUpdate(current => current.showActs === showActs ? current : {...current,showActs});
    if (!showActs) setStructureEditing(false);
  }

  function addAct() {
    onUpdate(current => current.acts.length >= plotActLimit ? current : {
      ...current, acts:[...current.acts,{id:crypto.randomUUID(),name:`新幕次 ${current.acts.length + 1}`}],
    });
    requestAnimationFrame(() => {
      if (structureList.current) structureList.current.scrollLeft = structureList.current.scrollWidth;
    });
  }

  function assignChapter(chapterId:string, actId:string|null) {
    onUpdate(current => {
      const chapter = current.chapters.find(item => item.id === chapterId);
      if (!chapter || chapter.actId === actId || actId !== null && !current.acts.some(act => act.id === actId)) return current;
      return { ...current, chapters:current.chapters.map(item => item.id === chapterId ? {...item,actId} : item) };
    });
  }

  function actDropProps(actId:string) {
    if (!structureEditing) return {};
    const target = `act:${actId}`;
    return {
      'data-structure-target': actId,
      'data-drop': dropTarget === target || undefined,
      onDragOver(event:DragEvent) {
        if (!event.dataTransfer.types.includes(chapterMime)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (dropTarget !== target) setDropTarget(target);
      },
      onDrop(event:DragEvent) {
        const chapterId = event.dataTransfer.getData(chapterMime);
        if (!chapterId) return;
        event.preventDefault();
        setDropTarget('');
        assignChapter(chapterId,actId);
      },
    };
  }

  function removeItem(item:Removal) {
    onUpdate(current => {
      switch (item.kind) {
        case 'line': return {...current,lines:current.lines.filter(line => line.id !== item.id), beats:current.beats.flatMap(beat => {
          const relatedLineIds = beat.relatedLineIds.filter(id => id !== item.id);
          if (beat.lineId !== item.id) return [{...beat,relatedLineIds}];
          const [lineId,...remaining] = relatedLineIds;
          return lineId ? [{...beat,lineId,relatedLineIds:remaining}] : [];
        })};
        case 'act': return {...current,acts:current.acts.filter(act => act.id !== item.id),
          chapters:current.chapters.map(chapter => chapter.actId === item.id ? {...chapter,actId:null} : chapter)};
      }
    });
    setRemoving(null);
  }

  const deleteButton = (item:Removal) => <button type="button" className="plot-delete" title={`删除${removalLabels[item.kind]}`}
    aria-label={`删除${removalLabels[item.kind]} ${item.name}`} onClick={() => setRemoving(item)}><Icon name="trash" size={13} /></button>;
  const actBands: { id:string|null; span:number }[] = [];
  if (outline.showActs) visibleChapters.forEach(({actId}) => {
    const previous = actBands[actBands.length - 1];
    if (previous?.id === actId) previous.span++;
    else actBands.push({ id:actId, span:1 });
  });

  const kinds = Object.entries(plotLineKinds) as [PlotLine['kind'],string][];
  return <section className="plot-board" aria-label="全书大纲">
    <header className="plot-toolbar">
      <button type="button" className="plot-route-toggle" aria-pressed={routes} onClick={() => {
        setRoutes(value => !value);
        setEditingLineId(null);
        setStructureEditing(false);
        setDropTarget('');
      }}><Icon name="graph" size={15} />线路图</button>
      <h1>全书大纲</h1>
      {routes ? <div className="plot-route-filters" role="group" aria-label="筛选故事线类型">
        {kinds.map(([kind,label]) => <button key={kind} type="button" aria-pressed={lineKinds.includes(kind)} onClick={() => {
          setLineKinds(current => current.includes(kind) ? current.filter(item => item !== kind) : [...current,kind]);
        }}>{label}</button>)}
      </div> : <div className="plot-filters" role="group" aria-label="显示故事线">
        {outline.lines.map(line => <div className="plot-filter-item" key={line.id} data-plot-color={line.color}>
          <button type="button"
          aria-pressed={!line.hidden} title={line.name} onClick={() => onUpdate(current => ({
            ...current, lines: current.lines.map(item => item.id === line.id ? { ...item, hidden: !item.hidden } : item),
          }))}><i /><span>{line.name}</span></button>
          {deleteButton({kind:'line',id:line.id,name:line.name})}
        </div>)}
      </div>}
      <div className="plot-actions">
        {routes && <>
          <div className="plot-spacing" role="group" aria-label="时间刻度">
            <button type="button" aria-pressed={!proportional} onClick={() => setProportional(false)}>等距</button>
            <button type="button" aria-pressed={proportional} onClick={() => setProportional(true)}>按时间比例</button>
          </div>
          <button type="button" aria-pressed={hideEmpty} onClick={() => setHideEmpty(value => !value)}>隐藏空线</button>
        </>}
        {!routes && <>
          <button type="button" aria-expanded={outline.showActs} aria-controls="plot-structure" onClick={() => setStructureVisible(!outline.showActs)}>结构</button>
          <button type="button" aria-pressed={outline.compact} onClick={() => onUpdate(current => ({ ...current, compact: !current.compact }))}>紧凑</button>
          <button type="button" disabled={outline.lines.length >= plotLineLimit} onClick={addLine}><Icon name="plus" size={14} />故事线</button>
        </>}
      </div>
    </header>
    {!routes && outline.showActs && <div className="plot-structure" id="plot-structure" role="group" aria-label="幕次结构">
      <div className="plot-structure-list" ref={structureList}>
        {outline.acts.map((act,index) => <div key={act.id} className="plot-structure-item" data-act={index % 3} {...actDropProps(act.id)}>
          {structureEditing ? <><NameField label="幕次名" name={act.name} onChange={name => onUpdate(current => ({
            ...current, acts:current.acts.map(item => item.id === act.id ? {...item,name} : item),
          }))} />
          {deleteButton({kind:'act',id:act.id,name:act.name})}</> : <span className="plot-name" title={act.name}>{act.name}</span>}
        </div>)}
        {structureEditing && <button type="button" className="plot-add-act" disabled={outline.acts.length >= plotActLimit}
          aria-label="新增幕次" title="新增幕次" onClick={addAct}><Icon name="plus" size={16} /></button>}
      </div>
      <button type="button" className="plot-edit-structure" aria-pressed={structureEditing} onClick={() => {
        setStructureEditing(value => !value);
        setDropTarget('');
      }}><Icon name={structureEditing ? 'check' : 'edit'} size={14} />{structureEditing ? '完成' : '编辑'}</button>
    </div>}
    {routes ? <RouteMap lines={outline.lines} beats={chapterBeats} kinds={lineKinds} proportional={proportional} hideEmpty={hideEmpty}
      zoom={routeZoom} onZoom={setRouteZoom}
      onSelect={id => {
        const beat = outline.beats.find(beat => beat.id === id);
        if (beat) onEditBeat(beat.chapterId,beat.lineId,beat);
      }} /> : <div className="plot-body">
      {chapters.length ? <div className="plot-scroll" ref={tableScroll} tabIndex={0} aria-label="按故事线与章节排列的情节">
        <table className={`plot-grid ${outline.compact ? 'compact' : ''}`}>
          <colgroup><col /></colgroup>
          {outline.showActs ? actBands.map((band, index) => <colgroup key={index} span={band.span} />)
            : <colgroup span={visibleChapters.length} />}
          <thead>
            {outline.showActs && <tr className="plot-acts"><th className="plot-sticky" scope="col">结构</th>
              {actBands.map((band,index) => {
                const act = band.id ? actsById.get(band.id) : undefined;
                return <th key={index} colSpan={band.span} scope="colgroup" data-act={act ? act.index % 3 : undefined}
                  {...(act && actDropProps(act.id))}>{act && <span>{act.name}</span>}</th>;
              })}</tr>}
            <tr><th className="plot-sticky" scope="col">故事线</th>{visibleChapters.map((chapter, index) => <th className="plot-chapter" key={chapter.id} scope="col">
              <div className="plot-chapter-heading">
                {structureEditing && <span className="plot-chapter-grip" draggable aria-hidden="true" title="拖动章节到幕次"
                  onDragStart={event => {event.dataTransfer.effectAllowed = 'move';event.dataTransfer.setData(chapterMime,chapter.id);}}
                  onDragEnd={() => setDropTarget('')}><Icon name="grip" size={14} /></span>}
                <button type="button" className="plot-name" title={chapterHeading(chapter,first+index)}
                  aria-current={chapter.id === activeChapter?.id ? 'true' : undefined}
                  ref={chapter.id === activeChapter?.id ? activeHeading : undefined} onClick={() => onSelectChapter(chapter)}>
                  {chapterHeading(chapter,first+index)}
                </button>
              </div>
              <small>{chapterCounts.get(chapter.id) ?? 0} 个情节</small>
              {structureEditing && <select className="plot-act-select" aria-label={`调整${chapter.title || '未命名章节'}的幕次`}
                value={chapter.actId ?? ''} onChange={event => assignChapter(chapter.id,event.target.value || null)}>
                <option value="">{chapter.actId ? '移除幕次归属' : '选择幕次'}</option>{outline.acts.map(act => <option key={act.id} value={act.id}>{act.name}</option>)}
              </select>}
            </th>)}</tr>
          </thead>
          <tbody>{visibleLines.map(line => {
            const cells = lineCells.get(line.id);
            return <tr key={line.id} data-plot-color={line.color}>
              <th className="plot-sticky plot-line-heading" scope="row">
                <div className="plot-line-title">
                  <NameField label="故事线名" name={line.name}
                    onChange={name => onUpdate(current => ({ ...current, lines: current.lines.map(item => item.id === line.id ? {...item,name} : item) }))} />
                  <button type="button" className="plot-edit-line" title={editingLineId === line.id ? '完成编辑' : '编辑故事线'}
                    aria-label={`编辑故事线 ${line.name}`} aria-pressed={editingLineId === line.id}
                    onClick={() => setEditingLineId(current => current === line.id ? null : line.id)}>
                    <Icon name="more" size={15} />
                  </button>
                </div>
                <small>{[...(cells?.values() ?? [])].reduce((total,beats) => total+beats.length,0)} 个情节</small>
                {editingLineId === line.id && <select className="plot-act-select" aria-label={`${line.name}的故事线类型`} value={line.kind}
                  onChange={event => editLineKind(line.id,event.target.value as PlotLine['kind'])}>
                  {kinds.map(([kind,label]) => <option key={kind} value={kind}>{label}</option>)}
                </select>}
              </th>
              {visibleChapters.map(chapter => {
                const id = `${line.id}/${chapter.id}`, beats = cells?.get(chapter.id);
                return <td key={chapter.id} data-empty={!beats?.length || undefined} data-drop={dropTarget === id || undefined}
                  onDragOver={event => {
                    if (!event.dataTransfer.types.includes(beatMime)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (dropTarget !== id) setDropTarget(id);
                  }} onDrop={event => drop(event,chapter.id,line.id)}>
                  {beats?.map(beat => <button key={beat.id} type="button" className="plot-card" draggable
                    aria-haspopup="dialog" title={beat.title || '未命名情节'} onClick={() => onEditBeat(beat.chapterId,beat.lineId,beat)}
                    onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(beatMime,beat.id); }}
                    onDragEnd={() => setDropTarget('')} onDrop={event => drop(event,chapter.id,line.id,beat.id)}>
                    <strong>{beat.title || '未命名情节'}</strong>
                    {!outline.compact && <>
                      {beat.synopsis && <span className="plot-synopsis">{beat.synopsis}</span>}
                      <span className="plot-card-tags">
                        {[...new Set([beat.people,beat.place,beat.pov].filter(Boolean))].map(tag => <span key={tag}>{tag}</span>)}
                        {beat.status !== 'planned' && <span data-status={beat.status}>{plotStatuses[beat.status]}</span>}
                      </span>
                    </>}
                  </button>)}
                  <button type="button" className="plot-add" disabled={outline.beats.length >= plotBeatLimit}
                    aria-label={`在${line.name} · ${chapter.title || '未命名章节'}添加情节`} onClick={() => onEditBeat(chapter.id,line.id)}>
                    <Icon name="plus" size={17} />
                  </button>
                </td>;
              })}
            </tr>;
          })}</tbody>
        </table>
        {!visibleLines.length && <p className="plot-empty">在上方显示或添加故事线。</p>}
      </div> : <div className="plot-empty"><h2>暂无正文</h2><button type="button" className="plot-create-chapter"
        aria-haspopup="dialog" disabled={outline.chapters.length >= plotChapterLimit} onClick={onAddChapter}><Icon name="plus" size={18}/>添加章节</button></div>}
    </div>}
    {!routes && (activeChapter || chapters.length > 0) && <div className="plot-chapter-actions">
      {activeChapter && <strong title={activeChapter.title}>{activeChapter.title || '未命名章节'}</strong>}
      {chapterActions}
      {chapters.length > 0 && <button type="button" className="plot-create-chapter" aria-haspopup="dialog"
        disabled={outline.chapters.length >= plotChapterLimit} onClick={onAddChapter}><Icon name="plus" size={15}/>添加章节</button>}
    </div>}
    <footer className="plot-status"><span>{outline.lines.length} 条故事线 · {chapters.length} 章 · {[...chapterCounts.values()].reduce((a,b) => a+b,0)} 个情节</span>
      {routes && <span>悬停节点高亮线路 · 点击故事线单独查看 · 点击节点打开详情</span>}
      {!routes && pageCount > 1 && <div aria-label="章节分页">
        <button type="button" disabled={!currentPage} onClick={() => changePage(currentPage-1)}>上一组</button>
        <span>{first+1}–{first+visibleChapters.length} 章</span>
        <button type="button" disabled={currentPage+1 >= pageCount} onClick={() => changePage(currentPage+1)}>下一组</button>
      </div>}
    </footer>
    {removing && <Modal title={`删除${removalLabels[removing.kind]}`} onClose={() => setRemoving(null)}>
      <p>「{removing.name}」将从大纲移除。{removing.kind === 'act' ? '幕次下的章节会保留，并清除幕次归属。' :
        '仅属于这条线的情节将删除。关联了其他故事线的情节会保留。'}</p>
      <div className="writing-dialog-actions"><button type="button" data-initial-focus onClick={() => setRemoving(null)}>取消</button>
        <button type="button" className="writing-danger" onClick={() => removeItem(removing)}>确认删除</button></div>
    </Modal>}
  </section>;
}
