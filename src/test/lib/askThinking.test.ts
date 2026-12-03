import { describe, expect, it } from 'vitest';
import { statusFor } from '@/components/features/dashboard/AskThinking';

describe('statusFor', () => {
  it('names the work the question implies', () => {
    expect(statusFor('What needs me today?')).toBe("Checking what's on your plate…");
    expect(statusFor('Proposals due this week')).toBe('Looking through your proposals…');
    expect(statusFor("What's my margin on Acme?")).toBe('Checking the numbers…');
    expect(statusFor('Read the Hufcor quote')).toBe('Reading your quote…');
    expect(statusFor('Draft an email to Sam')).toBe('Drafting that for you…');
    expect(statusFor('hello')).toBe('On it…');
  });
});
