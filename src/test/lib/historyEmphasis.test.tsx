import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { emphasize } from '@/components/features/board/HistoryList';

// The dark (medium-weight) parts of a history line, in order.
const strongParts = (text: string) =>
  [...renderToStaticMarkup(<>{emphasize(text)}</>).matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);

describe('history emphasis', () => {
  it('marks both values of a change', () => {
    expect(strongParts('changed priority from High to Low')).toEqual(['High', 'Low']);
  });
  it('marks a set value, a carrier and details', () => {
    expect(strongParts('set due date to Jan 15, 2027')).toEqual(['Jan 15, 2027']);
    expect(strongParts('added a shipment via UPS · 1Z999')).toEqual(['UPS', '1Z999']);
  });
  it('leaves a plain phrase plain', () => {
    expect(strongParts('removed the due date')).toEqual([]);
  });
});
