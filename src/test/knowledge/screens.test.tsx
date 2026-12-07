import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const s = vi.hoisted(() => ({ role: 'Admin', articles: [] as unknown[], article: null as unknown, hits: [] as unknown[] }));
const api = vi.hoisted(() => ({ saveArticle: vi.fn(), addFiles: vi.fn(), readInto: vi.fn(async () => {}), suggestArticle: vi.fn(), writeArticle: vi.fn(), touchFile: vi.fn(async () => {}), downloadFile: vi.fn(async () => new File(['x'], 'x')) }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'u' }) }));
vi.mock('@/hooks/queries/useOrganization', () => ({ useCurrentOrganization: () => ({ organization: { id: 'o' }, role: s.role }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/knowledgeService', async (original) => ({
  ...(await original<object>()), ...api,
  fetchArticles: async () => s.articles, fetchArticle: async () => s.article, searchKnowledge: async () => s.hits,
}));
import Knowledge from '@/pages/Knowledge';
import KnowledgeArticle from '@/pages/KnowledgeArticle';
import KnowledgeEdit from '@/pages/KnowledgeEdit';

const article = (over: object) => ({ id: 'a1', type: 'general', title: 'Office hours', manufacturer: null, updated_at: '2026-12-07T12:00:00Z', files: 0, ...over });
const file = (over: object) => ({ id: 'f1', organization_id: 'o', article_id: 'a1', filename: 'spec.pdf', mime: 'application/pdf', size_bytes: 2048, status: 'ready', error: null, storage_path: 'o/a', created_at: '', updated_at: new Date().toISOString(), ...over });
const Where = () => { const l = useLocation(); return <output data-testid="at">{l.pathname + l.search}</output>; };
const show = (at: string) => {
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{children}</MemoryRouter></QueryClientProvider>;
  return render(<><Where /><Routes>
    <Route path="/knowledge" element={<Knowledge />} /><Route path="/knowledge/new" element={<KnowledgeEdit />} />
    <Route path="/knowledge/:articleId" element={<KnowledgeArticle />} /><Route path="/knowledge/:articleId/edit" element={<KnowledgeEdit />} />
  </Routes></>, { wrapper: wrap });
};
const at = () => screen.getByTestId('at').textContent;

beforeEach(() => {
  Object.assign(s, { role: 'Admin', articles: [], article: null, hits: [] });
  api.saveArticle.mockReset().mockResolvedValue('new1');
  api.readInto.mockReset().mockResolvedValue(undefined);
  api.addFiles.mockReset().mockResolvedValue({ added: [], errors: [] });
  api.suggestArticle.mockReset().mockImplementation(async (_: string, f: File) => ({ title: `About ${f.name}`, type: 'spec', manufacturer: 'KWIK-WALL' }));
});

describe('Knowledge home', () => {
  it('groups articles by type, and specs by manufacturer', async () => {
    s.articles = [article({}), article({ id: 'a2', type: 'spec', title: '2030 data', manufacturer: 'KWIK-WALL' }), article({ id: 'a3', type: 'spec', title: 'Acousti-Seal', manufacturer: 'Modernfold' })];
    show('/knowledge');
    const specs = await screen.findByRole('region', { name: 'Manufacturer specs' });
    expect(within(specs).getByText('KWIK-WALL')).toBeTruthy();
    expect(within(specs).getByRole('link', { name: /2030 data/ }).getAttribute('href')).toBe('/knowledge/a2');
    expect(within(screen.getByRole('region', { name: 'General' })).getByText('Office hours')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Proposal Style/ }).getAttribute('href')).toBe('/knowledge/proposal-style');
  });

  it('lets members read but not add', async () => {
    s.role = 'Member'; s.articles = [article({})];
    show('/knowledge');
    await screen.findByText('Office hours');
    expect(screen.queryByRole('link', { name: /Add Article/ })).toBeNull();
  });

  it('opens a search result at its page', async () => {
    s.articles = [article({})];
    s.hits = [{ article_id: 'a2', title: '2030 data', type: 'spec', file_id: 'f1', filename: 'spec.pdf', page: 5, label: null, snippet: 'ratings to 51 STC' }];
    show('/knowledge');
    fireEvent.change(await screen.findByPlaceholderText(/Search/), { target: { value: 'STC 51' } });
    const hit = await screen.findByRole('link', { name: /2030 data/ });
    expect(hit.getAttribute('href')).toBe('/knowledge/a2?file=f1&page=5');
    expect(hit.textContent).toContain('p. 5');
  });

  it('saves one article per dropped file, and keeps the ones that fail', async () => {
    api.saveArticle.mockImplementation(async (_o: string, _i: null, d: { title: string }) => { if (d.title.includes('b.pdf')) throw new Error('No connection.'); return 'x'; });
    const { container } = show('/knowledge');
    await screen.findByRole('link', { name: /Proposal Style/ });
    fireEvent.drop(container.querySelector('[data-drop]')!, { dataTransfer: { files: [new File(['x'], 'a.pdf'), new File(['x'], 'b.pdf')], types: ['Files'] } });
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('About b.pdf');
    expect(api.saveArticle).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add 2 Articles' }));
    expect(await within(dialog).findByText('No connection.')).toBeTruthy();
    expect(within(dialog).queryByDisplayValue('About a.pdf')).toBeNull();
    expect(api.addFiles).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('button', { name: 'Add Article' })).toBeTruthy();
  });
});

