export const writingThemes = ['ivory-ink', 'cream-burgundy', 'red-graphite', 'mist-blue', 'moss-green', 'graphite-gold', 'midnight-blue'] as const;
export type WritingTheme = typeof writingThemes[number];

export interface ArticleVersion { title: string; html: string; time: number }
export interface WritingReference { id: string; sourceId: string | null; title: string; text: string; collapsed?: boolean; groupId?: string }
export interface ReferenceGroup { id: string; name: string }
export const referenceGroupLimit = 100;
export interface Article {
  id: string;
  title: string;
  html: string;
  groupId: string | null;
  words: number;
  target: number | null;
  excluded: boolean;
  updatedAt: number;
  deletedAt: number | null;
  versions: ArticleVersion[];
  references: WritingReference[];
  referenceGroups: ReferenceGroup[];
}
export interface ArticleGroup { id: string; name: string; parentId: string | null; collapsed: boolean }
export const plotColors = ['burgundy', 'green', 'blue', 'amber', 'violet', 'teal',
  'russet', 'indigo', 'olive', 'rose', 'slate', 'plum', 'bronze', 'pine'] as const;
export const plotStatuses = { planned: '构思', draft: '初稿', revised: '修改中', final: '定稿' } as const;
export const plotLineKinds = { main: '主线', side: '支线', hidden: '暗线' } as const;
export const plotLineLimit = 32;
export const plotBeatLimit = 4000;
export const plotChapterLimit = 5000;
export const plotActLimit = 40;
export const chapterStatuses = { planned: '大纲', writing: '写作中', written: '已写' } as const;
export interface PlotChapter {
  id: string; title: string; actId: string | null; volumeId: string | null; articleId: string | null;
  synopsis: string; status: keyof typeof chapterStatuses;
}
export const plotVolumeLimit = 1100;
export interface PlotVolume { id: string; name: string }
export interface PlotAct { id: string; name: string }
export interface PlotLine { id: string; name: string; color: typeof plotColors[number]; hidden: boolean; kind: keyof typeof plotLineKinds }
export interface PlotBeat {
  id: string;
  chapterId: string;
  lineId: string;
  title: string;
  synopsis: string;
  status: keyof typeof plotStatuses;
  pov: string;
  date: string | null;
  relatedLineIds: string[];
  people: string;
  place: string;
  articleId: string | null;
  articleAnchor: string;
}
export interface WritingOutline {
  chapters: PlotChapter[]; volumes: PlotVolume[]; acts: PlotAct[]; lines: PlotLine[]; beats: PlotBeat[];
  showActs: boolean; compact: boolean; sharedVolumes: boolean;
}
export interface WritingState {
  articles: Article[];
  groups: ArticleGroup[];
  openIds: string[];
  activeId: string | null;
  bookTarget: number | null;
  dailyTarget: number | null;
  daily: Record<string, number>;
  outline: WritingOutline;
}
export interface WritingSnapshot { revision: number; state: WritingState; location: string }
const defaultActs = (): PlotAct[] => [
  { id: 'act-opening', name: '第一幕 · 铺垫' },
  { id: 'act-middle', name: '第二幕 · 对抗' },
  { id: 'act-ending', name: '第三幕 · 解决' },
];
const blankOutline = (): WritingOutline => ({
  lines: [{ id: 'outline-main', name: '主线', color: 'burgundy', hidden: false, kind: 'main' }],
  chapters: [], volumes: [], acts: defaultActs(), beats: [], showActs: false, compact: false, sharedVolumes:true,
});
export function makePlotChapter(id: string, title: string, articleId: string | null = null): PlotChapter {
  return { id, title, articleId, actId:null, volumeId:null, synopsis:'', status:'planned' };
}

export function syncOutlineArticles(outline: WritingOutline, articles: Article[]): WritingOutline {
  const byId = new Map(articles.map(article => [article.id,article]));
  const linked = new Set<string>();
  let changed = false;
  const chapters = outline.chapters.flatMap(chapter => {
    const article = chapter.articleId ? byId.get(chapter.articleId) : undefined;
    if (!article) {
      changed = true;
      return [];
    }
    linked.add(article.id);
    if (chapter.title === article.title) return [chapter];
    changed = true;
    return [{...chapter,title:article.title}];
  });
  const retained = new Set(chapters.map(chapter => chapter.id));
  const ids = new Set(outline.chapters.map(chapter => chapter.id));
  let suffix = 0;
  for (const article of articles) {
    if (linked.has(article.id)) continue;
    let chapterId = article.id;
    while (ids.has(chapterId)) chapterId = `chapter-${suffix++}`;
    chapters.push(makePlotChapter(chapterId,article.title,article.id));
    ids.add(chapterId);
    changed = true;
  }
  return changed ? {...outline,chapters,beats:outline.beats.filter(beat => retained.has(beat.chapterId))} : outline;
}

