const keySteps = new Map([
  ['ArrowLeft', -1], ['ArrowDown', -1], ['ArrowRight', 1], ['ArrowUp', 1],
  ['Home', -Infinity], ['End', Infinity],
]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function bindModuleResizing(container, doc, ctx) {
  if (!doc.modules.length) return;
  const viewport = container.closest('.panel-body');
  const styles = getComputedStyle(container);
  const minWidth = parseFloat(styles.getPropertyValue('--module-min-width'));
  const minHeight = parseFloat(styles.getPropertyValue('--module-min-height'));
  const minPercent = () => clamp(Math.floor(100 * minWidth / container.clientWidth), 1, 100);
  const maxHeight = () => Math.max(1, viewport.clientHeight);
  const heightLimit = () => Math.min(minHeight, maxHeight());
  const syncValues = [];

  for (const section of container.querySelectorAll('[data-content-module]')) {
    const module = doc.modules.find(item => item.id === section.dataset.contentModule);
    const horizontal = section.querySelector('[data-module-edge="right"]');
    const vertical = section.querySelector('[data-module-edge="bottom"]');
    const shared = section.parentElement.classList.contains('shared-module-row');
    const minimumWidth = () => shared ? 1 : minPercent();
    let drag;
    const savedSize = () => ({ width: module.widthPercent ?? (shared ? 50 : 100), height: module.heightPx ?? null });
    const sync = () => {
      const { width, height } = drag?.size ?? savedSize();
      const visibleWidth = Math.max(minimumWidth(), width);
      const visibleHeight = clamp(height ?? Math.round(section.getBoundingClientRect().height), heightLimit(), maxHeight());
      horizontal.setAttribute('aria-valuemin', String(minimumWidth()));
      horizontal.setAttribute('aria-valuemax', '100');
      horizontal.setAttribute('aria-valuenow', String(visibleWidth));
      horizontal.setAttribute('aria-valuetext', shared ? `宽度比例 ${visibleWidth}` : visibleWidth + '%');
      vertical.setAttribute('aria-valuemin', String(heightLimit()));
      vertical.setAttribute('aria-valuemax', String(maxHeight()));
      vertical.setAttribute('aria-valuenow', String(visibleHeight));
      vertical.setAttribute('aria-valuetext', height === null ? '自动高度' : visibleHeight + ' 像素');
    };
    const applySize = ({ width, height }) => {
      section.style.setProperty('--module-width', width + '%');
      section.style.setProperty('--module-grow', width);
      section.toggleAttribute('data-module-sized-height', height !== null);
      if (height === null) section.style.removeProperty('--module-height');
      else section.style.setProperty('--module-height', height + 'px');
    };
    const commit = size => {
      const previous = savedSize();
      if (size.width === previous.width && size.height === previous.height) return;
      if (size.width !== previous.width) module.widthPercent = size.width;
      if (size.height !== previous.height) module.heightPx = size.height;
      ctx.touch(doc);
    };

    section.onpointerdown = event => {
      const edge = event.target.closest('[data-module-edge]');
      if (!edge || !event.isPrimary || event.button !== 0) return;
      const direction = edge.dataset.moduleEdge;
      drag = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        bounds: section.getBoundingClientRect(), size: savedSize(),
        resizeWidth: direction !== 'bottom', resizeHeight: direction !== 'right',
      };
      edge.setPointerCapture(event.pointerId);
      section.setAttribute('data-module-resizing', '');
      event.preventDefault();
    };
    const move = event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const size = savedSize();
      if (drag.resizeWidth && dx) {
        const percent = shared ? size.width + Math.round(100 * dx / container.clientWidth)
          : Math.round(100 * (drag.bounds.width + dx) / container.clientWidth);
        size.width = clamp(percent, minimumWidth(), 100);
      }
      if (drag.resizeHeight && dy) {
        size.height = clamp(Math.round(drag.bounds.height + dy), heightLimit(), maxHeight());
      }
      drag.size = size;
      applySize(size);
      sync();
    };
    section.onpointermove = move;
    section.onpointerup = event => {
      if (drag?.id !== event.pointerId) return;
      move(event);
      const { size } = drag;
      drag = undefined;
      section.removeAttribute('data-module-resizing');
      commit(size);
    };
    section.onpointercancel = section.onlostpointercapture = event => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      section.removeAttribute('data-module-resizing');
      applySize(savedSize());
      sync();
    };
    section.onkeydown = event => {
      const step = keySteps.get(event.key);
      if (step === undefined || drag || event.altKey || event.ctrlKey || event.metaKey) return;
      const size = savedSize();
      if (event.target === horizontal) {
        size.width = clamp(Math.max(minimumWidth(), size.width) + step * 5, minimumWidth(), 100);
      } else if (event.target === vertical) {
        const current = clamp(Math.round(section.getBoundingClientRect().height), heightLimit(), maxHeight());
        size.height = clamp(current + step * 24, heightLimit(), maxHeight());
      } else return;
      event.preventDefault();
      event.stopPropagation();
      applySize(size);
      commit(size);
      sync();
    };

    syncValues.push(sync);
  }

  const syncBounds = () => {
    container.style.setProperty('--module-max-height', maxHeight() + 'px');
    syncValues.forEach(sync => sync());
  };
  syncBounds();
  const observer = new ResizeObserver(syncBounds);
  observer.observe(container);
  observer.observe(viewport);
  ctx.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}
