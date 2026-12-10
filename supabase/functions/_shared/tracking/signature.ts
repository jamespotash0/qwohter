// Providers sign each webhook body with their webhook secret; a leaked URL token alone can't forge one.
import type { ProviderName } from './types.ts';

async function hmac(secret: string, body: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
}

const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Constant time, so a signature cannot be recovered a character at a time. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** AfterShip: base64 HMAC in `aftership-hmac-sha256`. EasyPost: `hmac-sha256-hex=<hex>` in `x-hmac-signature`, NFKD secret. */
export async function signedByProvider(provider: ProviderName, rawBody: string, headers: Headers, secret: string): Promise<boolean> {
  if (provider === 'aftership') {
    return same(headers.get('aftership-hmac-sha256') ?? '', base64(await hmac(secret, rawBody)));
  }
  if (provider === 'easypost') {
    return same(headers.get('x-hmac-signature') ?? '', `hmac-sha256-hex=${hex(await hmac(secret.normalize('NFKD'), rawBody))}`);
  }
  return false;
}
