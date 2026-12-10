/** Super admin: what AI cost this month or last, by company, feature, model and person. */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { toUserMessage } from '@/lib/userMessage';

type Row = Database['public']['Functions']['admin_ai_costs']['Returns'][number];

/** Matches CAP_PER_SEAT_USD in supabase/functions/_shared/ai/limits.ts. */
const CAP_PER_SEAT_USD = 10;

const FEATURES: Record<string, string> = {
  classify: 'Reading quote files (sorting)', extract: 'Reading quote files (lines)', map: 'Reading quote files (columns)',
  chat: 'Pricing chat', document: 'Proposal writer', ask: 'Dashboard assistant', setup: 'Proposal style setup',
  knowledge_write: 'Knowledge writing', knowledge_suggest: 'Knowledge filing', knowledge_transcribe: 'Knowledge scanned pages',
};

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
const fmt = (n: number) => n.toLocaleString('en-US');

function monthRange(offset: number) {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset + 1, 1));
  return { from: from.toISOString(), to: to.toISOString(), label: from.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

interface Group { key: string; label: string; sub?: string; calls: number; cost: number; tokens: number }

function groupBy(rows: Row[], key: (r: Row) => string, label: (r: Row) => string, sub?: (r: Row) => string): Group[] {
  const out = new Map<string, Group>();
  for (const r of rows) {
    const k = key(r);
    const g = out.get(k) ?? { key: k, label: label(r), sub: sub?.(r), calls: 0, cost: 0, tokens: 0 };
    g.calls += Number(r.calls);
    g.cost += Number(r.cost_usd);
    g.tokens += Number(r.input_tokens) + Number(r.output_tokens);
    out.set(k, g);
  }
  return [...out.values()].sort((a, b) => b.cost - a.cost);
}

export function AdminAICostsPage() {
  const [offset, setOffset] = useState(0);
  const range = monthRange(offset);
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['admin-ai-costs', range.from],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_ai_costs', { p_from: range.from, p_to: range.to });
      if (error) throw error;
      return data ?? [];
    },
  });

  const total = rows.reduce((s, r) => s + Number(r.cost_usd), 0);
  const calls = rows.reduce((s, r) => s + Number(r.calls), 0);
  const seats = new Map(rows.map(r => [r.organization_id, Number(r.seats)]));
  const companies = groupBy(rows, r => r.organization_id, r => r.organization_name ?? 'Deleted company');
  const features = groupBy(rows, r => r.call ?? 'document', r => FEATURES[r.call ?? 'document'] ?? r.call ?? 'Other');
  const models = groupBy(rows, r => r.model, r => r.model);
  const people = groupBy(rows, r => r.user_id ?? 'none', r => r.user_name ?? 'Not recorded', r => r.organization_name ?? '').slice(0, 15);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">AI costs</h1>
          <p className="mt-1 text-gray-500 dark:text-gray-400">Every model call, priced at Anthropic's rates when it ran.</p>
        </div>
        <div className="flex gap-2">
          {['This month', 'Last month'].map((l, i) => (
            <button key={l} type="button" onClick={() => setOffset(i)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${offset === i ? 'border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900' : 'border-gray-200 text-gray-700 dark:border-gray-700 dark:text-gray-300'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error instanceof Error ? toUserMessage(error.message) : 'Could not load costs.'}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={`Spent in ${range.label}`} value={isLoading ? '…' : usd(total)} />
        <Stat label="Model calls" value={isLoading ? '…' : fmt(calls)} />
        <Stat label="Average per call" value={isLoading || !calls ? '…' : usd(total / calls)} />
      </div>

      <Table title="By company" head={['Company', 'Seats', 'Calls', 'Cost', 'Per seat', 'Of cap']}
        rows={companies.map(g => {
          const n = Math.max(1, seats.get(g.key) ?? 1);
          return [g.label, fmt(n), fmt(g.calls), usd(g.cost), usd(g.cost / n), `${Math.round((g.cost / (n * CAP_PER_SEAT_USD)) * 100)}%`];
        })} />
      <div className="grid gap-8 lg:grid-cols-2">
        <Table title="By feature" head={['Feature', 'Calls', 'Cost']} rows={features.map(g => [g.label, fmt(g.calls), usd(g.cost)])} />
        <Table title="By model" head={['Model', 'Calls', 'Tokens', 'Cost']} rows={models.map(g => [g.label, fmt(g.calls), fmt(g.tokens), usd(g.cost)])} />
      </div>
      <Table title="Top people" head={['Person', 'Company', 'Calls', 'Cost']} rows={people.map(g => [g.label, g.sub ?? '', fmt(g.calls), usd(g.cost)])} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{value}</p>
    </div>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{title}</h2>
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 dark:border-gray-700">
              {head.map((h, i) => <th key={h} className={`px-4 py-2 font-medium text-gray-500 dark:text-gray-400 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((r, i) => (
              <tr key={i} className="border-b border-gray-100 last:border-0 dark:border-gray-700/50">
                {r.map((c, j) => <td key={j} className={`px-4 py-2 text-gray-900 dark:text-gray-100 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}
              </tr>
            )) : (
              <tr><td colSpan={head.length} className="px-4 py-6 text-center text-gray-500">No AI use in this period.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
