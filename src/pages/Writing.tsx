import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import { plotBeatLimit, plotChapterLimit, plotVolumeLimit, validateWritingState, writingThemes,
  type Article, type PlotBeat, type PlotChapter, type PlotVolume, type WritingOutline, type WritingState, type WritingTheme } from '../../electron/writing-model';
import type { World } from '../types';
import { Icon, Modal, WindowButtons, WindowChrome, WorkspaceHomeButton } from '../ui';
import AmbientRadio from './ambient/AmbientRadio';
import InkSwitchButton from '../components/InkSwitch/InkSwitchButton';
import { moduleSideWidths } from './module-layout';
import { orderedChapters, Directory, type ArticleAction, type DirectorySort } from './writing/Directory';
import { ChapterOutline, OutlineEditor, type OutlineEdit } from './writing/ChapterOutline';
import { RichEditor, type EditorHandle } from './writing/RichEditor';
import VersionHistory from './writing/VersionHistory';
import { frequentWords, matchingArticles, proofing, ReferencePane } from './writing/ReferencePane';
import type { CardPreviewState, SettingDocument } from './workbench/editors.js';
import { articleText, clock, countWords, localDay } from './writing/text';
import { useWriting, type WritingController } from './writing/useWriting';
import './writing/palette.css';
import './writing/writing.css';

const themes: Record<WritingTheme,string> = {
  'ivory-ink':'象牙墨', 'cream-burgundy':'奶油酒红', 'red-graphite':'Red Graphite', 'mist-blue':'雾蓝',
  'moss-green':'苔绿', 'graphite-gold':'石墨金', 'midnight-blue':'午夜蓝',
};
const previousThemes: Record<string,WritingTheme> = { 'warm-paper':'ivory-ink','bear-light':'cream-burgundy','sage-eye':'moss-green','deep-night':'graphite-gold' };
const clamp = (n:number, min:number, max:number) => Math.min(max,Math.max(min,n));
const chineseSans = '"PingFang SC", "Noto Sans SC", "HarmonyOS Sans SC", "HarmonyOS Sans", "Microsoft YaHei"';
const writingFonts = {
  geometric: { label:'几何无衬线（默认）', stack:`"Avenir Next", Avenir, "Segoe UI", ${chineseSans}, sans-serif` },
  'bear-sans': { label:'Bear Sans（Bear 新版）', stack:`"Bear Sans", "Clarika Geometric", "Segoe UI Variable Text", "Segoe UI", ${chineseSans}, sans-serif` },
  'bear-avenir': { label:'Avenir（Bear 旧版）', stack:`Avenir, "Avenir Next", "Century Gothic", "Trebuchet MS", ${chineseSans}, sans-serif` },
  noto: { label:'思源黑体', stack:'"Noto Sans SC", "HarmonyOS Sans SC", "HarmonyOS Sans", "PingFang SC", "Microsoft YaHei", sans-serif' },
  helvetica: { label:'Helvetica Neue', stack:`"Helvetica Neue", Helvetica, Arial, ${chineseSans}, sans-serif` },
  system: { label:'系统无衬线', stack:`"SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", ${chineseSans}, sans-serif` },
  georgia: { label:'Georgia', stack:'Georgia, "Noto Serif SC", "Songti SC", SimSun, serif' },
  courier: { label:'Courier', stack:`"Courier New", Courier, ${chineseSans}, monospace` },
};
const defaultTypography = { font:'geometric' as keyof typeof writingFonts, bodySize:16, lineHeight:1.78, paragraphGap:.72, pageWidth:672 };
const ranges = { leftWidth:[200,360],rightWidth:[220,420],pageWidth:[440,1050],bodySize:[14,24],lineHeight:[1.4,2.2],paragraphGap:[.4,1.4] } as const;
const prefsKey = 'worldforge-writing-layout';
interface TimerSummary { running: boolean; paused: boolean; seconds: number; active: number; idle: number; words: number }
const emptyTimer: TimerSummary = { running:false,paused:false,seconds:0,active:0,idle:0,words:0 };
const labels = { themes:'切换主题',search:'全库检索',file:'文件',settings:'写作设置',goals:'写作目标',
  article:'文章设置',history:'版本回滚',trash:'回收站',restore:'恢复写作备份',proof:'校对',frequency:'高频词',
  progress:'字数与进度',timer:'码字计时' };
type Panel = { name:keyof typeof labels; id?:string; action?:ArticleAction };
type WritingView = 'writing' | 'outline';
type EditorJump = {id:string;term:string;occurrence:number;focusStart?:boolean};
function layout() {
  const defaults = { theme:'ivory-ink' as WritingTheme, left:innerWidth>=700,right:innerWidth>=1100,
    leftWidth:moduleSideWidths.left,rightWidth:moduleSideWidths.right,typographyVersion:1,...defaultTypography };
  try {
    const stored = JSON.parse(localStorage.getItem(prefsKey) || '{}');
    const next = {...defaults};
    for (const key of ['left','right'] as const) if (typeof stored[key] === 'boolean') next[key] = stored[key];
    for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
      if (key === 'pageWidth' && !stored.typographyVersion && stored.pageWidth === 747) continue;
      if (Number.isFinite(stored[key])) next[key] = clamp(stored[key],ranges[key][0],ranges[key][1]);
    }
    if (Object.prototype.hasOwnProperty.call(writingFonts,stored.font)) next.font = stored.font;
    if (writingThemes.includes(stored.theme)) next.theme = stored.theme;
    else if (Object.prototype.hasOwnProperty.call(previousThemes,stored.theme)) next.theme = previousThemes[stored.theme];
    return next;
  } catch { return defaults; }
}

