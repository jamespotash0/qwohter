/** The flat line shape spec-file imports produce before they become pricing sections. */

import type { FulfillmentType } from '@/lib/types/pricing';

/** One flattened spec line, as the specification importer produces it. */
export interface MaterializedOrderLine {
  line_number: number;
  area: string | null;
  spec_phase: string | null;
  /**
   * Who supplies the line, as the specification names them. Text, not a
   * reference: there is no vendor account to maintain, and purchase orders are
   * placed in the manufacturer's own portal rather than composed here.
   */
  manufacturer_name: string | null;
  series_name: string | null;
  model_number: string | null;
  description: string;
  option_string: string | null;
  quantity: number;
  pricing_mode: 'cost_up' | 'list_down';
  /**
   * How the line gets delivered. Null when the form never said, which blocks
   * both ordering and scheduling until someone decides.
   */
  fulfillment_type: FulfillmentType | null;
  list_price: number | null;
  dealer_discount_percent: number | null;
  unit_cost: number;
  sell_rule: string | null;
  markup_type: 'percent' | 'dollar';
  markup_value: number;
  discount_type: 'percent' | 'dollar' | null;
  discount_value: number | null;
  sell_price: number;
  is_taxable: boolean;
  source_line_number: number | null;
  source_proposal_line_id: string | null;
}
