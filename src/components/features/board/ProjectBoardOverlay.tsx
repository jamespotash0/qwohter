// The project window: the whole job in one place. Tabs on the left; where it stands, comments and history on the right.
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Trash, X as XIcon, CaretDown, CaretRight } from '@phosphor-icons/react';
import { ProjectDeleteDialog } from './ProjectDeleteDialog';
import { cn } from '@/lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTrackRecent } from '@/lib/recentItems';
import { useProjectProgress } from '@/hooks/queries/useProjectHub';
import { useWorkOrdersForProject } from '@/hooks/queries/useWorkOrders';
import { DeliveriesPanel, SiteWorkPanel, BillingPanel, type JobActions } from '@/components/features/projects/job';
import { ProjectActivityFeed } from '@/components/features/projects/ProjectActivityFeed';
import { ChangeOrdersPanel } from '@/components/features/projects/ChangeOrdersPanel';
import { WorkOrderDialog } from '@/components/features/projects/WorkOrderDialog';
import { CompleteWorkOrderDialog } from '@/components/features/projects/CompleteWorkOrderDialog';
import { ReceiveDialog } from '@/components/features/delivery/ReceiveDialog';
import { ShipmentDialog } from '@/components/features/delivery/ShipmentDialog';
import { ProjectAttachments } from './ProjectAttachments';
import { ProjectTasks } from './ProjectTasks';
import { ProjectComments } from './ProjectComments';
import { ProjectOverview, type ProjectTab } from './ProjectOverview';
import type { Project, UpdateBoardItemData } from '@/services/boardService';
import type { AttachmentWithUrl } from '@/hooks/queries/useAttachments';

interface ProjectBoardOverlayProps {
  project: Project;
  organizationId: string;
  attachments: AttachmentWithUrl[];
  onClose: () => void;
  onDelete: (projectId: string) => void;
  onUpdate: (projectId: string, updates: UpdateBoardItemData) => void;
  onAttachmentsChange: () => void;
  /** Show Payments (invoices are admin-only). */
  canManagePayments?: boolean;
  initialTab?: ProjectTab;
}

// Underlined tabs, like Jira's issue view.
const tab = 'rounded-none border-b-2 border-transparent bg-transparent px-0 pb-2 pt-0 text-sm font-medium text-[var(--content-muted-text)] shadow-none hover:text-[var(--content-header-text)] data-[state=active]:border-[var(--brand-coral)] data-[state=active]:bg-transparent data-[state=active]:text-[var(--content-header-text)] data-[state=active]:shadow-none';

