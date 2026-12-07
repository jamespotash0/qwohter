import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCKED } from '@shared/bid/lock.ts';
import { CHANGED, NOT_SENT, STALE } from '@shared/signing/send.ts';
import { CANCELLED, MAYBE_CANCELLED, MAYBE_SENT, NEWER, type SendIO, recordSend, refusedByDatabase, settleSignature } from '@shared/signing/settle.ts';

const raised = (message: string, code = 'P0001') => ({ data: null, error: { message, code } });
const lost = { data: null, error: { message: 'TypeError: fetch failed', code: '' } };

interface Row { id: string; name: string; company: string | null; path: string; status: string }
const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));

/** record_quote_send's rules for one document and one address, with other requests free to run between any two calls. */
function database(rows: Row[] = [], state = { locked: false, newest: true }) {
  const files = new Set(rows.map((r) => r.path));
  const open = () => rows.filter((r) => r.status === 'Pending');
  const send = async (name: string, company: string | null, over: Partial<SendIO> = {}, printing?: Promise<void>) => {
    // As the function does: read before printing.
    const known = new Set(open().map((r) => r.id));
    await printing;
    const path = `${name}/${company}/${Math.random()}`;
    files.add(path);
    const link = (r: Row, is_new: boolean) => ({ token_id: r.id, access_token: `a-${r.id}`, is_new });
    const io: SendIO = {
      isNewest: async () => { await tick(); return state.newest; },
      record: async () => {
        await tick();
        if (state.locked) return raised(LOCKED, '23514');
        const found = open()[0];
        if (found) return { data: [link(found, false)], error: null };
        const row = { id: `t${rows.length}`, name, company, path, status: 'Pending' };
        rows.push(row);
        return { data: [link(row, true)], error: null };
      },
      findByPdf: async () => { await tick(); const r = rows.find((x) => x.path === path); return r ? link(r, true) : null; },
      details: async (id) => { await tick(); const r = rows.find((x) => x.id === id)!; return { name: r.name, company: r.company }; },
      cancel: async (id) => {
        await tick();
        const r = rows.find((x) => x.id === id && x.status === 'Pending');
        if (r) r.status = 'Revoked';
        return { cancelled: !!r, error: null };
      },
      dropPdf: async () => { files.delete(path); },
      ...over,
    };
    return recordSend(io, { name, company }, known);
  };
  return { rows, files, open, send, state };
}
const acme = (): Row => ({ id: 'old', name: 'Jane', company: 'Acme', path: 'old.pdf', status: 'Pending' });