describe('dropped files', () => {
  const drop = async (...files: File[]) => {
    const { container } = show('/knowledge');
    await screen.findByRole('link', { name: /Proposal Style/ });
    fireEvent.drop(container.querySelector('[data-drop]')!, { dataTransfer: { files, types: ['Files'] } });
    return screen.findByRole('dialog');
  };

  it('a failed upload is tried again on the same article', async () => {
    api.addFiles.mockResolvedValueOnce({ added: [], errors: ['a.pdf: network'] });
    const dialog = await drop(new File(['x'], 'a.pdf'));
    await within(dialog).findByDisplayValue('About a.pdf');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Article' }));
    await within(dialog).findByText(/a\.pdf: network/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Article' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.saveArticle.mock.calls.map((c) => c[1])).toEqual([null, 'new1']);
  });

  it('makes no article for a file that can never upload', async () => {
    const big = Object.defineProperty(new File(['x'], 'big.pdf'), 'size', { value: 60 * 1024 * 1024 });
    const dialog = await drop(big);
    expect(await within(dialog).findByText('big.pdf is over 50 MB.')).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Add Article' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.suggestArticle).not.toHaveBeenCalled();
  });

  it('are read one at a time, however many are dropped', async () => {
    let now = 0; let most = 0;
    api.readInto.mockImplementation(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; });
    api.addFiles.mockImplementation(async (_o: string, _a: string, fs: File[]) => ({ added: fs.map((f) => ({ row: file({ id: f.name }), file: f })), errors: [] }));
    const dialog = await drop(...['a', 'b', 'c', 'd'].map((n) => new File(['x'], `${n}.pdf`)));
    await within(dialog).findByDisplayValue('About d.pdf');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add 4 Articles' }));
    await waitFor(() => expect(api.readInto).toHaveBeenCalledTimes(4));
    expect(most).toBe(1);
  });
});

it('keeps the search in the address, so Back returns to it', async () => {
  s.hits = [{ article_id: 'a2', title: '2030 data', type: 'spec', file_id: null, filename: null, page: null, label: null, snippet: '' }];
  show('/knowledge?q=STC%2051');
  expect(((await screen.findByPlaceholderText(/Search/)) as HTMLInputElement).value).toBe('STC 51');
  expect(await screen.findByRole('link', { name: /2030 data/ })).toBeTruthy();
});

