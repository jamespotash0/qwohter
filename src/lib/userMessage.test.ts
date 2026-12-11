import { describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/react', () => ({ captureMessage: vi.fn() }));
import * as Sentry from '@sentry/react';
import { GENERIC_ERROR, toUserMessage } from './userMessage';

describe('toUserMessage', () => {
  it('hides database errors and reports them', () => {
    const raw = 'new row violates row-level security policy for table "user_onboarding_progress"';
    expect(toUserMessage(raw)).toBe(GENERIC_ERROR);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(expect.stringContaining(raw), 'error');
  });

  it.each([
    'duplicate key value violates unique constraint "x_pkey"',
    'relation "public.foo" does not exist',
    'JWT expired',
    'Edge Function returned a non-2xx status code',
    "Cannot read properties of undefined (reading 'id')",
    "Could not save the manufacturer: Could not find the table 'public.manufacturer_profiles' in the schema cache",
  ])('hides %s', (raw) => expect(toUserMessage(raw)).toBe(GENERIC_ERROR));

  it("doesn't blame the user's connection for a failed fetch", () => {
    expect(toUserMessage('Upload failed: Failed to fetch')).toBe(GENERIC_ERROR);
  });

  it('keeps our own copy', () => {
    expect(toUserMessage('Please enter an email address')).toBe('Please enter an email address');
    expect(toUserMessage('Invalid email or password')).toBe('Invalid email or password');
  });
});
