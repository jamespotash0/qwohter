// Project quick view: a near-full-screen dialog, work on the left (tasks, timeline, payments, documents), details on the right.
import { useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X as XIcon, CaretDown, CaretRight, File as FileIcon, CalendarBlank } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { DueDatePicker, PriorityPicker } from './taskFields';
import { DetailRows, Row, field } from './detailRows';
import { TimelineVisualizer } from './TimelineVisualizer';
import { ProjectAttachments } from './ProjectAttachments';
import { ProjectTasks } from './ProjectTasks';
import { ProjectPaymentsSection } from './ProjectPaymentsSection';
import type { Project, ProjectPriority, UpdateBoardItemData } from '@/services/boardService';
import type { AttachmentWithUrl } from '@/hooks/queries/useAttachments';
import { trackEvent } from '@/lib/analytics';

interface ProjectBoardOverlayProps {
  project: Project;
  organizationId: string;
  attachments: AttachmentWithUrl[];
  onClose: () => void;
  onUpdate: (projectId: string, updates: UpdateBoardItemData) => void;
  onAttachmentsChange: () => void;
  /** Show the Payments section (invoices are admin-only). */
  canManagePayments?: boolean;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);

const value = 'truncate px-2 text-sm text-[var(--content-header-text)]';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mb-2 flex items-center gap-1.5 text-sm font-medium text-[var(--content-header-text)]">
        {open ? <CaretDown className="h-3.5 w-3.5" weight="bold" /> : <CaretRight className="h-3.5 w-3.5" weight="bold" />}
        {title}
      </button>
      {open && children}
    </section>
  );
}

export function ProjectBoardOverlay({
  project,
  organizationId,
  attachments,
  onClose,
  onUpdate,
  onAttachmentsChange,
  canManagePayments = false,
}: ProjectBoardOverlayProps) {
  const handleUpdate = (updates: UpdateBoardItemData) => onUpdate(project.id, updates);
  const p = project.proposal;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[var(--overlay-scrim)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          // Esc in a text field belongs to the field; the next Esc closes.
          onEscapeKeyDown={(e) => {
            const el = document.activeElement;
            if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) e.preventDefault();
          }}
          className={cn(
            'fixed inset-6 z-50 mx-auto flex max-w-[1280px] flex-col outline-none',
            'rounded-[var(--radius-overlay)] border border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)]',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-150'
          )}
        >
          <header className="flex flex-shrink-0 items-start justify-between gap-4 px-6 pt-5 pb-4">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-lg font-semibold text-[var(--content-header-text)]">
                {p?.project_name || 'Untitled Project'}
              </Dialog.Title>
              <p className="mt-1 text-sm text-[var(--content-muted-text)]">
                {[p?.proposal_number, project.workflow_status].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1.5">
              {/* This is for quick edits; the full page is where the job lives: deliveries, crews, changes, activity. */}
              <a
                href={`/projects/${project.id}`}
                className="rounded-[var(--radius-menu-item)] px-2 py-1 text-sm font-medium text-[var(--brand-coral-ink)] transition-colors hover:bg-[var(--accent-cream)]"
              >
                Open full project →
              </a>
              <Dialog.Close
                aria-label="Close"
                title="Close (Esc)"
                className="rounded-[var(--radius-menu-item)] p-1.5 text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)]"
              >
                <XIcon className="h-4 w-4" />
              </Dialog.Close>
            </div>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px]">
            <main className="min-h-0 space-y-6 overflow-y-auto px-6 pb-6">
              <Section title="Tasks">
                <ProjectTasks projectId={project.id} organizationId={organizationId} projectName={p?.project_name || 'Project'} />
              </Section>
              <Section title="Timeline">
                <TimelineVisualizer
                  milestones={project.timeline_milestones || []}
                  wonDate={project.created_at}
                  onMilestoneUpdate={(timeline_milestones) => handleUpdate({ timeline_milestones })}
                />
              </Section>
              {canManagePayments && (
                <Section title="Payments">
                  <ProjectPaymentsSection projectId={project.id} organizationId={organizationId} contractDefault={p?.total_value || 0} />
                </Section>
              )}
              <Section title="Documents">
                <ProjectAttachments projectId={project.id} attachments={attachments} onAttachmentsChange={onAttachmentsChange} />
              </Section>
            </main>

            <aside className="min-h-0 overflow-y-auto border-t border-[var(--line)] px-6 pb-6 md:border-t-0 md:border-l md:px-5">
              <h3 className="pt-1 text-sm font-medium text-[var(--content-header-text)]">Details</h3>
              <DetailRows className="mt-2 grid-cols-1">
                <Row label="Priority">
                  <PriorityPicker
                    value={project.priority as ProjectPriority | null}
                    showLabel
                    className={field}
                    onChange={(priority) => { trackEvent('project_field_edited', { field: 'priority' }); handleUpdate({ priority }); }}
                  />
                </Row>
                <Row label="Due date">
                  <DueDatePicker
                    value={project.completion_date}
                    className={cn(field, 'font-medium')}
                    empty={<><CalendarBlank className="h-4 w-4 text-[var(--content-muted-text)]" /><span className="text-[var(--content-muted-text)]">No date</span></>}
                    onChange={(completion_date) => { trackEvent('project_field_edited', { field: 'completion_date' }); handleUpdate({ completion_date }); }}
                  />
                </Row>
                {p?.client_name && <Row label="Client"><span className={value} title={p.client_name}>{p.client_name}</span></Row>}
                {p?.client_company && <Row label="Company"><span className={value} title={p.client_company}>{p.client_company}</span></Row>}
                {p?.total_value ? <Row label="Value"><span className={cn(value, 'font-medium')}>{formatCurrency(p.total_value)}</span></Row> : null}
                {p?.job_location && <Row label="Location"><span className={value} title={p.job_location}>{p.job_location}</span></Row>}
                {p?.id && (
                  <Row label="Proposal">
                    <a href={`/bids/${p.id}`} className={cn(field, 'inline-flex items-center gap-1.5 text-[var(--brand-coral-ink)]')}>
                      <FileIcon className="h-4 w-4" />
                      {p.proposal_number || 'Open'}
                    </a>
                  </Row>
                )}
              </DetailRows>
            </aside>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default ProjectBoardOverlay;
