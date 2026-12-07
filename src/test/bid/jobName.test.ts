import { describe, expect, it } from 'vitest';
import { defaultNames, jobName, NEW_PROPOSAL } from '@shared/bid/jobName.ts';

describe('naming a proposal from its quote', () => {
  it('uses the job name on the first quote that has one', () => {
    expect(jobName([{ kind: 'spec', extraction: { projectName: 'Spec book' } }, { kind: 'quote', extraction: { projectName: '  ' } }, { kind: 'quote', extraction: { projectName: ' Harbor\n Point ' } }])).toBe('Harbor Point');
    expect(jobName([{ kind: 'quote', extraction: null }])).toBeNull();
  });
  it('replaces only names nobody chose', () => {
    expect(defaultNames('KW quote 2030.v2.pdf')).toEqual([NEW_PROPOSAL, 'KW quote 2030.v2']);
  });
});
