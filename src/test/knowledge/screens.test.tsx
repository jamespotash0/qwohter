import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const s = vi.hoisted(() => ({ role: 'Admin', articles: [] as unknown[], article: null as unknown, hits: [] as unknown[], sections: [] as { id: string; name: string }[] }));
const api = vi.hoisted(() => ({ createSection: vi.fn(), renameSection: vi.fn(async () => {}), deleteSection: vi.fn(async () => {}), saveArticle: vi.fn(), addFiles: vi.fn(), readInto: vi.fn(async () => {}), pictureUrls: vi.fn(async () => new Map()), removeFile: vi.fn(async () => {}), suggestArticle: vi.fn(), writeArticle: vi.fn(), touchFile: vi.fn(async () => {}), downloadFile: vi.fn(async () => new File(['x'], 'x')) }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'u' }) }));
vi.mock('@/hooks/queries/useOrganization', () => ({ useCurrentOrganization: () => ({ organization: { id: 'o' }, role: s.role }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/knowledgeService', async (original) => ({
  ...(await original<object>()), ...api,
  fetchArticles: async () => s.articles, fetchSections: async () => s.sections, fetchArticle: async () => s.article, searchKnowledge: async () => s.hits,
}));
import { unsaved } from '@/lib/knowledge/unsaved';
import Knowledge from '@/pages/Knowledge';
import KnowledgeArticle from '@/pages/KnowledgeArticle';
import KnowledgeLayout from '@/components/features/knowledge/KnowledgeLayout';
import { ChangedElsewhere, SaveStopped } from '@/services/knowledgeService';

const article = (over: object) => ({ id: 'a1', type: 'general', title: 'Office hours', manufacturer: null, updated_at: '2026-12-07T12:00:00Z', files: 0, icon: null, preview: '', thumb: null, section_id: null, ...over });
const file = (over: object) => ({ id: 'f1', organization_id: 'o', article_id: 'a1', filename: 'spec.pdf', mime: 'application/pdf', size_bytes: 2048, status: 'ready', error: null, storage_path: 'o/a', created_at: '', updated_at: new Date().toISOString(), ...over });
const Where = () => { const l = useLocation(); return <output data-testid="at">{l.pathname + l.search}</output>; };
const show = (at: string) => {
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}><MemoryRouter initialEntries={[at]}>{children}</MemoryRouter></QueryClientProvider>;
  return render(<><Where /><Routes>
    <Route path="/knowledge" element={<KnowledgeLayout />}><Route index element={<Knowledge />} /><Route path=":articleId" element={<KnowledgeArticle />} /></Route>
  </Routes></>, { wrapper: wrap });
};
const at = () => screen.getByTestId('at').textContent;

