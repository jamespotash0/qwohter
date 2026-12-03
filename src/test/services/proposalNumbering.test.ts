import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory org: numbering_config, proposals and bids, behind a chainable fake client.
const db = vi.hoisted(() => ({ config: null as Record<string, unknown> | null, proposals: [] as string[], bids: [] as string[] }));

vi.mock('@/integrations/supabase/client', () => {
  const builder = (table: string) => {
    let update: { numbering_config: Record<string, unknown> } | null = null;
    const result = () => {
      if (update) { db.config = update.numbering_config; return { data: null, error: null }; }
      if (table === 'organizations') return { data: { numbering_config: db.config }, error: null };
      const rows = table === 'proposals' ? db.proposals.map(n => ({ proposal_number: n })) : db.bids.map(n => ({ bid_number: n }));
      return { data: rows, error: null };
    };
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'not']) b[m] = () => b;
    b.update = (u: typeof update) => { update = u; return b; };
    b.single = () => Promise.resolve(result());
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
    return b;
  };
  return {
    supabase: {
      from: builder,
      rpc: () => {
        const cfg = (db.config ??= {}) as Record<string, { lastNumber?: number }>;
        const p = (cfg.Proposal ??= {});
        p.lastNumber = (p.lastNumber ?? 1000) + 1;
        return Promise.resolve({ data: p.lastNumber, error: null });
      },
    },
  };
});

import { generateNextProposalNumber, getNextProposalNumberPreview } from '@/services/proposalsService';
import { allocateProposalNumber } from '@/services/numberingConfigService';

const legacy = Array.from({ length: 50 }, (_, i) => `P${1001 + i}`);

describe('one proposal number series', () => {
  beforeEach(() => { db.config = null; db.proposals = [...legacy]; db.bids = []; });

  it('no-config org continues legacy numbering for a bid and for a legacy proposal', async () => {
    expect((await allocateProposalNumber('o')).number).toBe('P1051');
    db.config = null;
    expect(await generateNextProposalNumber('o')).toBe('P1051');
  });

  it('previews the same number without consuming it', async () => {
    expect((await getNextProposalNumberPreview('o'))?.number).toBe('P1051');
    expect((await getNextProposalNumberPreview('o'))?.number).toBe('P1051');
    expect((await allocateProposalNumber('o')).number).toBe('P1051');
  });

  it('counts existing bid numbers and never hands out the same number twice', async () => {
    db.bids = ['P1060'];
    const a = (await allocateProposalNumber('o')).number;
    const b = await generateNextProposalNumber('o');
    expect(a).toBe('P1061');
    expect(b).toBe('P1062');
  });

  it('leaves a configured org format alone', async () => {
    db.config = { Proposal: { prefix: 'Q', separator1: '-', separator2: '', baseNumber: '', padding: 0, lastNumber: 7 } };
    expect((await allocateProposalNumber('o')).number).toBe('Q-8');
  });
});
