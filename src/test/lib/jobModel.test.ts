/** Job model: the header's reading of `project_progress`. */

import { describe, it, expect } from 'vitest';
import {
  jobAttention,
  jobTiles,
  stageCounts,
  STAGE_ACTION_KEYS,
  type ProgressLike,
} from '@/components/features/projects/job/jobModel';
import {
  JOB_STAGES,
  asJobStage,
  isJobStage,
  stageIndex,
  stagePosition,
} from '@/components/common/backoffice/stages';

describe('stages', () => {
  it('orders the rail the way a job actually moves', () => {
    expect(stageIndex('Won')).toBeLessThan(stageIndex('Awaiting delivery'));
    expect(stageIndex('Awaiting delivery')).toBeLessThan(stageIndex('Receiving'));
    expect(stageIndex('Receiving')).toBeLessThan(stageIndex('Installing'));
    expect(stageIndex('Installing')).toBeLessThan(stageIndex('Ready to bill'));
  });

  it('treats an unrecognised stage as Won rather than throwing', () => {
    expect(asJobStage('Ordering')).toBe('Won');
    expect(asJobStage(null)).toBe('Won');
    expect(isJobStage('Ordering')).toBe(false);
  });

  it('places every stage relative to where the job is', () => {
    expect(stagePosition('Won', 'Receiving')).toBe('done');
    expect(stagePosition('Receiving', 'Receiving')).toBe('current');
    expect(stagePosition('Installing', 'Receiving')).toBe('upcoming');
  });

  it('gives every stage a primary action', () => {
    for (const stage of JOB_STAGES) expect(STAGE_ACTION_KEYS[stage]).toBeTruthy();
  });
});

describe('jobAttention', () => {
  it('says nothing when nothing is wrong', () => {
    expect(jobAttention(null)).toEqual([]);
    expect(jobAttention({ qty_damaged: 0, open_change_orders: 0 })).toEqual([]);
  });

  it('ranks damage above an open change order, and pluralises', () => {
    expect(jobAttention({ open_change_orders: 1, qty_damaged: 2 })).toEqual([
      '2 units damaged and still owed',
      '1 change order awaiting an answer',
    ]);
  });

  it('reads numbers that arrive as strings', () => {
    expect(jobAttention({ qty_damaged: '1' } as ProgressLike)).toEqual([
      '1 unit damaged and still owed',
    ]);
  });
});

describe('jobTiles', () => {
  it('shows the summed line quantities', () => {
    const tiles = jobTiles({
      qty_shipped: '12',
      shipment_count: 2,
      qty_received: 10,
      qty_damaged: 1,
      qty_installed: 4,
      site_visit_count: 1,
    });
    expect(tiles.map(t => [t.label, t.value])).toEqual([
      ['Shipped', 12],
      ['Received', 10],
      ['Damaged', 1],
      ['Installed', 4],
    ]);
    expect(tiles[0]?.hint).toBe('2 shipments');
    expect(tiles[3]?.hint).toBe('1 site visit');
  });

  it('reads a missing row as zeroes', () => {
    expect(jobTiles(null).every(t => t.value === 0)).toBe(true);
  });
});

describe('stageCounts', () => {
  it('badges damage on Receiving only', () => {
    expect(stageCounts({ qty_damaged: 2 })).toEqual({ Receiving: 2 });
    expect(stageCounts(null)).toEqual({});
  });
});
