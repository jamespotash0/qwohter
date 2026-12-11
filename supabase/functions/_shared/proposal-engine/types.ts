// Shared types for the proposal engine.

/** Where dealers edit the kit, as messages name it. */
export const STYLE_PAGE = 'Knowledge → Proposal Style';

/** Locked blocks by name: legal text the model places but never writes. */
export type Locked = Record<string, string>;
/** This proposal's own copy of locked blocks, changed on a user's request; the kit's text is untouched. */
/** asked: its numbers differ from the kit's because the dealer gave them, so a kit change doesn't undo it. */
export type LockedOverrides = Record<string, { html: string; reason: string; asked?: boolean }>;
export interface LockedEdit { name: string; html: string; reason: string; asked?: boolean }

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
  /** Quote-built views only: option lines (newline-separated) and the quote's tag; '' for wall proposals. */
  options: string; tag: string;
}

/** The shape saved in proposal_kits.terms (see proposal-setup set_terms). */
export interface KitTerms { depositPct?: number; validityDays?: number; paymentTerms?: string }

export interface EngineRequest {
  proposalId: string; instruction?: string; selectionBlockId?: string; redraft?: boolean;
  /** Quote proposals only, and required there. today: the dealer's local date, YYYY-MM-DD. */
  variationId?: string; today?: string;
  /** The dealer's own changes, saved without the model: typed text in one part, or parts put back as an earlier render had them. */
  edit?: { blockId: string; changes: { before: string; after: string }[] };
  revert?: { renderId: string; blockIds: string[] };
}

export interface ModelUsage {
  input_tokens: number; output_tokens: number;
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null;
}
export interface ModelCall {
  model: string;
  system: Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }>;
  messages: Array<{ role: 'user' | 'assistant'; content: string | Array<Record<string, unknown>> }>;
  jsonSchema?: Record<string, unknown>;
  maxTokens?: number;
}
export interface ModelReply { text: string; usage: ModelUsage; stopReason?: string }

/** One model call's spend. Written for every call, failed or not, so the budget sees real spend. */
export interface UsageRow { orgId: string; proposalId: string; model: string; inputTokens: number; outputTokens: number; costUsd: number }

export type DocSource = 'draft' | 'patch' | 'refill' | 'edit';

export interface SavedVersion {
  proposalId: string; orgId: string; version: number; template: string; view: ProposalView; source: DocSource;
  instruction?: string; model?: string; inputTokens: number; outputTokens: number; costUsd: number;
  lockedOverrides: LockedOverrides;
  /** Quote proposals only: this quote's own terms, set on the dealer's request; the kit's terms fill the rest. */
  termsOverrides?: KitTerms;
  /** Quote proposals only: what the document shows, and its closing text as written, so a later kit edit can't change it. */
  variationId?: string; proposalVersionId?: string; locked?: Locked;
}

export interface LatestRender {
  renderId: string; version: number; template: string; view: ProposalView; lockedOverrides?: LockedOverrides; termsOverrides?: KitTerms;
  variationId?: string | null; proposalVersionId?: string | null; locked?: Locked;
}

export interface Refusal { status: 400 | 403 | 404 | 409 | 422 | 504; error: string; details?: string[] }

/** otherNames: the proposal's other variations.
 *  view.company.logo is the logo's short reference; `logo` is the image, put in only when rendering. */
/** quote.withTerms: the same view with the kit's terms under the given ones; code works out every amount and date from them. */
export interface LoadedProposal {
  orgId: string; view: ProposalView; logo: string;
  quote?: { variationId: string; versionId: string; otherNames: string[]; terms: KitTerms; withTerms: (own: KitTerms) => ProposalView };
}

