import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { syncOutlineArticles, type WritingSnapshot, type WritingState } from '../../../electron/writing-model';

export interface WritingController { flush(): Promise<boolean>; hasPending(): boolean }

export function useWriting(worldId: number, controller: MutableRefObject<WritingController | null>) {
  const [snapshot, setSnapshot] = useState<WritingSnapshot | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [attempt, retry] = useState(0);
  const state = useRef<WritingState | null>(null);
  const revision = useRef(0);
  const generation = useRef(0);
  const saved = useRef(0);
  const queued = useRef<Promise<boolean> | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  const alive = useRef(true);

  function flush(): Promise<boolean> {
    clearTimeout(timeout.current);
    if (queued.current) return queued.current;
    const pending = async () => {
      try {
        while (state.current && generation.current !== saved.current) {
          const version = generation.current;
          revision.current = await window.api.saveWriting(worldId, revision.current, state.current);
          saved.current = version;
        }
        if (alive.current) { setStatus('saved'); setError(''); }
        return true;
      } catch (cause) {
        if (alive.current) { setStatus('error'); setError(String((cause as Error).message || cause)); }
        return false;
      }
    };
    const promise = pending().finally(() => { queued.current = null; });
    queued.current = promise;
    return promise;
  }

  function update(transform: (current: WritingState) => WritingState) {
    if (!state.current) return;
    let next = transform(state.current);
    if (next === state.current) return;
    if (next.articles !== state.current.articles || next.outline.chapters !== state.current.outline.chapters) {
      const outline = syncOutlineArticles(next.outline,next.articles);
      if (outline !== next.outline) next = {...next,outline};
    }
    state.current = next;
    generation.current++;
    setSnapshot(prev => prev && { ...prev, state: next });
    setStatus('saving');
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => void flush(), 350);
  }

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    const hasPending = () => saved.current !== generation.current;
    controller.current = { flush, hasPending };
    setError('');
    void window.api.loadWriting(worldId).then(result => {
      if (cancelled) return;
      state.current = result.state;
      revision.current = result.revision;
      setSnapshot(result);
    }).catch(cause => { if (!cancelled) setError(String((cause as Error).message || cause)); });
    return () => {
      alive.current = false;
      cancelled = true;
      clearTimeout(timeout.current);
      controller.current = null;
    };
  }, [worldId, attempt, controller]);

  return { snapshot, update, flush, status, error, retry: () => retry(value => value + 1) };
}
