/**
 * ProjectPaymentsSection
 *
 * Phased-billing UI for a project, rendered inside the project overlay.
 * Shows the payment job(s) and their billing phases, with inline editing,
 * an allocation summary (so the phases reconcile to the contract total),
 * and per-phase mark-paid. Invoice data is admin-only, so this only renders
 * when the viewer can manage payments.
 */

import { Plus, Trash2, CheckCircle2, Send } from 'lucide-react';
import {
  useProjectPayments,
  useProjectPaymentMutations,
  resolvePhaseAmount,
  summarizeAllocation,
  type PaymentJobWithPhases,
  type PaymentJob,
  type BillingPhase,
} from '@/hooks/queries/useProjectPayments';

interface ProjectPaymentsSectionProps {
  projectId: string;
  organizationId: string;
  /** Default contract total for a new job (the linked proposal's value). */
  contractDefault?: number;
  /** When a sibling already offers "create schedule", render nothing while empty. */
  hideEmpty?: boolean;
}

const fmtCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount || 0);

const PHASE_STATUS_COLORS: Record<BillingPhase['status'], string> = {
  Draft: 'bg-[var(--accent-cream)] text-[var(--content-muted-text)]',
  Invoiced: 'bg-[var(--status-sent-bg)] text-[var(--status-sent-text)]',
  Sent: 'bg-purple-100 text-purple-700',
  Paid: 'bg-emerald-100 text-emerald-700',
  Overdue: 'bg-red-100 text-red-700',
  Void: 'bg-[var(--accent-cream)] text-[var(--content-muted-text)] line-through',
};

export function ProjectPaymentsSection({
  projectId,
  organizationId,
  contractDefault = 0,
  hideEmpty = false,
}: ProjectPaymentsSectionProps) {
  const { data: jobs = [], isLoading } = useProjectPayments(projectId);
  const m = useProjectPaymentMutations(projectId);

  if (isLoading) {
    return <p className="text-xs text-[var(--content-muted-text)]">Loading…</p>;
  }

  if (jobs.length === 0) {
    if (hideEmpty) return null;
    return (
      <div className="space-y-2">
        <p className="text-xs text-[var(--content-muted-text)]">
          No payment plan yet. Create one to bill this project in phases.
        </p>
        <button
          onClick={() =>
            m.createJob.mutate({
              organization_id: organizationId,
              project_id: projectId,
              contract_total: contractDefault,
              seedPhases: true,
            })
          }
          disabled={m.createJob.isPending}
          className="h-7 px-2.5 text-xs rounded-[var(--radius-menu-item)] bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] hover:bg-[var(--accent-cream)] transition-colors flex items-center gap-1 disabled:opacity-50"
        >
          <Plus className="w-3 h-3" />
          Create payment plan
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {jobs.map((job) => (
        <PaymentJobCard key={job.id} job={job} mutations={m} />
      ))}
    </div>
  );
}

function PaymentJobCard({
  job,
  mutations: m,
}: {
  job: PaymentJobWithPhases;
  mutations: ReturnType<typeof useProjectPaymentMutations>;
}) {
  const alloc = summarizeAllocation(job.phases, job.contract_total);
  const nextSequence =
    job.phases.reduce((max, p) => Math.max(max, p.sequence), -1) + 1;

  return (
    <div className="rounded-[var(--radius-menu)] border border-[var(--line)] p-3 space-y-2">
      {/* Job header: name + contract total (editable) */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--content-muted-text)] truncate">{job.name}</span>
        <label className="flex items-center gap-1 text-xs text-[var(--content-muted-text)]">
          Contract
          <input placeholder="e.g. 48000"
            type="number"
            defaultValue={job.contract_total}
            onBlur={(e) => {
              const v = parseFloat(e.target.value) || 0;
              if (v !== job.contract_total) m.updateJob.mutate({ id: job.id, patch: { contract_total: v } });
            }}
            className="w-24 h-6 px-1.5 text-right text-xs rounded border border-[var(--line)] bg-[var(--accent-cream)]"
          />
        </label>
      </div>

      {/* Phases */}
      <div className="space-y-1.5">
        {job.phases.map((phase) => (
          <PhaseRow
            key={phase.id}
            phase={phase}
            job={job}
            mutations={m}
          />
        ))}
      </div>

      {/* Allocation summary */}
      <div className="flex items-center justify-between pt-1.5 border-t border-[var(--line)] text-xs">
        <span className="text-[var(--content-muted-text)]">
          Allocated {fmtCurrency(alloc.allocated)} of {fmtCurrency(job.contract_total)}
        </span>
        {alloc.isBalanced ? (
          <span className="text-emerald-600">Balanced ✓</span>
        ) : alloc.isOverAllocated ? (
          <span className="text-red-600">Over by {fmtCurrency(Math.abs(alloc.remaining))}</span>
        ) : (
          <span className="text-amber-600">{fmtCurrency(alloc.remaining)} unallocated</span>
        )}
      </div>

      {/* Add phase */}
      <button
        onClick={() =>
          m.createPhase.mutate({
            organization_id: job.organization_id,
            payment_job_id: job.id,
            sequence: nextSequence,
            name: `Phase ${nextSequence + 1}`,
            amount_type: 'percent',
            amount_value: 0,
          })
        }
        disabled={m.createPhase.isPending}
        className="h-6 px-2 text-xs rounded-[var(--radius-menu-item)] text-[var(--brand-coral-ink)] hover:bg-[var(--accent-cream)] transition-colors flex items-center gap-1 disabled:opacity-50"
      >
        <Plus className="w-3 h-3" />
        Add phase
      </button>
    </div>
  );
}

