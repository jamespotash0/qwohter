/** An edge function's own message lives in the response body: `error` from our functions, `msg`/`message` from the gateway, or plain text. */
export async function functionError(error: { message: string; context?: unknown }): Promise<string> {
  const res = error.context;
  if (!(res instanceof Response)) return error.message;
  let text = '';
  try {
    text = (await res.text()).trim();
  } catch {
    return error.message;
  }
  try {
    const body = JSON.parse(text) as Record<string, unknown> | null;
    for (const key of ['error', 'msg', 'message']) {
      const v = body?.[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  } catch {
    // A short plain-text body (e.g. "Function not found") reads fine; an HTML error page does not.
    if (text && text.length <= 200 && !text.startsWith('<')) return text;
  }
  return error.message;
}
