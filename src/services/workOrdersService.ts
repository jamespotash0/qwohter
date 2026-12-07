/**
 * Site Visits Service
 *
 * Installation and site visits on a job, scheduled to a crew or subcontractor.
 *
 * A site visit is performed either by one of the dealer's crews or by a
 * subcontractor. Both need a date, a site contact, and dock access — someone
 * else swinging the wrench does not remove the scheduling problem, it just
 * changes who is billed for it.
 *
 * Two rules are enforced by the database rather than here, deliberately:
 * a crew cannot be double-booked (an exclusion constraint over the scheduled
 * range), and a Scheduled site visit must have a time and a performer.
 */

import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';

type CrewRow = Database['public']['Tables']['crews']['Row'];
type WorkOrderRow = Database['public']['Tables']['site_visits']['Row'];
type WorkOrderLineRow = Database['public']['Tables']['site_visit_lines']['Row'];

export type Crew = CrewRow;
export type WorkOrder = WorkOrderRow;
export type WorkOrderLine = WorkOrderLineRow;

export type WorkType = NonNullable<WorkOrderRow['work_type']>;
export type WorkOrderStatus = NonNullable<WorkOrderRow['status']>;

/** Postgres exclusion-constraint name for a crew booked twice at once. */
const DOUBLE_BOOKING_CONSTRAINT = 'site_visits_no_crew_double_booking';

// ============================================================================
// Crews
// ============================================================================

export async function getCrews(
  organizationId: string,
  includeInactive = false
): Promise<Crew[]> {
  let query = supabase
    .from('crews')
    .select('*')
    .eq('organization_id', organizationId)
    .order('name', { ascending: true });

  if (!includeInactive) query = query.eq('is_active', true);

  const { data, error } = await query;

  if (error) {
    console.error('[workOrdersService] getCrews failed:', error);
    throw new Error(`Failed to load crews: ${error.message}`);
  }

  return data ?? [];
}

export async function createCrew(
  input: Database['public']['Tables']['crews']['Insert']
): Promise<Crew> {
  const { data, error } = await supabase.from('crews').insert(input).select().single();

  if (error) {
    console.error('[workOrdersService] createCrew failed:', error);
    if (error.code === '23505') {
      throw new Error(`A crew member named "${input.name}" already exists.`);
    }
    throw new Error(`Failed to create crew: ${error.message}`);
  }

  return data;
}

export async function updateCrew(
  crewId: string,
  patch: Database['public']['Tables']['crews']['Update']
): Promise<Crew> {
  const { data, error } = await supabase
    .from('crews')
    .update(patch)
    .eq('id', crewId)
    .select()
    .single();

  if (error) {
    console.error('[workOrdersService] updateCrew failed:', error);
    throw new Error(`Failed to update crew: ${error.message}`);
  }

  return data;
}

// ============================================================================
// Scheduling
// ============================================================================

export interface CreateWorkOrderInput {
  organization_id: string;
  project_id: string;
  site_visit_number?: string | null;
  work_type?: WorkType;
  status?: WorkOrderStatus;
  crew_id?: string | null;
  subcontractor_name?: string | null;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  site_name?: string | null;
  site_address_line1?: string | null;
  site_address_line2?: string | null;
  site_city?: string | null;
  site_state?: string | null;
  site_postal_code?: string | null;
  site_contact_name?: string | null;
  site_contact_phone?: string | null;
  /** Dock hours, elevator reservation, COI — what sinks an install day. */
  access_notes?: string | null;
  notes?: string | null;
}

/** Free text; proposal_line_id ties it to the won proposal when known. */
export interface WorkOrderLineInput {
  description: string;
  quantity: number;
  proposal_line_id?: string | null;
}

/** Raised when the database refuses a booking because the crew is already out. */
export class CrewDoubleBookedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrewDoubleBookedError';
  }
}

/**
 * Create a site visit and the lines it covers, atomically.
 *
 * Throws CrewDoubleBookedError when the crew is already booked over any part of
 * the window. That check lives in the database, so it holds even when two people
 * schedule at the same moment.
 */
export async function createWorkOrder(
  workOrder: CreateWorkOrderInput,
  lines: WorkOrderLineInput[]
): Promise<string> {
  if (workOrder.crew_id && workOrder.subcontractor_name) {
    throw new Error('A site visit is performed by a crew or a subcontractor, not both.');
  }

  const { data, error } = await supabase.rpc('create_site_visit_with_lines', {
    p_site_visit: workOrder as unknown as Json,
    p_lines: lines.filter(l => l.description.trim() && l.quantity > 0) as unknown as Json,
  });

  if (error) {
    console.error('[workOrdersService] createWorkOrder failed:', error);
    if (error.message.includes(DOUBLE_BOOKING_CONSTRAINT)) {
      throw new CrewDoubleBookedError(
        'That crew is already booked during this window. Pick another crew or another time.'
      );
    }
    if (error.message.includes('site_visits_scheduled_is_complete')) {
      throw new Error(
        'A scheduled site visit needs a start, an end, and a crew or subcontractor.'
      );
    }
    if (error.code === '23505') {
      throw new Error(
        `Site visit number "${workOrder.site_visit_number}" is already in use.`
      );
    }
    throw new Error(`Failed to create site visit: ${error.message}`);
  }

  if (!data) throw new Error('Site visit was not created.');

  return data;
}

// ============================================================================
// Queries
// ============================================================================

export async function getWorkOrdersForProject(
  projectId: string
): Promise<WorkOrder[]> {
  const { data, error } = await supabase
    .from('site_visits')
    .select('*')
    .eq('project_id', projectId)
    .order('scheduled_start', { ascending: true, nullsFirst: false });

  if (error) {
    console.error('[workOrdersService] getWorkOrdersForProject failed:', error);
    throw new Error(`Failed to load site visits: ${error.message}`);
  }

  return data ?? [];
}

export async function getWorkOrderLines(
  workOrderId: string
): Promise<WorkOrderLine[]> {
  const { data, error } = await supabase
    .from('site_visit_lines')
    .select('*')
    .eq('site_visit_id', workOrderId);

  if (error) {
    console.error('[workOrdersService] getWorkOrderLines failed:', error);
    throw new Error(`Failed to load site visit lines: ${error.message}`);
  }

  return data ?? [];
}

// ============================================================================
// Completion
// ============================================================================

export interface LineCompletion {
  site_visit_line_id: string;
  completed_quantity: number;
}

/**
 * Close out a site visit.
 *
 * Pass completions only for lines the crew did not finish as planned; anything
 * omitted completes at its planned quantity.
 */
export async function completeWorkOrder(
  workOrderId: string,
  completions?: LineCompletion[]
): Promise<void> {
  const { error } = await supabase.rpc('complete_site_visit', {
    p_site_visit_id: workOrderId,
    p_completions: (completions ?? null) as unknown as Json,
  });

  if (error) {
    console.error('[workOrdersService] completeWorkOrder failed:', error);
    throw new Error(`Failed to complete site visit: ${error.message}`);
  }
}
