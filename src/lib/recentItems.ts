/** Recently opened proposals and projects, per browser. */

import { useEffect } from 'react';

export interface RecentItem { href: string; title: string; kind: 'Proposal' | 'Project'; at: number }

const KEY = 'qwohter:recent';
const MAX = 20;

// ponytail: localStorage, so per device; move to a table if recents should follow the user.
export function readRecent(): RecentItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function useTrackRecent(item: Omit<RecentItem, 'at'> | null) {
  const href = item?.href;
  const title = item?.title;
  useEffect(() => {
    if (!href || !title) return;
    const next = [{ href, title, kind: item!.kind, at: Date.now() }, ...readRecent().filter(r => r.href !== href)].slice(0, MAX);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: recents just don't show */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kind follows href
  }, [href, title]);
}
