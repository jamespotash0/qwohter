/** Wraps the document's frame and records it as opened once it has loaded and is really on screen. */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useUser } from '@/auth';
import { fetchWrittenId } from '@/services/sendQuoteService';
import { markOpened } from './documentOpened';

interface Props {
  variationId: string;
  renderId: string;
  /** Exactly what the frame was given, so a load of the previous document can't count for this one. */
  html: string;
  /** The Document tab is showing with nothing over it. */
  active: boolean;
  children: ReactNode;
}

export function OpenedWatch({ variationId, renderId, html, active, children }: Props) {
  const userId = useUser()?.id;
  const box = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [pageVisible, setPageVisible] = useState(document.visibilityState === 'visible');

  useEffect(() => {
    const el = box.current!;
    // Load events don't bubble, but they can be captured.
    const load = (e: Event) => setLoaded((e.target as Element).getAttribute('srcdoc'));
    const visibility = () => setPageVisible(document.visibilityState === 'visible');
    // The middle half of the screen: on a phone the tabs sit below the chat, and a sliver at the bottom isn't reading it.
    const seen = new IntersectionObserver(entries => setOnScreen(entries.at(-1)!.isIntersecting), { rootMargin: '-25% 0px' });
    seen.observe(el);
    el.addEventListener('load', load, true);
    document.addEventListener('visibilitychange', visibility);
    return () => { seen.disconnect(); el.removeEventListener('load', load, true); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  const showing = active && onScreen && pageVisible && loaded === html;
  useEffect(() => {
    if (!showing || !userId) return;
    markOpened(userId, variationId, renderId);
    fetchWrittenId(renderId).then(id => markOpened(userId, variationId, renderId, id)).catch(e => console.error('[OpenedWatch]', e));
  }, [showing, userId, variationId, renderId]);

  return <div ref={box} className="p-4 md:px-6">{children}</div>;
}