describe('Knowledge article', () => {
  it('says when an article is gone', async () => {
    show('/knowledge/zzz');
    expect(await screen.findByText('This article was removed')).toBeTruthy();
  });

  it('offers Retry for a failed or stalled file, to people who can edit', async () => {
    s.article = { ...article({}), organization_id: 'o', body: null, files: [file({}), file({ id: 'f2', filename: 'old.pdf', status: 'reading', updated_at: '2026-01-01T00:00:00Z' }), file({ id: 'f3', filename: 'bad.pdf', status: 'failed', error: 'Invalid PDF.' })] };
    const view = show('/knowledge/a1');
    expect(await screen.findByText('Invalid PDF.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Retry/ })).toHaveLength(2);
    view.unmount();
    s.role = 'Member';
    show('/knowledge/a1');
    await screen.findByText('Invalid PDF.');
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
  });
});

describe('Knowledge editor', () => {
  it('needs a title, then saves and opens the article', async () => {
    show('/knowledge/new');
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Give the article a title.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Install SOP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(at()).toBe('/knowledge/new1'));
    expect(api.saveArticle).toHaveBeenCalledWith('o', null, expect.objectContaining({ title: 'Install SOP', type: 'general', manufacturer: null }), undefined);
  });

  it('keeps what was typed when saving fails', async () => {
    api.saveArticle.mockRejectedValue(new Error('No connection.'));
    show('/knowledge/new');
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Install SOP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('No connection.')).toBeTruthy();
    expect(screen.getByDisplayValue('Install SOP')).toBeTruthy();
    expect(at()).toBe('/knowledge/new');
  });

  it('saves against the version it opened, and keeps the text when the article is deleted meanwhile', async () => {
    s.article = { ...article({}), organization_id: 'o', body: null, body_text: '', files: [], updated_at: 'v1' };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/knowledge/a1/edit']}><Where /><Routes><Route path="/knowledge/:articleId/edit" element={<KnowledgeEdit />} /><Route path="*" element={null} /></Routes></MemoryRouter></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'A long afternoon of typing' } });
    s.article = null;
    await qc.invalidateQueries();
    expect(screen.getByDisplayValue('A long afternoon of typing')).toBeTruthy();
    api.saveArticle.mockRejectedValue(new Error('This article was removed.'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This article was removed.')).toBeTruthy();
    expect(api.saveArticle.mock.calls[0]![3]).toBe('v1');
  });

  it('asks before leaving with unsaved changes', async () => {
    show('/knowledge/new');
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Half done' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const ask = await screen.findByRole('alertdialog');
    expect(at()).toBe('/knowledge/new');
    fireEvent.click(within(ask).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(at()).toBe('/knowledge'));
  });

  it('fills an empty title from an attached file, and never replaces a typed one', async () => {
    const { container } = show('/knowledge/new');
    const title = await screen.findByLabelText('Title');
    const pick = (name: string) => fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], name)] } });
    pick('a.pdf');
    await screen.findByDisplayValue('About a.pdf');
    fireEvent.change(title, { target: { value: 'Mine' } });
    pick('b.pdf');
    await screen.findByText('b.pdf');
    expect(api.suggestArticle).toHaveBeenCalledTimes(1);
    expect((title as HTMLInputElement).value).toBe('Mine');
  });

  describe('Write with AI', () => {
    const ask = async (text: string) => {
      fireEvent.change(await screen.findByLabelText('Tell the AI how you work'), { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    };
    beforeEach(() => api.writeArticle.mockReset().mockResolvedValue({ reply: 'What does a lift cost you?', article: { title: 'Install SOP', type: 'sop', markdown: '## Lifts\n\n- Over 14 feet: add a lift' }, links: [] }));

    it('puts the draft in the editor, and saves only on Save', async () => {
      show('/knowledge/new');
      fireEvent.click(await screen.findByRole('button', { name: 'Write with AI' }));
      await ask('over 14 feet we need a lift');
      expect(await screen.findByText('What does a lift cost you?')).toBeTruthy();
      expect(screen.getByText('Over 14 feet: add a lift')).toBeTruthy();
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Install SOP');
      expect(api.saveArticle).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveArticle).toHaveBeenCalledWith('o', null, expect.objectContaining({ type: 'sop', bodyText: expect.stringContaining('Over 14 feet') }), undefined));
    });

    it('sends the article as it is now, and keeps a typed title', async () => {
      show('/knowledge/new');
      fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'My rules' } });
      fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
      await ask('lifts');
      await screen.findByText('What does a lift cost you?');
      await ask('$900 a day');
      await waitFor(() => expect(api.writeArticle).toHaveBeenCalledTimes(2));
      const [, article, history, message] = api.writeArticle.mock.calls[1]!;
      expect(article).toMatchObject({ title: 'My rules', markdown: expect.stringContaining('Over 14 feet') });
      expect(history).toEqual([{ role: 'user', content: 'lifts' }, { role: 'assistant', content: 'What does a lift cost you?' }]);
      expect(message).toBe('$900 a day');
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('My rules');
    });

    it('keeps the request when it fails, with Retry', async () => {
      api.writeArticle.mockRejectedValueOnce(new Error('No connection.'));
      show('/knowledge/new');
      fireEvent.click(await screen.findByRole('button', { name: 'Write with AI' }));
      await ask('lifts');
      expect(await screen.findByText(/No connection/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('What does a lift cost you?')).toBeTruthy();
    });

    it('is not offered for manufacturer specs', async () => {
      s.article = { ...article({ type: 'spec' }), organization_id: 'o', body: null, body_text: '', files: [] };
      show('/knowledge/a1/edit');
      await screen.findByLabelText('Manufacturer');
      expect(screen.queryByRole('button', { name: 'Write with AI' })).toBeNull();
    });
  });

  it('is not shown to members', async () => {
    s.role = 'Member';
    show('/knowledge/new');
    await waitFor(() => expect(at()).toBe('/knowledge'));
  });
});