beforeEach(() => {
  // Drafts left waiting by the test before.
  for (const id of ['new', 'a1']) unsaved.clear(`o/${id}`);
  Object.assign(s, { role: 'Admin', articles: [], article: null, hits: [], sections: [] });
  api.createSection.mockReset().mockImplementation(async (_: string, name: string) => { const n = { id: 'sec9', name }; s.sections = [...s.sections, n]; return n; });
  api.saveArticle.mockReset().mockResolvedValue('v2');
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
    expect(screen.getByRole('link', { name: 'Proposal Style' }).getAttribute('href')).toBe('/knowledge/proposal-style');
    // The cards are the list: no second sidebar.
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('lets members read but not add', async () => {
    s.role = 'Member'; s.articles = [article({})];
    show('/knowledge');
    await screen.findAllByText('Office hours');
    expect(screen.queryByRole('link', { name: /Add/ })).toBeNull();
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
    api.saveArticle.mockImplementation(async (_o: string, _i: null, d: { title: string }) => { if (d.title.includes('b.pdf')) throw new Error('No connection.'); return 'v'; });
    const { container } = show('/knowledge');
    await screen.findAllByText('Proposal Style');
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
    await screen.findAllByText('Proposal Style');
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
    expect(new Set(api.saveArticle.mock.calls.map((c) => c[1])).size).toBe(1);
    expect(api.saveArticle.mock.calls.map((c) => c[3])).toEqual([{ create: true }, { create: true }]);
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

describe('sections', () => {
  const night = { id: 'sec1', name: 'Night work' };
  it('shows a new section at once, ready for its first article', async () => {
    show('/knowledge');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Section' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Warranty' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Section' }));
    const section = await screen.findByRole('region', { name: 'Warranty' });
    expect(within(section).getByRole('link', { name: 'Add to Warranty' }).getAttribute('href')).toBe('/knowledge/new?section=sec9');
  });

  it('keeps the dialog open and says why when a name is taken', async () => {
    api.createSection.mockRejectedValue(new Error('You already have a section called SOPs.'));
    show('/knowledge');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Section' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'SOPs' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Section' }));
    expect(await within(dialog).findByText(/already have a section/)).toBeTruthy();
  });

  it('puts articles in their own section and not in General too', async () => {
    s.sections = [night]; s.articles = [article({ section_id: 'sec1', title: 'Quiet hours' }), article({ id: 'a2' })];
    show('/knowledge');
    expect(within(await screen.findByRole('region', { name: 'Night work' })).getByText('Quiet hours')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'General' })).queryByText('Quiet hours')).toBeNull();
  });

  it('says where the articles go before deleting one', async () => {
    s.sections = [night]; s.articles = [article({ section_id: 'sec1' })];
    show('/knowledge');
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Change Night work' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const q = await screen.findByRole('alertdialog');
    expect(q.textContent).toContain('1 article will move to General');
    fireEvent.click(within(q).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteSection).toHaveBeenCalledWith('sec1'));
  });

  it('members see sections that have something in them, and cannot change them', async () => {
    s.role = 'Member'; s.sections = [night, { id: 'sec2', name: 'Empty' }]; s.articles = [article({ section_id: 'sec1' })];
    show('/knowledge');
    await screen.findByRole('region', { name: 'Night work' });
    expect(screen.queryByRole('region', { name: 'Empty' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Section|Change/ })).toBeNull();
  });

  it('starts a new article in the section it was added to, whatever its file suggests', async () => {
    s.sections = [night];
    const { container } = show('/knowledge/new?section=sec1');
    await screen.findByLabelText('Title');
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'a.pdf')] } });
    await waitFor(() => expect(api.saveArticle).toHaveBeenLastCalledWith('o', expect.any(String), expect.objectContaining({ title: 'About a.pdf', type: 'general', sectionId: 'sec1' }), expect.anything()), { timeout: 3000 });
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

const full = (over: object = {}) => ({ ...article({}), organization_id: 'o', body: null, body_text: '', files: [], updated_at: 'v1', ...over });
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