// Folded by default: comments are what people come for; the event list is there when asked.
function History({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const [open, setOpen] = useState(false);
  const Caret = open ? CaretDown : CaretRight;
  return (
    <section>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5 text-sm font-medium text-[var(--content-header-text)]">
        <Caret className="h-3.5 w-3.5 text-[var(--content-muted-text)]" />
        History
      </button>
      {open && <div className="mt-3"><ProjectActivityFeed projectId={projectId} organizationId={organizationId} /></div>}
    </section>
  );
}

export function ProjectBoardOverlay({
  project,
  organizationId,
  attachments,
  onClose,
  onDelete,
  onUpdate,
  onAttachmentsChange,
  canManagePayments = false,
  initialTab = 'tasks',
}: ProjectBoardOverlayProps) {
  const p = project.proposal;
  const name = p?.project_name || p?.proposal_number || 'Untitled project';
  // Comments and history live in the side column now; old ?tab=comments / history links land on Tasks.
  const [current, setCurrent] = useState<ProjectTab>(
    (initialTab === 'payments' && !canManagePayments) || ['comments', 'history'].includes(initialTab as string) ? 'tasks' : initialTab
  );
  const { data: progress } = useProjectProgress(project.id);
  const { data: workOrders = [] } = useWorkOrdersForProject(project.id);
  useTrackRecent({ href: `/project-board?project=${project.id}`, title: name, kind: 'Project' });

  // One copy of each dialog, so receiving opened from a shipment and from the stage button is the same dialog.
  const [receiveShipmentId, setReceiveShipmentId] = useState<string | null | undefined>(undefined);
  const [shipOpen, setShipOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const actions: JobActions = {
    onShip: () => setShipOpen(true),
    onReceive: (id) => setReceiveShipmentId(id),
    onScheduleWork: () => setScheduleOpen(true),
    onCompleteWorkOrder: (id) => setCompletingId(id),
  };
  const tabs: [ProjectTab, string][] = [
    ['tasks', 'Tasks'],
    ['shipments', 'Deliveries'],
    ['site', 'Site work'],
    ['changes', 'Changes'],
    ...(canManagePayments ? [['payments', 'Payments'] as [ProjectTab, string]] : []),
    ['documents', 'Documents'],
  ];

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
            'fixed inset-6 z-50 mx-auto flex max-w-[1120px] flex-col outline-none',
            'rounded-[var(--radius-overlay)] border border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)]',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-150'
          )}
        >
          <header className="flex flex-shrink-0 items-start justify-between gap-4 px-6 pt-5 pb-4">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-lg font-semibold text-[var(--content-header-text)]">{name}</Dialog.Title>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Delete project" title="Delete project" onClick={() => setConfirmDelete(true)} className="rounded-[var(--radius-menu-item)] p-1.5 text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)]">
                <Trash className="h-4 w-4" />
              </button>
              <Dialog.Close
                aria-label="Close"
                title="Close (Esc)"
                className="rounded-[var(--radius-menu-item)] p-1.5 text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)]"
              >
                <XIcon className="h-4 w-4" />
              </Dialog.Close>
            </div>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_384px]">
            <Tabs value={current} onValueChange={(v) => setCurrent(v as ProjectTab)} className="flex min-h-0 flex-col px-6">
              <TabsList className="h-auto w-full flex-shrink-0 justify-start gap-5 overflow-x-auto rounded-none border-b border-[var(--line)] bg-transparent p-0">
                {tabs.map(([id, label]) => (
                  <TabsTrigger key={id} value={id} className={tab}>{label}</TabsTrigger>
                ))}
              </TabsList>
              <div className="min-h-0 flex-1 overflow-y-auto py-5">
                <TabsContent value="tasks" className="mt-0">
                  <ProjectTasks projectId={project.id} organizationId={organizationId} projectName={name} />
                </TabsContent>
                <TabsContent value="shipments" className="mt-0">
                  <DeliveriesPanel projectId={project.id} damagedCount={Number(progress?.qty_damaged ?? 0)} actions={actions} />
                </TabsContent>
                <TabsContent value="site" className="mt-0">
                  <SiteWorkPanel projectId={project.id} actions={actions} />
                </TabsContent>
                <TabsContent value="changes" className="mt-0">
                  <ChangeOrdersPanel organizationId={organizationId} projectId={project.id} />
                </TabsContent>
                {canManagePayments && (
                  <TabsContent value="payments" className="mt-0">
                    <BillingPanel organizationId={organizationId} projectId={project.id} contractDefault={p?.total_value || 0} />
                  </TabsContent>
                )}
                <TabsContent value="documents" className="mt-0">
                  <ProjectAttachments projectId={project.id} attachments={attachments} onAttachmentsChange={onAttachmentsChange} />
                </TabsContent>
              </div>
            </Tabs>

            <aside className="min-h-0 overflow-y-auto border-t border-[var(--line)] px-6 pb-6 pt-1 md:border-t-0 md:border-l md:px-5">
              <ProjectOverview
                project={project}
                canManagePayments={canManagePayments}
                onUpdate={(updates) => onUpdate(project.id, updates)}
                onOpenTab={setCurrent}
              />
              <div className="mt-5 border-t border-[var(--line)] pt-4">
                <ProjectComments organizationId={organizationId} projectId={project.id} />
              </div>
              <div className="mt-5 border-t border-[var(--line)] pt-4">
                <History projectId={project.id} organizationId={organizationId} />
              </div>
            </aside>
          </div>

          <ProjectDeleteDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            onConfirm={() => onDelete(project.id)}
            projectName={name}
            proposalNumber={p?.proposal_number ?? undefined}
          />
          <ReceiveDialog
            open={receiveShipmentId !== undefined}
            onOpenChange={(open) => !open && setReceiveShipmentId(undefined)}
            organizationId={organizationId}
            projectId={project.id}
            shipmentId={receiveShipmentId ?? null}
          />
          <ShipmentDialog open={shipOpen} onOpenChange={setShipOpen} organizationId={organizationId} projectId={project.id} />
          <WorkOrderDialog
            open={scheduleOpen}
            onOpenChange={setScheduleOpen}
            organizationId={organizationId}
            projectId={project.id}
            defaultSite={{ name: p?.job_location ?? null }}
          />
          <CompleteWorkOrderDialog
            open={!!completingId}
            onOpenChange={(open) => !open && setCompletingId(null)}
            workOrder={workOrders.find((w) => w.id === completingId) ?? null}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default ProjectBoardOverlay;
