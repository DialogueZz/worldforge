import { useMemo, useState } from 'react';
import type { Article, ArticleVersion } from '../../../electron/writing-model';
import { articleText } from './text';

type Change = { before?: string; after?: string };

function compareParagraphs(before: string[], after: string[], limit: number) {
  let start = 0, oldEnd = before.length, newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
  const rows = oldEnd - start, columns = newEnd - start;
  const stride = columns + 1;
  const changes: Change[] = [];
  let total = 0;
  const append = (oldStart: number, oldStop: number, newStart: number, newStop: number) => {
    const length = Math.max(oldStop - oldStart, newStop - newStart);
    total += length;
    for (let i = 0; i < length && changes.length < limit; i++) {
      changes.push({ before: oldStart + i < oldStop ? before[oldStart + i] : undefined,
        after: newStart + i < newStop ? after[newStart + i] : undefined });
    }
  };

  // Bound the cost for imported manuscripts with very large, completely changed sections.
  const approximate = rows > 0 && columns > 0 && (rows + 1) * stride > 1_000_000;
  if (approximate || !rows || !columns) {
    append(start, oldEnd, start, newEnd);
    return { changes, approximate, total };
  }

  const lengths = new Uint32Array((rows + 1) * stride);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const index = i * stride + j;
      lengths[index] = before[start + i] === after[start + j] ? 1 + lengths[index + stride + 1]
        : Math.max(lengths[index + stride], lengths[index + 1]);
    }
  }
  let i = 0, j = 0, oldStart = start, newStart = start;
  while (i < rows && j < columns) {
    if (before[start + i] === after[start + j]) {
      append(oldStart, start + i, newStart, start + j);
      oldStart = start + ++i;
      newStart = start + ++j;
    } else if (lengths[(i + 1) * stride + j] >= lengths[i * stride + j + 1]) i++;
    else j++;
  }
  append(oldStart, oldEnd, newStart, newEnd);
  return { changes, approximate, total };
}

const versionLabel = (version: ArticleVersion) => `${new Date(version.time).toLocaleString('zh-CN')} · ${version.title || '未命名文章'}`;
const paragraphs = (text: string) => text ? text.split('\n') : [];

export default function VersionHistory({ article, onKeep, onRestore }: {
  article: Article;
  onKeep(): void;
  onRestore(version: ArticleVersion): void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [limit, setLimit] = useState(50);
  const version = selected === null ? undefined : article.versions[selected];
  const currentParagraphs = useMemo(() => paragraphs(articleText(article.html)), [article.html]);
  const oldParagraphs = useMemo(() => version ? paragraphs(articleText(version.html)) : null, [version]);
  const diff = useMemo(() => oldParagraphs ? compareParagraphs(oldParagraphs, currentParagraphs, limit) : null,
    [oldParagraphs, currentParagraphs, limit]);

  return <>
    <button type="button" onClick={() => { setSelected(null); onKeep(); }}>保留当前版本</button>
    {!article.versions.length ? <p className="writing-muted">暂无历史版本。编辑时会自动记录。</p> :
      <label>历史版本<select data-initial-focus value={selected ?? ''} onChange={e => {
        setSelected(e.target.value === '' ? null : Number(e.target.value)); setLimit(50);
      }}>
        <option value="">选择要比较的版本</option>
        {article.versions.map((item, index) => <option key={index} value={index}>{versionLabel(item)}</option>)}
      </select></label>}
    {diff && version && <section className="version-comparison" aria-label="版本差异">
      <p className="writing-muted">从所选历史版本到当前稿件的变化。恢复前会保留当前稿件。</p>
      {version.title !== article.title && <div className="version-change">
        <h3>标题已改写</h3><p><strong>历史</strong> {version.title || '未命名文章'}</p><p><strong>当前</strong> {article.title || '未命名文章'}</p>
      </div>}
      {!diff.changes.length && <p>{version.html === article.html ? '正文一致。' : '正文文字一致，格式、图片或引用来源有变化。'}</p>}
      {diff.approximate && <p className="writing-muted">改动范围较大，以下按段落顺序对照。</p>}
      {!!diff.changes.length && <ol className="version-changes" aria-label="正文改动">
        {diff.changes.map(({ before, after }, index) => <li key={index} className="version-change">
          <h3>{before === undefined ? '新增段落' : after === undefined ? '删除段落' : '改写段落'}</h3>
          {before !== undefined && <p data-version="before"><strong>历史</strong><span>{before || '空行'}</span></p>}
          {after !== undefined && <p data-version="after"><strong>当前</strong><span>{after || '空行'}</span></p>}
        </li>)}
      </ol>}
      {limit < diff.total && <button type="button" onClick={() => setLimit(value => value + 50)}>显示更多差异（剩余 {diff.total - limit} 段）</button>}
      <div className="writing-dialog-actions"><button className="writing-primary" type="button" onClick={() => onRestore(version)}>恢复所选版本</button></div>
    </section>}
  </>;
}
