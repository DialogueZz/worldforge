import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Article } from '../../../electron/writing-model';
import { Icon, Modal } from '../../ui';
import type { CardPreviewState, SettingCard } from '../workbench/editors.js';
import SettingCardDialog, { type CardOrigin } from './SettingCardDialog';
import SettingCardPicker from './SettingCardPicker';
import { articleMatches, articleText, escapeMarkup, readArticleText, safeLink, sanitizeArticle } from './text';
import { usePaperPosition } from './usePaperPosition';

export interface EditorHandle {
  command(name: string, value?: string): void;
  locate(text: string, occurrence?: number): boolean;
  replace(text: string, replacement: string): boolean;
}
type Dialog = 'link' | 'table' | 'find' | 'polish';
const headingSelector = 'h2, h3';
const quoteButton = 'button[data-quote-source-button]';
type Heading = { text: string; level: string };

function directChild(editor: HTMLElement, node: Node) {
  while (node.parentNode && node.parentNode !== editor) node = node.parentNode;
  return node.parentNode === editor ? node : null;
}

function spansOrdinaryParagraphs(editor: HTMLElement, range: Range) {
  const first = range.startContainer === editor ? editor.childNodes[range.startOffset] : directChild(editor, range.startContainer);
  const last = range.endContainer === editor ? editor.childNodes[range.endOffset - 1] : directChild(editor, range.endContainer);
  if (!first || !last || first === last || range.collapsed) return false;
  for (let node: Node | null = first; node; node = node.nextSibling) {
    if (node.nodeType !== Node.TEXT_NODE && !(node instanceof HTMLElement && node.matches('p, div') &&
        !node.querySelector('blockquote, ul, ol, table'))) return false;
    if (node === last) return true;
  }
  return false;
}

function enclosingQuote(node: Node | null) {
  const element = node instanceof HTMLElement ? node : node?.parentElement;
  const quote = element?.closest('blockquote');
  // Chromium also uses blockquote for the separate indentation command.
  return quote && !quote.style.marginLeft ? quote : null;
}

function quoteAt(range: Range | null) {
  if (!range) return null;
  const quote = enclosingQuote(range.startContainer);
  return quote?.contains(range.endContainer) ? quote : null;
}

function isEmptyQuoteLine(element: HTMLElement) {
  return !Array.from(element.childNodes).some(node =>
    !(node instanceof Element && node.matches(quoteButton)) && node.textContent?.trim()) && !element.querySelector('img, hr, table, ul, ol');
}