function migrateWritingVolumes(outline:WritingOutline,articles:Article[],groups:Map<string,ArticleGroup>):WritingOutline {
  const groupForArticle = new Map(articles.map(article => [article.id,article.groupId]));
  const volumes = [...outline.volumes];
  const ids = new Set(volumes.map(volume => volume.id));
  const byName = new Map(volumes.map(volume => [volume.name,volume.id]));
  const volumeForGroup = new Map<string,string>();
  const groupsWithChapters = new Set(outline.chapters.filter(chapter => chapter.volumeId === null)
    .map(chapter => groupForArticle.get(chapter.articleId ?? '')));
  let suffix = 0;
  for (const group of groups.values()) {
    if (!groupsWithChapters.has(group.id)) continue;
    const path = [group.name];
    for (let parent = group.parentId; parent; parent = groups.get(parent)!.parentId) path.unshift(groups.get(parent)!.name);
    const name = path.filter(Boolean).join(' / ').slice(0,180) || '未命名卷';
    let id = byName.get(name);
    if (!id) {
      if (volumes.length >= plotVolumeLimit) continue;
      id = group.id;
      while (ids.has(id)) id = `legacy-volume-${suffix++}`;
      volumes.push({id,name});
      ids.add(id);
      byName.set(name,id);
    }
    volumeForGroup.set(group.id,id);
  }
  return {...outline,sharedVolumes:true,volumes,chapters:outline.chapters.map(chapter => {
    const group = groupForArticle.get(chapter.articleId ?? '');
    const volumeId = chapter.volumeId ?? (group ? volumeForGroup.get(group) ?? null : null);
    return volumeId === chapter.volumeId ? chapter : {...chapter,volumeId};
  })};
}
export const blankWritingState = (): WritingState => ({
  articles: [], groups: [], openIds: [], activeId: null, bookTarget: null, dailyTarget: null, daily: {}, outline: blankOutline(),
});

