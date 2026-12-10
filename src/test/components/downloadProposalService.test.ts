import { afterEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
import { downloadQuote, pdfName } from '@/services/downloadProposalService';

const ask = { proposalId: 'p', variationId: 'v', renderId: 'r', fileName: '1001.1 Divider.pdf' };
afterEach(() => vi.restoreAllMocks());

describe('pdfName', () => {
  it('is the number and the project, safe on any computer', () => {
    expect(pdfName('1001.1', 'Conference room / divider')).toBe('1001.1 Conference room divider.pdf');
    expect(pdfName('1001.1', null)).toBe('1001.1.pdf');
    expect(pdfName('1001.1', 'A: "B" <C>|?*\\')).toBe('1001.1 A B C.pdf');
  });
});

describe('downloadQuote', () => {
  it('saves the file under its name', async () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' });
    invoke.mockResolvedValue({ data: blob, error: null });
    const saved: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(`${this.href} ${this.download}`); });
    await downloadQuote(ask);
    expect(invoke).toHaveBeenCalledWith('download-quote', { body: { proposalId: 'p', variationId: 'v', renderId: 'r' } });
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
    expect(saved).toEqual(['blob:x 1001.1 Divider.pdf']);
  });

  it("shows the server's reason", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'non-2xx', context: Response.json({ error: 'The document changed. Try again.' }, { status: 409 }) } });
    await expect(downloadQuote(ask)).rejects.toThrow('The document changed. Try again.');
  });

  it('never saves something that is not a file', async () => {
    invoke.mockResolvedValue({ data: 'hello', error: null });
    await expect(downloadQuote(ask)).rejects.toThrow("The PDF couldn't be made. Try again.");
  });
});
