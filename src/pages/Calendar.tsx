/**
 * Calendar Page
 *
 * Unified calendar with Day / Week / Month / Year views.
 * Shows proposals, tasks, reminders, and custom events.
 * Centralized navigation bar with view switcher.
 */

import { useState, useMemo, useCallback } from 'react';
import { format, isSameDay, getYear, addDays, startOfWeek } from 'date-fns';
import { Plus } from '@phosphor-icons/react';
import { PageContent } from '@/components/common/layout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import {
  useCalendarItems,
  useDeleteCalendarEvent,
} from '@/hooks/queries/useCalendarEvents';
import {
  CalendarNavHeader,
  type CalendarViewType,
} from '@/components/features/calendar/CalendarNavHeader';
import { CalendarLayerFilter } from '@/components/features/calendar/CalendarLayerFilter';
import { CalendarMonthView } from '@/components/features/calendar/CalendarMonthView';
import { CalendarWeekView } from '@/components/features/calendar/CalendarWeekView';
import { CalendarDayView } from '@/components/features/calendar/CalendarDayView';
import { CalendarYearView } from '@/components/features/calendar/CalendarYearView';
import { CreateEventDialog } from '@/components/features/calendar/CreateEventDialog';
import { WorkOrderDialog } from '@/components/features/projects/WorkOrderDialog';
import { useCrews } from '@/hooks/queries/useWorkOrders';
import { CalendarItemDetailSheet } from '@/components/features/calendar/CalendarItemDetailSheet';
import {
  CALENDAR_SOURCE_LABELS,
  type CalendarEvent,
  type UnifiedCalendarItem,
  type UnifiedCalendarItemSource,
} from '@/lib/types/calendarEvents';

