// The project window's right column: where the job is and what's next, at a glance; each line opens its tab.
import type { ReactNode } from 'react';
import { CalendarBlank, File as FileIcon } from '@phosphor-icons/react';
import { cn, formatDate } from '@/lib/utils';
import { asJobStage } from '@/components/common/backoffice';
import { useProjectProgress } from '@/hooks/queries/useProjectHub';
import { useWorkflowColumns } from '@/hooks/queries/useBoard';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useShipments, useShipmentProgress } from '@/hooks/queries/useShipments';
import { useProjectPayments, resolvePhaseAmount } from '@/hooks/queries/useProjectPayments';
import { carrierName, describeTracking, ATTENTION_COPY } from '@/lib/tracking';
import { jobAttention } from '@/components/features/projects/job';
import { DueDatePicker, PriorityPicker } from './taskFields';
import { DetailRows, Row, field } from './detailRows';
import type { Project, ProjectPriority, UpdateBoardItemData } from '@/services/boardService';
import { trackEvent } from '@/lib/analytics';

export type ProjectTab = 'tasks' | 'shipments' | 'site' | 'changes' | 'payments' | 'documents' | 'history';

const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
const num = (v: number | string | null | undefined) => Number(v ?? 0);

const text = 'truncate px-2 text-sm text-[var(--content-header-text)]';
const muted = 'text-[var(--content-muted-text)]';

/** A value that opens its tab. */
function Link({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn(field, 'flex h-auto min-h-8 flex-col items-start justify-center py-1 text-left whitespace-normal')}>
      {children}
    </button>
  );
}

