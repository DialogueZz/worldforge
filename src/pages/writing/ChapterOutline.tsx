import { useState, type FormEvent } from 'react';
import {
  chapterStatuses, isPlotDate, makePlotChapter, plotChapterLimit, plotStatuses,
  type Article, type PlotBeat, type PlotChapter, type PlotVolume, type WritingOutline,
} from '../../../electron/writing-model';
import { Icon, Modal } from '../../ui';
import { OutlineBoard } from './OutlineBoard';
import './chapter-outline.css';

export type OutlineEdit =
  | { kind:'volume'; volume?:PlotVolume }
  | { kind:'chapter'; chapter?:PlotChapter; volumeId:string|null }
  | { kind:'beat'; beat?:PlotBeat; chapterId:string; lineId:string };

type StructureProps = {
  outline:WritingOutline;
  manuscriptChapters:PlotChapter[];
  chapter?:PlotChapter;
  volumeId:string|null;
  onSelect(chapterId:string|null, volumeId:string|null):void;
  onEdit(edit:OutlineEdit):void;
};

function chapterTitle(chapter:PlotChapter) {
  return chapter.title || '未命名章节';
}

export function ChapterOutline({outline,manuscriptChapters,chapter,volumeId,articles,onSelect,onEdit,onOpenArticle,onBoardUpdate}:StructureProps & {
  articles:Article[];
  onOpenArticle(id:string,anchor?:string):void;
  onBoardUpdate(transform:(outline:WritingOutline) => WritingOutline):void;
}) {
  const linked = articles.find(article => article.id === chapter?.articleId);
  return <OutlineBoard outline={outline} chapters={manuscriptChapters} activeChapter={chapter} onUpdate={onBoardUpdate}
    onSelectChapter={chapter => onSelect(chapter.id,chapter.volumeId)}
    onEditBeat={(chapterId,lineId,beat) => onEdit({kind:'beat',chapterId,lineId,beat})}
    onAddChapter={() => onEdit({kind:'chapter',volumeId})}
    chapterActions={chapter && <>
      {chapter.synopsis && <p className="plot-chapter-summary" title={chapter.synopsis}>{chapter.synopsis}</p>}
      <button type="button" aria-haspopup="dialog" onClick={() => onEdit({kind:'chapter',chapter,volumeId})}>
        <Icon name="edit" size={14}/>编辑章节
      </button>
      {linked?.deletedAt === null && <button type="button" onClick={() => onOpenArticle(linked.id)}>
        <Icon name="note" size={14}/>打开正文
      </button>}
    </>} />;
}

function EditActions({onClose,canSave,onDelete,deleteLabel}:{
  onClose():void; canSave:boolean; onDelete?():void; deleteLabel:string;
}) {
  return <div className="writing-dialog-actions outline-edit-actions">
    {onDelete && <button type="button" className="writing-danger" onClick={onDelete}>{deleteLabel}</button>}
    <button type="button" onClick={onClose}>取消</button>
    <button className="writing-primary" disabled={!canSave}>保存</button>
  </div>;
}

