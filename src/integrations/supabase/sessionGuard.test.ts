import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError } from '@supabase/supabase-js';
import { sessionGuardFetch } from './sessionGuard';

const RPC = 'https://x.supabase.co/rest/v1/rpc/decide_ai_action';
const FN = 'https://x.supabase.co/functions/v1/ask';
const asAnon = { headers: { Authorization: 'Bearer anon' } };
const asUser = { headers: { Authorization: 'Bearer user' } };

function setup(refresh: () => Promise<unknown>) {
  const auth = { refreshSession: vi.fn(refresh), signOut: vi.fn(async () => ({ error: null })) };
  const send = vi.fn(async () => new Response('{}'));
  const guarded = sessionGuardFetch('anon', 'sb-auth-token', () => ({ auth }) as never, send as never);
  const sentAs = () => new Headers((send.mock.calls.at(-1) as unknown as [string, RequestInit])[1].headers).get('Authorization');
  return { auth, send, guarded, sentAs };
}

describe('sessionGuardFetch', () => {
  // The test setup mocks localStorage; this stands in for a stored sign-in.
  const stored = (v: string | null) => vi.mocked(localStorage.getItem).mockReturnValue(v);
  beforeEach(() => { stored(null); });

  it('leaves signed-out pages and signed-in requests alone', async () => {
    const { auth, guarded, sentAs } = setup(async () => ({}));
    await guarded(RPC, asAnon);
    stored('{}');
    await guarded(RPC, { headers: { Authorization: 'Bearer user' } });
    expect(sentAs()).toBe('Bearer user');
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });

  it('renews a stored session instead of sending the anon key', async () => {
    stored('{}');
    const { guarded, sentAs } = setup(async () => ({ data: { session: { access_token: 'fresh' } }, error: null }));
    await guarded(RPC, asAnon);
    expect(sentAs()).toBe('Bearer fresh');
  });

  it('signs out when the session cannot be renewed', async () => {
    stored('{}');
    const { auth, send, guarded } = setup(async () => ({ data: { session: null }, error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found') }));
    await expect(guarded(RPC, asAnon)).rejects.toThrow('Your sign-in expired');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(send).not.toHaveBeenCalled();
  });

  it('signs out when a function rejects a session ended on another device', async () => {
    stored('{}');
    const { auth, send, guarded } = setup(async () => ({ data: { session: null }, error: new AuthApiError('Session not found', 403, 'session_not_found') }));
    send.mockResolvedValueOnce(new Response('{"error":"Unauthorized"}', { status: 401 }));
    await expect(guarded(FN, asUser)).rejects.toThrow('Your sign-in expired');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('retries a function once with a renewed token', async () => {
    stored('{}');
    const { send, guarded, sentAs } = setup(async () => ({ data: { session: { access_token: 'fresh' } }, error: null }));
    send.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    const res = await guarded(FN, asUser);
    expect(res.status).toBe(200);
    expect(sentAs()).toBe('Bearer fresh');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('passes a database 401 through untouched', async () => {
    stored('{}');
    const { auth, send, guarded } = setup(async () => ({}));
    send.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect((await guarded(RPC, asUser)).status).toBe(401);
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });
});
