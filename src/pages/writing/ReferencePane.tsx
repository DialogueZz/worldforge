/// <reference lib="es2022.intl" />
import { useCallback, useMemo, useRef, useState, type DragEvent } from 'react';
import { referenceGroupLimit, type Article, type WritingReference } from '../../../electron/writing-model';
import { Icon, Modal } from '../../ui';
import { articleText, countCardMentions, matchesIn } from './text';
import { cardCover, cardPropertyRows, type CardPreviewState, type SettingCard } from '../workbench/editors.js';
import SettingCardDialog, { type CardOrigin } from './SettingCardDialog';
import SettingCardPicker from './SettingCardPicker';
import './reference-cards.css';

export function matchingArticles(articles: Article[], term: string) {
  return articles.filter(item => item.deletedAt === null).flatMap(item => {
    const hits = matchesIn(articleText(item.html), term).map((match, occurrence) => ({ ...match, item, occurrence }));
    if (!hits.length && item.title.toLowerCase().includes(term.toLowerCase())) return [{ item, index: -1, occurrence: 0, excerpt: item.title }];
    return hits;
  }).slice(0,100);
}

export function proofing(html: string) {
  const text = articleText(html);
  const messages: string[] = [];
  const rules: [RegExp,string][] = [
    [/[ \t]{2,}/g,'连续空格'], [/([，。！？；、])\1+/g,'重复中文标点'],
    [/[ \t]+[，。！？；：、]/g,'标点前的多余空格'], [/[（(][^）)\n]*$/gm,'可能缺失配对括号'],
  ];
  for (const [pattern, label] of rules) {
    const total = [...text.matchAll(pattern)].length;
    if (total) messages.push(`${label} · ${total} 处`);
  }
  return messages;
}

export function frequentWords(html: string) {
  const parts = new Intl.Segmenter('zh',{ granularity:'word' }).segment(articleText(html));
  const counts = new Map<string,number>();
  for (const part of parts) {
    const word = part.segment.toLowerCase();
    if (part.isWordLike && word.length > 1) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts].filter(([,count]) => count > 1).sort((a,b) => b[1]-a[1]).slice(0,15);
}

const referenceMime = 'application/x-worldforge-writing-reference';