export function OutlineEditor({edit,outline,articles,onClose,onSaveVolume,onSaveChapter,onSaveBeat,onDelete,onOpenArticle}:{
  edit:OutlineEdit; outline:WritingOutline; articles:Article[]; onClose():void;
  onSaveVolume(volume:PlotVolume):void;
  onSaveChapter(chapter:PlotChapter):void;
  onSaveBeat(beat:PlotBeat):void;
  onDelete(kind:OutlineEdit['kind'],id:string):void;
  onOpenArticle(id:string,anchor?:string):void;
}) {
  const [volumeName,setVolumeName] = useState(edit.kind === 'volume' ? edit.volume?.name ?? '' : '');
  const [chapter,setChapter] = useState(() => edit.kind === 'chapter' ? edit.chapter ??
    {...makePlotChapter(crypto.randomUUID(),''),volumeId:edit.volumeId} : null);
  const [beat,setBeat] = useState<PlotBeat | null>(() => edit.kind === 'beat' ? edit.beat ?? {
    id:crypto.randomUUID(),chapterId:edit.chapterId,lineId:edit.lineId,title:'',synopsis:'',
    status:'planned',pov:'',date:null,relatedLineIds:[],people:'',place:'',articleId:null,articleAnchor:'',
  } : null);
  const [removing,setRemoving] = useState(false);
  const existing = edit.kind === 'volume' ? edit.volume : edit.kind === 'chapter' ? edit.chapter : edit.beat;
  const hasManuscript = edit.kind === 'chapter' && Boolean(edit.chapter?.articleId);
  const name = edit.kind === 'volume' ? '卷' : edit.kind === 'chapter' ? '章节' : '情节';
  const canSave = Boolean((edit.kind === 'volume' ? volumeName : chapter?.title ?? beat?.title)?.trim())
    && (!beat?.date || isPlotDate(beat.date))
    && (!chapter || !!chapter.articleId || articles.length < plotChapterLimit);
  const patch = (values:Partial<PlotBeat>) => {if (beat) setBeat({...beat,...values});};
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    if (edit.kind === 'volume') onSaveVolume({id:edit.volume?.id ?? crypto.randomUUID(),name:volumeName.trim()});
    if (chapter) onSaveChapter({...chapter,title:chapter.title.trim()});
    if (beat) onSaveBeat({...beat,title:beat.title.trim()});
    onClose();
  }
  if (removing && existing) return <Modal key="confirm" title={hasManuscript ? '清除本章大纲' : `删除${name}`} onClose={() => setRemoving(false)}>
    <p>{hasManuscript ? '本章情节、梗概和状态将清除。章节和关联正文会保留。' :
      edit.kind === 'volume' ? '卷内的章节会移到未分卷。' : edit.kind === 'chapter' ? '该章和其中的情节将从大纲移除。' : '该情节将从大纲移除。'}</p>
    <div className="writing-dialog-actions">
      <button type="button" data-initial-focus onClick={() => setRemoving(false)}>取消</button>
      <button type="button" className="writing-danger" onClick={() => {onDelete(edit.kind,existing.id);onClose();}}>{hasManuscript ? '确认清除' : '确认删除'}</button>
    </div>
  </Modal>;

  const manuscript = articles.find(article => article.id === beat?.articleId && article.deletedAt === null);
  return <Modal key="edit" title={`${existing ? '编辑' : '添加'}${name}`} className="outline-edit-modal" onClose={onClose}>
    <form className="writing-form outline-edit-form" onSubmit={submit}>
      {edit.kind === 'volume' && <label>卷名<input data-initial-focus required maxLength={180} value={volumeName}
        onChange={event => setVolumeName(event.target.value)}/></label>}
      {chapter && <>
        <label>章节标题<input data-initial-focus required maxLength={180} value={chapter.title}
          onChange={event => setChapter({...chapter,title:event.target.value})}/></label>
        <div className="outline-edit-pair">
          <label>所属卷<select value={chapter.volumeId ?? ''} onChange={event => setChapter({...chapter,volumeId:event.target.value || null})}>
            <option value="">未分卷</option>
            {outline.volumes.map(volume => <option key={volume.id} value={volume.id}>{volume.name}</option>)}
          </select></label>
          <label>章节状态<select value={chapter.status} onChange={event => setChapter({...chapter,status:event.target.value as PlotChapter['status']})}>
            {Object.entries(chapterStatuses).map(([status,label]) => <option key={status} value={status}>{label}</option>)}
          </select></label>
        </div>
        <label>章节梗概<textarea value={chapter.synopsis} maxLength={4000} rows={4} onChange={event => setChapter({...chapter,synopsis:event.target.value})}/></label>
        {!chapter.articleId && <p className="writing-muted">{articles.length < plotChapterLimit ?
          '保存后会在写作目录中创建同名章节。' : '文集已达到章节数量上限。'}</p>}
      </>}
      {beat && <>
        <label>情节标题<input data-initial-focus required maxLength={180} value={beat.title} onChange={event => patch({title:event.target.value})}/></label>
        <label>梗概<textarea value={beat.synopsis} maxLength={4000} rows={4} onChange={event => patch({synopsis:event.target.value})}/></label>
        <div className="outline-edit-pair">
          <label>人物<input value={beat.people} maxLength={180} onChange={event => patch({people:event.target.value})}/></label>
          <label>地点<input value={beat.place} maxLength={180} onChange={event => patch({place:event.target.value})}/></label>
          <label>视角人物<input value={beat.pov} maxLength={180} onChange={event => patch({pov:event.target.value})}/></label>
          <label>情节状态<select value={beat.status} onChange={event => patch({status:event.target.value as PlotBeat['status']})}>
            {Object.entries(plotStatuses).map(([status,label]) => <option key={status} value={status}>{label}</option>)}
          </select></label>
        </div>
        <details className="outline-plot-options">
          <summary>时间、故事线与正文定位</summary>
          <div className="outline-edit-pair">
            <label>日期<input type="date" value={beat.date ?? ''} onChange={event => patch({date:event.target.value || null})}/></label>
            <label>所属章节<select value={beat.chapterId} onChange={event => patch({chapterId:event.target.value})}>
              {outline.chapters.map(item => <option key={item.id} value={item.id}>{chapterTitle(item)}</option>)}
            </select></label>
            <label>故事线<select value={beat.lineId} onChange={event => patch({
              lineId:event.target.value,relatedLineIds:beat.relatedLineIds.filter(id => id !== event.target.value),
            })}>
              {!outline.lines.length && <option value={beat.lineId}>主线</option>}
              {outline.lines.map(line => <option key={line.id} value={line.id}>{line.name}</option>)}
            </select></label>
            <label>关联正文<select value={beat.articleId ?? ''} onChange={event => patch({articleId:event.target.value || null,articleAnchor:''})}>
              <option value="">未关联正文</option>
              {beat.articleId && !manuscript && <option value={beat.articleId}>正文在回收站</option>}
              {articles.filter(article => article.deletedAt === null).map(article => <option key={article.id} value={article.id}>{article.title || '未命名文章'}</option>)}
            </select></label>
          </div>
          {outline.lines.length > 1 && <fieldset className="outline-related-lines"><legend>关联其他故事线</legend>
            {outline.lines.filter(line => line.id !== beat.lineId).map(line => <label className="outline-edit-check" key={line.id}>
              <input type="checkbox" checked={beat.relatedLineIds.includes(line.id)} onChange={event => patch({
                relatedLineIds:event.target.checked ? [...beat.relatedLineIds,line.id] : beat.relatedLineIds.filter(id => id !== line.id),
              })}/>{line.name}
            </label>)}
          </fieldset>}
          {manuscript && <label>定位文字<input maxLength={180} value={beat.articleAnchor} onChange={event => patch({articleAnchor:event.target.value})}/></label>}
          {existing && manuscript && <button type="button" onClick={() => {
            const saved = edit.kind === 'beat' ? edit.beat : undefined;
            if (saved?.articleId) {onClose();onOpenArticle(saved.articleId,saved.articleAnchor.trim());}
          }} disabled={edit.kind !== 'beat' || beat.articleId !== edit.beat?.articleId || beat.articleAnchor !== edit.beat?.articleAnchor}>打开已关联正文</button>}
        </details>
      </>}
      <EditActions canSave={canSave} onClose={onClose} deleteLabel={hasManuscript ? '清除大纲' : '删除'}
        onDelete={existing ? () => setRemoving(true) : undefined}/>
    </form>
  </Modal>;
}
