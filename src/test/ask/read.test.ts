import { describe, expect, it } from 'vitest';
import { MAX_ROWS, bidTotals, cap, hrefFor, likePattern, shapeBid, shapeContact, shapeProject, shapeProposal } from '@shared/ask/read.ts';

describe('ask read shaping', () => {
  it('links each record type', () => {
    expect(hrefFor('bid', 'b1')).toBe('/bids/b1');
    expect(hrefFor('proposal', 'p1')).toBe('/proposals/p1/edit');
    expect(hrefFor('project', 'j1')).toBe('/projects/j1');
    expect(hrefFor('contact', 'c1')).toBe('/contacts');
    expect(shapeContact({ id: 'c1', full_name: 'Ann' })).toMatchObject({ name: 'Ann', href: '/contacts' });
  });
  it('keeps cents and adds display strings', () => {
    const t = bidTotals({ variations: [{ variationId: 'v', lines: [], costCents: 100000, sellCents: 123456, taxCents: 0, profitCents: 23456, margin: 0.19 }] });
    expect(t[0].sell).toEqual({ cents: 123456, display: '$1,234.56' });
    expect(t[0].margin_display).toBe('19.0%');
    expect(shapeBid({ id: 'b1', name: '', bid_number: 'B-1', status: 'draft' }, null)).toMatchObject({ name: 'B-1', current_version_totals: [] });
    expect(shapeProposal({ id: 'p', proposal_number: 'P-1', total_value: 10.5 }).total).toEqual({ cents: 1050, display: '$10.50' });
  });
  it('names a project after its proposal', () => {
    expect(shapeProject({ id: 'j', workflow_status: 'Active', proposals: { project_name: 'Tower' } })).toMatchObject({ name: 'Tower', href: '/projects/j' });
  });
  it('caps rows at 25 and tolerates null', () => {
    expect(cap(Array.from({ length: 40 }, (_, i) => i))).toHaveLength(MAX_ROWS);
    expect(cap(null)).toEqual([]);
  });
  it('strips filter-breaking characters from search text', () => {
    expect(likePattern('a,b)%_')).toBe('%a b%');
  });
});
