import type { ArticleType } from '@shared/knowledge/read.ts';

/** In the order the sections show. */
export const TYPES: { type: ArticleType; section: string; one: string; hint: string }[] = [
  { type: 'sop', section: 'SOPs', one: 'SOP', hint: 'How your company quotes, orders and installs.' },
  { type: 'spec', section: 'Manufacturer specs', one: 'Manufacturer spec', hint: 'Spec sheets, manuals and test reports.' },
  { type: 'general', section: 'General', one: 'General', hint: 'Anything else your team looks up.' },
];
export const typeLabel = (type: ArticleType) => TYPES.find((t) => t.type === type)!.one;
export const message = (e: unknown) => (e instanceof Error || (typeof e === 'object' && e && 'message' in e) ? String((e as { message: unknown }).message) : 'Something went wrong. Try again.');
