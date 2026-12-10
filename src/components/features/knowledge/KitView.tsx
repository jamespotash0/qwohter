/** The saved proposal style, read-only: shown to members, and the pieces the setup cards reuse. */

import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import type { KitSample, ProposalKit } from '@/services/proposalSetupService';

const PREVIEW_STYLE = '<style>body{font:14px/1.5 system-ui,sans-serif;color:#2a2828;margin:12px}</style>';

/** Locked text rendered as it will print. Sandboxed with no permissions, so model-written HTML can't run anything. */
export function LockedPreview({ name, html, height = 'h-48' }: { name: string; html: string; height?: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--content-muted-text)]">{name}</p>
      <iframe
        title={`Locked text: ${name}`}
        sandbox=""
        srcDoc={`${PREVIEW_STYLE}${html}`}
        className={`${height} w-full resize-y rounded-md border border-[var(--line)] bg-white`}
      />
    </div>
  );
}

export function TermsList({ terms }: { terms: Record<string, unknown> }) {
  const rows = [
    typeof terms.depositPct === 'number' && ['Deposit', `${terms.depositPct}%`],
    typeof terms.validityDays === 'number' && ['Valid for', `${terms.validityDays} days`],
    typeof terms.paymentTerms === 'string' && terms.paymentTerms && ['Payment terms', terms.paymentTerms],
  ].filter(Boolean) as [string, string][];
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[var(--content-muted-text)]">{k}</dt>
          <dd className="text-[var(--content-header-text)]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function KitView({ kit, samples }: { kit: ProposalKit; samples: KitSample[] }) {
  const blocks = Object.entries(kit.locked_blocks);
  if (!kit.rules_md && !blocks.length && !Object.keys(kit.terms).length) {
    return <p className="text-sm text-[var(--content-muted-text)]">No proposal style is set up yet. An owner or admin can set it up here.</p>;
  }
  return (
    <div className="space-y-8">
      {kit.rules_md && <section className="space-y-2"><h3 className="font-medium">Rules</h3><AskMarkdown text={kit.rules_md} /></section>}
      {blocks.length > 0 && (
        <section className="space-y-3"><h3 className="font-medium">Locked text</h3>{blocks.map(([n, h]) => <LockedPreview key={n} name={n} html={h} />)}</section>
      )}
      {Object.keys(kit.terms).length > 0 && <section className="space-y-2"><h3 className="font-medium">Terms</h3><TermsList terms={{ ...kit.terms }} /></section>}
      {samples.length > 0 && (
        <section className="space-y-1"><h3 className="font-medium">Samples</h3>
          <ul className="list-disc pl-6 text-sm">{samples.map(s => <li key={s.id}>{s.filename}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
