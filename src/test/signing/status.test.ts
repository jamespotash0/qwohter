import { describe, expect, it } from 'vitest';
import { blocked, isSigningToken, quoteClosed, signingBlock } from '@shared/signing/status.ts';

const now = new Date('2026-12-06T12:00:00Z');
const link = (status: string, expires_at: string | null = null) => ({ status, expires_at });

describe('signingBlock', () => {
  it('lets open links through in any casing', () => {
    for (const s of ['Pending', 'Viewed', 'pending', 'VIEWED']) expect(signingBlock(link(s), now)).toBeNull();
    expect(signingBlock(link('Viewed', '2026-12-06T12:00:01Z'), now)).toBeNull();
  });

  it('stops signed, revoked and expired links in any casing', () => {
    for (const [s, code] of [['Signed', 'already_signed'], ['Revoked', 'revoked'], ['Expired', 'expired']] as const) {
      for (const v of [s, s.toLowerCase(), s.toUpperCase()]) expect(signingBlock(link(v), now)?.code).toBe(code);
    }
  });

  it('stops an open link at its expiry, to the moment, as the database does', () => {
    expect(signingBlock(link('Pending', '2026-12-06T12:00:00Z'), now)?.code).toBe('expired');
    expect(signingBlock(link('Viewed', '2026-12-01T00:00:00+00:00'), now)?.code).toBe('expired');
  });

  it('says what happened to the link, not that it ran out, when both are true', () => {
    expect(signingBlock(link('Signed', '2020-01-01T00:00:00Z'), now)?.code).toBe('already_signed');
    expect(signingBlock(link('Revoked', '2020-01-01T00:00:00Z'), now)?.code).toBe('revoked');
  });

  it('refuses a status it does not know', () => {
    expect(signingBlock(link('Paused'), now)?.code).toBe('revoked');
    expect(signingBlock({ status: null, expires_at: null }, now)?.code).toBe('revoked');
  });
});

describe('blocked', () => {
  it("words every answer accept_quote_signature gives, and one it doesn't", () => {
    for (const code of ['already_signed', 'revoked', 'expired', 'closed']) expect(blocked(code)).toMatchObject({ code, message: expect.stringMatching(/\.$/) });
    expect(blocked('something new').code).toBe('closed');
    expect(blocked('toString').code).toBe('closed');
  });
});

describe('quoteClosed', () => {
  it('only a submitted quote can be signed; legacy proposals are not checked', () => {
    expect(quoteClosed({ flow: 'quote', status: 'Submitted' })).toBeNull();
    for (const status of ['Draft', 'On-Hold', 'Rejected', 'Won', null]) expect(quoteClosed({ flow: 'quote', status })?.code).toBe('closed');
    expect(quoteClosed({ flow: 'legacy', status: 'Draft' })).toBeNull();
  });
});

describe('isSigningToken', () => {
  it('accepts only a uuid string', () => {
    expect(isSigningToken('3f0e6a52-7f0f-4c5e-9d0a-0d6b8a1c2e3f')).toBe(true);
    for (const v of ['', 'abc', "x' or 1=1", null, 5, {}, ['3f0e6a52-7f0f-4c5e-9d0a-0d6b8a1c2e3f']]) expect(isSigningToken(v)).toBe(false);
  });
});
