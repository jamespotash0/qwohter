/**
 * Job
 *
 * One job, from a won proposal through delivery and install to money owed.
 * Shipments, receipts, work orders, change orders, tasks, files and billing all
 * carry a project_id, so there is one record to open and the stage rail is how
 * you move between them.
 *
 * The rail reports `project_progress.stage`, derived from what actually
 * shipped, arrived and was installed. It can disagree with the Kanban column
 * the card was dragged into, and the disagreement is the useful part.
 *
 * Which panel is open lives in the URL, so a link can point at the thing
 * being discussed.
 */

import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTrackRecent } from '@/lib/recentItems';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from '@phosphor-icons/react';
import { PageContent } from '@/components/common/layout';
import { Button } from '@/components/ui/button';
import {
  asJobStage,
  isJobStage,
  STAGE_PRIMARY_ACTIONS,
  type JobStage,
} from '@/components/common/backoffice';
import { fetchBoardItemById } from '@/services/boardService';
import { useProjectProgress } from '@/hooks/queries/useProjectHub';
import { useWorkOrdersForProject } from '@/hooks/queries/useWorkOrders';
import {
  JobHeader,
  TransitPanel,
  ReceivingPanel,
  SiteWorkPanel,
  BillingPanel,
  STAGE_ACTION_KEYS,
  AUX_VIEWS,
  type AuxView,
  type JobActions,
  type JobActionKey,
} from '@/components/features/projects/job';
import { ProjectActivityFeed } from '@/components/features/projects/ProjectActivityFeed';
import { ChangeOrdersPanel } from '@/components/features/projects/ChangeOrdersPanel';
import { WorkOrderDialog } from '@/components/features/projects/WorkOrderDialog';
import { CompleteWorkOrderDialog } from '@/components/features/projects/CompleteWorkOrderDialog';
import { ProjectTasks } from '@/components/features/board/ProjectTasks';
import { EntityAttachments } from '@/components/features/attachments/EntityAttachments';
import { ReceiveDialog } from '@/components/features/delivery/ReceiveDialog';
import { ShipmentDialog } from '@/components/features/delivery/ShipmentDialog';

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: project, isLoading } = useQuery({
    queryKey: ['board-item', projectId],
    enabled: !!projectId,
    queryFn: () => fetchBoardItemById(projectId!),
  });

  const { data: progress, isLoading: progressLoading } = useProjectProgress(projectId);
  const { data: workOrders = [] } = useWorkOrdersForProject(projectId);

  // Dialogs live here so receiving opened from a shipment and from the
  // receiving panel is one dialog in one state.
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveShipmentId, setReceiveShipmentId] = useState<string | null>(null);
  const [shipDialogOpen, setShipDialogOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);

  const stage = asJobStage(progress?.stage as string | null | undefined);

  // An absent ?view= follows the job's own stage, so a bookmark keeps up.
  const viewParam = searchParams.get('view');
  const auxView: AuxView | null = AUX_VIEWS.includes(viewParam as AuxView)
    ? (viewParam as AuxView)
    : null;
  const selectedStage: JobStage | null = auxView
    ? null
    : isJobStage(viewParam)
      ? viewParam
      : stage;

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const organizationId = project?.organization_id;
  const proposal = (project as { proposal?: Record<string, unknown> } | undefined)
    ?.proposal;
  const recentTitle = (proposal?.project_name as string) ?? (proposal?.proposal_number as string) ?? null;
  useTrackRecent(project && recentTitle ? { href: `/projects/${projectId}`, title: recentTitle, kind: 'Project' } : null);

  if (isLoading) {
    return (
      <PageContent>
        <div className="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
      </PageContent>
    );
  }

  if (!project || !projectId || !organizationId) {
    return (
      <PageContent showPageHeader title="Project not found">
        <Button variant="outline" onClick={() => navigate('/project-board')}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Back to the board
        </Button>
      </PageContent>
    );
  }

  const projectName = (proposal?.project_name as string) ?? null;
  const proposalNumber = (proposal?.proposal_number as string) ?? null;
  const name = projectName ?? proposalNumber ?? 'Untitled project';
  const client =
    (proposal?.client_company as string) ?? (proposal?.client_name as string) ?? null;
  // Contract default for billing: the won proposal's total until projects link bids.
  const contractValue = Number(proposal?.total_value ?? 0);

  // Only show the proposal number when it is not already the title.
  const subtitle = [client, name === proposalNumber ? null : proposalNumber]
    .filter(Boolean)
    .join(' · ');

  const goToStage = (next: JobStage) => setParam('view', next);

  const actions: JobActions = {
    onShip: () => setShipDialogOpen(true),
    onReceive: shipmentId => {
      setReceiveShipmentId(shipmentId);
      setReceiveOpen(true);
    },
    onScheduleWork: () => setScheduleOpen(true),
    onCompleteWorkOrder: id => setCompletingId(id),
  };

  // One button, chosen by where the job is. Hidden when the open panel
  // already offers the same action.
  const ACTION_SHOWN_IN: Record<JobActionKey, JobStage[]> = {
    addShipment: ['Won', 'Awaiting delivery'],
    receive: ['Awaiting delivery', 'Receiving'],
    scheduleWork: ['Installing'],
    createBilling: ['Ready to bill'],
  };
  const actionKey = STAGE_ACTION_KEYS[stage];
  const panelOffersAction =
    !auxView && !!selectedStage && ACTION_SHOWN_IN[actionKey].includes(selectedStage);
  const primaryAction = panelOffersAction ? null : (
    <Button
      size="sm"
      onClick={() => {
        switch (actionKey) {
          case 'addShipment':
            return actions.onShip();
          case 'receive':
            return actions.onReceive(null);
          case 'scheduleWork':
            return setScheduleOpen(true);
          case 'createBilling':
            return goToStage('Ready to bill');
        }
      }}
    >
      {STAGE_PRIMARY_ACTIONS[stage]}
    </Button>
  );

  return (
    <PageContent>
      <div className="space-y-5">
        <JobHeader
          name={name}
          subtitle={subtitle}
          boardStatus={project.workflow_status ?? null}
          stage={stage}
          selectedStage={selectedStage}
          onSelectStage={goToStage}
          auxView={auxView}
          onSelectAux={view => setParam('view', view)}
          progress={progress}
          isLoading={progressLoading}
          primaryAction={primaryAction}
          onBack={() => navigate('/project-board')}
        />

        <div>
          {auxView === 'activity' && (
            <ProjectActivityFeed organizationId={organizationId} projectId={projectId} />
          )}
          {auxView === 'tasks' && (
            <ProjectTasks projectId={projectId} organizationId={organizationId} projectName={name} />
          )}
          {auxView === 'changes' && (
            <ChangeOrdersPanel organizationId={organizationId} projectId={projectId} />
          )}
          {auxView === 'files' && (
            <EntityAttachments
              organizationId={organizationId}
              entityType="project"
              entityId={projectId}
              title="Project files"
            />
          )}

          {(selectedStage === 'Won' || selectedStage === 'Awaiting delivery') && (
            <TransitPanel projectId={projectId} actions={actions} />
          )}
          {selectedStage === 'Receiving' && (
            <ReceivingPanel
              projectId={projectId}
              damagedCount={Number(progress?.qty_damaged ?? 0)}
              actions={actions}
            />
          )}
          {selectedStage === 'Installing' && (
            <SiteWorkPanel projectId={projectId} actions={actions} />
          )}
          {selectedStage === 'Ready to bill' && (
            <BillingPanel
              organizationId={organizationId}
              projectId={projectId}
              contractDefault={contractValue}
            />
          )}
        </div>
      </div>

      <ReceiveDialog
        open={receiveOpen}
        onOpenChange={setReceiveOpen}
        organizationId={organizationId}
        projectId={projectId}
        shipmentId={receiveShipmentId}
      />

      <ShipmentDialog
        open={shipDialogOpen}
        onOpenChange={setShipDialogOpen}
        organizationId={organizationId}
        projectId={projectId}
      />

      <WorkOrderDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        organizationId={organizationId}
        projectId={projectId}
        defaultSite={{ name: (proposal?.job_location as string) ?? null }}
      />

      <CompleteWorkOrderDialog
        open={!!completingId}
        onOpenChange={open => !open && setCompletingId(null)}
        workOrder={workOrders.find(w => w.id === completingId) ?? null}
      />
    </PageContent>
  );
}
