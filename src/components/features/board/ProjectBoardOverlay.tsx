/**
 * ProjectBoardOverlay Component
 *
 * A sidebar overlay for viewing and editing project details.
 * Extracted from Board.tsx for better modularity.
 */

import { useState } from 'react';
import {
  X as XIcon,
  CaretDown as CaretDownIcon,
  CaretRight as CaretRightIcon,
  File as FileIcon,
  CalendarBlank,
} from '@phosphor-icons/react';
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

// =============================================================================
// Types
// =============================================================================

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

// =============================================================================
// Helper Functions
// =============================================================================

const formatCurrency = (amount?: number) => {
  if (!amount) return '$0';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

// =============================================================================
// Main Component
// =============================================================================

export function ProjectBoardOverlay({
  project,
  organizationId,
  attachments,
  onClose,
  onUpdate,
  onAttachmentsChange,
  canManagePayments = false,
}: ProjectBoardOverlayProps) {
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());

  const toggleSection = (sectionId: string) => {
    setCollapsedSections(prev => {
      const newSet = new Set(prev);
      if (newSet.has(sectionId)) {
        newSet.delete(sectionId);
      } else {
        newSet.add(sectionId);
      }
      return newSet;
    });
  };

  const handleUpdate = (updates: UpdateBoardItemData) => {
    onUpdate(project.id, updates);
  };
  const p = project.proposal;
  const client = [p?.client_name, p?.client_company].filter(Boolean).join(' · ');

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[var(--overlay-scrim)] z-40 animate-in fade-in-0 duration-150"
        onClick={onClose}
      />

      {/* Sidebar Panel */}
      <div className="fixed top-0 right-0 h-full w-[40%] min-w-[520px] max-w-[95vw] rounded-l-[var(--radius-overlay)] border-l border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)] z-50 flex flex-col animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex-shrink-0 px-5 pt-3 pb-4">
          <div className="flex items-start justify-between">
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-[var(--content-header-text)] truncate">
                {project.proposal?.project_name || 'Untitled Project'}
              </h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-mono text-[var(--content-muted-text)] uppercase">
                  {project.proposal?.proposal_number || 'No #'}
                </span>
                <span className="text-[var(--content-muted-text)]">·</span>
                <span className="text-xs text-[var(--content-muted-text)]">{project.workflow_status}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {/* The overlay is for quick edits; the full page is where the job
                  actually lives — deliveries, crews, changes, activity. */}
              <a
                href={`/projects/${project.id}`}
                className="rounded-[var(--radius-menu-item)] px-2 py-1 text-xs font-medium text-[var(--brand-coral-ink)] hover:bg-[var(--accent-cream)] transition-colors"
              >
                Open full project →
              </a>
              <button
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 hover:bg-[var(--accent-cream)] rounded-[var(--radius-menu-item)] text-[var(--content-muted-text)] hover:text-[var(--content-header-text)] transition-colors"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Same details rows as the task panel. */}
          <DetailRows>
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
                empty={<><CalendarBlank className="w-4 h-4 text-[var(--content-muted-text)]" /><span className="text-[var(--content-muted-text)]">No date</span></>}
                onChange={(completion_date) => { trackEvent('project_field_edited', { field: 'completion_date' }); handleUpdate({ completion_date }); }}
              />
            </Row>
            {client && <Row label="Client"><span className="truncate px-2 text-sm text-[var(--content-header-text)]">{client}</span></Row>}
            {p?.total_value ? <Row label="Value"><span className="px-2 text-sm font-medium text-[var(--content-header-text)]">{formatCurrency(p.total_value)}</span></Row> : null}
            {p?.job_location && <Row label="Location"><span className="truncate px-2 text-sm text-[var(--content-header-text)]" title={p.job_location}>{p.job_location}</span></Row>}
            {p?.id && (
              <Row label="Proposal">
                <a href={`/bids/${p.id}`} className={cn(field, 'inline-flex items-center gap-1.5 text-[var(--brand-coral-ink)]')}>
                  <FileIcon className="w-4 h-4" />
                  {p.proposal_number || 'Open'}
                </a>
              </Row>
            )}
          </DetailRows>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="px-5 py-4 space-y-4">
            {/* Timeline Section */}
            <div>
              <button
                onClick={() => toggleSection('timeline')}
                className="w-full flex items-center gap-1.5 mb-2 group"
              >
                {collapsedSections.has('timeline') ? (
                  <CaretRightIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                ) : (
                  <CaretDownIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                )}
                <span className="text-xs font-medium text-[var(--content-muted-text)] uppercase tracking-wider">
                  Timeline
                </span>
              </button>
              {!collapsedSections.has('timeline') && (
                <div className="pl-4">
                  <TimelineVisualizer
                    milestones={project.timeline_milestones || []}
                    wonDate={project.created_at}
                    onMilestoneUpdate={(updatedMilestones) => {
                      handleUpdate({ timeline_milestones: updatedMilestones });
                    }}
                  />
                </div>
              )}
            </div>

            {/* Tasks Section */}
            <div>
              <button
                onClick={() => toggleSection('tasks')}
                className="w-full flex items-center gap-1.5 mb-2 group"
              >
                {collapsedSections.has('tasks') ? (
                  <CaretRightIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                ) : (
                  <CaretDownIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                )}
                <span className="text-xs font-medium text-[var(--content-muted-text)] uppercase tracking-wider">
                  Tasks
                </span>
              </button>
              {!collapsedSections.has('tasks') && (
                <div className="pl-4">
                  <ProjectTasks
                    projectId={project.id}
                    organizationId={organizationId}
                    projectName={project.proposal?.project_name || 'Project'}
                  />
                </div>
              )}
            </div>

            {/* Payments Section (admin only — invoices) */}
            {canManagePayments && (
              <div>
                <button
                  onClick={() => toggleSection('payments')}
                  className="w-full flex items-center gap-1.5 mb-2 group"
                >
                  {collapsedSections.has('payments') ? (
                    <CaretRightIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                  ) : (
                    <CaretDownIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                  )}
                  <span className="text-xs font-medium text-[var(--content-muted-text)] uppercase tracking-wider">
                    Payments
                  </span>
                </button>
                {!collapsedSections.has('payments') && (
                  <div className="pl-4">
                    <ProjectPaymentsSection
                      projectId={project.id}
                      organizationId={organizationId}
                      contractDefault={project.proposal?.total_value || 0}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Documents Section */}
            <div>
              <button
                onClick={() => toggleSection('documents')}
                className="w-full flex items-center gap-1.5 mb-2 group"
              >
                {collapsedSections.has('documents') ? (
                  <CaretRightIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                ) : (
                  <CaretDownIcon className="w-3 h-3 text-[var(--content-muted-text)]" />
                )}
                <span className="text-xs font-medium text-[var(--content-muted-text)] uppercase tracking-wider">
                  Documents
                </span>
              </button>
              {!collapsedSections.has('documents') && (
                <div className="pl-4">
                  <ProjectAttachments
                    projectId={project.id}
                    attachments={attachments}
                    onAttachmentsChange={onAttachmentsChange}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default ProjectBoardOverlay;
