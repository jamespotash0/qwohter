/**
 * Calendar Events Types
 */

export type CalendarEventType =
  | 'Custom'
  | 'Meeting'
  | 'Site Visit'
  | 'Follow Up'
  | 'Deadline'
  | 'Milestone'
  | 'Delivery'
  | 'Installation';

export interface CalendarEvent {
  id: string;
  organization_id: string;
  created_by: string;
  title: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
  all_day: boolean;
  event_type: CalendarEventType;
  color: string;
  linked_proposal_id: string | null;
  linked_project_id: string | null;
  linked_task_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  start_date: string;
  end_date?: string;
  all_day?: boolean;
  event_type?: CalendarEventType;
}

export interface UpdateCalendarEventInput {
  title?: string;
  description?: string;
  start_date?: string;
  end_date?: string | null;
  all_day?: boolean;
  event_type?: CalendarEventType;
}

export type UnifiedCalendarItemSource =
  | 'calendar_event'
  | 'reminder'
  | 'proposal'
  | 'task_deadline'
  // The back office, on the same surface as everything else. An install date
  // depends on a delivery date which depends on a factory's confirmed ship
  // date, and reading those off three separate screens is how a crew gets
  // booked for a week when the product lands in the next one.
  | 'work_order'
  | 'shipment_eta'
  | 'ack_ship_date';

export interface UnifiedCalendarItem {
  id: string;
  source: UnifiedCalendarItemSource;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  allDay: boolean;
  color: string;
  status?: string;
  sourceId: string;
  linkedProposalId?: string | null;
  linkedTaskId?: string | null;
  linkUrl?: string;
  // Back office: a delivery carries its job so a crew can be booked from it.
  projectId?: string;
  salesOrderId?: string;
  site?: { name?: string | null; city?: string | null; state?: string | null };
  crewId?: string | null;
  // Only set for calendar_event source — enables edit
  calendarEvent?: CalendarEvent;
}

// Four groups of work, one colour each. More hues than this stopped meaning anything.
const SALES = '#EE6C4D';   // coral (brand)
const TASKS = '#64748B';   // slate
const FREIGHT = '#C99A3E'; // sand
const SITE = '#3F8F72';    // green

export const CALENDAR_SOURCE_COLORS: Record<UnifiedCalendarItemSource, string> = {
  calendar_event: SALES,
  proposal: SALES,
  reminder: TASKS,
  task_deadline: TASKS,
  ack_ship_date: FREIGHT,
  shipment_eta: FREIGHT,
  work_order: SITE,
};

export const CALENDAR_EVENT_TYPE_COLORS: Record<CalendarEventType, string> = {
  Custom: SALES,
  Meeting: SALES,
  'Follow Up': SALES,
  Deadline: TASKS,
  Milestone: TASKS,
  Delivery: FREIGHT,
  Installation: SITE,
  'Site Visit': SITE,
};

export const CALENDAR_EVENT_TYPE_LABELS: Record<CalendarEventType, string> = {
  Custom: 'Custom',
  Meeting: 'Meeting',
  'Site Visit': 'Site Visit',
  'Follow Up': 'Follow Up',
  Deadline: 'Deadline',
  Milestone: 'Milestone',
  Delivery: 'Delivery',
  Installation: 'Installation',
};

export const CALENDAR_SOURCE_LABELS: Record<UnifiedCalendarItemSource, string> = {
  calendar_event: 'Event',
  reminder: 'Reminder',
  proposal: 'Proposal',
  task_deadline: 'Task',
  work_order: 'Site work',
  shipment_eta: 'Delivery',
  ack_ship_date: 'Factory ship date',
};
