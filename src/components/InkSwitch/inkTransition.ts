export type InkMode = 'writing' | 'setting';

export interface InkOptions {
  duration?: number;
  closeDuration?: number;
  fillDelay?: number;
  roughness?: number;
  wobble?: number;
  splash?: boolean;
  splashColor?: string;
}

const defaults = {
  duration: 950, closeDuration: 780, fillDelay: 340,
  roughness: .35, wobble: .14, splash: true, splashColor: '#262626',
};

export function inkButtonLabel(target: InkMode) {
  return target === 'writing' ? '进入写作' : '进入设定';
}

export async function waitForInkLayer(layer: HTMLElement, signal: AbortSignal) {
  // A native focus call can run before Chromium has applied the layer's visibility change.
  for (let attempt = 0; attempt < 16 && !signal.aborted; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 16));
    if (getComputedStyle(layer).visibility === 'visible') return;
  }
}

export function observeInkFocus(layer: HTMLElement) {
  let target: HTMLElement | undefined;
  let editor: HTMLElement | undefined;
  let range: Range | undefined;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  layer.addEventListener('focusin', event => {
    const element = event.composedPath()[0];
    if (element instanceof HTMLElement && !element.closest('[data-ink-switch]')) target = element;
  }, { signal });
  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const editable = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
    const currentEditor = editable?.closest<HTMLElement>('[contenteditable="true"]');
    if (!layer.inert && currentEditor && layer.contains(currentEditor) && selection?.rangeCount) {
      editor = currentEditor;
      range = selection.getRangeAt(0).cloneRange();
    }
  }, { signal });
  return {
    restore() {
      const element = editor?.isConnected && editor.getClientRects().length ? editor : target;
      if (!element?.isConnected || !element.getClientRects().length) return false;
      element.focus({ preventScroll: true });
      if (element === editor && range && element.contains(range.commonAncestorContainer)) {
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      return element.matches(':focus');
    },
    destroy: () => lifetime.abort(),
  };
}

function frames(duration: number, draw: (progress: number) => void, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    let frame = 0;
    let deadline: ReturnType<typeof setTimeout>;
    const start = performance.now();
    const finish = () => {
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    if (signal.aborted) return finish();
    signal.addEventListener('abort', finish, { once: true });
    function step(now: number) {
      const progress = duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
      draw(progress);
      if (progress === 1) finish();
      else frame = requestAnimationFrame(step);
    }
    deadline = setTimeout(() => { draw(1); finish(); }, Math.max(0, duration) + 70);
    frame = requestAnimationFrame(step);
  });
}

export async function runInkTransition(
  shell: HTMLElement, overlay: HTMLElement, commit: () => void | Promise<void>,
  signal: AbortSignal, options: InkOptions = {}, trigger?: HTMLElement | null,
) {
  if (signal.aborted) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await commit();
    return;
  }
  const config = { ...defaults, ...options };
  const bounds = shell.getBoundingClientRect();
  const button = trigger?.getBoundingClientRect();
  const x = button ? button.left + button.width / 2 - bounds.left : bounds.width / 2;
  const y = button ? button.top + button.height / 2 - bounds.top : bounds.height / 2;
  const radius = Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y));
  const roughness = Math.min(1, Math.max(0, config.roughness)) * .12;
  const wobble = Math.min(.5, Math.max(0, config.wobble));
  const angles = Array.from({ length: 80 }, (_, index) => index * Math.PI / 40);
  const ink = overlay.querySelector<HTMLElement>('.ink-switch-ink')!;
  const draw = (size: number, phase: number) => {
    ink.style.clipPath = 'polygon(' + angles.map(angle => {
      const edge = 1 + roughness * Math.sin(17 * angle + phase) + wobble * Math.sin(5 * angle - phase);
      const r = size * edge;
      return `${x + Math.cos(angle) * r}px ${y + Math.sin(angle) * r}px`;
    }).join(',') + ')';
  };
  const spread = radius / (1 - roughness - wobble) + 16;
  shell.dataset.inkTransition = 'fill';
  trigger?.style.setProperty('--ink-fill-time', `${config.fillDelay}ms`);
  trigger?.setAttribute('data-ink-filling', '');
  overlay.style.setProperty('--ink-splash-color', config.splashColor);
  overlay.style.setProperty('--ink-origin-x', `${x}px`);
  overlay.style.setProperty('--ink-origin-y', `${y}px`);
  overlay.style.setProperty('--ink-spread-time', `${config.duration}ms`);
  overlay.toggleAttribute('data-splash', config.splash);
  try {
    await frames(config.fillDelay, () => {}, signal);
    if (signal.aborted) return;
    draw(4, 0);
    shell.dataset.inkTransition = 'spread';
    await frames(config.duration, p => draw(4 + spread * p * (2 - p), p * 5), signal);
    if (signal.aborted) return;
    await commit();
    shell.dataset.inkTransition = 'close';
    await frames(config.closeDuration, p => draw(spread * (1 - p) ** 2, 5 + p * 4), signal);
  } finally {
    delete shell.dataset.inkTransition;
    trigger?.removeAttribute('data-ink-filling');
    trigger?.style.removeProperty('--ink-fill-time');
    ink.style.removeProperty('clip-path');
  }
}
