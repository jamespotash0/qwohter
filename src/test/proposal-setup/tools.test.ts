import { describe, expect, it } from 'vitest';
import { SETUP_ACTION_TOOLS, SETUP_READ_TOOLS, lockedBlockErrors, setupActionErrors } from '@shared/proposal-setup/tools.ts';
import { SETUP_SYSTEM, setupUserContent } from '@shared/proposal-setup/prompt.ts';

describe('setup prompt', () => {
  it('leaves the customer lines out of closing text and says Qwohter adds them', () => {
    expect(SETUP_SYSTEM).toMatch(/Leave out the customer's signature, date, printed name and title lines/);
    expect(SETUP_SYSTEM).toMatch(/Qwohter adds that block/);
    expect(SETUP_SYSTEM).not.toMatch(/must include a signature line/);
  });
});

describe('setup tools', () => {
  it('has the read and action tools, and every action requires a summary', () => {
    expect(SETUP_READ_TOOLS.map((t) => t.name)).toEqual(['read_kit', 'list_samples']);
    expect(SETUP_ACTION_TOOLS.map((t) => t.name)).toEqual(['save_rules', 'save_locked_block', 'set_terms', 'remove_sample']);
    for (const t of SETUP_ACTION_TOOLS) expect(t.input_schema.required).toContain('summary');
  });

  it('does not need a signature line on the acceptance block, and still takes one', () => {
    expect(lockedBlockErrors('acceptance', '<p>Accepted by the client.</p>')).toEqual([]);
    expect(lockedBlockErrors('acceptance', '<p>Signature: ___</p>')).toEqual([]);
    expect(lockedBlockErrors('acceptance', '<p>Accepted.</p><p>Signature: ________ Date: ____</p>')).toEqual([]);
    expect(lockedBlockErrors('acceptance', '<p onclick="x()">Accepted.</p>').length).toBeGreaterThan(0);
    expect(lockedBlockErrors('acceptance', '  ')).toHaveLength(1);
    expect(lockedBlockErrors('terms', '<p>Net 30.</p>')).toEqual([]);
  });

  it('refuses unsafe markup and bad names in locked blocks', () => {
    expect(lockedBlockErrors('terms', '<p onclick="x()">Hi</p>').length).toBeGreaterThan(0);
    expect(lockedBlockErrors('terms', '<script>alert(1)</script>').length).toBeGreaterThan(0);
    expect(lockedBlockErrors('Bad Name!', '<p>x</p>')).toHaveLength(1);
    expect(lockedBlockErrors('terms', '  ')).toHaveLength(1);
  });

  it('allows only plain formatting tags, with no attributes or comments', () => {
    const refused = [
      '<p><img src="https://evil.test/x.png"></p>',
      '<img src="//evil.test/x.png">',
      '<style>p{color:red}</style><p>x</p>',
      '<a href="https://evil.test">x</a>',
      '<span style="color:red">x</span>',
      '<p class="x">x</p>',
      '<p>x</p><!-- hidden -->',
      '<table><tr><td>x</td></tr></table>',
    ];
    for (const html of refused) expect(lockedBlockErrors('terms', html), html).not.toEqual([]);
    expect(lockedBlockErrors('terms', '<img src="//evil.test/x.png">')[0]).toContain('<img>');
    expect(lockedBlockErrors('terms', '<div><p><b>Terms</b> <i>net</i> <u>30</u><br/><strong>a</strong> <em>b</em></p><ol><li>x</li></ol><ul><li>y</li></ul></div>')).toEqual([]);
  });

  it('lets locked text name the kit terms but no other field', () => {
    expect(lockedBlockErrors('terms', '<p>A {{terms.depositPct}}% deposit, valid {{terms.validityDays}} days, {{terms.paymentTerms}}.</p>')).toEqual([]);
    expect(lockedBlockErrors('terms', '<p>{{walls.0.price}}</p>')[0]).toContain('{{walls.0.price}}');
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

  it('tells the model about samples it could not read', () => {
    expect(setupUserContent('hi', [], ['b.pdf is over 10 MB and was not read.'])).toBe('hi\n\n(System note: b.pdf is over 10 MB and was not read.)');
  });

  it('sends uploaded samples as document blocks ahead of the text', () => {
    expect(setupUserContent('hi', [])).toBe('hi');
    expect(setupUserContent('read these', [{ filename: 'a.pdf', base64: 'QUJD' }])).toEqual([
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' }, title: 'a.pdf', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'read these' },
    ]);
  });
});
