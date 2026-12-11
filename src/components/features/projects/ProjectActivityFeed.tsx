// The project's history: status, priority and due date changes, shipments, deliveries, change orders and site visits, newest first. Notes live in ProjectComments.

import {
  Note,
  Package,
  Truck,
  ArrowsClockwise,
  Wrench,
  ClockCounterClockwise,
  PencilSimple,
  Flag,
} from '@phosphor-icons/react';
import { useProjectActivity, type ProjectActivity } from '@/hooks/queries/useProjectHub';
import { cn } from '@/lib/utils';
import { EmptyTab } from '@/components/features/board/detailRows';

const KIND_META: Record<
  string,
  { icon: typeof Note; tone: string; ring: string }
> = {
  note: { icon: Note, tone: 'text-gray-500', ring: 'bg-gray-100 dark:bg-gray-800' },
  field_change: { icon: PencilSimple, tone: 'text-gray-500', ring: 'bg-gray-100 dark:bg-gray-800' },
  project: { icon: Flag, tone: 'text-gray-500', ring: 'bg-gray-100 dark:bg-gray-800' },
  shipment: {
    icon: Package,
    tone: 'text-blue-600 dark:text-blue-400',
    ring: 'bg-blue-50 dark:bg-blue-900/20',
  },
  delivery: {
    icon: Truck,
    tone: 'text-cyan-600 dark:text-cyan-400',
    ring: 'bg-cyan-50 dark:bg-cyan-900/20',
  },
  change_order: {
    icon: ArrowsClockwise,
    tone: 'text-violet-600 dark:text-violet-400',
    ring: 'bg-violet-50 dark:bg-violet-900/20',
  },
  site_visit: {
    icon: Wrench,
    tone: 'text-emerald-600 dark:text-emerald-400',
    ring: 'bg-emerald-50 dark:bg-emerald-900/20',
  },
};

/** "3 days ago" — precise enough for a feed, without a date library. */
function relativeTime(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function ProjectActivityFeed({ projectId }: { projectId: string }) {
  const { data: all = [], isLoading } = useProjectActivity(projectId);
  const activity = all.filter((item) => item.kind !== 'note');

  return (
    <div>
      {/* Timeline */}
      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className="h-16 rounded-lg bg-gray-100 dark:bg-gray-800 animate-pulse"
            />
          ))}
        </div>
      ) : activity.length === 0 ? (
        <EmptyTab icon={ClockCounterClockwise} text="Nothing yet" />
      ) : (
        <ol className="space-y-2">
          {activity.map(item => (
            <ActivityRow
              key={`${item.reference_type}-${item.reference_id}-${item.occurred_at}`}
              item={item}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function ActivityRow({ item }: { item: ProjectActivity }) {
  const meta = KIND_META[item.kind ?? 'note'] ?? KIND_META.note!;
  const Icon = meta.icon;

  return (
    <li
      className="flex gap-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3"
    >
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
          meta.ring
        )}
      >
        <Icon className={cn('h-4 w-4', meta.tone)} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {item.title}
          </p>
          <span className="text-xs text-gray-400">
            {relativeTime(item.occurred_at)}
          </span>
        </div>
        {item.detail && (
          <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">{item.detail}</p>
        )}
      </div>

    </li>
  );
}

export default ProjectActivityFeed;
