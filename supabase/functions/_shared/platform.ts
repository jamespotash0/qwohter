// Is this request from the platform itself (pg_cron, another function)?
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isServiceCaller } from './auth.ts';

/**
 * The vault can hold the legacy service_role JWT while functions are given the newer secret key
 * (or the reverse), so an exact match alone refuses the scheduler. Failing that, Auth decides:
 * only a service key may list users.
 */
export async function isPlatformCaller(req: Request): Promise<boolean> {
  const authorization = req.headers.get('Authorization');
  //@ts-ignore
  if (isServiceCaller(authorization, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))) return true;
  const key = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!key) return false;
  //@ts-ignore
  const probe = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.auth.admin.listUsers({ page: 1, perPage: 1 });
  return !error;
}