const Calendar = () => {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id || '');

  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [currentYear, setCurrentYear] = useState<number>(getYear(new Date()));
  const [view, setView] = useState<CalendarViewType>('month');
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [detailItem, setDetailItem] = useState<UnifiedCalendarItem | null>(null);
  const [bookingFor, setBookingFor] = useState<UnifiedCalendarItem | null>(null);
  // '' = everyone. Picking a crew turns the calendar into that crew's schedule.
  const [crewFilter, setCrewFilter] = useState('');
  const { data: crews = [] } = useCrews(organization?.id);

  const { data: calendarItems = [], isLoading } = useCalendarItems(
    organization?.id,
    currentMonth,
  );

  const deleteEvent = useDeleteCalendarEvent();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Every layer on by default: a calendar that hides a delivery date until you
  // find the right toggle is the two-calendar problem again, in one page.
  const [hiddenSources, setHiddenSources] = useState<Set<UnifiedCalendarItemSource>>(
    () => new Set()
  );

  const toggleSource = useCallback((source: UnifiedCalendarItemSource) => {
    setHiddenSources(prev => {
      const next = new Set(prev);
      if (next.has(source)) next.delete(source);
      else next.add(source);
      return next;
    });
  }, []);

  const visibleItems = useMemo(
    () =>
      calendarItems.filter(item =>
        crewFilter
          ? item.source === 'work_order' && item.crewId === crewFilter
          : !hiddenSources.has(item.source)
      ),
    [calendarItems, hiddenSources, crewFilter]
  );

  // Counts come from the unfiltered set, so a layer that is switched off still
  // says how much it is hiding.
  const sourceCounts = useMemo(() => {
    const counts = {} as Record<UnifiedCalendarItemSource, number>;
    for (const source of Object.keys(CALENDAR_SOURCE_LABELS) as UnifiedCalendarItemSource[]) {
      counts[source] = 0;
    }
    for (const item of calendarItems) counts[item.source] += 1;
    return counts;
  }, [calendarItems]);

  // Group items by date
  const itemsByDate = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();
    for (const item of visibleItems) {
      const key = format(new Date(item.date), 'yyyy-MM-dd');
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return map;
  }, [visibleItems]);

  // Items for the selected day
  const selectedDayItems = useMemo(() => {
    return visibleItems.filter((item) =>
      isSameDay(new Date(item.date), selectedDate),
    );
  }, [visibleItems, selectedDate]);

  // ── Centralized navigation ──

  const navTitle = useMemo(() => {
    switch (view) {
      case 'day':
        return format(selectedDate, 'EEEE, MMMM d, yyyy');
      case 'week': {
        const weekStart = startOfWeek(selectedDate, { weekStartsOn: 0 });
        const weekEnd = addDays(weekStart, 6);
        return `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d, yyyy')}`;
      }
      case 'month':
        return format(currentMonth, 'MMMM yyyy');
      case 'year':
        return String(currentYear);
    }
  }, [view, selectedDate, currentMonth, currentYear]);

  const handlePrev = useCallback(() => {
    switch (view) {
      case 'day': {
        const d = addDays(selectedDate, -1);
        setSelectedDate(d);
        setCurrentMonth(d);
        break;
      }
      case 'week': {
        const d = addDays(selectedDate, -7);
        setSelectedDate(d);
        setCurrentMonth(d);
        break;
      }
      case 'month':
        setCurrentMonth(
          new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1),
        );
        break;
      case 'year':
        setCurrentYear((y) => y - 1);
        break;
    }
  }, [view, selectedDate, currentMonth]);

  const handleNext = useCallback(() => {
    switch (view) {
      case 'day': {
        const d = addDays(selectedDate, 1);
        setSelectedDate(d);
        setCurrentMonth(d);
        break;
      }
      case 'week': {
        const d = addDays(selectedDate, 7);
        setSelectedDate(d);
        setCurrentMonth(d);
        break;
      }
      case 'month':
        setCurrentMonth(
          new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1),
        );
        break;
      case 'year':
        setCurrentYear((y) => y + 1);
        break;
    }
  }, [view, selectedDate, currentMonth]);

  const handleToday = useCallback(() => {
    const today = new Date();
    setSelectedDate(today);
    setCurrentMonth(today);
    setCurrentYear(getYear(today));
  }, []);

  const handleViewChange = useCallback(
    (newView: CalendarViewType) => {
      if (newView === 'month') {
        setCurrentMonth(selectedDate);
      } else if (newView === 'year') {
        setCurrentYear(getYear(selectedDate));
      }
      setView(newView);
    },
    [selectedDate],
  );

  // ── Event handlers ──

  const handleEventClick = (item: UnifiedCalendarItem) => {
    setDetailItem(item);
  };

  const handleEditFromDetail = () => {
    if (detailItem?.source === 'calendar_event' && detailItem.calendarEvent) {
      setEditingEvent(detailItem.calendarEvent);
      setDetailItem(null);
    }
  };

  const handleDeleteFromDetail = async () => {
    if (detailItem?.source === 'calendar_event' && detailItem.calendarEvent) {
      const eventId = detailItem.calendarEvent.id;
      setDeletingId(eventId);
      try {
        await deleteEvent.mutateAsync(eventId);
        setDetailItem(null);
      } finally {
        setDeletingId(null);
      }
    }
  };

  const handleDayZoom = (date: Date) => {
    setSelectedDate(date);
    setView('day');
  };

  const handleMonthZoom = (date: Date) => {
    setCurrentMonth(date);
    setView('month');
  };

  if (isLoading) {
    return (
      <PageContent title="Calendar" showPageHeader>
        <div className="flex-1">
          <Skeleton className="h-full min-h-[500px] w-full" />
        </div>
      </PageContent>
    );
  }

  return (
    <PageContent
      title="Calendar"
      subtitle="Everything dated on one surface — proposals, tasks, factory ship dates, deliveries and site work"
      showPageHeader
      className="!h-[calc(100dvh-3.5rem)]"
      headerActions={
        <Button
          onClick={() => setShowCreateDialog(true)}
          className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
        >
          <Plus size={16} weight="bold" />
          New Event
        </Button>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Unified navigation bar with view switcher */}
        <CalendarNavHeader
          title={navTitle}
          view={view}
          onViewChange={handleViewChange}
          onToday={handleToday}
          todayLabel={view === 'year' ? 'This Year' : 'Today'}
          onPrev={handlePrev}
          onNext={handleNext}
        />

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            {!crewFilter && (
              <CalendarLayerFilter
                counts={sourceCounts}
                hidden={hiddenSources}
                onToggle={toggleSource}
              />
            )}
          </div>
          {crews.length > 0 && (
            <select
              value={crewFilter}
              onChange={e => setCrewFilter(e.target.value)}
              aria-label="Show a crew's schedule"
              className="h-8 rounded-md border border-gray-300 dark:border-gray-600 bg-transparent px-2 text-sm"
            >
              <option value="">Everyone</option>
              {crews.map(crew => (
                <option key={crew.id} value={crew.id}>
                  {crew.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* View content */}
        <div className="flex-1 min-h-0">
          {view === 'month' && (
            <CalendarMonthView
              currentMonth={currentMonth}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              itemsByDate={itemsByDate}
              onEventClick={handleEventClick}
              onDayZoom={handleDayZoom}
              organizationId={organization?.id || ''}
            />
          )}

          {view === 'week' && (
            <CalendarWeekView
              selectedDate={selectedDate}
              itemsByDate={itemsByDate}
              onEventClick={handleEventClick}
              onDayZoom={handleDayZoom}
              organizationId={organization?.id || ''}
            />
          )}

          {view === 'day' && (
            <CalendarDayView
              date={selectedDate}
              items={selectedDayItems}
              onEditEvent={handleEventClick}
              organizationId={organization?.id || ''}
            />
          )}

          {view === 'year' && (
            <CalendarYearView
              currentYear={currentYear}
              itemsByDate={itemsByDate}
              onDayZoom={handleDayZoom}
              onMonthZoom={handleMonthZoom}
            />
          )}
        </div>
      </div>

      {/* Create/Edit Dialog */}
      <CreateEventDialog
        open={showCreateDialog || !!editingEvent}
        onOpenChange={(open) => {
          if (!open) {
            setShowCreateDialog(false);
            setEditingEvent(null);
          }
        }}
        organizationId={organization?.id || ''}
        event={editingEvent}
        defaultDate={selectedDate}
      />

      {/* Item Detail Sidebar */}
      <CalendarItemDetailSheet
        item={detailItem}
        open={!!detailItem}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null);
        }}
        onEdit={handleEditFromDetail}
        onDelete={handleDeleteFromDetail}
        isDeleting={!!deletingId}
        onAssignCrew={
          detailItem?.source === 'shipment_eta' && detailItem.projectId
            ? () => {
                setBookingFor(detailItem);
                setDetailItem(null);
              }
            : undefined
        }
      />

      {bookingFor?.projectId && organization?.id && (
        <WorkOrderDialog
          open
          onOpenChange={open => !open && setBookingFor(null)}
          organizationId={organization.id}
          projectId={bookingFor.projectId}
          salesOrderId={bookingFor.salesOrderId}
          defaultSite={bookingFor.site}
          defaultDate={bookingFor.date.slice(0, 10)}
          defaultWorkType="Delivery"
        />
      )}
    </PageContent>
  );
};

export default Calendar;