function PhaseRow({
  phase,
  job,
  mutations: m,
}: {
  phase: BillingPhase;
  job: PaymentJob;
  mutations: ReturnType<typeof useProjectPaymentMutations>;
}) {
  const resolved = resolvePhaseAmount(phase, job.contract_total);
  const isPaid = phase.status === 'Paid';
  const canSend = phase.status === 'Draft';

  return (
    <div className="flex items-center gap-1.5">
      {/* Name */}
      <input placeholder="e.g. Deposit"
        defaultValue={phase.name}
        onBlur={(e) => {
          if (e.target.value !== phase.name) m.updatePhase.mutate({ id: phase.id, patch: { name: e.target.value } });
        }}
        className="flex-1 min-w-0 h-6 px-1.5 text-xs rounded border border-transparent hover:border-[var(--line)] bg-transparent"
      />

      {/* Amount type */}
      <select
        value={phase.amount_type}
        onChange={(e) => m.updatePhase.mutate({ id: phase.id, patch: { amount_type: e.target.value as BillingPhase['amount_type'] } })}
        className="h-6 text-xs px-1 rounded border border-[var(--line)] bg-[var(--accent-cream)]"
      >
        <option value="percent">%</option>
        <option value="fixed">$</option>
      </select>

      {/* Amount value */}
      <input placeholder="e.g. 30"
        type="number"
        defaultValue={phase.amount_value}
        onBlur={(e) => {
          const v = parseFloat(e.target.value) || 0;
          if (v !== phase.amount_value) m.updatePhase.mutate({ id: phase.id, patch: { amount_value: v } });
        }}
        className="w-16 h-6 px-1.5 text-right text-xs rounded border border-[var(--line)] bg-[var(--accent-cream)]"
      />

      {/* Resolved $ */}
      <span className="w-16 text-right text-xs text-[var(--content-muted-text)] tabular-nums">{fmtCurrency(resolved)}</span>

      {/* Status */}
      <span className={`px-1.5 py-0.5 rounded text-xs ${PHASE_STATUS_COLORS[phase.status]}`}>
        {phase.status}
      </span>

      {/* Send invoice to QuickBooks (Draft phases only) */}
      {canSend && (
        <button
          onClick={() => m.sendInvoice.mutate({ phase, job })}
          disabled={m.sendInvoice.isPending}
          title="Send invoice to QuickBooks"
          className="p-0.5 text-[var(--content-muted-text)] hover:text-[var(--brand-coral-ink)] transition-colors disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Mark paid */}
      {!isPaid && (
        <button
          onClick={() => m.markPaid.mutate(phase.id)}
          title="Mark paid"
          className="p-0.5 text-[var(--content-muted-text)] hover:text-emerald-600 transition-colors"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Delete */}
      <button
        onClick={() => m.deletePhase.mutate(phase.id)}
        title="Delete phase"
        className="p-0.5 text-[var(--content-muted-text)] hover:text-red-500 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default ProjectPaymentsSection;
