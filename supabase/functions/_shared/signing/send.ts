// Sending a quote for signature: the request, what stops it, and what the dealer is told. The edge function does the IO.
import { bidBlockers } from '../bid/flags.ts';
import { LOCKED } from '../bid/lock.ts';
import { diffVersions } from '../bid/math.ts';
import { price } from '../bid/pricing.ts';
import type { Priced, PricingOp, Snapshot } from '../bid/types.ts';
import { isEmail } from './email.ts';

export const CHANGED = 'The document changed. Look it over again before sending.';
export const STALE = 'A newer price was applied. Look the document over again before sending.';
export const NOT_SENT = "The proposal wasn't sent. Try again.";
export const SENDS_PER_HOUR = 20;
/** Per company: new accounts each get their own hourly limit, so the org needs one too. */
export const ORG_SENDS_PER_DAY = 100;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DEFAULT_DAYS = 30;

const IDS = ['proposalId', 'variationId', 'versionId', 'renderId'] as const;
export type SendRequest = Record<typeof IDS[number], string> & {
  client: { name: string; email: string; company: string | null }; message: string | null; expiresInDays: number;
};

export function sendRequest(body: unknown): SendRequest | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  for (const k of IDS) if (typeof b[k] !== 'string' || !UUID.test(b[k] as string)) return { error: `${k} is required` };
  const c = (b.client ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const name = text(c.name), email = text(c.email), company = text(c.company), message = text(b.message);
  if (!name) return { error: "Enter the customer's name." };
  if (name.length > 200 || company.length > 200) return { error: "The customer's name and company can be up to 200 characters." };
  if (!isEmail(email)) return { error: "Enter the customer's email address." };
  if (message.length > 5000) return { error: 'The message can be up to 5000 characters.' };
  const expiresInDays = b.expiresInDays ?? DEFAULT_DAYS;
  if (!Number.isInteger(expiresInDays) || (expiresInDays as number) < 1 || (expiresInDays as number) > 365) return { error: 'The link can stay open for 1 to 365 days.' };
  const ids = Object.fromEntries(IDS.map((k) => [k, b[k]])) as Record<typeof IDS[number], string>;
  return { ...ids, client: { name, email, company: company || null }, message: message || null, expiresInDays: expiresInDays as number };
}

const originOf = (url: string | null | undefined) => { try { return new URL(url ?? '').origin; } catch { return null; } };
const isLocal = (origin: string | null) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '');

/** The link goes to a customer, so a request can't choose where it points, except between ports on a developer's machine. */
export function signingOrigin(appUrl: string | undefined, requestOrigin: string | null): string {
  const app = originOf(appUrl) ?? 'https://www.qwohter.com';
  const asked = originOf(requestOrigin);
  return isLocal(app) && isLocal(asked) ? asked! : app;
}

/** record_quote_send's errors, for a dealer. */
export function sendRefusal(message: string): { status: number; error: string } {
  if (message.includes(LOCKED)) return { status: 409, error: LOCKED };
  if (message.includes('document does not match')) return { status: 409, error: CHANGED };
  if (message.includes('stale version') || message.includes('total does not match')) return { status: 409, error: STALE };
  return { status: 502, error: NOT_SENT };
}

type Blockers = Parameters<typeof bidBlockers>;

/** The same list the workspace shows before its Send dialog opens. */
export function sendIssues(
  version: { number: number; snapshot: Snapshot; ops: PricingOp[]; totals: Priced }, live: Snapshot, docs: Blockers[0], lines: Blockers[1],
): string[] {
  const unapplied = lines.length > 0 && diffVersions(
    { snapshot: version.snapshot, ops: version.ops, priced: version.totals }, { snapshot: live, ops: version.ops, priced: price(live, version.ops) },
  ).length > 0;
  return [
    ...(lines.length ? [] : ['No lines yet. Drop the manufacturer quote in the chat.']),
    ...(unapplied ? [`Changes since version ${version.number} aren't applied yet. Apply a price in the chat to save them.`] : []),
    ...bidBlockers(docs, lines),
  ];
}

const DOUBLE_CLICK_MS = 60_000;

/** For a link that already existed: was this same message emailed moments ago (a double click), or should it go out now? */
export function earlierEmail(
  last: { created_at: string; event_data: { email_sent?: boolean; custom_body?: string | null } | null } | null, message: string | null, now: Date,
): 'sent' | 'send' | 'wait' {
  if (!last) return 'wait';
  return last.event_data?.email_sent && (last.event_data.custom_body ?? null) === message && now.getTime() - new Date(last.created_at).getTime() < DOUBLE_CLICK_MS ? 'sent' : 'send';
}