describe('recordSend', () => {
  it('reuses the link when the details are unchanged, and drops the extra PDF', async () => {
    const db = database([acme()]);
    expect(await db.send('Jane', 'Acme')).toMatchObject({ link: { token_id: 'old', is_new: false } });
    expect([...db.files]).toEqual(['old.pdf']);
  });

  it('replaces the link when the name or company was corrected, and keeps the new PDF', async () => {
    for (const [name, company] of [['Jane', 'Acme Ltd'], ['Jane', null], ['Janet', 'Acme']] as const) {
      const db = database([acme()]);
      expect(await db.send(name, company)).toMatchObject({ link: { is_new: true } });
      expect(db.rows[0]!.status).toBe('Revoked');
      expect(db.open()).toMatchObject([{ name, company }]);
      expect(db.files.has(db.open()[0]!.path)).toBe(true);
    }
  });

  it('ends with one open link however corrected sends overlap', async () => {
    for (let i = 0; i < 60; i++) {
      const db = database([acme()]);
      const results = await Promise.all([db.send('Jane', 'Beta'), db.send('Jane', 'Gamma'), db.send('Jane', i % 2 ? 'Gamma' : 'Beta')]);
      for (const r of results) if (!('link' in r)) expect(r).toEqual({ status: 409, error: NEWER });
      expect(db.open()).toHaveLength(1);
      const [left] = db.open();
      expect(results.some((r, n) => 'link' in r && r.link.token_id === left!.id && ['Beta', 'Gamma', i % 2 ? 'Gamma' : 'Beta'][n] === left!.company)).toBe(true);
      expect([...db.files].sort()).toEqual(db.rows.map((r) => r.path).sort());
    }
  });

  it('leaves a corrected link alone when an older, slower send finishes last', async () => {
    for (const before of [[], [acme()]]) {
      const db = database(before);
      let printed = () => {};
      const older = db.send('Jane', 'Wrong Co', {}, new Promise<void>((r) => { printed = r; }));
      const corrected = await db.send('Jane', 'Right Co');
      printed();
      expect(await older).toEqual({ status: 409, error: NEWER });
      expect(corrected).toMatchObject({ link: { token_id: db.open()[0]!.id, is_new: true } });
      expect(db.open()).toMatchObject([{ company: 'Right Co' }]);
      expect([...db.files].some((f) => f.includes('Wrong Co'))).toBe(false);
    }
  });

  it('keeps a link someone else made between cancelling the earlier one and recording again', async () => {
    const db = database([acme()]);
    const result = await db.send('Jane', 'Beta', {
      cancel: async () => {
        db.rows[0]!.status = 'Revoked';
        db.rows.push({ id: 'theirs', name: 'Jane', company: 'Gamma', path: 'theirs.pdf', status: 'Pending' });
        return { cancelled: true, error: null };
      },
    });
    expect(result).toEqual({ status: 409, error: NEWER });
    expect(db.open()).toMatchObject([{ id: 'theirs' }]);
  });

  it('cancels nothing and answers locked when the customer signed meanwhile', async () => {
    const db = database([acme()]);
    const result = await db.send('Jane', 'Beta', { cancel: async () => { db.rows[0]!.status = 'Signed'; db.state.locked = true; return { cancelled: false, error: null }; } });
    expect(result).toEqual({ status: 409, error: LOCKED });
    expect([db.rows.length, db.rows[0]!.status, [...db.files]]).toEqual([1, 'Signed', ['old.pdf']]);
  });

  it('says the earlier link is gone when recording then fails', async () => {
    for (const [answer, status, error] of [
      [raised('stale version'), 409, `${CANCELLED} ${STALE}`], [raised('deadlock detected', '40P01'), 502, `${CANCELLED} Try again.`],
    ] as const) {
      const db = database([acme()]);
      const record = vi.fn<SendIO['record']>().mockResolvedValueOnce({ data: [{ token_id: 'old', access_token: 'a', is_new: false }], error: null }).mockResolvedValue(answer);
      expect(await db.send('Jane', 'Beta', { record })).toEqual({ status, error });
      expect([...db.files]).toEqual(['old.pdf']);
    }
  });

  it('refuses a document replaced while the PDF was made, also between the two steps of a correction', async () => {
    const db = database([], { locked: false, newest: false });
    expect(await db.send('Jane', 'Acme')).toEqual({ status: 409, error: CHANGED });
    expect([db.rows, [...db.files]]).toEqual([[], []]);
    const second = database([acme()]);
    const isNewest = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(await second.send('Jane', 'Beta', { isNewest })).toEqual({ status: 409, error: `${CANCELLED} ${CHANGED}` });
  });

  it('deletes the PDF after a definite refusal only', async () => {
    const refused = database();
    expect(await refused.send('Jane', 'Acme', { record: async () => raised('stale version') })).toEqual({ status: 409, error: STALE });
    expect(refused.files.size).toBe(0);
    for (const answer of [lost, { data: null, error: null }, { data: null, error: { message: 'pool timeout', code: 'PGRST003' } }]) {
      const db = database();
      expect(await db.send('Jane', 'Acme', { record: async () => answer })).toEqual({ status: 502, error: MAYBE_SENT });
      expect(db.files.size).toBe(1);
    }
  });

  it('finds a send whose answer was lost after it was saved', async () => {
    const db = database();
    const first = await db.send('Jane', 'Acme', { record: async () => lost, findByPdf: async () => ({ token_id: 't', access_token: 'a', is_new: true }) });
    expect(first).toEqual({ link: { token_id: 't', access_token: 'a', is_new: true } });
    expect(db.files.size).toBe(1);
  });

  it('never calls a lost answer to the cancel a clean failure', async () => {
    const db = database([acme()]);
    expect(await db.send('Jane', 'Beta', { cancel: async () => ({ cancelled: false, error: lost.error }) })).toEqual({ status: 502, error: MAYBE_CANCELLED });
    const refused = database([acme()]);
    expect(await refused.send('Jane', 'Beta', { cancel: async () => ({ cancelled: false, error: { message: 'x', code: '42501' } }) })).toEqual({ status: 502, error: NOT_SENT });
  });

  it('treats a failed read before recording as not sent', async () => {
    const db = database();
    expect(await db.send('Jane', 'Acme', { isNewest: async () => { throw new Error('down'); } })).toEqual({ status: 502, error: NOT_SENT });
    expect(db.files.size).toBe(0);
  });
});

describe('refusedByDatabase', () => {
  it('trusts only codes that mean the transaction did not commit', () => {
    for (const code of ['P0001', '23514', '40P01', '57014']) expect(refusedByDatabase({ message: '', code })).toBe(true);
    for (const code of ['', undefined, 'PGRST003', '08006', '57P01', '40003', 'ECONNRESET']) expect(refusedByDatabase({ message: '', code })).toBe(false);
    expect(refusedByDatabase(null)).toBe(false);
  });
});

describe('settleSignature', () => {
  afterEach(() => { vi.useRealTimers(); });
  const run = async (answer: { data: string | null; error: { message: string; code?: string } | null }, saved = false) => {
    vi.useFakeTimers();
    const dropPdf = vi.fn(async () => {});
    const outcome = settleSignature({ accept: async () => answer, isSaved: async () => saved, dropPdf });
    await vi.runAllTimersAsync();
    return [await outcome, dropPdf.mock.calls.length];
  };
  it('keeps the signed PDF when accepted and deletes it when the answer is a refusal', async () => {
    expect(await run({ data: 'ok', error: null })).toEqual(['ok', 0]);
    for (const code of ['already_signed', 'revoked', 'expired', 'closed']) expect(await run({ data: code, error: null })).toEqual([code, 1]);
    expect(await run(raised('value too long', '22001'))).toEqual(['failed', 1]);
  });
  it('keeps the PDF when the answer was lost, whether or not the signature shows yet', async () => {
    expect(await run(lost, true)).toEqual(['ok', 0]);
    expect(await run(lost, false)).toEqual(['unknown', 0]);
    expect(await run({ data: null, error: null })).toEqual(['unknown', 0]);
  });
  it('finds a signature that is saved a moment after its answer was lost', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const outcome = settleSignature({ accept: async () => lost, isSaved: async () => Date.now() - start >= 2500, dropPdf: async () => {} });
    await vi.runAllTimersAsync();
    expect(await outcome).toBe('ok');
  });
});
