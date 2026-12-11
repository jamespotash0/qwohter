// The project's history: status, priority and due date changes, shipments, deliveries, change orders and site visits, newest first. Notes live in ProjectComments.
import { useProjectActivity } from '@/hooks/queries/useProjectHub';
import { useOrganizationMembers } from '@/hooks/queries/useOrganization';
import { HistoryList } from '@/components/features/board/HistoryList';

export function ProjectActivityFeed({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const { data: all = [], isLoading } = useProjectActivity(projectId);
  const { data: members = [] } = useOrganizationMembers(organizationId);
  const nameOf = (id: string | null) => {
    const m = id ? members.find((x) => x.user_id === id) : undefined;
    return m ? (m.full_name?.trim() ? m.full_name : (m.email ?? 'Someone')) : null;
  };

  if (isLoading) return <p className="py-2 text-sm text-[var(--content-muted-text)]">Loading…</p>;
  return (
    <HistoryList
      items={all
        .filter((item) => item.kind !== 'note' && item.occurred_at)
        .map((item) => ({
          key: `${item.reference_type}-${item.reference_id}-${item.occurred_at}`,
          who: nameOf(item.actor_id),
          text: [item.title, item.detail].filter(Boolean).join(' · '),
          at: item.occurred_at as string,
        }))}
    />
  );
}

export default ProjectActivityFeed;
