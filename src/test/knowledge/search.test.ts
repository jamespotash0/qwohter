import { describe, expect, it, vi } from 'vitest';
import { knowledgeReader, KNOWLEDGE_TOOLS } from '@shared/knowledge/search.ts';
import { READ_TOOLS } from '@shared/ask/tools.ts';

const A = '11111111-1111-4111-8111-111111111111', F = '22222222-2222-4222-8222-222222222222';
function client(results: Record<string, unknown>) {
  const filters: [string, string, unknown][] = [];
  const from = (t: string) => { const q: Record<string, unknown> = {}; for (const m of ['select', 'order', 'limit', 'maybeSingle']) q[m] = () => q; q.eq = (k: string, v: unknown) => { filters.push([t, k, v]); return q; }; q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: results[t] ?? null, error: null }).then(ok); return q; };
  return { from, rpc: vi.fn(async () => ({ data: results.search ?? [], error: null })), filters };
}

describe('Knowledge tools', () => {
  it('search every type of article, in this company', async () => {
    const db = client({ search: [{ article_id: A, title: 'Install SOP', type: 'sop', file_id: null, filename: null, page: null, label: null, snippet: 'add a lift' }] });
    expect(await knowledgeReader(db, 'org').search_knowledge({ query: 'lift' })).toEqual([{ article_id: A, title: 'Install SOP', type: 'sop', snippet: 'add a lift' }]);
    expect(db.rpc).toHaveBeenCalledWith('search_knowledge', { p_organization_id: 'org', p_query: 'lift' });
    expect(await knowledgeReader(client({}), 'org').search_knowledge({ query: 'zebra' })).toHaveProperty('note');
  });

  it('fall back to the single words, so one extra word never hides a rule', async () => {
    const sop = { article_id: A, title: 'Install SOP', type: 'sop', file_id: F, filename: 'sop.pdf', page: 1, label: null, snippet: 'add a lift' };
    const db = client({});
    db.rpc.mockImplementation((async (_: string, a: { p_query: string }) => ({ data: a.p_query === 'lift' ? [sop] : [], error: null })) as never);
    expect(await knowledgeReader(db, 'org').search_knowledge({ query: 'lift 16 foot' })).toEqual([expect.objectContaining({ title: 'Install SOP', matched_only: 'lift' })]);
  });

  it('do not repeat a page found both ways', async () => {
    const hit = { article_id: A, title: 'T', type: 'sop', file_id: null, filename: null, page: null, label: null, snippet: 's' };
    expect(await knowledgeReader(client({ search: [hit] }), 'org').search_knowledge({ query: 'lift crew' })).toHaveLength(1);
  });

  it('link only to a page that was opened', async () => {
    const db = client({ knowledge_articles: { id: A, title: '2030 data', body_text: '' }, knowledge_files: { id: F, filename: 'spec.pdf' }, knowledge_pages: { page: 5, label: null, text: '51 STC' } });
    expect(await knowledgeReader(db, 'org').read_knowledge({ article_id: A, file_id: F, page: 5 }))
      .toMatchObject({ text: '51 STC', label: '2030 data, p. 5', href: `/knowledge/${A}?file=${F}&page=5` });
    expect(db.filters.filter(([, k, v]) => k === 'organization_id' && v === 'org')).toHaveLength(3);
    expect(db.filters).toContainEqual(['knowledge_files', 'article_id', A]);
  });

  it('answer bad or missing ids instead of failing', async () => {
    const read = knowledgeReader(client({}), 'org').read_knowledge;
    for (const i of [{}, { article_id: 'x' }, { article_id: A }, { article_id: A, file_id: "'; drop" }]) expect(await read(i)).toHaveProperty('error');
  });

  it('are offered to the dashboard assistant', () => {
    expect(READ_TOOLS.map((t) => t.name)).toEqual(expect.arrayContaining(KNOWLEDGE_TOOLS.map((t) => t.name)));
  });
});
