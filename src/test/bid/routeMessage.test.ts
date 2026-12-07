import { describe, expect, it } from 'vitest';
import { classifyBlock } from '@/components/features/bids/documentState';
import { routeMessage } from '@/components/features/bids/routeMessage';

describe('routeMessage', () => {
  it('sends a message with nothing picked to the pricing chat, which knows wording when it sees it', () => {
    expect(routeMessage(null)).toBe('price');
  });

  it('keeps the items and the price table with the pricing chat', () => {
    expect(routeMessage(classifyBlock('items', 'Operable wall A'))).toBe('price');
    expect(routeMessage(classifyBlock('pricing', 'Total $54,370.00'))).toBe('price');
  });

  it('sends text and closing text to the document writer', () => {
    expect(routeMessage(classifyBlock('scope', 'Furnish and install two walls'))).toBe('document');
    expect(routeMessage(classifyBlock('close', 'Signature: ______'))).toBe('document');
  });
});