export function isPlotDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function validateWritingState(value: unknown): WritingState {
  if (!value || typeof value !== 'object') throw new Error('无效的写作存档');
  const data = value as WritingState;
  const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
  const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  const title = (v: unknown): v is string => typeof v === 'string' && v.length <= 180;
  const html = (v: unknown): v is string => typeof v === 'string' && v.length <= 8_000_000;
  const goal = (v: unknown): v is number | null => v === null || count(v);
  const fail = () => { throw new Error('写作存档包含无效内容'); };
  if (!Array.isArray(data.articles) || data.articles.length > 5000 || !Array.isArray(data.groups) ||
      data.groups.length > 1000 || !Array.isArray(data.openIds) || !goal(data.bookTarget) || !goal(data.dailyTarget) ||
      !data.daily || typeof data.daily !== 'object' || Array.isArray(data.daily)) fail();
  const groups = new Map<string, ArticleGroup>();
  for (const group of data.groups) {
    if (!group || !id(group.id) || groups.has(group.id) || !title(group.name) ||
        (group.parentId !== null && !id(group.parentId)) || typeof group.collapsed !== 'boolean') fail();
    groups.set(group.id, { id: group.id, name: group.name, parentId: group.parentId, collapsed: group.collapsed });
  }
  for (const group of groups.values()) {
    let parentId = group.parentId;
    const seen = new Set([group.id]);
    while (parentId !== null) {
      if (seen.has(parentId) || !groups.has(parentId) || seen.size >= 80) fail();
      seen.add(parentId);
      parentId = groups.get(parentId)!.parentId;
    }
  }
  const ids = new Set<string>();
  const visible = new Set<string>();
  const articles = data.articles.map(article => {
    if (!article || !id(article.id) || ids.has(article.id) || !title(article.title) || !html(article.html) ||
        (article.groupId !== null && !groups.has(article.groupId)) || !count(article.words) ||
        !goal(article.target) || !count(article.updatedAt) || !goal(article.deletedAt) ||
        typeof article.excluded !== 'boolean' || !Array.isArray(article.versions) || article.versions.length > 20) fail();
    ids.add(article.id);
    if (article.deletedAt === null) visible.add(article.id);
    const references = article.references ?? [];
    if (!Array.isArray(references) || references.length > 200) fail();
    const groupSource = article.referenceGroups === undefined ? [] : article.referenceGroups;
    if (!Array.isArray(groupSource) || groupSource.length > referenceGroupLimit) fail();
    const groupIds = new Set<string>();
    const referenceGroups = groupSource.map(group => {
      if (!group || !id(group.id) || groupIds.has(group.id) || !title(group.name) || !group.name.trim()) fail();
      groupIds.add(group.id);
      return { id:group.id, name:group.name };
    });
    const referenceIds = new Set<string>();
    for (const reference of references) {
      if (!reference || !id(reference.id) || referenceIds.has(reference.id) ||
          (reference.sourceId !== null && (typeof reference.sourceId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(reference.sourceId))) || !title(reference.title) ||
          typeof reference.text !== 'string' || reference.text.length > 200_000 ||
          (reference.collapsed !== undefined && typeof reference.collapsed !== 'boolean') ||
          (reference.groupId !== undefined && !groupIds.has(reference.groupId))) fail();
      referenceIds.add(reference.id);
    }
    return {
      id: article.id, title: article.title, html: article.html, words: article.words, groupId: article.groupId,
      target: article.target, excluded: article.excluded, updatedAt: article.updatedAt, deletedAt: article.deletedAt,
      referenceGroups,
      references: references.map(({id,sourceId,title,text,collapsed,groupId}) => ({
        id,sourceId,title,text,...(collapsed ? {collapsed:true} : {}),...(groupId ? {groupId} : {}),
      })),
      versions: article.versions.map(version => {
        if (!version || !title(version.title) || !html(version.html) || !count(version.time)) fail();
        return { title: version.title, html: version.html, time: version.time };
      }),
    };
  });
  const daily = Object.fromEntries(Object.entries(data.daily).map(([key, total]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !count(total)) fail();
    return [key, total];
  }));
  let outline = blankOutline();
  if (data.outline !== undefined) {
    const { chapters, volumes, acts, lines, beats, showActs, compact, sharedVolumes = false } = data.outline ?? fail();
    if (!Array.isArray(lines) || lines.length > plotLineLimit || !Array.isArray(beats) || beats.length > plotBeatLimit ||
        typeof showActs !== 'boolean' || typeof compact !== 'boolean' || typeof sharedVolumes !== 'boolean') fail();
    const lineIds = new Set<string>();
    const validatedLines = lines.map((line, index) => {
      if (!line || !id(line.id) || lineIds.has(line.id) || !title(line.name) || !line.name.trim() ||
          !plotColors.includes(line.color) || typeof line.hidden !== 'boolean') fail();
      lineIds.add(line.id);
      const kind = line.kind === undefined ? (index === 0 ? 'main' : 'side') : line.kind;
      if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(plotLineKinds, kind)) fail();
      return { id: line.id, name: line.name, color: line.color, hidden: line.hidden, kind };
    });
    const legacyChapterIds = new Set(beats.map(beat => beat?.chapterId));
    // Earlier versions used manuscript IDs as chapter IDs. Copy the chapter
    // list once and keep the IDs so existing beats stay in their columns.
    const chapterSource: (Pick<PlotChapter,'id'|'title'> & Partial<PlotChapter>)[] = chapters === undefined ? articles
      .filter(article => article.deletedAt === null || legacyChapterIds.has(article.id))
      .map(({id,title}) => ({id,title})) : chapters;
    if (!Array.isArray(chapterSource) || chapterSource.length > plotChapterLimit) fail();
    const actSource = acts === undefined ? defaultActs() : acts;
    if (!Array.isArray(actSource) || actSource.length > plotActLimit) fail();
    const actIds = new Set<string>();
    const validatedActs = actSource.map(act => {
      if (!act || !id(act.id) || actIds.has(act.id) || !title(act.name) || !act.name.trim()) fail();
      actIds.add(act.id);
      return { id:act.id, name:act.name };
    });
    const openingEnd = Math.max(1, Math.round(chapterSource.length / 4));
    const middleEnd = Math.max(openingEnd + 1, Math.min(chapterSource.length - 1, Math.round(chapterSource.length * .75)));
    const chapterIds = new Set<string>();
    const volumeSource = volumes === undefined ? [] : volumes;
    if (!Array.isArray(volumeSource) || volumeSource.length > plotVolumeLimit) fail();
    const volumeIds = new Set<string>();
    const validatedVolumes = volumeSource.map(volume => {
      if (!volume || !id(volume.id) || volumeIds.has(volume.id) || !title(volume.name) || !volume.name.trim()) fail();
      volumeIds.add(volume.id);
      return { id:volume.id, name:volume.name };
    });
    const linked = new Set<string>();
    const validatedChapters = chapterSource.map((chapter,index) => {
      if (!chapter || !id(chapter.id) || chapterIds.has(chapter.id) || !title(chapter.title)) fail();
      const actId = acts === undefined ? validatedActs[index < openingEnd ? 0 : index < middleEnd ? 1 : 2].id : chapter.actId;
      if (actId !== null && (!id(actId) || !actIds.has(actId))) fail();
      const { volumeId = null, articleId: sourceArticleId = null, synopsis = '', status = 'planned' } = chapter;
      const articleId = sourceArticleId && ids.has(sourceArticleId) ? sourceArticleId : null;
      if ((volumeId !== null && !volumeIds.has(volumeId)) ||
          (sourceArticleId !== null && !id(sourceArticleId)) || (articleId !== null && linked.has(articleId)) ||
          typeof synopsis !== 'string' || synopsis.length > 4000 ||
          typeof status !== 'string' || !Object.prototype.hasOwnProperty.call(chapterStatuses,status)) fail();
      if (articleId !== null) linked.add(articleId);
      chapterIds.add(chapter.id);
      return { id: chapter.id, title: chapter.title, actId: actId as string | null, volumeId, articleId, synopsis, status };
    });
    const beatIds = new Set<string>();
    const validatedBeats = beats.map(beat => {
      if (!beat || !id(beat.id) || beatIds.has(beat.id) || !lineIds.has(beat.lineId) || !chapterIds.has(beat.chapterId) ||
          !title(beat.title) || typeof beat.synopsis !== 'string' || beat.synopsis.length > 4000 ||
          typeof beat.status !== 'string' || !Object.prototype.hasOwnProperty.call(plotStatuses, beat.status) || !title(beat.pov)) fail();
      beatIds.add(beat.id);
      const { date = null, relatedLineIds = [], people = '', place = '', articleId = null, articleAnchor = '' } = beat;
      if ((date !== null && !isPlotDate(date)) || !Array.isArray(relatedLineIds) || relatedLineIds.length > plotLineLimit ||
          relatedLineIds.some(line => !id(line) || !lineIds.has(line)) || !title(people) || !title(place) || !title(articleAnchor) ||
          (articleId !== null && (!id(articleId) || !ids.has(articleId)))) fail();
      return { id: beat.id, chapterId: beat.chapterId, lineId: beat.lineId, title: beat.title, synopsis: beat.synopsis, status: beat.status, pov: beat.pov,
        date, relatedLineIds: [...new Set(relatedLineIds)].filter(line => line !== beat.lineId), people, place, articleId, articleAnchor };
    });
    outline = { chapters: validatedChapters, volumes:validatedVolumes, acts: validatedActs, lines: validatedLines, beats: validatedBeats, showActs, compact, sharedVolumes };
  }
  if (data.outline?.volumes === undefined) {
    const linked = new Set(outline.chapters.flatMap(chapter => chapter.articleId ? [chapter.articleId] : []));
    const beatArticles = new Map<string, Set<string>>();
    for (const beat of outline.beats) {
      if (!beat.articleId) continue;
      const matches = beatArticles.get(beat.chapterId) ?? new Set<string>();
      matches.add(beat.articleId);
      beatArticles.set(beat.chapterId,matches);
    }
    for (const chapter of outline.chapters) {
      if (!chapter.articleId && ids.has(chapter.id) && !linked.has(chapter.id)) {
        chapter.articleId = chapter.id;
        linked.add(chapter.id);
      }
    }
    for (const chapter of outline.chapters) {
      const matches = beatArticles.get(chapter.id);
      const [articleId] = matches ?? [];
      if (!chapter.articleId && matches?.size === 1 && !linked.has(articleId)) {
        chapter.articleId = articleId;
        linked.add(articleId);
      }
    }
    const byTitle = new Map<string,Article|null>();
    const chapterTitleCounts = new Map<string,number>();
    for (const article of articles) {
      const title = article.title.trim();
      if (title && article.deletedAt === null && !linked.has(article.id)) byTitle.set(title,byTitle.has(title) ? null : article);
    }
    for (const chapter of outline.chapters) {
      const title = chapter.title.trim();
      if (!chapter.articleId && title) chapterTitleCounts.set(title,(chapterTitleCounts.get(title) ?? 0) + 1);
    }
    for (const chapter of outline.chapters) {
      const title = chapter.title.trim();
      const article = byTitle.get(title);
      if (!chapter.articleId && article && chapterTitleCounts.get(title) === 1) {
        chapter.articleId = article.id;
        linked.add(article.id);
      }
    }
  }
  outline = syncOutlineArticles(outline,articles);
  if (!data.outline?.sharedVolumes) outline = migrateWritingVolumes(outline,articles,groups);
  const openIds = [...new Set(data.openIds)].filter(id => visible.has(id));
  return { articles, groups: [...groups.values()], openIds, activeId: openIds.includes(data.activeId ?? '') ? data.activeId : openIds[0] ?? null,
    bookTarget: data.bookTarget, dailyTarget: data.dailyTarget, daily, outline };
}
