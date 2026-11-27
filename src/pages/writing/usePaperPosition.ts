import { useLayoutEffect, type RefObject } from 'react';

export function usePaperPosition(paper: RefObject<HTMLDivElement>, worldId: number, articleId: string, visible: boolean) {
  useLayoutEffect(() => {
    const scroller = paper.current;
    if (!visible || !scroller) return;
    const key = `worldforge-writing-position:${worldId}:${articleId}`;
    let saved = 0;
    try { saved = Math.max(0, Number(localStorage.getItem(key)) || 0); } catch {}
    scroller.scrollTop = saved;
    let position = scroller.scrollTop;
    const hasPendingImages = () => Array.from(scroller.querySelectorAll('img')).some(image => !image.complete);
    let waitingForImages = position < saved && hasPendingImages();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      try { localStorage.setItem(key, String(waitingForImages ? saved : position)); } catch {}
    };
    const record = () => {
      if (!scroller.clientHeight) return;
      if (scroller.scrollTop !== position) waitingForImages = false;
      position = scroller.scrollTop;
      clearTimeout(timer);
      timer = setTimeout(save, 180);
    };
    const settleImage = () => {
      if (!waitingForImages) return;
      if (scroller.scrollTop === position) {
        scroller.scrollTop = saved;
        position = scroller.scrollTop;
        waitingForImages = position < saved && hasPendingImages();
      } else waitingForImages = false;
    };
    const finish = () => {
      if (scroller.clientHeight) position = scroller.scrollTop;
      clearTimeout(timer);
      save();
    };
    scroller.addEventListener('scroll', record, { passive: true });
    scroller.addEventListener('load', settleImage, true);
    scroller.addEventListener('error', settleImage, true);
    window.addEventListener('pagehide', finish);
    return () => {
      finish();
      scroller.removeEventListener('scroll', record);
      scroller.removeEventListener('load', settleImage, true);
      scroller.removeEventListener('error', settleImage, true);
      window.removeEventListener('pagehide', finish);
    };
  }, [paper, worldId, articleId, visible]);
}