function removeQuote(quote: HTMLQuoteElement, selection: Selection) {
  quote.querySelector(quoteButton)?.remove();
  const range = document.createRange();
  range.selectNodeContents(quote);
  selection.removeAllRanges();
  selection.addRange(range);
  if (quote.querySelector('ul, ol, table, blockquote')) {
    // Native outdent also changes list levels. Unwrap the quote and keep its blocks intact.
    const children = Array.from(quote.childNodes);
    quote.replaceWith(...children);
    if (children.length) {
      range.setStartBefore(children[0]);
      range.setEndAfter(children[children.length - 1]);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return;
  }
  if (quote.querySelector(':scope > :is(p, div, h2, h3, pre)')) document.execCommand('outdent');
  else document.execCommand('formatBlock', false, 'p');
}

export const RichEditor = forwardRef<EditorHandle, {
  article: Article;
  worldId: number;
  reset: number;
  focus: boolean;
  visible: boolean;
  sourceState: CardPreviewState;
  sourceError: string;
  settingTheme: string;
  onTitle(title: string): void;
  onProof(): void;
  onFrequency(): void;
  onInput(html: string, plain: string): void;
  onSelection(value: string): void;
}>(({ article, worldId, reset, focus, visible, sourceState, sourceError, settingTheme, onTitle, onProof, onFrequency, onInput, onSelection }, ref) => {
  const content = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const storedRange = useRef<Range | null>(null);
  const sources = useMemo(() => new Map(sourceState.docs.filter((doc): doc is SettingCard => doc.kind === 'card')
    .map(card => [card.id, card])), [sourceState]);
  const wrappingQuote = useRef(false);
  const lastSelection = useRef('');
  const image = useRef<HTMLInputElement>(null);
  const initial = useRef(article.html);
  initial.current = article.html;
  const [bubble, setBubble] = useState<{ left: number; top: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [field, setField] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [outline, setOutline] = useState(false);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<HTMLQuoteElement | null>(null);
  const [sourceQuote, setSourceQuote] = useState<HTMLQuoteElement | null>(null);
  const [preview, setPreview] = useState<CardOrigin | null>(null);
  const closePreview = useCallback(() => setPreview(null), []);

  function refreshHeadings(editor: HTMLElement) {
    const next = Array.from(editor.querySelectorAll(headingSelector), node => ({
      text: node.textContent?.trim() || '空白标题', level: node.tagName,
    }));
    setHeadings(previous => previous.length === next.length && previous.every((item, index) =>
      item.text === next[index].text && item.level === next[index].level) ? previous : next);
  }

  const decorateQuotes = useCallback((editor: HTMLElement) => {
    editor.querySelectorAll<HTMLButtonElement>(quoteButton).forEach(button => {
      if (!button.parentElement?.matches('blockquote[data-quote-source]') || button.parentElement.firstChild !== button) button.remove();
    });
    editor.querySelectorAll<HTMLElement>('blockquote[data-quote-source]').forEach(quote => {
      const source = sources.get(quote.dataset.quoteSource ?? '');
      const label = source?.title || (source ? '未命名设定' : '原设定不可用');
      let button = quote.querySelector<HTMLButtonElement>(`:scope > ${quoteButton}`);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.contentEditable = 'false';
        button.setAttribute('data-quote-source-button', '');
        button.setAttribute('aria-haspopup', 'dialog');
        quote.prepend(button);
      }
      if (button.textContent !== `来源 · ${label}`) button.textContent = `来源 · ${label}`;
      button.title = label;
    });
  }, [sources]);

  function reconcile() {
    const editor = content.current;
    if (!editor) return;
    decorateQuotes(editor);
    refreshHeadings(editor);
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range && editor.contains(range.commonAncestorContainer)) setSelectedQuote(quoteAt(range));
    else if (selectedQuote && !editor.contains(selectedQuote)) setSelectedQuote(null);
    const html = sanitizeArticle(editor.innerHTML);
    onInput(html, articleText(html));
  }

  function editorInput(event: FormEvent<HTMLDivElement>) {
    const input = event.nativeEvent as InputEvent;
    if (wrappingQuote.current || input.isComposing) return;
    if (input.inputType === 'insertParagraph') {
      const quote = enclosingQuote(window.getSelection()?.anchorNode ?? null);
      // Enter can clone the quote's attributes when it creates a new empty block.
      if (quote?.dataset.quoteSource && !quote.querySelector(quoteButton) && isEmptyQuoteLine(quote)) {
        quote.removeAttribute('data-quote-source');
      }
    }
    reconcile();
  }

  function changeQuoteSource(card?: SettingCard) {
    if (!sourceQuote || !content.current?.contains(sourceQuote)) return setSourceQuote(null);
    if (card) sourceQuote.dataset.quoteSource = card.id;
    else sourceQuote.removeAttribute('data-quote-source');
    setSourceQuote(null);
    reconcile();
  }

  function goToHeading(index: number) {
    const editor = content.current, scroller = paper.current;
    const heading = editor?.querySelectorAll(headingSelector)[index];
    if (!editor || !heading || !scroller) return;
    setOutline(false);
    editor.focus({ preventScroll: true });
    window.getSelection()?.collapse(heading, 0);
    requestAnimationFrame(() => {
      if (scroller.isConnected && heading.isConnected) scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 18;
    });
  }

  function command(name: string, value?: string) {
    const editor = content.current;
    if (!editor) return;
    const selection = window.getSelection();
    const liveRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const range = liveRange && document.activeElement === editor && editor.contains(liveRange.commonAncestorContainer)
      ? liveRange.cloneRange() : storedRange.current;
    editor.focus();
    if (range && editor.contains(range.commonAncestorContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    const activeRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const quote = name === 'formatBlock' && (value === 'blockquote' || value === 'p') ? quoteAt(activeRange) : null;
    if (quote && selection && editor.contains(quote)) {
      removeQuote(quote, selection);
    } else if (name === 'formatBlock' && value === 'blockquote' && activeRange && spansOrdinaryParagraphs(editor, activeRange)) {
      // formatBlock merges selected paragraphs and can drop blank ones. The native
      // wrapper command keeps the paragraphs and records the edit in the undo stack.
      const existingQuotes = new Set(Array.from(editor.querySelectorAll('blockquote')));
      wrappingQuote.current = true;
      try {
        if (document.execCommand('indent')) {
          editor.querySelectorAll('blockquote').forEach(quote => {
            if (!existingQuotes.has(quote)) quote.removeAttribute('style');
          });
        } else document.execCommand(name, false, value);
      } finally {
        wrappingQuote.current = false;
      }
    } else document.execCommand(name, false, value);
    reconcile();
  }

  function exitEmptyQuote(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !selection.anchorNode) return;
    const quote = enclosingQuote(selection.anchorNode);
    if (!quote || !event.currentTarget.contains(quote)) return;
    const line = directChild(quote, selection.anchorNode);
    if (line instanceof HTMLElement && line.matches('p, div') && !line.nextSibling && isEmptyQuoteLine(line)) {
      if (document.execCommand('outdent')) event.preventDefault();
    } else if (isEmptyQuoteLine(quote)) {
      quote.querySelector(quoteButton)?.remove();
      if (document.execCommand('formatBlock', false, 'p')) event.preventDefault();
    }
  }

  function locate(text: string, occurrence = 0) {
    if (!text || !content.current) return false;
    const editor = content.current;
    const nodes: { node: Node; start: number; end: number }[] = [];
    const plain = readArticleText(editor, (node, start, end) => nodes.push({ node, start, end }));
    const matches = articleMatches(plain, text);
    for (let i = 0; i < occurrence; i++) if (matches.next().done) return false;
    const match = matches.next().value;
    if (!match) return false;
    const index = match.index, end = index + match[0].length;
    const locateOffset = (offset: number) => nodes.find(item => item.start <= offset && offset < item.end);
    const first = locateOffset(index), last = locateOffset(end - 1);
    if (!first || !last) return false;
    editor.focus({ preventScroll: true });
    const selection = window.getSelection(), range = document.createRange();
    range.setStart(first.node, index - first.start);
    range.setEnd(last.node, end - last.start);
    selection?.removeAllRanges();
    selection?.addRange(range);
    storedRange.current = range.cloneRange();
    first.node.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
    return true;
  }

  useImperativeHandle(ref, () => ({
    command, locate,
    replace(term, replacement) {
      if (!locate(term)) return false;
      command(replacement ? 'insertText' : 'delete', replacement);
      return true;
    },
  }));

  useLayoutEffect(() => {
    const editor = content.current;
    if (editor) {
      editor.innerHTML = sanitizeArticle(initial.current);
      refreshHeadings(editor);
    }
    storedRange.current = null;
    lastSelection.current = '';
    setBubble(null);
    setSelectedQuote(null);
    setSourceQuote(null);
    setPreview(null);
    onSelection('');
  }, [reset]);
  useLayoutEffect(() => {
    if (content.current) decorateQuotes(content.current);
  }, [decorateQuotes, reset]);
  usePaperPosition(paper, worldId, article.id, visible);

  useEffect(() => {
    function selectionChanged() {
      const selection = window.getSelection();
      const editor = content.current;
      if (!selection?.rangeCount || !editor?.contains(selection.getRangeAt(0).commonAncestorContainer)) {
        setBubble(null);
        return;
      }
      const range = selection.getRangeAt(0);
      storedRange.current = range.cloneRange();
      setSelectedQuote(quoteAt(range));
      const text = selection.toString().trim();
      if (text !== lastSelection.current) {
        lastSelection.current = text;
        onSelection(text);
      }
      if (!text || dialog || sourceQuote || preview) return setBubble(null);
      const frame = editor.closest<HTMLElement>('.writing-center');
      if (!frame) return setBubble(null);
      const rect = range.getBoundingClientRect();
      const bounds = frame.getBoundingClientRect();
      if (rect.bottom < bounds.top + 32 || rect.top > bounds.bottom) return setBubble(null);
      const inset = Math.min(150, frame.clientWidth / 2);
      setBubble({
        left: Math.min(frame.clientWidth - inset, Math.max(inset, rect.left + rect.width / 2 - bounds.left)),
        top: Math.max(44, rect.top - bounds.top - 8),
      });
    }
    document.addEventListener('selectionchange', selectionChanged);
    document.addEventListener('scroll', selectionChanged, true);
    return () => {
      document.removeEventListener('selectionchange', selectionChanged);
      document.removeEventListener('scroll', selectionChanged, true);
    };
  }, [dialog, onSelection, sourceQuote, preview]);

  function open(next: Dialog) {
    setMore(false);
    setError('');
    setField(next === 'table' ? '3' : next === 'polish' ? storedRange.current?.toString() || '' : '');
    setSecond(next === 'table' ? '3' : '');
    setDialog(next);
    setBubble(null);
  }

  function submit() {
    let apply: (() => void) | undefined;
    if (dialog === 'link') {
      const url = safeLink(field);
      if (!url) return setError('请输入 http、https 或 mailto 链接。');
      apply = () => {
        if (storedRange.current && !storedRange.current.collapsed) command('createLink', url);
        else command('insertHTML', `<a href="${escapeMarkup(url)}">${escapeMarkup(second.trim() || url)}</a>`);
      };
    }
    if (dialog === 'table') {
      const rows = Number(field), columns = Number(second);
      if (![rows, columns].every(value => Number.isInteger(value) && value >= 1 && value <= 12)) return setError('行列数须为 1 到 12。');
      apply = () => command('insertHTML', '<table><tbody>' + '<tr>' + '<td><br></td>'.repeat(columns) + '</tr>' +
        ('<tr>' + '<td><br></td>'.repeat(columns) + '</tr>').repeat(rows - 1) + '</tbody></table><p><br></p>');
    }
    if (dialog === 'find') {
      setDialog(null);
      requestAnimationFrame(() => { if (locate(field) && second) command('insertText', second); });
      return;
    }
    if (dialog === 'polish' && field.trim()) apply = () => command('insertText', field);
    setDialog(null);
    if (apply) requestAnimationFrame(apply);
  }

  const iconButton = (glyph: string, label: string, action: () => void, pressed?: boolean) =>
    <button type="button" className="write-icon format-button" aria-label={label} title={label} aria-pressed={pressed}
      onMouseDown={e => e.preventDefault()} onClick={action}>{glyph}</button>;
  const formatQuote = () => iconButton('❞', selectedQuote ? '取消引用' : '引用', () => command('formatBlock', 'blockquote'), Boolean(selectedQuote));
  const secondaryTools = <>
    {iconButton('↶','撤销 (Ctrl+Z)',() => command('undo'))}{iconButton('↷','重做 (Ctrl+Y)',() => command('redo'))}
    {iconButton('U̲','下划线 (Ctrl+U)',() => command('underline'))}{iconButton('S̶','删除线',() => command('strikeThrough'))}
    <label title="文字颜色" className="format-color"><span aria-hidden="true">A</span><input type="color" aria-label="文字颜色" defaultValue="#6e56cf"
      onChange={e => command('foreColor',e.target.value)} /></label>
    {iconButton('☷','无序列表',() => command('insertUnorderedList'))}{iconButton('≡','有序列表',() => command('insertOrderedList'))}
    <select aria-label="对齐方式" title="对齐方式" value="" onChange={e => command(e.target.value)}>
      <option value="" disabled>对齐</option><option value="justifyLeft">左对齐</option><option value="justifyCenter">居中</option>
      <option value="justifyRight">右对齐</option><option value="justifyFull">两端对齐</option>
    </select>
    {iconButton('⌕','查找替换',() => open('find'))}{iconButton('▦','插入表格',() => open('table'))}
    {iconButton('▧','插入图片',() => image.current?.click())}{iconButton('↗','插入链接',() => open('link'))}
    {iconButton('―','分割线',() => command('insertHorizontalRule'))}
  </>;
  return <>
    {!focus && <div className="writing-toolbar">
      <div className="writing-format" role="group" aria-label="正文格式">
        <div className="format-group">
          {iconButton('B','加粗 (Ctrl+B)',() => command('bold'))}{iconButton('𝘐','斜体 (Ctrl+I)',() => command('italic'))}
          {iconButton('¶','正文',() => command('formatBlock','p'))}{iconButton('H₂','二级标题',() => command('formatBlock','h2'))}
          {iconButton('H₃','三级标题',() => command('formatBlock','h3'))}{formatQuote()}
        </div>
        {selectedQuote && <button type="button" className="format-labeled" aria-haspopup="dialog"
          onMouseDown={event => event.preventDefault()} onClick={() => setSourceQuote(selectedQuote)}>
          {selectedQuote.hasAttribute('data-quote-source') ? '编辑来源' : '关联来源'}
        </button>}
        <div className="format-group format-secondary">{secondaryTools}</div>
        <button type="button" className="format-labeled" aria-expanded={outline} onClick={() => { setOutline(!outline); setMore(false); }}>篇内目录</button>
        <button type="button" className="format-labeled" aria-label="更多格式" aria-expanded={more}
          onClick={() => { setMore(!more); setOutline(false); }}>更多</button>
      </div>
      <div className="writing-review-tools" role="group" aria-label="正文检查">
        <button type="button" onClick={onProof}>校对</button>
        <button type="button" onClick={onFrequency}>高频词</button>
      </div>
    </div>}
    {more && !focus && <div className="format-more" aria-label="更多格式">
      <div className="format-compact">{secondaryTools}</div>
      <button onMouseDown={e => e.preventDefault()} onClick={() => { command('removeFormat'); setMore(false); }}>清除格式</button>
      <label>字体<select aria-label="字体" defaultValue="" onChange={e => command('fontName',e.target.value)}>
        <option value="" disabled>选择</option><option>Microsoft YaHei</option><option>SimSun</option><option>Georgia</option><option>Segoe UI</option></select></label>
      <label>字号<select aria-label="字号" defaultValue="" onChange={e => command('fontSize',e.target.value)}><option value="" disabled>选择</option>
        <option value="2">小</option><option value="3">中</option><option value="5">大</option></select></label>
      <button onMouseDown={e => e.preventDefault()} onClick={() => {
        const block = storedRange.current?.startContainer.parentElement?.closest<HTMLElement>('p, div, h2, h3, blockquote, li');
        if (block && block !== content.current && content.current?.contains(block)) {
          block.style.textIndent = block.style.textIndent ? '' : '2em'; reconcile();
        }
      }}>首行缩进</button>
      <button onMouseDown={e => e.preventDefault()} onClick={() => command('indent')}>增加缩进</button>
      <button onMouseDown={e => e.preventDefault()} onClick={() => command('outdent')}>减少缩进</button>
    </div>}
    {outline && !focus && <nav className="manuscript-outline" aria-label="篇内目录">
      {headings.length ? <ol>{headings.map(({level,text},index) => <li key={index} data-level={level}>
        <button type="button" title={text} onClick={() => goToHeading(index)}>{text}</button>
      </li>)}</ol> : <p>为正文添加二级或三级标题后，标题会显示在这里。</p>}
    </nav>}
    <div className="paper-scroll" ref={paper}>
      <section className="writing-paper">
        <input aria-label="文章标题" className="manuscript-title" maxLength={180} value={article.title}
          placeholder="未命名文章" onChange={e => onTitle(e.target.value)} />
        <div ref={content} className="manuscript-content" role="textbox" aria-label="文章正文" aria-multiline="true" tabIndex={0}
          contentEditable suppressContentEditableWarning onKeyDown={exitEmptyQuote}
          onInput={editorInput}
          onCompositionEnd={reconcile} onClick={e => {
            const target = e.target as HTMLElement;
            const button = target.closest<HTMLButtonElement>(quoteButton);
            const quote = button?.closest('blockquote');
            if (button && quote) {
              const card = sources.get(quote.dataset.quoteSource ?? '');
              if (card) setPreview({ card, button, container: button });
              else setSourceQuote(quote);
            }
            if (target.closest('a')) e.preventDefault();
          }} onPaste={e => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            if (!text) return;
            // Pasting uses the live caret, which can change without a selectionchange event.
            const selection = window.getSelection();
            storedRange.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
            command('insertText', text);
          }} onDrop={e => e.preventDefault()} />
      </section>
    </div>
    <input type="file" hidden ref={image} accept="image/png,image/jpeg,image/webp,image/gif" onChange={async e => {
      const input = e.currentTarget, file = input.files?.[0];
      input.value = '';
      if (!file) return;
      if (file.size > 3 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
        setError('请选择 3 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。'); return;
      }
      const reader = new FileReader();
      reader.onload = () => { if (content.current?.isConnected) { setError(''); command('insertHTML', `<img src="${reader.result}" alt="${escapeMarkup(file.name)}">`); } };
      reader.onerror = () => setError('无法读取这张图片。');
      reader.readAsDataURL(file);
    }} />
    {bubble && !focus && !dialog && !sourceQuote && !preview && <div className="writing-bubble" aria-label="选中文字格式" style={bubble}>
      {iconButton('B','加粗',() => command('bold'))}{iconButton('𝘐','斜体',() => command('italic'))}
      {iconButton('U̲','下划线',() => command('underline'))}{iconButton('▰','高亮',() => command('hiliteColor','#f3d887'))}
      {formatQuote()}{iconButton('↗','链接',() => open('link'))}
      <button onMouseDown={e => e.preventDefault()} onClick={() => open('polish')}>润色</button>
    </div>}
    {error && !dialog && <p className="writing-inline-error" role="alert">{error}</p>}
    {sourceQuote && <SettingCardPicker title="关联引用来源" state={sourceState} error={sourceError}
      onSelect={changeQuoteSource} onClose={() => setSourceQuote(null)}
      actions={sourceQuote.hasAttribute('data-quote-source') && <div className="writing-dialog-actions">
        <button type="button" onClick={() => changeQuoteSource()}>移除来源</button>
      </div>} />}
    {preview && <SettingCardDialog origin={preview} state={sourceState} theme={settingTheme} articleTitle={article.title} onClose={closePreview} />}
    {dialog && <Modal title={{link:'插入链接',table:'插入表格',find:'查找替换',polish:'本地润色'}[dialog]} onClose={() => setDialog(null)}>
      <form className="writing-form" onSubmit={e => { e.preventDefault(); submit(); }}>
        {dialog === 'polish' ? <>
          <label>润色后的文本<textarea data-initial-focus rows={5} value={field} onChange={e => setField(e.target.value)} /></label>
          <button type="button" onClick={() => setField(value => value.replace(/[ \t]{2,}/g,' ').replace(/[ \t]+([，。！？；：、])/g,'$1').replace(/([。！？])\1+/g,'$1').trim())}>整理空格与重复标点</button>
        </> : <>
          <label>{{link:'链接地址',table:'行数',find:'查找文字'}[dialog]}<input data-initial-focus value={field} required onChange={e => setField(e.target.value)} /></label>
          <label>{{link:'显示文字（可选）',table:'列数',find:'替换为（留空仅查找）'}[dialog]}<input value={second} onChange={e => setSecond(e.target.value)} /></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="writing-primary">{dialog === 'find' && !second ? '查找' : '应用'}</button>
      </form>
    </Modal>}
  </>;
});
