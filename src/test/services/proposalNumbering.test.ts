import { describe, it, expect, vi, beforeEach } from 'vitest';

const allocate = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/numberingConfigService', async (orig) => ({
  ...(await orig<object>()),
  getNextProposalNumber: vi.fn().mockResolvedValue(null), // org has no Proposal config
  allocateDocumentNumber: (...a: unknown[]) => allocate(...a),
}));

import { generateNextProposalNumber } from '@/services/proposalsService';

describe('legacy proposal numbering', () => {
  beforeEach(() => allocate.mockReset());

  it('without a config takes the same atomic counter and format as createBid', async () => {
    allocate.mockResolvedValue({ number: '1042', numeric: 1042 });
    expect(await generateNextProposalNumber('org-1')).toBe('1042');
    expect(allocate).toHaveBeenCalledWith('org-1', 'Proposal');
  });
});
