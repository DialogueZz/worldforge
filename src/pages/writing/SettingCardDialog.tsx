import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../ui';
import { bindPoolDetails, renderCardPreview, type CardPreviewState, type SettingCard } from '../workbench/editors.js';
import workbenchStyles from '../workbench/workbench.css?inline';
import themeStyles from '../workbench/theme.css?inline';
import entryPoolStyles from '../workbench/entry-pool.css?inline';

export interface CardOrigin {
  card: SettingCard;
  container: HTMLElement;
  button: HTMLButtonElement;
}

const timing = { open: 560, settle: 200, close: 480 };
const ease = 'cubic-bezier(.22,.72,.24,1)';
const parts = ['container', 'avatar', 'name'] as const;
type SharedElements = Record<(typeof parts)[number], HTMLElement>;

function snapshot(element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    borderRadius: style.borderRadius, backgroundColor: style.backgroundColor,
    color: style.color, fontSize: style.fontSize, fontFamily: style.fontFamily,
    fontWeight: style.fontWeight, lineHeight: style.lineHeight,
  };
}

export default function SettingCardDialog({ origin, state, theme, articleTitle, onClose }: {
  origin: CardOrigin;
  state: CardPreviewState;
  theme: string;
  articleTitle: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const close = useRef(() => {});

  useLayoutEffect(() => {
    const node = dialog.current!, windowCard = surface.current!, host = preview.current!, layer = overlay.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [workbenchStyles, themeStyles, entryPoolStyles].join('\n');
    const card = document.createElement('div');
    card.className = 'document-panel';
    card.setAttribute('part', 'card');
    card.innerHTML = renderCardPreview(origin.card, state);
    shadow.replaceChildren(style, card);
    const poolDetails = new AbortController();
    bindPoolDetails(card, poolDetails.signal);
    const avatar = origin.container.querySelector<HTMLElement>('[data-reference-shared="avatar"]');
    const name = origin.container.querySelector<HTMLElement>('[data-reference-shared="name"]');
    const small = avatar && name ? { container: origin.container, avatar, name } : null;
    const large = {
      container: windowCard,
      avatar: shadow.querySelector<HTMLElement>('[data-reference-shared="avatar"]')!,
      name: shadow.querySelector<HTMLElement>('[data-reference-shared="name"]')!,
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let phase: 'opening' | 'ready' | 'closing' = 'opening';
    let queuedClose = false;
    let disposed = false;
    const animations = new Set<Animation>();

    async function animate(element: HTMLElement, frames: Keyframe[], duration: number) {
      const animation = element.animate(frames, { duration, easing: ease, fill: 'both' });
      animations.add(animation);
      const deadline = setTimeout(() => animation.finish(), duration + 80);
      try { await animation.finished.catch(() => {}); }
      finally { clearTimeout(deadline); }
    }
    function clearAnimation() {
      for (const animation of animations) animation.cancel();
      animations.clear();
      layer.replaceChildren();
    }
    async function morph(from: SharedElements, to: SharedElements, duration: number) {
      await Promise.all(parts.map(part => {
        const copy = document.createElement(part === 'avatar' ? 'img' : 'div');
        copy.className = `reference-morph-${part}`;
        if (copy instanceof HTMLImageElement) {
          copy.src = (from.avatar as HTMLImageElement).src;
          copy.alt = '';
        } else if (part === 'name') {
          copy.textContent = from.name.textContent;
        }
        layer.append(copy);
        return animate(copy, [snapshot(from[part]), snapshot(to[part])], duration);
      }));
    }

    async function returnToArticle() {
      if (phase === 'opening') { queuedClose = true; return; }
      if (phase === 'closing') return;
      phase = 'closing';
      if (small && !reduced.matches && origin.container.isConnected) {
        windowCard.style.visibility = 'hidden';
        scroller.current!.scrollTop = 0;
        await morph(large, small, timing.close);
      }
      if (disposed) return;
      origin.container.removeAttribute('data-reference-open');
      node.close();
      origin.button.focus({ preventScroll: true });
      onClose();
    }
    close.current = () => void returnToArticle();

    async function openCard() {
      node.showModal();
      origin.container.setAttribute('data-reference-open', '');
      if (small && !reduced.matches) {
        windowCard.style.visibility = 'hidden';
        await morph(small, large, timing.open);
        if (disposed) return;
        windowCard.style.removeProperty('visibility');
        layer.querySelector('.reference-morph-container')?.remove();
        await Promise.all([
          animate(scroller.current!, [{ opacity: 0 }, { opacity: 1 }], timing.settle),
          animate(layer, [{ opacity: 1 }, { opacity: 0 }], timing.settle),
        ]);
        if (disposed) return;
        clearAnimation();
      }
      phase = 'ready';
      back.current?.focus({ preventScroll: true });
      if (queuedClose) void returnToArticle();
    }
    void openCard();
    return () => {
      disposed = true;
      poolDetails.abort();
      clearAnimation();
      windowCard.style.removeProperty('visibility');
      origin.container.removeAttribute('data-reference-open');
      node.close();
    };
  }, [origin, state, onClose]);

  return <dialog ref={dialog} className="reference-card-dialog" aria-label={`设定卡片 · ${origin.card.title}`}
    onCancel={event => { event.preventDefault(); close.current(); }}>
    <div ref={surface} className="reference-card-window">
      <header><button ref={back} type="button" onClick={() => close.current()}>
        <Icon name="back" size={16} /><span>回到{articleTitle || '当前文章'}</span>
      </button></header>
      <div ref={scroller} className="reference-card-scroller">
        <div ref={preview} className="reference-setting-preview" data-setting-theme={theme} />
      </div>
    </div>
    <div ref={overlay} className="reference-morph-layer" aria-hidden="true" />
  </dialog>;
}
