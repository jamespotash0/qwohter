// Shared types for the proposal engine.

/** Locked blocks by name: legal text the model places but never writes. */
export type Locked = Record<string, string>;

export interface ProposalRow {
  proposal_number: string;
  form_data: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- JSONB written by the editor tabs
}

export interface OrgRow {
  name: string;
  phone_number?: string | null;
  fax_number?: string | null;
  company_address?: string | null;
  website?: string | null;
  logo_data?: string | null;
}

/** One proposal line (an operable wall). Every field is a display string; "" when absent. */
export interface ItemView {
  name: string; alias: string; quantity: string; unit: string; description: string;
  manufacturer: string; series: string; model: string;
  width: string; height: string; thickness: string; stc: string;
  finish: string; color: string; trim: string; face: string; core: string;
  trackType: string; stacking: string; sealsTop: string; sealsBottom: string;
  panelCount: string; price: string;
}

/** A model's edit to a template. Each html is one complete top-level element carrying data-block. */
export interface Patch {
  replace: { id: string; html: string }[];
  insert: { after: string | null; html: string }[];
  remove: string[];
}

/** Everything a template may show, already formatted. The model references it only by path. */
export interface ProposalView {
  company: { name: string; logo: string; address: string; phone: string; fax: string; website: string };
  proposal: { number: string; date: string; validUntil: string };
  info: Record<string, string>;
  itemOrder: string[];
  items: Record<string, ItemView>;
  itemCount: { words: string };
  pricing: { subtotal: string; tax: string; total: string; sections: Record<string, { name: string; total: string }>; sectionOrder: string[] };
  leadTimes: Record<string, { name: string; duration: string }>;
  leadTimeOrder: string[];
  misc: Record<string, { label: string; value: string }>;
}
