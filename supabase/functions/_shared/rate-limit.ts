// check_auth_rate_limit only reads; without record_auth_attempt nothing is ever counted.
interface Limit {
  p_identifier: string; p_identifier_type: 'ip' | 'email' | 'user'; p_attempt_type: string;
  p_max_attempts: number; p_window_minutes: number; p_block_duration_minutes: number;
}

/** Checks the limit, then counts this request. Throws on a DB error so callers can choose to fail open. */
// deno-lint-ignore no-explicit-any
export async function rateLimit(admin: any, limit: Limit): Promise<{ allowed: boolean }> {
  const { data, error } = await admin.rpc('check_auth_rate_limit', limit);
  if (error) throw error;
  if (data && !data.allowed) return { allowed: false };
  const { error: recordError } = await admin.rpc('record_auth_attempt', { ...limit, p_success: false });
  if (recordError) throw recordError;
  return { allowed: true };
}

export const clientIp = (req: Request) =>
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