describe('editing an article in place', () => {
  it('saves as it is typed, against the version that was opened', async () => {
    s.article = full();
    show('/knowledge/a1');
    await type('Title', 'Install rules');
    await waitFor(() => expect(api.saveArticle).toHaveBeenCalledWith('o', 'a1', expect.objectContaining({ title: 'Install rules' }), { opened: 'v1' }), { timeout: 3000 });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('a new article is created once, and keeps the same page when it gets its address', async () => {
    show('/knowledge/new?type=sop');
    const title = await screen.findByLabelText('Title');
    expect(api.saveArticle).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: 'Lifts' } });
    await waitFor(() => expect(at()).toMatch(/^\/knowledge\/[0-9a-f-]{36}$/), { timeout: 3000 });
    const id = at()!.split('/').pop();
    expect(api.saveArticle.mock.calls[0]).toEqual(['o', id, expect.objectContaining({ title: 'Lifts', type: 'sop' }), { create: true }]);
    expect(screen.getByLabelText('Title')).toBe(title);
    fireEvent.change(title, { target: { value: 'Lifts and crews' } });
    await waitFor(() => expect(api.saveArticle).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(api.saveArticle.mock.calls[1]).toEqual(['o', id, expect.objectContaining({ title: 'Lifts and crews' }), { opened: 'v2' }]);
  });

  it('opens again right after it was closed', async () => {
    s.article = full(); s.articles = [article({})];
    show('/knowledge/a1');
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getAllByText('Knowledge')[0]!);
    await waitFor(() => expect(at()).toBe('/knowledge'));
    fireEvent.click(within(await screen.findByRole('region', { name: 'General' })).getByRole('link', { name: /Office hours/ }));
    expect(await screen.findByLabelText('Title')).toBeTruthy();
  });

  it('brings back what could not be saved when leaving', async () => {
    s.article = full(); s.articles = [article({})];
    api.saveArticle.mockRejectedValue(new ChangedElsewhere());
    show('/knowledge/a1');
    await type('Title', 'Typed, then left at once');
    fireEvent.click(screen.getAllByText('Knowledge')[0]!);
    await waitFor(() => expect(api.saveArticle).toHaveBeenCalled());
    fireEvent.click(within(await screen.findByRole('region', { name: 'General' })).getByRole('link', { name: /Office hours/ }));
    expect(await screen.findByDisplayValue('Typed, then left at once')).toBeTruthy();
    expect(await screen.findByText(/Someone else changed this article/, {}, { timeout: 3000 })).toBeTruthy();
    api.saveArticle.mockResolvedValue('v9');
    fireEvent.click(screen.getByRole('button', { name: 'Keep Mine' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('keeps the type chosen by Add to SOPs when a file suggests another', async () => {
    const { container } = show('/knowledge/new?type=sop');
    await screen.findByLabelText('Title');
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'a.pdf')] } });
    await screen.findByDisplayValue('About a.pdf');
    expect(screen.queryByLabelText('Manufacturer')).toBeNull();
  });

  it("offers both versions when someone else saved first", async () => {
    s.article = full();
    api.saveArticle.mockRejectedValueOnce(new ChangedElsewhere());
    show('/knowledge/a1');
    await screen.findByLabelText('Title');
    s.article = full({ title: 'Theirs', updated_at: 'v5' });
    await type('Title', 'Mine');
    expect(await screen.findByText(/Someone else changed this article/, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByDisplayValue('Mine')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Mine' }));
    await waitFor(() => expect(api.saveArticle).toHaveBeenLastCalledWith('o', 'a1', expect.objectContaining({ title: 'Mine' }), {}));
  });

  it('keeps what was typed when the article is deleted meanwhile', async () => {
    s.article = full();
    api.saveArticle.mockRejectedValue(new SaveStopped('This article was removed while you were editing.'));
    const qc = client();
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/knowledge/a1']}><Where /><Routes><Route path="/knowledge/:articleId" element={<KnowledgeArticle />} /></Routes></MemoryRouter></QueryClientProvider>);
    await type('Title', 'A long afternoon of typing');
    s.article = null;
    await qc.invalidateQueries();
    expect(await screen.findByText(/This article was removed while you were editing/, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByDisplayValue('A long afternoon of typing')).toBeTruthy();
  });

  it('saves the last words when leaving', async () => {
    s.article = full(); s.articles = [article({})];
    show('/knowledge/a1');
    await type('Title', 'Last words');
    fireEvent.click(screen.getAllByText('Knowledge')[0]!);
    await waitFor(() => expect(at()).toBe('/knowledge'));
    expect(api.saveArticle).toHaveBeenCalledWith('o', 'a1', expect.objectContaining({ title: 'Last words' }), { opened: 'v1' });
  });

  it('fills an empty title from an attached file, and never replaces a typed one', async () => {
    const { container } = show('/knowledge/new');
    const title = await screen.findByLabelText('Title');
    const pick = (name: string) => fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], name)] } });
    pick('a.pdf');
    await screen.findByDisplayValue('About a.pdf');
    await waitFor(() => expect(screen.queryByText('Uploading…')).toBeNull());
    fireEvent.change(title, { target: { value: 'Mine' } });
    pick('b.pdf');
    await waitFor(() => expect(api.addFiles).toHaveBeenCalledTimes(2));
    expect(api.suggestArticle).toHaveBeenCalledTimes(1);
    expect((title as HTMLTextAreaElement).value).toBe('Mine');
  });

  it('is read-only for members, who cannot start one', async () => {
    s.role = 'Member'; s.article = full();
    const view = show('/knowledge/a1');
    expect(await screen.findByRole('heading', { name: 'Office hours' })).toBeTruthy();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.queryByRole('button', { name: /Write with AI|More/ })).toBeNull();
    view.unmount();
    show('/knowledge/new');
    await waitFor(() => expect(at()).toBe('/knowledge'));
  });
});

