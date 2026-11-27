import { icon } from './icons.js';

const visibleTools = 5;

export function renderToolStrip(id, groupClass, groupLabel, tools, attributes, iconOnly = false) {
  const tool = ([kind, symbol, label], compact = false) =>
    `<button type="button" ${attributes(kind)} aria-label="${label}" title="${label}">${icon(symbol)}${compact ? '' : `<span>${label}</span>`}</button>`;
  const overflow = tools.slice(visibleTools);
  return `<div class="${groupClass} tool-strip" role="group" aria-label="${groupLabel}">
    ${tools.slice(0, visibleTools).map(item => tool(item, iconOnly)).join('')}
    ${overflow.length ? `<button type="button" class="tools-more" data-tools-more="${id}" aria-label="${groupLabel} · 更多" title="更多"
      aria-controls="${id}" aria-expanded="false">${icon(iconOnly ? 'down' : 'chevron')}</button>
      <div id="${id}" class="tools-overflow" popover="auto" role="group" aria-label="${groupLabel} · 更多">${overflow.map(item => tool(item)).join('')}</div>` : ''}
  </div>`;
}

export function bindToolStrips(root) {
  for (const trigger of root.querySelectorAll('[data-tools-more]')) {
    const popup = root.querySelector(`#${trigger.dataset.toolsMore}`);
    const anchoredAbove = trigger.closest('.sidebar') !== null;
    trigger.onclick = event => {
      if (popup.matches(':popover-open')) {
        popup.hidePopover();
        return;
      }
      popup.showPopover({ source: trigger });
      const anchor = trigger.getBoundingClientRect();
      const spaceAbove = anchor.top - 12, spaceBelow = innerHeight - anchor.bottom - 12;
      const above = anchoredAbove || (popup.scrollHeight > spaceBelow && spaceAbove > spaceBelow);
      popup.style.maxHeight = `${Math.max(44, above ? spaceAbove : spaceBelow)}px`;
      popup.style.left = `${Math.max(8, Math.min(anchor.right - popup.offsetWidth, innerWidth - popup.offsetWidth - 8))}px`;
      popup.style.top = `${above ? Math.max(8, anchor.top - popup.offsetHeight - 4) : anchor.bottom + 4}px`;
      if (event.detail === 0) popup.querySelector('button')?.focus();
    };
    popup.ontoggle = () => trigger.setAttribute('aria-expanded', String(popup.matches(':popover-open')));
    popup.addEventListener('click', event => {
      if (!event.target.closest('button')) return;
      popup.hidePopover();
      trigger.focus({ preventScroll: true });
    }, { capture: true });
  }
}
