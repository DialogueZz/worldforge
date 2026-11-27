import { useLayoutEffect, useRef } from 'react';
import type { InkMode } from './inkTransition';
import { createInkSwitchButton } from './createInkSwitchButton';

export default function InkSwitchButton({ target, onSwitch, shortcut }: {
  target: InkMode;
  onSwitch: (button: HTMLButtonElement) => void;
  shortcut?: string;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const activate = useRef(onSwitch);
  activate.current = onSwitch;
  useLayoutEffect(() => {
    const slot = host.current!;
    const button = createInkSwitchButton(target, button => activate.current(button));
    if (shortcut) {
      button.setAttribute('aria-keyshortcuts', shortcut);
      button.title += ` (${shortcut})`;
    }
    slot.append(button);
    return () => button.remove();
  }, [target, shortcut]);
  return <span className="ink-switch-slot" ref={host} />;
}
