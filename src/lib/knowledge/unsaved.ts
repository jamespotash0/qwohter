/** Text that had nowhere to go when its page closed: an AI draft nobody decided on, or a save that didn't work. Kept until the tab closes. */

import type { ArticleDraft } from '@/services/knowledgeService';
import type { Autosave } from './autosave';

export interface Unsaved {
  id: string;
  created: boolean;
  draft: ArticleDraft;
  /** Set for an AI draft: what the article was before it. */
  before: ArticleDraft | null;
  version: string | undefined;
  /** Still trying to save it. */
  auto: Autosave<ArticleDraft>;
}

const kept = new Map<string, Unsaved>();
const warn = (e: BeforeUnloadEvent) => e.preventDefault();
const watch = () => (kept.size ? window.addEventListener('beforeunload', warn) : window.removeEventListener('beforeunload', warn));

export const unsaved = {
  get: (key: string) => kept.get(key),
  keep: (key: string, u: Unsaved) => { kept.set(key, u); watch(); },
  /** Only if it's still this one: the page may have been opened and left again since. */
  clear: (key: string, u?: Unsaved) => { if (!u || kept.get(key) === u) kept.delete(key); watch(); },
};