function activate(state:WritingState,id:string) {
  if (state.activeId === id || !state.articles.some(item => item.id === id && item.deletedAt === null)) return state;
  return {...state,activeId:id,openIds:state.openIds.includes(id) ? state.openIds : [...state.openIds,id]};
}

function closeTab(state:WritingState,id:string) {
  const index = state.openIds.indexOf(id), openIds = state.openIds.filter(item => item !== id);
  return {...state,openIds,activeId:state.activeId === id ? openIds[index] ?? openIds[index-1] ?? null : state.activeId};
}

function history(article:Article) {
  const last = article.versions[0];
  if (last?.title === article.title && last.html === article.html) return article.versions;
  return [{title:article.title,html:article.html,time:Date.now()},...article.versions].slice(0,12);
}

function newArticle(id:string,title:string,groupId:string|null=null):Article {
  return {id,title,html:'',groupId,words:0,target:null,excluded:false,updatedAt:Date.now(),deletedAt:null,
    versions:[],references:[],referenceGroups:[]};
}

function updateArticle(state:WritingState,id:string,changes:Partial<Article>) {
  return {...state,articles:state.articles.map(item => item.id === id ? {...item,...changes} : item)};
}

export default function Writing({world,controller,onBack,onHome,onTheme,active,settingTheme}:{
  world:World; controller:MutableRefObject<WritingController|null>; active:boolean;
  onBack(trigger?:HTMLElement):Promise<void>;
  onHome():Promise<void>;
  settingTheme:string;
  onTheme(theme:WritingTheme):void;
}) {
  const store = useWriting(world.id,controller);
  const [prefs,setPrefs] = useState(layout);
  useEffect(() => onTheme(prefs.theme), [onTheme,prefs.theme]);
  const latestPrefs = useRef(prefs);
  latestPrefs.current = prefs;
  const [width,setWidth] = useState(innerWidth);
  const [leftDrawer,setLeftDrawer] = useState(false), [rightDrawer,setRightDrawer] = useState(false);
  const [focus,setFocus] = useState(false);
  const [panel,setPanel] = useState<Panel|null>(null);
  const [form,setForm] = useState({first:'',second:''});
  const [notice,setNotice] = useState(''), [busy,setBusy] = useState(false);
  const [reset,setReset] = useState(0);
  const [view,setView] = useState<WritingView>('writing');
  const [directorySort,setDirectorySort] = useState<DirectorySort>('manual');
  const [outlineSelection,setOutlineSelection] = useState<{chapterId:string|null;volumeId:string|null}>();
  const [outlineEdit,setOutlineEdit] = useState<OutlineEdit|null>(null);
  const [sourceState,setSourceState] = useState<CardPreviewState>({docs:[],categories:[]});
  const [sourceError,setSourceError] = useState('');
  const [selected,setSelected] = useState('');
  const [timer,setTimer] = useState<TimerSummary>(emptyTimer);
  const editor = useRef<EditorHandle>(null), root = useRef<HTMLDivElement>(null), importFile = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null), incoming = useRef<WritingState | null>(null);
  const jump = useRef<EditorJump|null>(null);
  const timerClock = useRef({sampled:0,input:0,active:0,idle:0});
  const nextVersion = useRef(new Map<string,number>());
  const state = store.snapshot?.state;
  const article = state?.articles.find(item => item.id === state.activeId && item.deletedAt === null);
  const articles = state?.articles, outline = state?.outline;
  const manuscriptChapters = useMemo(() => articles && outline ? orderedChapters(articles,outline,directorySort) : [],
    [articles,outline,directorySort]);
  const writingChapter = manuscriptChapters.find(chapter => chapter.articleId === article?.id);
  const selectedChapter = manuscriptChapters.find(chapter => chapter.id === outlineSelection?.chapterId);
  const volumeId = selectedChapter ? selectedChapter.volumeId : outlineSelection?.volumeId ?? null;
  const chapterArticle = state?.articles.find(item => item.id === selectedChapter?.articleId && item.deletedAt === null);
  const referenceArticle = view === 'outline' ? chapterArticle : article;
  const today = state?.daily[localDay()] ?? 0;
  const total = state?.articles.reduce((sum,item) => sum+(item.deletedAt === null && !item.excluded ? item.words : 0),0) ?? 0;
  const leftOpen = width <= 790 ? leftDrawer : prefs.left;
  const rightOpen = width <= 1120 ? rightDrawer : prefs.right;

  useEffect(() => {
    const resize = () => setWidth(innerWidth);
    window.addEventListener('resize',resize);
    return () => window.removeEventListener('resize',resize);
  },[]);
  useEffect(() => setLeftDrawer(false),[width <= 790]);
  useEffect(() => setRightDrawer(false),[width <= 1120]);

  useEffect(() => {
    const timeout = setTimeout(() => { try { localStorage.setItem(prefsKey,JSON.stringify(prefs)); } catch {} },180);
    return () => clearTimeout(timeout);
  },[prefs]);
  useEffect(() => () => {
    try { localStorage.setItem(prefsKey,JSON.stringify(latestPrefs.current)); } catch {}
  },[]);
  useEffect(() => {
    if (!active) return;
    let current = true;
    void window.api.loadWorkbench(world.id)
      .then(workbench => {
        if (current) {
          const state = workbench.state as Partial<CardPreviewState> | null;
          setSourceState({docs:workbench.docs as SettingDocument[],categories:state?.categories ?? []});
          setSourceError('');
        }
      })
      .catch(() => { if (current) setSourceError('无法加载设定卡片。'); });
    return () => { current = false; };
  },[world.id,active]);
  const select = useCallback((text:string) => setSelected(text.slice(0,180)),[]);

  function tick() {
    const clock = timerClock.current, now = Date.now();
    if (!clock.sampled) return;
    const active = Math.max(0,Math.min(now,clock.input+30_000)-clock.sampled);
    clock.active += active;
    clock.idle += Math.max(0,now-clock.sampled-active);
    clock.sampled = now;
    setTimer(value => ({...value,seconds:Math.floor((clock.active+clock.idle)/1000),active:Math.floor(clock.active/1000),idle:Math.floor(clock.idle/1000)}));
  }
  useEffect(() => {
    if (!timer.running) return;
    const interval = setInterval(tick,1000);
    return () => clearInterval(interval);
  },[timer.running]);
  function toggleTimer() {
    if (timer.running) { tick(); timerClock.current.sampled = 0; }
    else { const now = Date.now(); timerClock.current.sampled = now; timerClock.current.input = now; }
    setTimer(value => ({...value,running:!value.running,paused:value.running}));
  }
  function pref<K extends keyof ReturnType<typeof layout>>(key:K,value:ReturnType<typeof layout>[K]) {
    setPrefs(previous => previous[key] === value ? previous : {...previous,[key]:value});
  }
  function directoryOpen(value:boolean) {
    if (width <= 790) { setLeftDrawer(value); if (value) setRightDrawer(false); }
    else pref('left',value);
  }
  function referenceOpen(value:boolean) {
    if (width <= 1120) { setRightDrawer(value); if (value) setLeftDrawer(false); }
    else pref('right',value);
  }
  function changeArticle(delta:Partial<Pick<Article,'title'|'html'|'words'>>,typed=false) {
    if (!article) return;
    const id = article.id;
    if (typed && timer.running) { tick(); timerClock.current.input = Date.now(); }
    store.update(current => {
      const previous = current.articles.find(item => item.id === id);
      if (!previous || Object.entries(delta).every(([key,value]) => previous[key as keyof Article] === value)) return current;
      const now = Date.now(), day = localDay(now), increase = Math.max(0,(delta.words ?? previous.words)-previous.words);
      const version = (nextVersion.current.get(id) ?? 0) <= now;
      if (version) nextVersion.current.set(id,now+20_000);
      if (increase && timer.running) setTimer(value => ({...value,words:value.words+increase}));
      return {...updateArticle(current,id,{...delta,updatedAt:now,versions:version ? history(previous) : previous.versions}),
        daily:increase ? {...current.daily,[day]:(current.daily[day] ?? 0)+increase} : current.daily};
    });
  }

  function open(id:string,term='',occurrence=0) {
    setSelected('');
    setView('writing');
    if (width <= 790) setLeftDrawer(false);
    if (width <= 1120 && term) setRightDrawer(false);
    if (term && state?.activeId === id && view === 'writing') requestAnimationFrame(() => editor.current?.locate(term,occurrence));
    else if (term) jump.current = {id,term,occurrence};
    store.update(current => activate(current,id));
  }
  function openPlotArticle(id:string,term:string) {
    jump.current = {id,term,occurrence:0,focusStart:true};
    open(id);
  }
  function selectOutline(chapterId:string|null,volumeId:string|null) {
    setOutlineSelection({chapterId,volumeId});
    if (width <= 790) setLeftDrawer(false);
  }

  function switchView(next:WritingView) {
    if (next === view) return;
    if (next === 'outline' && state) {
      const linked = article && state.outline.chapters.find(chapter => chapter.articleId === article.id);
      if (linked) setOutlineSelection({chapterId:linked.id,volumeId:linked.volumeId});
      else if (!outlineSelection) {
        const volumeId = state.outline.volumes[0]?.id ?? null;
        const chapter = manuscriptChapters[0];
        setOutlineSelection({chapterId:chapter?.id ?? null,volumeId:chapter ? chapter.volumeId : volumeId});
      }
    } else if (chapterArticle) {
      setSelected('');
      store.update(current => activate(current,chapterArticle.id));
    }
    setView(next);
  }
  useEffect(() => {
    const pending = jump.current;
    if (!pending || pending.id !== article?.id || view !== 'writing') return;
    const frame = requestAnimationFrame(() => {
      if (!editor.current) return;
      jump.current = null;
      if (!editor.current.locate(pending.term,pending.occurrence) && pending.focusStart) {
        const title = root.current?.querySelector<HTMLInputElement>('.manuscript-title');
        title?.scrollIntoView({block:'nearest'});
        title?.focus({preventScroll:true});
      }
    });
    return () => cancelAnimationFrame(frame);
  },[article?.id,view]);

  function create(content?:Pick<Article,'title'|'html'|'words'>) {
    const id = crypto.randomUUID();
    const item = {...newArticle(id,'新建文章'),...content};
    store.update(current => current.articles.length >= 5000 ? current : ({...current,
      activeId:id,openIds:[...current.openIds,id],articles:[...current.articles,item]}));
    setView('writing');
    if (width <= 790) setLeftDrawer(false);
    requestAnimationFrame(() => {const field = root.current?.querySelector<HTMLInputElement>('.manuscript-title'); field?.focus(); field?.select();});
  }

  function move(id:string,volumeId:string|null,before?:string) {
    store.update(current => {
      const item = current.articles.find(article => article.id === id && article.deletedAt === null);
      if (!item) return current;
      const articles = current.articles.filter(article => article.id !== id);
      const index = before ? articles.findIndex(article => article.id === before) : articles.length;
      articles.splice(index < 0 ? articles.length : index,0,item);
      return {...current,articles,outline:{...current.outline,
        chapters:current.outline.chapters.map(chapter => chapter.articleId === id ? {...chapter,volumeId} : chapter)}};
    });
  }
  const edit = (id:string,changes:Partial<Article>) => store.update(current => updateArticle(current,id,changes));

  function updateOutline(transform:(outline:WritingOutline) => WritingOutline) {
    store.update(current => {
      const outline = transform(current.outline);
      return outline === current.outline ? current : {...current,outline};
    });
  }

  function editOutline(edit:OutlineEdit) {
    if (edit.kind === 'beat') {
      const chapter = state?.outline.chapters.find(chapter => chapter.id === edit.chapterId);
      if (chapter) setOutlineSelection({chapterId:chapter.id,volumeId:chapter.volumeId});
    }
    setOutlineEdit(edit);
  }

  function saveVolume(volume:PlotVolume) {
    const existing = state?.outline.volumes.some(item => item.id === volume.id);
    updateOutline(current => existing ? {...current,volumes:current.volumes.map(item => item.id === volume.id ? volume : item)}
      : current.volumes.length < plotVolumeLimit ? {...current,volumes:[...current.volumes,volume]} : current);
    if (!existing) selectOutline(null,volume.id);
  }

  function saveChapter(chapter:PlotChapter) {
    if (!chapter.articleId) chapter = {...chapter,articleId:crypto.randomUUID()};
    const id = chapter.articleId!;
    store.update(current => {
      const previous = current.outline.chapters.find(item => item.id === chapter.id);
      if (!previous && current.outline.chapters.length >= plotChapterLimit) return current;
      let articles = current.articles;
      if (!previous) {
        if (articles.length >= 5000) return current;
        articles = [...articles,newArticle(id,chapter.title)];
      } else {
        articles = articles.map(item => item.id === chapter.articleId && item.title !== chapter.title
          ? {...item,title:chapter.title,updatedAt:Date.now()} : item);
      }
      const chapters = current.outline.chapters.map(item => item.id === chapter.id ? chapter : item);
      if (!previous) chapters.push(chapter);
      return {...current,articles,outline:{...current.outline,chapters}};
    });
    if (view === 'writing') open(id);
    else selectOutline(chapter.id,chapter.volumeId);
  }

  function saveBeat(beat:PlotBeat) {
    updateOutline(current => {
      if (current.beats.some(item => item.id === beat.id)) return {...current,beats:current.beats.map(item => item.id === beat.id ? beat : item)};
      if (current.beats.length >= plotBeatLimit) return current;
      const lines = current.lines.length ? current.lines :
        [{id:beat.lineId,name:'主线',color:'burgundy' as const,kind:'main' as const,hidden:false}];
      return {...current,lines,beats:[...current.beats,beat]};
    });
    const chapter = state?.outline.chapters.find(chapter => chapter.id === beat.chapterId);
    if (chapter) selectOutline(chapter.id,chapter.volumeId);
  }

  function removeOutlineItem(kind:OutlineEdit['kind'],id:string) {
    updateOutline(current => {
      switch (kind) {
        case 'volume': return {...current,volumes:current.volumes.filter(volume => volume.id !== id),
          chapters:current.chapters.map(chapter => chapter.volumeId === id ? {...chapter,volumeId:null} : chapter)};
        case 'chapter': return {...current,chapters:current.chapters.flatMap(chapter => {
          if (chapter.id !== id) return [chapter];
          return chapter.articleId ? [{...chapter,synopsis:'',status:'planned' as const}] : [];
        }),
          beats:current.beats.filter(beat => beat.chapterId !== id)};
        case 'beat': return {...current,beats:current.beats.filter(beat => beat.id !== id)};
      }
    });
    if (kind === 'volume' && id === volumeId) selectOutline(selectedChapter?.id ?? null,null);
  }

  function show(name:Panel['name'],details:Omit<Panel,'name'>={}) {
    const item = state?.articles.find(article => article.id === details.id);
    const first = name === 'search' ? selected : name === 'goals' ? state?.bookTarget : details.action === 'goal' ? item?.target :
      details.action === 'group' ? state?.outline.chapters.find(chapter => chapter.articleId === item?.id)?.volumeId :
        details.action === 'rename' ? item?.title : '';
    setForm({first:first?.toString() ?? '',second:name === 'goals' ? state?.dailyTarget?.toString() ?? '' : ''});
    setNotice(''); setPanel({name,...details});
  }
  function articleAction(id:string,action:ArticleAction) {
    const item = state?.articles.find(article => article.id === id);
    if (action === 'exclude' && item) edit(id,{excluded:!item.excluded});
    else show('article',{id,action});
  }
  function submit() {
    if (!panel) return;
    const goal = (value:string) => value.trim() ? Number(value) : null;
    const valid = (n:number|null) => n === null || Number.isSafeInteger(n) && n>0;
    if (panel.name === 'goals') {
      const bookTarget=goal(form.first), dailyTarget=goal(form.second);
      if (![bookTarget,dailyTarget].every(valid)) return setNotice('请输入正整数，留空可清除目标。');
      store.update(current => ({...current,bookTarget,dailyTarget}));
    }
    if (panel.name === 'article' && panel.id) {
      const id=panel.id;
      if (panel.action === 'goal') {
        const target=goal(form.first);
        if (!valid(target)) return setNotice('请输入正整数，留空可清除目标。');
        edit(id,{target});
      }
      if (panel.action === 'group') move(id,form.first || null);
      if (panel.action === 'rename' && form.first.trim()) edit(id,{title:form.first.trim(),updatedAt:Date.now()});
      if (panel.action === 'trash') store.update(current => ({...closeTab(current,id),
        articles:current.articles.map(item => item.id === id ? {...item,deletedAt:Date.now()} : item)}));
    }
    setPanel(null);
  }
  async function exportFile(mode:'article'|'book'|'world') {
    if (!state || busy) return;
    setBusy(true);
    try {
      if (mode === 'world') {
        if (await store.flush()) {
          const result = await window.api.exportJson(world.id);
          if (result) setNotice('error' in result ? result.error : '世界备份已导出。');
        }
      } else {
        const items = mode === 'article' && article ? [article] : state.articles.filter(item => item.deletedAt === null);
        const text = items.map(item => (item.title || '未命名文章')+'\n\n'+articleText(item.html)).join('\n\n——\n\n');
        if (await window.api.exportWriting(text)) setNotice('稿件已导出。');
      }
    } catch { setNotice('导出失败，请重试。'); }
    finally { setBusy(false); }
  }
  function enterFocus() {
    switchView('writing');
    setFocus(true);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.manuscript-content')?.focus({preventScroll:true}));
  }
  useEffect(() => {
    const onKey = (event:KeyboardEvent) => {
      if (!active || root.current?.closest('[inert]') || event.defaultPrevented || event.isComposing) return;
      const key=event.key.toLowerCase(), modifier=event.ctrlKey || event.metaKey;
      const modalOpen = Boolean(document.querySelector('dialog[open]'));
      if (modifier && key === 's') {event.preventDefault(); void store.flush();}
      if (modifier && event.shiftKey && key === 'f' && !modalOpen) {event.preventDefault(); show('search');}
      if (modifier && !event.altKey && !event.shiftKey && (key === '1' || key === '2') && !modalOpen) {
        event.preventDefault();
        setFocus(false);
        switchView(key === '1' ? 'writing' : 'outline');
      }
      if (key === 'f8') {
        event.preventDefault();
        if (!modalOpen && !event.repeat) { if (focus) setFocus(false); else enterFocus(); }
      }
      if (key === 'f11') {
        event.preventDefault();
        if (!modalOpen && !event.repeat) void onBack(root.current?.querySelector<HTMLElement>('[data-ink-switch]') ?? undefined);
      }
      if (key === 'escape' && focus && !panel) setFocus(false);
    };
    window.addEventListener('keydown',onKey);
    return () => window.removeEventListener('keydown',onKey);
  });

  function separator(side:'left'|'right') {
    const key = side === 'left' ? 'leftWidth' : 'rightWidth', direction=side === 'left' ? 1 : -1;
    return <div className={`writing-resizer ${side}`} role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={side === 'left' ? '调整目录宽度' : '调整参考栏宽度'} aria-valuenow={prefs[key]} aria-valuemin={ranges[key][0]} aria-valuemax={ranges[key][1]}
      onPointerDown={event => {
        const handle=event.currentTarget, start=event.clientX, width=prefs[key];
        handle.setPointerCapture(event.pointerId);
        const move=(event:PointerEvent) => pref(key,clamp(width+(event.clientX-start)*direction,ranges[key][0],ranges[key][1]));
        handle.addEventListener('pointermove',move);
        handle.addEventListener('lostpointercapture',() => handle.removeEventListener('pointermove',move),{once:true});
      }} onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault(); pref(key,clamp(prefs[key]+(event.key === 'ArrowLeft' ? -10 : 10)*direction,ranges[key][0],ranges[key][1]));
        }
      }} />;
  }

  function edgeToggle(side:'left'|'right', opened:boolean) {
    const label = `${opened ? '收起' : '打开'}${side === 'left' ? view === 'outline' ? '大纲结构' : '文章目录' : '参考栏'}`;
    const angle = (side === 'left') === opened ? '‹' : '›';
    return <button type="button" className={`writing-edge-toggle ${side}`} data-open={opened}
      aria-label={label} aria-expanded={opened} title={label}
      onClick={() => {
        if (side === 'left') directoryOpen(!opened);
        else referenceOpen(!opened);
        requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`.writing-edge-toggle.${side}`)?.focus({preventScroll:true}));
      }}><span aria-hidden="true">{angle}</span></button>;
  }

  if (!state || !store.snapshot) return <div className="writing-app"><WindowChrome onHome={onHome} /><div className="writing-load" role="status">
    <InkSwitchButton target="setting" onSwitch={button => void onBack(button)} />
    {store.error ? <><p>{store.error}</p><button className="btn" onClick={store.retry}>重新加载写作页</button></> : <p>正在打开文集…</p>}
  </div></div>;
  function dialog() {
    if (!panel || !state) return null;
    const input = (label:string,key:keyof typeof form='first',type='text') => <label>{label}
      <input data-initial-focus={key === 'first' || undefined} value={form[key]} type={type} maxLength={180}
        onChange={event => setForm(value => ({...value,[key]:event.target.value}))} /></label>;
    const item = state.articles.find(article => article.id === panel.id);
    const matches = panel.name === 'search' && form.first.trim() ? matchingArticles(state.articles,form.first.trim()) : [];
    const close = () => {if (!busy) setPanel(null);};
    const articleLabels:Record<ArticleAction,string> = {goal:'设置文章目标',group:'移动到卷',exclude:'全书进度',rename:'重命名文章',trash:'删除文章'};
    return <Modal title={panel.action ? articleLabels[panel.action] : labels[panel.name]} onClose={close}
      className={panel.name === 'history' ? 'writing-history' : undefined}>
      <div className="writing-form">
        {panel.name === 'themes' && <div className="theme-picker">{writingThemes.map(theme =>
          <button key={theme} aria-pressed={prefs.theme === theme} onClick={() => pref('theme',theme)}><span data-swatch={theme} />{themes[theme]}</button>)}</div>}
        {panel.name === 'search' && <>{input('搜索标题与正文')}
          {form.first.trim() && <ul className="reference-list search-results">{!matches.length && <li>未找到匹配的文章。</li>}
            {matches.map(hit => <li key={hit.item.id+':'+hit.index}><button onClick={() => {setPanel(null);open(hit.item.id,hit.index === -1 ? '' : form.first.trim(),hit.occurrence);}}>
              <strong>{hit.item.title || '未命名文章'}</strong><small>{hit.excerpt}</small></button></li>)}</ul>}
        </>}
        {panel.name === 'file' && <div className="writing-file-actions">
          <button disabled={!article || busy} onClick={() => void exportFile('article')}>导出当前文章为 TXT</button>
          <button disabled={busy || !state.articles.some(item => item.deletedAt === null)} onClick={() => void exportFile('book')}>导出整部文集为 TXT</button>
          <button disabled={busy} onClick={() => void exportFile('world')}>导出世界 JSON 备份</button>
          <button disabled={busy} onClick={() => importFile.current?.click()}>导入纯文本文章</button>
          <button disabled={busy} onClick={() => backupInput.current?.click()}>恢复写作 JSON 备份</button>
        </div>}
        {panel.name === 'restore' && incoming.current && <>
          <p>将用备份中的 {incoming.current.articles.length} 篇文章、分组、版本和全书大纲替换当前写作数据。</p>
          <div className="writing-dialog-actions"><button onClick={close}>取消</button>
            <button className="writing-primary" onClick={() => {
              const restored = incoming.current;
              if (!restored) return;
              incoming.current = null;
              nextVersion.current.clear();
              store.update(() => restored);
              setReset(value => value+1); setPanel(null);
            }}>确认恢复</button></div>
        </>}
        {panel.name === 'progress' && <>
          <dl className="writing-progress-summary">
            {article && <div><dt>当前文章</dt><dd>{article.words.toLocaleString('zh-CN')} 字</dd></div>}
            <div><dt>今日新增</dt><dd>{today.toLocaleString('zh-CN')}{state.dailyTarget ? ` / ${state.dailyTarget.toLocaleString('zh-CN')}` : ''} 字</dd></div>
            <div><dt>全书累计</dt><dd>{total.toLocaleString('zh-CN')}{state.bookTarget ? ` / ${state.bookTarget.toLocaleString('zh-CN')}` : ''} 字</dd></div>
          </dl>
          <p className="writing-muted">今日新增记录当天写入的字数，全书累计统计当前计入进度的文章。</p>
          <button className="writing-primary" onClick={() => show('goals')}>设置全书与今日目标</button>
        </>}
        {panel.name === 'timer' && <>
          <dl className="writing-progress-summary">
            <div><dt>用时</dt><dd>{clock(timer.seconds)}</dd></div>
            <div><dt>有效</dt><dd>{clock(timer.active)}</dd></div>
            <div><dt>空闲</dt><dd>{clock(timer.idle)}</dd></div>
            <div><dt>本次新增</dt><dd>{timer.words.toLocaleString('zh-CN')} 字</dd></div>
          </dl>
          <div className="writing-dialog-actions">
            {(timer.running || timer.paused) && <button onClick={() => {
              timerClock.current = {sampled:0,input:0,active:0,idle:0};
              setTimer(emptyTimer);
            }}>重置</button>}
            <button className="writing-primary" onClick={toggleTimer}>{timer.running ? '暂停码字' : timer.paused ? '继续码字' : '开始码字'}</button>
          </div>
        </>}
        {panel.name === 'settings' && <>
          <label>文章字体<select value={prefs.font} onChange={e => pref('font',e.target.value as keyof typeof writingFonts)}>
            {Object.entries(writingFonts).map(([key,font]) => <option key={key} value={key}>{font.label}</option>)}
          </select></label>
          {(prefs.font === 'bear-sans' || prefs.font === 'bear-avenir') && <p className="writing-muted">优先使用系统已安装的字体，缺少原字体时使用本机替代字体。</p>}
          <div className="writing-typography-controls">
            {([['bodySize','正文字号','px',1],['lineHeight','正文行高','倍',.02],
              ['paragraphGap','段间距','em',.02],['pageWidth','正文宽度','px',1]] as const).map(([key,label,unit,step]) =>
              <label key={key}><span>{label} <output>{prefs[key]} {unit}</output></span>
                <input type="range" aria-label={label} min={ranges[key][0]} max={ranges[key][1]} step={step}
                  value={prefs[key]} onChange={e => pref(key,Number(e.target.value))} />
              </label>
            )}
          </div>
          <button onClick={() => setPrefs(current => ({...current,...defaultTypography}))}>恢复默认排版</button>
          {panel.name === 'settings' && <>
            {(['leftWidth','rightWidth'] as const).map(key =>
              <label key={key}>{key === 'leftWidth' ? '目录栏宽度' : '参考栏宽度'} · {prefs[key]}px
                <input type="range" min={ranges[key][0]} max={ranges[key][1]} value={prefs[key]} onChange={e => pref(key,Number(e.target.value))} />
              </label>
            )}
            <button onClick={() => show('goals')}>设置写作目标</button>
          </>}
        </>}
        {['goals','article'].includes(panel.name) && <form className="writing-form" onSubmit={e => {e.preventDefault();submit();}}>
          {panel.name === 'goals' && <>{input('全书目标字数','first','number')}{input('今日目标字数','second','number')}</>}
          {panel.action === 'rename' && input('文章名称')}
          {panel.action === 'goal' && input('文章目标字数','first','number')}
          {panel.action === 'group' && <label>目标卷<select data-initial-focus value={form.first} onChange={e => setForm({...form,first:e.target.value})}>
            <option value="">未分卷</option>{state.outline.volumes.map(volume => <option key={volume.id} value={volume.id}>{volume.name}</option>)}
          </select></label>}
          {panel.action === 'trash' && <p>「{item?.title || '未命名文章'}」会移到回收站，可以恢复。</p>}
          <div className="writing-dialog-actions"><button type="button" onClick={close}>取消</button>
            <button className={panel.action === 'trash' ? 'writing-danger' : 'writing-primary'}>{panel.action === 'trash' ? '移到回收站' : '保存'}</button></div>
        </form>}
        {panel.name === 'history' && article && <VersionHistory key={article.id} article={article}
          onKeep={() => {edit(article.id,{versions:history(article)});setNotice('当前版本已保留。');}}
          onRestore={version => {
            edit(article.id,{title:version.title,html:version.html,words:countWords(articleText(version.html)),updatedAt:Date.now(),versions:history(article)});
            setReset(value => value+1);setPanel(null);
          }} />}
        {panel.name === 'trash' && <>
          {!state.articles.some(item => item.deletedAt !== null) && <p>回收站为空。</p>}
          {state.articles.filter(item => item.deletedAt !== null).map(item => <div className="trash-row" key={item.id}>
            <span>{item.title || '未命名文章'}</span><button onClick={() => edit(item.id,{deletedAt:null})}>恢复</button>
            <button className="writing-danger" onClick={() => {
              if (form.first !== item.id) {setForm({first:item.id,second:''});setNotice('再次点击将永久删除这篇文章、历史版本和本章情节。');return;}
              store.update(current => ({...current,articles:current.articles.filter(article => article.id !== item.id),
                outline:{...current.outline,
                  chapters:current.outline.chapters.map(chapter => chapter.articleId === item.id ? {...chapter,articleId:null} : chapter),
                  beats:current.outline.beats.map(beat => beat.articleId === item.id ? {...beat,articleId:null,articleAnchor:''} : beat)},
              }));
              setForm({first:'',second:''});setNotice('');
            }}>{form.first === item.id ? '确认删除' : '永久删除'}</button>
          </div>)}
        </>}
        {panel.name === 'proof' && article && (() => {
          const suggestions = proofing(article.html);
          return suggestions.length ? <ul className="writing-analysis-list">{suggestions.map(item => <li key={item}>{item}</li>)}</ul> :
            <p>未发现常见的空格或标点问题。</p>;
        })()}
        {panel.name === 'frequency' && article && (() => {
          const words = frequentWords(article.html);
          return words.length ? <dl className="writing-stats">{words.map(([word,count]) => <div key={word}><dt>{word}</dt><dd>{count}</dd></div>)}</dl> :
            <p>暂未发现高频词。</p>;
        })()}
        {notice && <p role="status">{notice}</p>}
      </div>
    </Modal>;
  }

  const vars = {
    '--directory-width':prefs.leftWidth+'px','--reference-width':prefs.rightWidth+'px','--page-width':prefs.pageWidth+'px',
    '--manuscript-font':writingFonts[prefs.font].stack, '--manuscript-size':prefs.bodySize+'px',
    '--manuscript-line-height':prefs.lineHeight, '--manuscript-paragraph-gap':prefs.paragraphGap+'em',
  } as CSSProperties;
  const currentWords = view === 'writing' && article ? article : null;
  const tally = currentWords?.words ?? total;
  const target = currentWords ? currentWords.target : state.bookTarget;
  return <div className={`writing-app ${focus ? 'writing-focus' : ''}`} ref={root} style={vars}>
    {focus ? <div className="writing-focus-edge">
      <button className="writing-exit-focus" onClick={() => setFocus(false)}>退出专注模式 <kbd>Esc</kbd></button>
      <AmbientRadio />
      <InkSwitchButton target="setting" onSwitch={button => void onBack(button)} />
    </div> :
      <header className="writing-top module-toolbar">
        <WorkspaceHomeButton onHome={onHome} />
        <div className="writing-project" tabIndex={0}><Icon name="compass" size={19} /><strong>{world.name}</strong>
          <span className="path-tip" role="tooltip">{store.snapshot.location}</span></div>
        <div className="writing-view-switch" role="group" aria-label="写作视图">
          <button type="button" aria-pressed={view === 'writing'} aria-keyshortcuts="Control+1" title="写作 (Ctrl+1)" onClick={() => switchView('writing')}>写作</button>
          <button type="button" aria-pressed={view === 'outline'} aria-keyshortcuts="Control+2" title="全书大纲 (Ctrl+2)" onClick={() => switchView('outline')}>大纲</button>
        </div>
        <kbd className="writing-switch-hint" aria-hidden="true">Ctrl 1 / 2</kbd>
        <div className="writing-title-drag" aria-hidden="true" />
        <div className="writing-top-actions" role="group" aria-label="写作工具">
          <button type="button" title="撤销 (Ctrl+Z)" aria-label="撤销" aria-keyshortcuts="Control+Z"
            disabled={view !== 'writing' || !article} onClick={() => editor.current?.command('undo')}><Icon name="undo" size={16} /></button>
          <button type="button" title="全库检索 (Ctrl+Shift+F)" aria-label="全库检索" aria-keyshortcuts="Control+Shift+F"
            aria-haspopup="dialog" onClick={() => show('search')}><Icon name="search" size={16} /></button>
          <button type="button" title="文件" aria-label="文件" aria-haspopup="dialog" onClick={() => show('file')}><Icon name="note" size={16} /></button>
          <button type="button" title="回收站" aria-label="回收站" aria-haspopup="dialog" onClick={() => show('trash')}><Icon name="trash" size={16} /></button>
          <button type="button" title="切换主题" aria-label={`切换主题，当前为${themes[prefs.theme]}`}
            aria-haspopup="dialog" onClick={() => show('themes')}><Icon name="spark" size={16} /></button>
          <AmbientRadio />
          <InkSwitchButton target="setting" shortcut="F11" onSwitch={button => void onBack(button)} />
        </div>
        <WindowButtons className="writing-window" />
      </header>}
    <div className="writing-layout module-columns">
      {!focus && leftOpen && <div className="writing-side left module-card">
        <Directory outline={state.outline} chapters={manuscriptChapters} outlineMode={view === 'outline'}
          activeId={(view === 'outline' ? selectedChapter : writingChapter)?.id}
          activeVolume={view === 'outline' ? volumeId : writingChapter?.volumeId ?? null}
          sort={directorySort} setSort={setDirectorySort} onEdit={editOutline} onMove={move} onArticleAction={articleAction}
          onSelect={(id,volumeId) => {
            if (view === 'outline') selectOutline(id,volumeId);
            else {
              const articleId = manuscriptChapters.find(chapter => chapter.id === id)?.articleId;
              if (articleId) open(articleId);
            }
          }} />
        {separator('left')}
        {edgeToggle('left',true)}
      </div>}
      <section className="writing-center module-card" aria-label={view === 'outline' ? '章节大纲' : '稿件编辑区'}>
        {!focus && !leftOpen && edgeToggle('left',false)}
        {!focus && !rightOpen && edgeToggle('right',false)}
        {view === 'outline' && <ChapterOutline outline={state.outline} manuscriptChapters={manuscriptChapters} chapter={selectedChapter} volumeId={volumeId}
          articles={state.articles} onSelect={selectOutline} onEdit={editOutline} onBoardUpdate={updateOutline}
          onOpenArticle={(id,anchor) => anchor ? openPlotArticle(id,anchor) : open(id)} />}
        {article ? <div className="writing-editor" hidden={view === 'outline'}>
          <RichEditor ref={editor} key={article.id} article={article} worldId={world.id} reset={reset} focus={focus}
            visible={active && view === 'writing'} sourceState={sourceState} sourceError={sourceError} settingTheme={settingTheme}
            onTitle={title => changeArticle({title})}
            onProof={() => show('proof')} onFrequency={() => show('frequency')}
            onInput={(html,plain) => changeArticle({html,words:countWords(plain)},true)} onSelection={select} />
        </div> : view === 'writing' && <div className="writing-empty"><Icon name="book" size={36}/><h2>开始写作</h2><p>打开目录中的文章，或创建一篇新文章。</p>
          <button className="writing-primary" onClick={() => create()}>新建文章</button></div>}
      </section>
      {!focus && rightOpen && <div className="writing-side right module-card">{separator('right')}
        {edgeToggle('right',true)}
        {sourceError && <p className="writing-reference-error" role="status">{sourceError}</p>}
        <ReferencePane key={referenceArticle?.id ?? 'blank'} article={referenceArticle} sourceState={sourceState} settingTheme={settingTheme}
          chapterMode={view === 'outline'} onChange={changes => {if (referenceArticle) edit(referenceArticle.id,changes);}} />
      </div>}
    </div>
    {outlineEdit && <OutlineEditor edit={outlineEdit} outline={state.outline} articles={state.articles}
      onClose={() => setOutlineEdit(null)} onSaveVolume={saveVolume} onSaveChapter={saveChapter} onSaveBeat={saveBeat}
      onDelete={removeOutlineItem} onOpenArticle={(id,anchor) => anchor ? openPlotArticle(id,anchor) : open(id)} />}
    {!focus && <footer className="writing-status module-card">
      <button role="status" className={store.status === 'error' ? 'writing-danger' : ''} title={store.error || '自动保存'} disabled={store.status !== 'error'}
        onClick={() => void store.flush()}><i />{store.status === 'error' ? '保存失败 · 重试' : store.status === 'saving' ? '保存中' : '已保存'}</button>
      <button className="status-word-count" title="字数与进度" onClick={() => show('progress')}>
        {currentWords ? '当前文章' : '全书'} {tally.toLocaleString('zh-CN')}{target ? ` / ${target.toLocaleString('zh-CN')}` : ''} 字
      </button>
      <button className="status-timer" aria-label="码字计时" title="码字计时" onClick={() => show('timer')}>{timer.running || timer.paused ? clock(timer.seconds) : '计时'}</button>
      <span className="status-spacer"/>
      {view === 'writing' && <button className="status-history" disabled={!article} onClick={() => show('history')}>回滚</button>}
      <button className="status-settings" title="写作设置" onClick={() => show('settings')}>排版</button>
      <button className="status-shortcut" aria-keyshortcuts="F8" title="专注模式 (F8)" onClick={enterFocus}>专注模式 <kbd>F8</kbd></button>
    </footer>}
    <input hidden type="file" ref={importFile} accept=".txt,text/plain" onChange={async event => {
      const input=event.currentTarget, file=input.files?.[0]; input.value='';
      if (!file) return;
      if (file.size>2_000_000) {setNotice('请选择 2 MB 以内的纯文本稿件。');return;}
      try {
        const plain=await file.text(), node=document.createElement('div');
        if (!input.isConnected) return;
        for (const line of plain.split(/\r?\n/)) {const p=document.createElement('p');p.textContent=line;node.append(p);}
        create({title:file.name.replace(/\.txt$/i,'').slice(0,180),html:node.innerHTML,words:countWords(plain)});
        setPanel(null);
      } catch {setNotice('无法读取稿件。');}
    }} />
    <input hidden type="file" ref={backupInput} accept=".json,application/json" onChange={async event => {
      const input=event.currentTarget, file=input.files?.[0]; input.value='';
      if (!file) return;
      if (file.size>64*1024*1024) {setNotice('备份文件超过 64 MB。');return;}
      try {
        const backup = JSON.parse(await file.text());
        if (!input.isConnected) return;
        incoming.current = validateWritingState(backup.writing ?? backup);
        show('restore');
      } catch {setNotice('无法读取有效的写作备份。');}
    }} />
    {dialog()}
  </div>;
}