export function ProjectOverview({ project, canManagePayments, onUpdate, onOpenTab }: {
  project: Project;
  canManagePayments: boolean;
  onUpdate: (updates: UpdateBoardItemData) => void;
  onOpenTab: (tab: ProjectTab) => void;
}) {
  const p = project.proposal;
  const { data: progress } = useProjectProgress(project.id);
  const { data: columns = [] } = useWorkflowColumns(project.organization_id);
  const { data: shipments = [] } = useShipments(project.id);
  const { data: shipmentProgress = {} } = useShipmentProgress(project.id);
  const { data: paymentJobs = [] } = useProjectPayments(project.id, canManagePayments);

  const stage = asJobStage(progress?.stage as string | null | undefined);
  const attention = jobAttention(progress);

  // The next thing expected to arrive; the service returns soonest ETA first.
  const pending = shipments.filter((s) => s.tracking_status !== 'delivered');
  const next = pending[0];
  const nextSummary = next && describeTracking(next, { hasReceipt: (shipmentProgress[next.id]?.receipt_count ?? 0) > 0 });

  const contract = paymentJobs.reduce((sum, j) => sum + num(j.contract_total), 0);
  const phases = paymentJobs.flatMap((j) => j.phases.map((ph) => ({ ...ph, amount: resolvePhaseAmount(ph, num(j.contract_total)) })));
  const paid = phases.filter((ph) => ph.status === 'Paid').reduce((sum, ph) => sum + ph.amount, 0);
  const nextPhase = phases.filter((ph) => ph.status !== 'Paid' && ph.status !== 'Void').sort((a, b) => a.sequence - b.sequence)[0];

  return (
    <div className="space-y-5">
      {(stage !== 'Won' || attention.length > 0) && <section>
        {/* Every project is won, so only later stages are worth naming. */}
        {stage !== 'Won' && <p className="text-sm font-medium text-[var(--content-header-text)]">{stage}</p>}
        {attention.length > 0 && (
          <p className="mt-2 rounded-[var(--radius-menu-item)] bg-amber-50 px-2 py-1.5 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            {attention.join(' · ')}
          </p>
        )}
      </section>}

      <DetailRows className="mt-0 grid-cols-1">
        {p?.client_name && <Row label="Client"><span className={text} title={p.client_name}>{p.client_name}</span></Row>}
        {p?.client_company && <Row label="Company"><span className={text} title={p.client_company}>{p.client_company}</span></Row>}
        {p?.total_value ? <Row label="Value"><span className={cn(text, 'font-medium')}>{money(p.total_value)}</span></Row> : null}
        {p?.job_location && <Row label="Location"><span className={text} title={p.job_location}>{p.job_location}</span></Row>}
        {p?.id && (
          <Row label="Proposal">
            <a href={`/bids/${p.id}`} className={cn(field, 'inline-flex items-center gap-1.5 text-[var(--brand-coral-ink)]')}>
              <FileIcon className="h-4 w-4" />
              {p.proposal_number || 'Open'}
            </a>
          </Row>
        )}
        <Row label="Status">
          <Select
            value={project.workflow_status ?? undefined}
            onValueChange={(workflow_status) => { trackEvent('project_field_edited', { field: 'workflow_status' }); onUpdate({ workflow_status }); }}
          >
            <SelectTrigger aria-label="Status" className={cn(field, 'justify-between gap-2')}>
              <SelectValue placeholder="No status" />
            </SelectTrigger>
            <SelectContent>
              {[...columns].sort((a, b) => a.column_order - b.column_order).map((col) => (
                <SelectItem key={col.id} value={col.name}>
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col.color ?? undefined }} />
                    {col.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      </DetailRows>
      <DetailRows className="mt-0 grid-cols-1">
        <Row label="Priority">
          <PriorityPicker
            value={project.priority as ProjectPriority | null}
            showLabel
            className={field}
            onChange={(priority) => { trackEvent('project_field_edited', { field: 'priority' }); onUpdate({ priority }); }}
          />
        </Row>
        <Row label="Due date">
          <DueDatePicker
            value={project.completion_date}
            className={cn(field, 'font-medium')}
            empty={<><CalendarBlank className={cn('h-4 w-4', muted)} /><span className={muted}>No date</span></>}
            onChange={(completion_date) => { trackEvent('project_field_edited', { field: 'completion_date' }); onUpdate({ completion_date }); }}
          />
        </Row>
        {canManagePayments && (
          <Row label="Payments">
            <Link onClick={() => onOpenTab('payments')}>
              {paymentJobs.length === 0 ? (
                <span className={muted}>No plan yet</span>
              ) : (
                <>
                  <span>{money(paid)} of {money(contract)} paid</span>
                  {nextPhase && (
                    <span className={cn('text-xs', muted)}>
                      Next: {nextPhase.name} · {money(nextPhase.amount)}{nextPhase.due_date ? ` · due ${formatDate(nextPhase.due_date)}` : ''}
                    </span>
                  )}
                </>
              )}
            </Link>
          </Row>
        )}
        <Row label="Delivery">
          <Link onClick={() => onOpenTab('shipments')}>
            {shipments.length === 0 ? (
              <span className={muted}>No shipments yet</span>
            ) : next && nextSummary ? (
              <>
                <span className="flex items-center gap-1.5">
                  {carrierName(next.carrier_code, next.carrier_name)}
                  <span className={cn('rounded-full px-1.5 text-xs', nextSummary.className)}>{nextSummary.label}</span>
                </span>
                <span className={cn('text-xs', nextSummary.attention ? 'text-amber-700 dark:text-amber-300' : muted)}>
                  {nextSummary.attention
                    ? ATTENTION_COPY[nextSummary.attention].label
                    : next.estimated_delivery_date ? `ETA ${formatDate(next.estimated_delivery_date)}` : 'No ETA yet'}
                  {pending.length > 1 && ` · ${pending.length - 1} more on the way`}
                </span>
              </>
            ) : (
              <span>All {shipments.length} delivered</span>
            )}
          </Link>
        </Row>
        <Row label="Progress">
          <Link onClick={() => onOpenTab('site')}>
            <span className="tabular-nums">
              {num(progress?.qty_shipped)} shipped · {num(progress?.qty_received)} received · {num(progress?.qty_installed)} installed
            </span>
          </Link>
        </Row>
      </DetailRows>

    </div>
  );
}
