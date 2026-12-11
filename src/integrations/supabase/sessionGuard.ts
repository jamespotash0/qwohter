// When a token refresh fails on a network error, supabase-js keeps the stored session but quietly sends
// requests with the anon key, so a signed-in user fails as signed out ("permission denied for function ...").
// This fetch catches that: it renews the session and sends the request as the user, or signs out cleanly.
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';

const DATA_API = /\/(rest|storage|functions)\/v1\//;
const FUNCTIONS = /\/functions\/v1\//;

export function sessionGuardFetch(
  anonKey: string,
  storageKey: string,
  getClient: () => Pick<SupabaseClient, 'auth'>,
  send: typeof fetch = (...args) => fetch(...args),
): typeof fetch {
  let renewing: Promise<string> | null = null;

  const renew = async () => {
    const { data, error } = await getClient().auth.refreshSession();
    if (data.session) return data.session.access_token;
    if (error && isAuthRetryableFetchError(error)) throw new Error("Can't reach the server. Check your connection and try again.");
    // The session is gone for good: signing out locally fires SIGNED_OUT, which takes the user to sign-in.
    await getClient().auth.signOut({ scope: 'local' });
    throw new Error('Your sign-in expired. Sign in again to carry on.');
  };

  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    const anon = headers.get('Authorization') === `Bearer ${anonKey}`;
    // Sign-in and invite pages call with the anon key on purpose; they hold no stored session.
    if (!DATA_API.test(url) || !localStorage.getItem(storageKey)) return send(input, init);

    const retry = async () => {
      renewing ??= renew().finally(() => { renewing = null; });
      headers.set('Authorization', `Bearer ${await renewing}`);
      return send(input, { ...init, headers });
    };
    if (anon) return retry();

    // A sign-out on another device ends this session, but its token still passes the database until it
    // expires. Edge functions check the session itself and answer 401: renew once, or sign out.
    const res = await send(input, init);
    return res.status === 401 && FUNCTIONS.test(url) ? retry() : res;
  };
}
