import { describe, expect, it } from 'vitest';
import { SETUP_ACTION_TOOLS, SETUP_READ_TOOLS, lockedBlockErrors, setupActionErrors } from '@shared/proposal-setup/tools.ts';
import { setupUserContent } from '@shared/proposal-setup/prompt.ts';

describe('setup tools', () => {
  it('has the read and action tools, and every action requires a summary', () => {
    expect(SETUP_READ_TOOLS.map((t) => t.name)).toEqual(['read_kit', 'list_samples']);
    expect(SETUP_ACTION_TOOLS.map((t) => t.name)).toEqual(['save_rules', 'save_locked_block', 'set_terms', 'remove_sample']);
    for (const t of SETUP_ACTION_TOOLS) expect(t.input_schema.required).toContain('summary');
  });

  it('requires the signature marker on the acceptance block', () => {
    expect(lockedBlockErrors('acceptance', '<p>Accepted by the client.</p>')).toEqual([expect.stringContaining('Signature: ____')]);
    expect(lockedBlockErrors('acceptance', '<p>Signature: ___</p>')).toHaveLength(1);
    expect(lockedBlockErrors('acceptance', '<p>Accepted.</p><p>Signature: ________ Date: ____</p>')).toEqual([]);
    expect(lockedBlockErrors('terms', '<p>Net 30.</p>')).toEqual([]);
  });

  it('refuses unsafe markup and bad names in locked blocks', () => {
    expect(lockedBlockErrors('terms', '<p onclick="x()">Hi</p>').length).toBeGreaterThan(0);
    expect(lockedBlockErrors('terms', '<script>alert(1)</script>').length).toBeGreaterThan(0);
    expect(lockedBlockErrors('Bad Name!', '<p>x</p>')).toHaveLength(1);
    expect(lockedBlockErrors('terms', '  ')).toHaveLength(1);
  });

  it('checks terms and other actions', () => {
    expect(setupActionErrors('set_terms', { depositPct: 40 })).toEqual([]);
    expect(setupActionErrors('set_terms', {})).toHaveLength(1);
    expect(setupActionErrors('set_terms', { depositPct: 140 })).toHaveLength(1);
    expect(setupActionErrors('set_terms', { validityDays: 2.5 })).toHaveLength(1);
    expect(setupActionErrors('save_rules', { rules_md: '' })).toHaveLength(1);
    expect(setupActionErrors('remove_sample', {})).toHaveLength(1);
    expect(setupActionErrors('save_locked_block', { name: 'terms', html: '<p>ok</p>' })).toEqual([]);
  });

  it('sends uploaded samples as document blocks ahead of the text', () => {
    expect(setupUserContent('hi', [])).toBe('hi');
    expect(setupUserContent('read these', [{ filename: 'a.pdf', base64: 'QUJD' }])).toEqual([
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' }, title: 'a.pdf' },
      { type: 'text', text: 'read these' },
    ]);
  });
});
