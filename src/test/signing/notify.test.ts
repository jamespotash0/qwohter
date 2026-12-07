import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notifySigned } from '../../../supabase/functions/submit-signature/notify.ts';

const people: Record<string, object> = {
  s: { id: 's', email: 'sam@dealer.test', full_name: 'Sam' }, c: { id: 'c', email: 'cho@dealer.test', full_name: 'Cho' },
};
/** Answers like PostgREST: a column that isn't in the schema is an error, which is how the dealer's email went missing. */
const COLUMNS: Record<string, string[]> = { profiles: ['id', 'email', 'full_name'], notification_preferences: ['email_enabled', 'email_on_signature_signed'] };
const db = (prefs: object | null = null, broken = false) => ({
  from: (table: string) => {
    let id = '';
    const query = {
      select: (cols: string) => {
        for (const c of cols.split(',')) if (!COLUMNS[table]?.includes(c.trim())) throw new Error(`column ${table}.${c.trim()} does not exist`);
        return query;
      },
      eq: (_: string, v: string) => { id ||= v; return query; },
      maybeSingle: async () => (broken ? { data: null, error: { message: 'down' } } : { data: table === 'profiles' ? people[id] ?? null : prefs, error: null }),
    };
    return query;
  },
});
let sent: { to: string[]; subject: string; attachments?: { filename: string }[] }[];
const errors = () => (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => c.join(' ')).join('\n');
const run = (over: object = {}, supabase: unknown = db()) => notifySigned({
  supabase, resendApiKey: 'k', organizationId: 'o', sentBy: 's', createdBy: 'c', proposalNumber: 'P1', projectName: 'Hall', signerName: 'Jane', signerEmail: 'jane@example.test',
  pdfUrl: 'https://x/1', pdf: new Uint8Array(10), ...over,
});

beforeEach(() => {
  sent = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { sent.push(JSON.parse(init.body as string)); return new Response('{}'); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('notifySigned', () => {
  it('emails the sender, the customer and the creator once each, with the PDF', async () => {
    await run();
    expect(sent.map((m) => m.to[0])).toEqual(['sam@dealer.test', 'jane@example.test', 'cho@dealer.test']);
    expect(sent.every((m) => m.attachments?.[0]?.filename === 'P1 signed.pdf')).toBe(true);
  });
  it("respects the creator's preferences", async () => {
    await run({}, db({ email_enabled: true, email_on_signature_signed: false }));
    expect(sent.map((m) => m.to[0])).toEqual(['sam@dealer.test', 'jane@example.test']);
  });
  it('without a dealer address or a working lookup, logs it and still emails the customer alone', async () => {
    await run({ sentBy: null, createdBy: null });
    await run({}, db(null, true));
    expect(sent.map((m) => m.to[0])).toEqual(['jane@example.test', 'jane@example.test']);
    expect(errors()).toContain('No dealer address');
    expect(errors()).toContain('down');
  });
  it('never throws, and one failed email does not stop the next', async () => {
    let n = 0;
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { if (n++ === 0) throw new Error('mail down'); sent.push(JSON.parse(init.body as string)); return new Response('no', { status: 500 }); });
    await run();
    expect(sent).toHaveLength(2);
    await expect(run({ supabase: { from: () => { throw new Error('gone'); } } })).resolves.toBeUndefined();
  });
  it('does nothing without an email key', async () => {
    await run({ resendApiKey: undefined });
    expect(sent).toEqual([]);
  });
});
