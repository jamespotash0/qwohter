/**
 * Receipts: what was counted off a truck onto the job.
 *
 * `quantity` is USABLE product; damage is recorded beside it and never counts
 * as received, because the job still needs that quantity delivered.
 */

import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

export type Receipt = Database['public']['Tables']['receipts']['Row'];
export type ReceiptLine = Database['public']['Tables']['receipt_lines']['Row'];
export type ReceiptWithLines = Receipt & { receipt_lines: ReceiptLine[] };

export interface CreateReceiptInput {
  organization_id: string;
  project_id: string;
  /** The shipment this delivery came off, when it was tracked in. */
  shipment_id?: string | null;
  received_date?: string | null;
  carrier?: string | null;
  tracking_number?: string | null;
  bill_of_lading?: string | null;
  notes?: string | null;
}

export interface CreateReceiptLineInput {
  description: string;
  quantity: number;
  quantity_damaged?: number;
  damage_notes?: string | null;
  proposal_line_id?: string | null;
}

/**
 * Record a delivery. Lines with nothing counted are dropped first: the screen
 * lists every expected line and the clerk fills in only what turned up.
 */
export async function createReceipt(
  receipt: CreateReceiptInput,
  lines: CreateReceiptLineInput[]
): Promise<string> {
  const meaningful = lines.filter(
    line => line.description.trim() && (line.quantity > 0 || (line.quantity_damaged ?? 0) > 0)
  );
  if (meaningful.length === 0) {
    throw new Error('Nothing was recorded as received or damaged.');
  }

  const { data, error } = await supabase.rpc('create_receipt_with_lines', {
    p_receipt: receipt as never,
    p_lines: meaningful as never,
  });

  if (error) {
    console.error('[receiptsService] createReceipt failed:', error);
    throw new Error(`Failed to record the delivery: ${error.message}`);
  }
  if (!data) throw new Error('The delivery was not recorded.');
  return data as string;
}

/** Deliveries on one job with their lines, most recent first. */
export async function getReceipts(projectId: string): Promise<ReceiptWithLines[]> {
  const { data, error } = await supabase
    .from('receipts')
    .select('*, receipt_lines(*)')
    .eq('project_id', projectId)
    .order('received_date', { ascending: false });

  if (error) {
    console.error('[receiptsService] getReceipts failed:', error);
    throw new Error(`Failed to load deliveries: ${error.message}`);
  }
  return (data ?? []) as ReceiptWithLines[];
}
