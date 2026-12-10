import { describe, expect, it } from 'vitest';
import { mentionedIds } from './MentionInput';

describe('mentionedIds', () => {
  const map = { 'Jane Doe': 'j', Bo: 'b' };
  it('finds a name followed by more words', () => {
    expect(mentionedIds('@Jane Doe please check with @Bo', map)).toEqual(['j', 'b']);
  });
  it('drops a name once its mention is deleted', () => {
    expect(mentionedIds('Jane Doe please check', map)).toEqual([]);
  });
});
