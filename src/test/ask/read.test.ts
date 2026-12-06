import { describe, expect, it } from 'vitest';
import { bidStats, shapeCompany, shapeWork, MAX_ROWS, bidTotals, cap, hrefFor, likePattern, shapeBid, shapeContact, shapeProject, shapeProposal } from '@shared/ask/read.ts';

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
    expect(shapeBid({ id: 'b1', project_name: '', proposal_number: 'B-1', status: 'Draft' }, null)).toMatchObject({ name: 'B-1', current_version_totals: [] });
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
  it('shapes site visits and companies', () => {
    expect(shapeWork({ site_visit_id: 'w', project_id: 'j', work_type: 'Installation', crew_name: 'A' })).toMatchObject({ id: 'w', name: 'Installation', crew: 'A', href: '/projects/j' });
    expect(shapeCompany({ id: 'c', name: 'Acme' })).toMatchObject({ name: 'Acme', href: '/contacts' });
  });
});

describe('ask link labels', () => {
  it('puts the record number before the name', () => {
    expect(shapeBid({ id: 'b', project_name: 'chat smoke', proposal_number: 'B-1009' }).label).toBe('B-1009 chat smoke');
    expect(shapeBid({ id: 'b', project_name: '', proposal_number: 'B-1' }).label).toBe('B-1');
    expect(shapeProposal({ id: 'p', proposal_number: 'P-7', project_name: 'Tower' }).label).toBe('P-7 Tower');
  });
});

describe('bidStats', () => {
  it('counts steps since the date and rates won over decided', () => {
    const s = bidStats([
      { status: 'Won', submitted_at: '2026-11-02', won_at: '2026-11-20' },
      { status: 'Rejected', submitted_at: '2026-10-01', rejected_at: '2026-11-05' },
      { status: 'Won', won_at: '2026-09-01' },
      { status: 'Submitted', submitted_at: '2026-11-10' },
      { status: 'Draft' },
    ], '2026-11-01');
    expect(s).toMatchObject({ sent: 2, won: 1, lost: 1, win_rate_display: '50%', out_with_customer_now: 1, in_draft_now: 1 });
    expect(bidStats([], '2026-11-01').win_rate_display).toBeNull();
  });
});
