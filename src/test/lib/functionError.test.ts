import { describe, expect, it } from 'vitest';
import { functionError } from '@/lib/functionError';

const err = (body: string, status = 500) => ({ message: 'Edge Function returned a non-2xx status code', context: new Response(body, { status }) });

describe('functionError', () => {
  it('reads error, msg or message from a JSON body', async () => {
    expect(await functionError(err('{"error":"Only owners and admins can change the proposal style."}', 403))).toBe('Only owners and admins can change the proposal style.');
    expect(await functionError(err('{"msg":"Invalid JWT"}', 401))).toBe('Invalid JWT');
    expect(await functionError(err('{"message":"no Route matched"}', 404))).toBe('no Route matched');
  });
  it('reads short plain text and falls back otherwise', async () => {
    expect(await functionError(err('Function not found', 404))).toBe('Function not found');
    expect(await functionError(err('<html>bad gateway</html>', 502))).toBe('Edge Function returned a non-2xx status code');
    expect(await functionError(err('{}'))).toBe('Edge Function returned a non-2xx status code');
    expect(await functionError({ message: 'offline' })).toBe('offline');
  });
});
