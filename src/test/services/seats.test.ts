import { describe, expect, it } from 'vitest';
import { liveStripeKey, seatsFor } from '@shared/billing/seats.ts';
import { isServiceCaller } from '@shared/auth.ts';

describe('seat billing', () => {
  it('bills at least one seat', () => expect([seatsFor(0), seatsFor(null), seatsFor(4)]).toEqual([1, 1, 4]));
  it('never falls back to the test key', () => {
    expect(() => liveStripeKey(k => (k === 'STRIPE_SECRET_KEY_TEST' ? 'sk_test' : undefined))).toThrow('STRIPE_SECRET_KEY is not set.');
    expect(liveStripeKey(k => (k === 'STRIPE_SECRET_KEY' ? 'sk_live' : 'sk_test'))).toBe('sk_live');
  });
  it('lets only the service role run the sync', () => {
    expect(isServiceCaller('Bearer svc', 'svc')).toBe(true);
    expect([isServiceCaller('Bearer anon', 'svc'), isServiceCaller(null, 'svc'), isServiceCaller('Bearer ', ''), isServiceCaller('Bearer undefined', undefined)]).toEqual([false, false, false, false]);
  });
});
