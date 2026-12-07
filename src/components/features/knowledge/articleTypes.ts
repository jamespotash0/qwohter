import { FileText, ListChecks, Ruler } from 'lucide-react';
import type { ArticleType } from '@shared/knowledge/read.ts';

/** In the order the sections show. */
export const TYPES: { type: ArticleType; section: string; one: string; icon: typeof FileText }[] = [
  { type: 'sop', section: 'SOPs', one: 'SOP', icon: ListChecks },
  { type: 'spec', section: 'Manufacturer specs', one: 'Manufacturer spec', icon: Ruler },
  { type: 'general', section: 'General', one: 'General', icon: FileText },
];
export const typeOf = (type: ArticleType) => TYPES.find((t) => t.type === type)!;
export const typeLabel = (type: ArticleType) => typeOf(type).one;
export const message = (e: unknown) => (e instanceof Error || (typeof e === 'object' && e && 'message' in e) ? String((e as { message: unknown }).message) : 'Something went wrong. Try again.');
