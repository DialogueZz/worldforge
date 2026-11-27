import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { inkButtonLabel, observeInkFocus, runInkTransition, waitForInkLayer, type InkMode, type InkOptions } from './inkTransition';
import './ink-switch.css';

export interface InkSwitchHandle {
  switchTo(target: InkMode, trigger?: HTMLElement): Promise<void>;
}

interface InkSwitchProps {
  writing: ReactNode;
  setting: ReactNode;
  onChange?: (mode: InkMode) => void;
  options?: InkOptions;
  controls?: boolean;
}

export const InkSwitch = forwardRef<InkSwitchHandle, InkSwitchProps>(function InkSwitch(
  { writing, setting, onChange, options, controls = true }, ref,
) {
  const [mode, setMode] = useState<InkMode>('setting');
  const shell = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const writingLayer = useRef<HTMLDivElement>(null);
  const settingLayer = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const animation = useRef<AbortController>();
  const focus = useRef<Record<InkMode, ReturnType<typeof observeInkFocus>>>();

  useLayoutEffect(() => {
    const monitors = {
      writing: observeInkFocus(writingLayer.current!),
      setting: observeInkFocus(settingLayer.current!),
    };
    focus.current = monitors;
    return () => {
      animation.current?.abort();
      monitors.writing.destroy();
      monitors.setting.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    writingLayer.current!.inert = mode !== 'writing';
    settingLayer.current!.inert = mode !== 'setting';
  }, [mode]);

  async function switchTo(target: InkMode, trigger?: HTMLElement) {
    if (target === mode || animation.current) return;
    const currentAnimation = new AbortController();
    animation.current = currentAnimation;
    const layers = { writing: writingLayer.current!, setting: settingLayer.current! };
    layers[mode].inert = true;
    let shown = mode;
    try {
      await runInkTransition(shell.current!, overlay.current!, () => {
        shown = target;
        flushSync(() => {
          setMode(target);
          onChange?.(target);
        });
        layers[target].inert = true;
      }, currentAnimation.signal, options, trigger);
    } finally {
      if (!currentAnimation.signal.aborted) await waitForInkLayer(layers[shown], currentAnimation.signal);
      if (shell.current && !currentAnimation.signal.aborted) {
        layers[shown].inert = false;
        if (!focus.current?.[shown].restore()) {
          const layer = layers[shown];
          const button = layer.querySelector<HTMLElement>('[data-ink-switch]') ??
            layer.querySelector('.workbench-host')?.shadowRoot?.querySelector<HTMLElement>('[data-ink-switch]');
          (button ?? control.current)?.focus({ preventScroll: true });
        }
      }
      animation.current = undefined;
    }
  }

  useImperativeHandle(ref, () => ({ switchTo }));
  const target = mode === 'writing' ? 'setting' : 'writing';

  return <div ref={shell} className="ink-switch">
    <div ref={settingLayer} className="ink-switch-layer" data-inactive={mode === 'writing' ? '' : undefined}>{setting}</div>
    <div ref={writingLayer} className="ink-switch-layer" data-inactive={mode === 'setting' ? '' : undefined}>{writing}</div>
    {controls && <button ref={control} type="button" className="ink-switch-button ink-switch-control" data-ink-switch data-ink-target={target}
      onClick={event => void switchTo(target, event.currentTarget)}>{inkButtonLabel(target)}</button>}
    <div ref={overlay} className="ink-switch-overlay" aria-hidden="true"><div className="ink-switch-ink" /></div>
  </div>;
});

export default InkSwitch;