export function ReferencePane({ article, sourceState, settingTheme, chapterMode = false, onChange }: {
  article?: Article;
  sourceState: CardPreviewState;
  settingTheme: string;
  chapterMode?: boolean;
  onChange(changes: Partial<Pick<Article,'references'|'referenceGroups'>>): void;
}) {
  const [picker,setPicker] = useState<{groupId?:string} | null>(null);
  const [groupForm,setGroupForm] = useState<{id?:string;name:string} | null>(null);
  const [moving,setMoving] = useState<{id:string;groupId:string} | null>(null);
  const [groupDrop,setGroupDrop] = useState('');
  const [removing,setRemoving] = useState<WritingReference | null>(null);
  const [preview,setPreview] = useState<CardOrigin | null>(null);
  const closePreview = useCallback(() => setPreview(null), []);
  const dragging = useRef<string>();
  const [dropTarget,setDropTarget] = useState<{ id: string; side: 'before' | 'after' }>();
  const references = article?.references ?? [];
  const groups = article?.referenceGroups ?? [];
  const articleBody = useMemo(() => articleText(article?.html ?? ''), [article?.html]);
  const sources = useMemo(() => sourceState.docs.filter((doc): doc is SettingCard => doc.kind === 'card'), [sourceState]);
  const byId = useMemo(() => new Map(sources.map(card => [card.id, card])), [sources]);
  const quoteCards = useMemo(() => {
    if (!chapterMode || !article?.html) return [];
    const body = new DOMParser().parseFromString(article.html,'text/html');
    return [...new Set(Array.from(body.querySelectorAll<HTMLElement>('blockquote[data-quote-source]'),quote => quote.dataset.quoteSource ?? ''))]
      .flatMap(id => { const card = byId.get(id); return card ? [card] : []; });
  },[chapterMode,article?.html,byId]).filter(card => !references.some(item => item.sourceId === card.id));

  function add(source?: SettingCard, groupId?: string) {
    if (!article || references.length >= 200) return;
    onChange({references:[...references,{id:crypto.randomUUID(),sourceId:source?.id ?? null,
      title:source?.title.slice(0,180) ?? '参考笔记',text:'',groupId}]});
    setPicker(null);
  }
  function change(id:string, patch:Partial<WritingReference>) {
    onChange({references:references.map(item => item.id === id ? {...item,...patch} : item)});
  }
  function toggleCompact(button: HTMLButtonElement, item: WritingReference, collapsed: boolean) {
    const section = button.closest('.reference-linked');
    change(item.id, { collapsed });
    requestAnimationFrame(() => {
      section?.querySelector<HTMLElement>(collapsed ? '.reference-expand' : '.reference-collapse')?.focus({ preventScroll:true });
    });
  }
  function move(id:string, groupId:string | undefined, target?:string, after=false) {
    const item = references.find(item => item.id === id);
    if (!item || id === target || (!target && item.groupId === groupId)) return;
    const next = references.filter(item => item.id !== id);
    const index = target ? next.findIndex(item => item.id === target) : -1;
    next.splice(index < 0 ? next.length : index + Number(after),0,{...item,groupId});
    onChange({references:next});
  }

  function endDrag() {
    dragging.current = undefined;
    setDropTarget(undefined);
    setGroupDrop('');
  }
  function position(event: DragEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
  }
  function dragOver(event: DragEvent<HTMLElement>, id: string) {
    if (!dragging.current || dragging.current === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const side = position(event);
    if (dropTarget?.id !== id || dropTarget.side !== side) setDropTarget({ id, side });
  }
  function drop(event: DragEvent<HTMLElement>, groupId?: string, target?: WritingReference) {
    const id = event.dataTransfer.getData(referenceMime);
    if (!id || id !== dragging.current) return;
    event.preventDefault();
    event.stopPropagation();
    move(id,groupId,target?.id,Boolean(target && position(event) === 'after'));
    endDrag();
  }

  function controls(item: WritingReference) {
    return <div className="reference-card-controls">
      <button type="button" className="reference-card-icon reference-grip" aria-label="调整参考顺序" title="拖动排序"
        aria-keyshortcuts="ArrowUp ArrowDown" draggable={references.length > 1 || groups.length > 0}
        onDragStart={event => {
          dragging.current = item.id;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(referenceMime, item.id);
        }} onDragEnd={endDrag} onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const siblings = references.filter(reference => reference.groupId === item.groupId);
          const down = event.key === 'ArrowDown';
          const target = siblings[siblings.findIndex(reference => reference.id === item.id) + (down ? 1 : -1)];
          if (target) move(item.id,item.groupId,target.id,down);
        }}><Icon name="grip" size={14} /></button>
      {groups.length > 0 && <button type="button" className="reference-card-icon" aria-label="移动到分组" title="移动到分组"
        onClick={() => setMoving({id:item.id,groupId:item.groupId ?? ''})}><Icon name="arrow" size={13} /></button>}
      <button type="button" className="reference-card-icon" aria-label="移除参考" title="移除参考"
        onClick={() => setRemoving(item)}><Icon name="close" size={13} /></button>
    </div>;
  }

  const full = !article || references.length >= 200;
  const title = chapterMode ? '本章关联' : '本篇参考';
  const context = chapterMode ? '本章' : '本篇';
  function renderReference(item: WritingReference) {
          const card = item.sourceId ? byId.get(item.sourceId) : undefined;
          const title = card?.title || item.title || '参考笔记';
          const reorder = {
            'data-drop-side': dropTarget?.id === item.id ? dropTarget.side : undefined,
            onDragOver: (event: DragEvent<HTMLElement>) => dragOver(event, item.id),
            onDrop: (event: DragEvent<HTMLElement>) => drop(event,item.groupId,item),
          };
          if (!card) return <section className="writing-reference-card reference-note" key={item.id} aria-label={title} {...reorder}>
            <header><input aria-label="参考标题" value={item.title} maxLength={180} onChange={e => change(item.id,{title:e.target.value})} />
              {controls(item)}</header>
            <textarea rows={3} aria-label={`${context}笔记`} value={item.text} maxLength={200000}
              onChange={e => change(item.id,{text:e.target.value})} />
            {item.sourceId && <span className="reference-missing">原设定不可用</span>}
          </section>;
          const count = countCardMentions(articleBody, title, card.aliases);
          const fields = cardPropertyRows(card, sourceState.docs).slice(0,3);
          const avatar = <img className="reference-card-avatar" data-reference-shared="avatar" src={cardCover(card)} alt="" />;
          return <section key={item.id} className="writing-reference-card reference-linked" aria-label={title}
            data-compact={item.collapsed ? '' : undefined} {...reorder}>
            {item.collapsed ? <div className="reference-compact-row"><button type="button" className="reference-expand" aria-expanded="false"
              onClick={event => toggleCompact(event.currentTarget, item, false)}>
              {avatar}<strong data-reference-shared="name">{title}</strong><span>{context} ×{count}</span><span>展开 <Icon name="chevron" size={11} /></span>
            </button>{controls(item)}</div> : <>
              <header className="reference-card-heading">
                {avatar}<div className="reference-card-identity">
                  <strong data-reference-shared="name">{title}</strong>
                  {card.aliases && <span title={card.aliases}>别名 · {card.aliases}</span>}
                  <span>{context} ×{count}</span>
                </div>
                <button type="button" className="reference-card-icon reference-collapse" aria-label="收起参考卡片"
                  title="收起参考卡片" aria-expanded="true" onClick={event => toggleCompact(event.currentTarget, item, true)}><Icon name="chevron" size={11} /></button>
                {controls(item)}
              </header>
              {fields.length > 0 && <dl className="reference-properties">
                {fields.map((field, index) => <div key={index}><dt>{field.key}</dt><dd>{field.value}</dd></div>)}
              </dl>}
              <label className="reference-card-note">{context}笔记
                <textarea rows={2} value={item.text} maxLength={200000} onChange={e => change(item.id,{text:e.target.value})} />
              </label>
              <footer><button type="button" className="reference-channel" aria-haspopup="dialog" onClick={event => {
                const button = event.currentTarget;
                const container = button.closest<HTMLElement>('.reference-linked');
                if (container) setPreview({ card, button, container });
              }}><Icon name="passage" size={14} />打开设定<Icon name="arrow" size={13} /></button></footer>
            </>}
          </section>;
  }
  function renderGroup(group?: Article['referenceGroups'][number]) {
    const key = group?.id ?? 'ungrouped';
    const items = references.filter(item => item.groupId === group?.id);
    if (!group && !groups.length) return <div className="reference-group" key={key}>{items.map(renderReference)}</div>;
    return <section className="reference-group" key={key} aria-label={group?.name ?? '未分组'} data-drag-over={groupDrop === key || undefined}
      onDragOver={event => {
        if (!dragging.current) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setGroupDrop(key);
      }} onDragLeave={event => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setGroupDrop('');
      }} onDrop={event => drop(event,group?.id)}>
      <header className="reference-group-header">
        <strong title={group?.name}>{group?.name ?? '未分组'}</strong>
        {group && <button type="button" className="reference-card-icon" aria-label={`重命名分组 ${group.name}`} title="重命名分组"
          onClick={() => setGroupForm(group)}><Icon name="edit" size={13} /></button>}
        <button type="button" disabled={full} className="reference-card-icon" aria-label={`在 ${group?.name ?? '未分组'} 添加设定`} title="添加设定"
          onClick={() => setPicker({groupId:group?.id})}><Icon name="plus" size={15} /></button>
      </header>
      {items.length ? items.map(renderReference) : <p className="writing-muted">可拖入卡片或添加设定。</p>}
    </section>;
  }
  return <aside className="writing-reference" aria-label={title}>
    <header className="writing-side-header"><h2>{title}</h2></header>
    <div className="reference-actions">
      <button disabled={full} onClick={() => setPicker({})}><Icon name="plus" size={15} />添加设定</button>
      <button disabled={full} onClick={() => add()}>新建笔记</button>
      <button disabled={!article || groups.length >= referenceGroupLimit} onClick={() => setGroupForm({name:''})}>新建分组</button>
    </div>
    <div className="reference-body reference-cards">
        <h3 className="reference-group-label">出场设定</h3>
        {!article && <p className="writing-muted">{chapterMode ? '关联或创建正文后即可添加设定。' : '打开文章后即可添加设定。'}</p>}
        {renderGroup()}{groups.map(renderGroup)}
        {quoteCards.length > 0 && <section className="reference-group" aria-label="正文引用">
          <h3 className="reference-group-label">正文引用</h3>
          {quoteCards.map(card => <button key={card.id} type="button" className="reference-channel" aria-haspopup="dialog"
            onClick={event => setPreview({card,button:event.currentTarget,container:event.currentTarget})}>
            <Icon name="passage" size={14} />{card.title}<Icon name="arrow" size={13} />
          </button>)}
        </section>}
      </div>
    {picker && <SettingCardPicker title="添加设定参考" state={sourceState} onSelect={source => add(source,picker.groupId)} onClose={() => setPicker(null)} />}
    {groupForm && <Modal title={groupForm.id ? '重命名分组' : '新建出场分组'} onClose={() => setGroupForm(null)}>
      <form className="writing-form" onSubmit={event => {
        event.preventDefault();
        const name = groupForm.name.trim();
        if (!name) return;
        const referenceGroups = groupForm.id ? groups.map(group => group.id === groupForm.id ? {...group,name} : group)
          : [...groups,{id:crypto.randomUUID(),name}];
        onChange({referenceGroups});setGroupForm(null);
      }}>
        <label>分组名称<input data-initial-focus required maxLength={180} value={groupForm.name}
          onChange={event => setGroupForm({...groupForm,name:event.target.value})} /></label>
        <div className="writing-dialog-actions"><button type="button" onClick={() => setGroupForm(null)}>取消</button>
          <button className="writing-primary" disabled={!groupForm.name.trim()}>保存</button></div>
      </form>
    </Modal>}
    {moving && <Modal title="移动参考卡片" onClose={() => setMoving(null)}>
      <form className="writing-form" onSubmit={event => {event.preventDefault();move(moving.id,moving.groupId || undefined);setMoving(null);}}>
        <label>目标分组<select data-initial-focus value={moving.groupId} onChange={event => setMoving({...moving,groupId:event.target.value})}>
          <option value="">未分组</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>
        <div className="writing-dialog-actions"><button type="button" onClick={() => setMoving(null)}>取消</button>
          <button className="writing-primary">移动</button></div>
      </form>
    </Modal>}
    {preview && <SettingCardDialog origin={preview} state={sourceState} theme={settingTheme} articleTitle={article?.title ?? ''} onClose={closePreview} />}
    {removing && <Modal title={`移除${context}参考`} onClose={() => setRemoving(null)}>
      <p>「{removing.title || '参考卡'}」会从{context}移除。</p>
      <div className="writing-dialog-actions"><button onClick={() => setRemoving(null)}>取消</button>
        <button className="writing-danger" onClick={() => {onChange({references:references.filter(item => item.id !== removing.id)});setRemoving(null);}}>移除参考</button></div>
    </Modal>}
  </aside>;
}