/** Everything generate() needs from the outside world, so the edge function stays thin and this stays testable. */
export interface EngineDeps {
  loadProposal(id: string): Promise<LoadedProposal | Refusal | null>;
  loadKit(orgId: string): Promise<{ rulesMd: string; locked: Locked } | null>;
  /** Only for model calls: samples are large, and most requests are refills. */
  loadSamples(orgId: string): Promise<Array<{ title: string; pdfBase64?: string; text?: string }>>;
  /** The variation's latest render, else the proposal's latest of any variation. Numbers are shared by the whole proposal. */
  latestVersion(proposalId: string, variationId?: string): Promise<{ latest: LatestRender | null; nextVersion: number }>;
  /** Read fresh, to tell whether a new price was applied while the model was writing. */
  currentVersionId(proposalId: string): Promise<string | null>;
  monthSpend(orgId: string): Promise<{ usd: number; seats: number }>;
  /** Milliseconds a model call may still take, leaving time to save before the platform ends the request. */
  timeLeft(): number;
  /** Gives up after timeoutMs with stopReason 'timeout'. */
  callModel(call: ModelCall, timeoutMs: number): Promise<ModelReply>;
  saveVersion(v: SavedVersion): Promise<{ id: string } | 'conflict'>;
  /** One of this proposal's renders by id, for undoing an AI edit. */
  loadRender(proposalId: string, renderId: string): Promise<{ template: string; variationId: string | null } | null>;
  recordUsage(u: UsageRow): Promise<void>;
  /** The AI activity log; called only when the user typed an instruction. */
  logPrompt(orgId: string, prompt: string): Promise<string | null>;
  logDocument(promptId: string | null, renderId: string | null, reply?: string, remember?: string): Promise<void>;
  logFailed(promptId: string | null): Promise<void>;
}

export type EngineResult =
  | { status: 200; renderId: string; version: number; html: string; source: DocSource; model?: string; costUsd: number;
      lockedChanges?: { name: string; reason: string; before: string; after: string }[]; note?: string;
      /** For the activity log only: the chat reply, and a rule to offer. */
      reply?: string; remember?: string;
      /** Quote proposals only. current: false when a newer price was applied while this was written. */
      variationId?: string; proposalVersionId?: string; current?: boolean }
  | Refusal;

/** A model's edit to a template. Each html is one complete top-level element carrying data-block. */
export interface Patch {
  replace: { id: string; html: string }[];
  insert: { after: string | null; html: string }[];
  remove: string[];
  /** Requested changes to this proposal's locked text. */
  locked?: LockedEdit[];
  /** Quote only: terms the dealer's request stated for this quote; null leaves one as it is. */
  terms?: { depositPct?: number | null; validityDays?: number | null; paymentTerms?: string | null };
  /** Told to the user when the model did not do all of the request. */
  note?: string;
  /** What changed, in a sentence for the chat. */
  summary?: string;
  /** A standing preference the request revealed, offered to the dealer as a rule for every proposal. */
  remember?: string;
}

export interface PriceRow { kind: 'section' | 'subtotal' | 'tax' | 'total'; label: string; amount: string }

/** Everything a template may show, already formatted. The model references it only by path. */
export interface ProposalView {
  company: { name: string; logo: string; address: string; phone: string; fax: string; website: string;
    /** Quote views only: who at the dealer the proposal comes from (its creator). */
    contactName?: string; contactEmail?: string };
  proposal: { number: string; date: string; validUntil: string };
  info: Record<string, string>;
  itemOrder: string[];
  items: Record<string, ItemView>;
  itemCount: { words: string };
  /** From the kit's default terms; '' where unset or for wall proposals. */
  terms: { depositPct: string; depositAmount: string; balanceAmount: string; validityDays: string; paymentTerms: string;
    /** Quote views only: the deposit, balance, payment terms and validity as code words them. */
    summary?: string };
  pricing: { subtotal: string; tax: string; total: string; sections: Record<string, { name: string; total: string }>; sectionOrder: string[];
    /** Quote views only: the price table as it prints, and 'yes' when products are priced one by one ('' when as one total). */
    rows?: PriceRow[]; itemPrices?: string };
  leadTimes: Record<string, { name: string; duration: string }>;
  leadTimeOrder: string[];
  misc: Record<string, { label: string; value: string }>;
}
