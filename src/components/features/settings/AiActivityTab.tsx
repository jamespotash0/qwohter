/** Settings → AI activity: every prompt across the company and what it changed. Owners and admins only (enforced by RLS). */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { format, startOfDay, subDays } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusChip } from '@/components/common/backoffice';
import type { Tone } from '@/components/common/backoffice/tones';
import { useOrganizationMembers } from '@/hooks/queries/useOrganization';
import { AI_ACTIVITY_PAGE, fetchAiActivity, type AiActionState, type AiActivityAction, type AiActivityEntry, type AiSurface } from '@/services/aiActivityService';
import { isAppHref } from '@shared/ask/tools.ts';
import { toUserMessage } from '@/lib/userMessage';

const SURFACES: Record<AiSurface, string> = { dashboard: 'Dashboard', proposal: 'Proposal chat', document: 'Document', proposal_style: 'Proposal style', knowledge: 'Knowledge' };
const STATES: Record<AiActionState, { text: string; tone: Tone }> = {
  proposed: { text: 'Not confirmed', tone: 'neutral' }, confirmed: { text: 'Confirmed, result unknown', tone: 'warn' },
  done: { text: 'Done', tone: 'success' }, failed: { text: 'Failed', tone: 'danger' }, cancelled: { text: 'Cancelled', tone: 'neutral' },
};
const RANGES = { '7': 'Last 7 days', '30': 'Last 30 days', '90': 'Last 90 days', all: 'All time' } as const;
const muted = 'text-[var(--content-muted-text)]';

function Action({ action: a, asker }: { action: AiActivityAction; asker: string }) {
  const s = STATES[a.state];
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusChip tone={s.tone} size="sm">{s.text}</StatusChip>
        <span className="text-[var(--content-header-text)]">{a.summary}</span>
        {isAppHref(a.href) && a.state === 'done' && <Link to={a.href} className="text-[var(--brand-coral-ink)] hover:underline">{a.label ?? 'Open'}</Link>}
        {a.by && a.by !== asker && <span className={muted}>applied by {a.by}</span>}
      </div>
      {a.changes.length > 0 && <ul className={`space-y-0.5 pl-1 text-xs ${muted}`}>{a.changes.map((c, i) => <li key={i} className="break-words">{c}</li>)}</ul>}
    </li>
  );
}

function Entry({ entry: e }: { entry: AiActivityEntry }) {
  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm">
          <span className="font-medium text-[var(--content-header-text)]">{e.user_name}</span>
          <span className={muted}> · {SURFACES[e.surface]}</span>
          {e.proposal_id && <> · <Link to={`/bids/${e.proposal_id}`} className="text-[var(--brand-coral-ink)] hover:underline">{e.proposal_label ?? 'Proposal'}</Link></>}
        </p>
        <time dateTime={e.created_at} className={`text-xs tabular-nums ${muted}`}>{format(new Date(e.created_at), 'MMM d, yyyy, h:mm a')}</time>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-[var(--content-header-text)]">{e.prompt}</p>
      {e.failed && <p className="text-sm text-red-600">The assistant couldn't answer.</p>}
      {e.surface === 'document' && !e.failed && !e.actions.length && <p className={`text-sm ${muted}`}>No change</p>}
      {e.actions.length > 0 && <ul className="space-y-2">{e.actions.map(a => <Action key={a.id} action={a} asker={e.user_name} />)}</ul>}
      {e.reply && (
        <details className="text-sm">
          <summary className={`cursor-pointer ${muted}`}>Show reply</summary>
          <p className={`mt-2 whitespace-pre-wrap break-words ${muted}`}>{e.reply}</p>
        </details>
      )}
    </li>
  );
}

export function AiActivityTab({ organizationId }: { organizationId: string | undefined }) {
  const [person, setPerson] = useState('all');
  const [surface, setSurface] = useState<AiSurface | 'all'>('all');
  const [range, setRange] = useState<keyof typeof RANGES>('30');
  const [changesOnly, setChangesOnly] = useState(false);
  const { data: members = [] } = useOrganizationMembers(organizationId ?? '');
  const feed = useInfiniteQuery({
    queryKey: ['ai-activity', organizationId, person, surface, range, changesOnly],
    queryFn: ({ pageParam }) => fetchAiActivity(organizationId!, {
      userId: person === 'all' ? undefined : person, surface: surface === 'all' ? undefined : surface, changesOnly,
      from: range === 'all' ? undefined : startOfDay(subDays(new Date(), Number(range))).toISOString(),
    }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: last => (last.length < AI_ACTIVITY_PAGE ? undefined : last.at(-1)?.created_at),
    enabled: !!organizationId,
    staleTime: 0,
  });
  const entries = feed.data?.pages.flat() ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-medium text-[var(--content-header-text)]">AI Activity</h2>
        <p className={`text-sm ${muted}`}>What your team asks the AI, and what it changed. Only owners and admins see this page.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={person} onValueChange={setPerson}>
          <SelectTrigger className="w-48" aria-label="Person"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            {members.map(m => <SelectItem key={m.user_id} value={m.user_id}>{m.full_name ?? m.email}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={surface} onValueChange={v => setSurface(v as AiSurface | 'all')}>
          <SelectTrigger className="w-44" aria-label="Type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {Object.entries(SURFACES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={range} onValueChange={v => setRange(v as keyof typeof RANGES)}>
          <SelectTrigger className="w-40" aria-label="Date"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(RANGES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
        <label className="flex cursor-pointer items-center gap-2 px-2 text-sm text-[var(--content-header-text)]">
          <Checkbox checked={changesOnly} onCheckedChange={v => setChangesOnly(v === true)} />
          Only changes
        </label>
      </div>
      {feed.error ? <p className="text-sm text-red-600">Could not load the activity: {toUserMessage(feed.error.message)}</p>
        : feed.isLoading ? <p className={`text-sm ${muted}`}>Loading…</p>
          : !entries.length ? <p className={`py-8 text-sm ${muted}`}>Nothing matches. Try another person, type or date.</p>
            : <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">{entries.map(e => <Entry key={e.id} entry={e} />)}</ul>}
      {feed.hasNextPage && <Button variant="outline" size="sm" onClick={() => feed.fetchNextPage()} disabled={feed.isFetchingNextPage}>{feed.isFetchingNextPage ? 'Loading…' : 'Show more'}</Button>}
    </div>
  );
}
