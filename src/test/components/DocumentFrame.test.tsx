import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { DocumentFrame } from '@/components/features/bids/DocumentFrame';

afterEach(() => vi.restoreAllMocks());

describe('DocumentFrame', () => {
  it('can be resized while the frame has no page in it yet', () => {
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { resize = f; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLIFrameElement.prototype, 'contentDocument', 'get').mockReturnValue({ documentElement: null } as unknown as Document);
    render(<DocumentFrame html="<p>Hi</p>" title="t" selected={null} readOnly onSelect={vi.fn()} onBlocks={vi.fn()} onEnter={vi.fn()} canEdit={() => false} onEdit={vi.fn()} review={[]} onReview={vi.fn()} />);
    expect(() => act(() => resize())).not.toThrow();
    vi.unstubAllGlobals();
  });
});
