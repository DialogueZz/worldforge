const tags = new Set('P DIV BR B STRONG I EM U S STRIKE DEL SPAN MARK H2 H3 BLOCKQUOTE UL OL LI A HR IMG TABLE TBODY THEAD TFOOT TR TD TH PRE CODE SUB SUP'.split(' '));
const ignored = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','TEMPLATE','SVG','MATH','NOSCRIPT']);
const block = new Set('P DIV BR H2 H3 BLOCKQUOTE UL OL LI HR TR TD TH PRE'.split(' '));
const settingId = /^[a-zA-Z0-9_-]{1,100}$/;
const allowedStyles = ['color', 'background-color', 'text-align', 'text-indent', 'margin-left', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration-line'];
const choices: Record<string, RegExp> = {
  color: /^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]+)$/i,
  'background-color': /^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]+)$/i,
  'text-align': /^(left|center|right|justify|start|end)$/,
  'text-indent': /^\d{1,2}(px|em)$/,
  'margin-left': /^\d{1,3}(px|em)$/,
  'font-size': /^\d{1,2}(px|pt)$/,
  'font-family': /^[\p{L}\d ,"'_-]{1,100}$/u,
  'font-weight': /^(bold|normal|[1-9]00)$/,
  'font-style': /^(italic|normal)$/,
  'text-decoration-line': /^(underline|line-through|underline line-through|none)$/,
};

export const safeLink = (value: string) => {
  try { const url = new URL(value); return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
};

export function sanitizeArticle(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const clean = document.createElement('div');
  function append(input: Node, target: HTMLElement) {
    if (input.nodeType === Node.TEXT_NODE) { target.append(document.createTextNode(input.textContent || '')); return; }
    if (!(input instanceof Element) || ignored.has(input.tagName) || input.matches('button[data-quote-source-button]')) return;
    const tag = input.tagName === 'FONT' ? 'SPAN' : input.tagName;
    if (!tags.has(tag)) {
      input.childNodes.forEach(node => append(node, target));
      return;
    }
    const el = document.createElement(tag.toLowerCase());
    if (tag === 'BLOCKQUOTE') {
      const source = input.getAttribute('data-quote-source');
      if (source && settingId.test(source)) el.setAttribute('data-quote-source', source);
    }
    if (tag === 'A') {
      const href = safeLink(input.getAttribute('href') || '');
      if (href) el.setAttribute('href', href);
    }
    if (tag === 'IMG') {
      const src = input.getAttribute('src') || '';
      if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src)) return;
      el.setAttribute('src', src);
      el.setAttribute('alt', input.getAttribute('alt') || '');
    }
    if (tag === 'TD' || tag === 'TH') {
      for (const key of ['colspan', 'rowspan']) {
        const span = input.getAttribute(key) || '';
        if (/^[1-9]\d?$/.test(span)) el.setAttribute(key, span);
      }
    }
    if (input instanceof HTMLElement) {
      for (const key of allowedStyles) {
        const val = input.style.getPropertyValue(key).trim();
        if (choices[key].test(val)) el.style.setProperty(key, val);
      }
    }
    if (input.tagName === 'FONT') {
      for (const [name, attr] of [['color','color'],['font-family','face']] as const) {
        const value = input.getAttribute(attr) || '';
        if (choices[name].test(value)) el.style.setProperty(name, value);
      }
      const size = input.getAttribute('size') || '';
      if (/^[1-7]$/.test(size)) el.style.fontSize = [10,13,16,18,24,32,40][Number(size)-1] + 'px';
    }
    input.childNodes.forEach(node => append(node, el));
    target.append(el);
  }
  template.content.childNodes.forEach(node => append(node, clean));
  return clean.innerHTML;
}

export function readArticleText(root: Node, onText?: (node: Node, start: number, end: number) => void) {
  const parts: string[] = [];
  let length = 0;
  function read(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      if (text) onText?.(node, length, length + text.length);
      parts.push(text);
      length += text.length;
      return;
    }
    if (node instanceof Element && (ignored.has(node.tagName) || node.matches('button[data-quote-source-button]'))) return;
    node.childNodes.forEach(read);
    if (!(node instanceof Element) || !block.has(node.tagName)) return;
    const last = node.lastChild;
    if (node.tagName === 'BLOCKQUOTE' && last instanceof Element && last.tagName !== 'BR' && block.has(last.tagName)) return;
    parts.push('\n');
    length++;
  }
  root.childNodes.forEach(read);
  return parts.join('');
}

export function articleText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return readArticleText(template.content).trim();
}

export function countWords(text: string) {
  return text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}])+/gu)?.length ?? 0;
}

export function localDay(time = Date.now()) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('-');
}

export const clock = (seconds: number) => [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
export const escapeMarkup = (value: string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));

export function countCardMentions(text: string, name: string, aliases = '') {
  const terms = [...new Set([name, ...aliases.split(/[,，、;；/／\n]+/)]
    .map(term => term.trim().toLowerCase()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!terms.length) return 0;
  const pattern = terms.map(term => {
    const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (/^[a-z0-9_]/.test(term) ? '(?<![a-z0-9_])' : '') + literal +
      (/[a-z0-9_]$/.test(term) ? '(?![a-z0-9_])' : '');
  }).join('|');
  let count = 0;
  for (const _ of text.matchAll(new RegExp(pattern, 'giu'))) count++;
  return count;
}

export function* articleMatches(text: string, term: string) {
  if (term) yield* text.matchAll(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'igu'));
}

export function matchesIn(text: string, term: string) {
  const spans: { index: number; excerpt: string }[] = [];
  for (const match of articleMatches(text, term.trim())) {
    spans.push({ index: match.index, excerpt: text.slice(Math.max(0, match.index - 24), match.index + match[0].length + 38).replace(/\s+/g, ' ') });
    if (spans.length === 100) break;
  }
  return spans;
}
