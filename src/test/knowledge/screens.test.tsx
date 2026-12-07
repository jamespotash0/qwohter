import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const s = vi.hoisted(() => ({ role: 'Admin', articles: [] as unknown[], article: null as unknown, hits: [] as unknown[] }));
const api = vi.hoisted(() => ({ saveArticle: vi.fn(), addFiles: vi.fn(), readInto: vi.fn(async () => {}), suggestArticle: vi.fn(), downloadFile: vi.fn(async () => new File(['x'], 'x')) }));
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
    expect(api.saveArticle).toHaveBeenCalledWith('o', null, expect.objectContaining({ title: 'Install SOP', type: 'general', manufacturer: null }));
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

  it('is not shown to members', async () => {
    s.role = 'Member';
    show('/knowledge/new');
    await waitFor(() => expect(at()).toBe('/knowledge'));
  });
});