describe('Write with AI', () => {
  const ask = async (text: string) => {
    fireEvent.change(await screen.findByLabelText('Tell the AI how you work'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  };
  const start = async () => fireEvent.click(await screen.findByRole('button', { name: 'Write with AI' }));
  const pause = () => new Promise((r) => setTimeout(r, 1100));
  beforeEach(() => api.writeArticle.mockReset().mockResolvedValue({ reply: 'What does a lift cost you?', article: { title: 'Install SOP', type: 'sop', markdown: '## Lifts\n\n- Over 14 feet: add a lift' }, links: [] }));

  it('shows the draft, and saves it only once it is kept', async () => {
    show('/knowledge/new');
    await start();
    await ask('over 14 feet we need a lift');
    expect(await screen.findByText('What does a lift cost you?')).toBeTruthy();
    expect(screen.getByText('Over 14 feet: add a lift')).toBeTruthy();
    await type('Title', 'Install SOP, edited');
    await pause();
    expect(api.saveArticle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(api.saveArticle).toHaveBeenCalledWith('o', expect.any(String), expect.objectContaining({ title: 'Install SOP, edited', type: 'sop', bodyText: expect.stringContaining('Over 14 feet') }), { create: true }), { timeout: 3000 });
  });

  it('Discard puts everything back', async () => {
    s.article = full({ body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Our own words' }] }] }, body_text: 'Our own words' });
    show('/knowledge/a1');
    await start();
    await ask('lifts');
    await screen.findByText('Over 14 feet: add a lift');
    await ask('more');
    await waitFor(() => expect(api.writeArticle).toHaveBeenCalledTimes(2));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Our own words')).toBeTruthy();
    expect(screen.queryByText('Over 14 feet: add a lift')).toBeNull();
    await pause();
    expect(api.saveArticle).not.toHaveBeenCalled();
  });

  it('a draft nobody decided on is still there after leaving and coming back', async () => {
    s.article = full(); s.articles = [article({})];
    show('/knowledge/a1');
    await start();
    await ask('lifts');
    await screen.findByText('Over 14 feet: add a lift');
    fireEvent.click(screen.getAllByText('Knowledge')[0]!);
    await waitFor(() => expect(at()).toBe('/knowledge'));
    expect(api.saveArticle).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('region', { name: 'General' })).getByRole('link', { name: /Office hours/ }));
    expect(await screen.findByText('Over 14 feet: add a lift')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByText('Over 14 feet: add a lift')).toBeNull());
    expect(screen.getByDisplayValue('Office hours')).toBeTruthy();
    expect(api.saveArticle).not.toHaveBeenCalled();
  });

  it('attaching a file never saves the draft', async () => {
    const { container } = show('/knowledge/new');
    await start();
    await ask('lifts');
    await screen.findByText('Over 14 feet: add a lift');
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'a.pdf')] } });
    await waitFor(() => expect(api.addFiles).toHaveBeenCalled());
    expect(api.saveArticle).toHaveBeenCalledTimes(1);
    expect(api.saveArticle.mock.calls[0]![2]).toMatchObject({ bodyText: '', body: null });
  });

  it("is not interrupted by a coworker's save", async () => {
    s.article = full();
    let answer!: (t: unknown) => void;
    api.writeArticle.mockReturnValue(new Promise((r) => { answer = r; }));
    const qc = client();
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/knowledge/a1']}><Where /><Routes><Route path="/knowledge" element={<KnowledgeLayout />}><Route path=":articleId" element={<KnowledgeArticle />} /></Route></Routes></MemoryRouter></QueryClientProvider>);
    await start();
    await ask('lifts');
    s.article = full({ title: 'Theirs', updated_at: 'v5' });
    await qc.invalidateQueries();
    answer({ reply: 'Here it is', article: { title: 'x', type: 'sop', markdown: 'The new rule' }, links: [] });
    expect(await screen.findByText('The new rule')).toBeTruthy();
  });

  it('sends the article as it is now, and keeps a typed title', async () => {
    show('/knowledge/new');
    await type('Title', 'My rules');
    await start();
    await ask('lifts');
    await screen.findByText('What does a lift cost you?');
    await ask('$900 a day');
    await waitFor(() => expect(api.writeArticle).toHaveBeenCalledTimes(2));
    const [, sent, history, message] = api.writeArticle.mock.calls[1]!;
    expect(sent).toMatchObject({ title: 'My rules', markdown: expect.stringContaining('Over 14 feet') });
    expect(history).toEqual([{ role: 'user', content: 'lifts' }, { role: 'assistant', content: 'What does a lift cost you?' }]);
    expect(message).toBe('$900 a day');
  });

  it('keeps the request when it fails, with Retry', async () => {
    api.writeArticle.mockRejectedValueOnce(new Error('No connection.'));
    show('/knowledge/new');
    await start();
    await ask('lifts');
    expect(await screen.findByText(/No connection/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('What does a lift cost you?')).toBeTruthy();
  });

  it('is not offered for manufacturer specs', async () => {
    s.article = full({ type: 'spec' });
    show('/knowledge/a1');
    await screen.findByLabelText('Manufacturer');
    expect(screen.queryByRole('button', { name: 'Write with AI' })).toBeNull();
  });
});
