// What the preview shows and sends; pure, so the rules are tested without a browser.

export interface SavedDocument {
  renderId: string;
  variationId: string;
  proposalVersionId: string | null;
  /** The job name it prints. */
  projectName?: string;
  /** Body markup from the engine or from renderSaved; wrap with printDocument before showing. */
  html: string;
}

export type DocState = 'loading' | 'unpriced' | 'no-style' | 'generating' | 'error' | 'none' | 'ready';

export interface StateInput {
  priced: boolean;
  status: string;
  styleSaved: boolean | undefined;
  saved: SavedDocument | null | undefined;
  running: boolean;
  failed: boolean;
  /** An automatic write was already started for this quote and version. */
  tried?: boolean;
}

// Dealers revise and resend, so a sent proposal stays editable; the sent PDF is stored apart. Won and Rejected are locked.
export const isEditable = (status: string) => status === 'Draft' || status === 'Submitted' || status === 'On-Hold';

export interface Signed { renderId: string; variationId: string | null; clientName: string | null; versionId?: string | null }
export type SignedView = { kind: 'newest' } | { kind: 'signed'; renderId: string } | { kind: 'elsewhere'; variationId: string };

/** A locked proposal shows the document that was signed, never a newer one; with no signature, or once an approved change order replaced it, the one for the version in force. */
export function signedView(status: string, signed: Signed | null, variationId: string, versionId?: string | null): SignedView {
  if (isEditable(status) || !signed || (signed.versionId && versionId && signed.versionId !== versionId)) return { kind: 'newest' };
  if (signed.variationId && signed.variationId !== variationId) return { kind: 'elsewhere', variationId: signed.variationId };
  return { kind: 'signed', renderId: signed.renderId };
}

export function docState(i: StateInput): DocState {
  if (!i.priced) return 'unpriced';
  if (i.saved === undefined || i.styleSaved === undefined) return 'loading';
  if (i.saved) return 'ready';
  if (i.running) return 'generating';
  if (!isEditable(i.status)) return 'none';
  if (!i.styleSaved) return 'no-style';
  // 'generating' is only for a request that is running or about to start; a tried one that left nothing is an error.
  return i.failed || i.tried ? 'error' : 'generating';
}

export interface AutoInput extends StateInput { versionId: string | null | undefined }

/** Write or refresh once per variation and version, so a failure shows its error instead of retrying in a loop. */
export function shouldAutoGenerate(i: AutoInput, variationId: string, tried: ReadonlySet<string>): boolean {
  if (!i.priced || !i.styleSaved || !isEditable(i.status) || i.running || i.saved === undefined || !i.versionId) return false;
  if (i.saved?.proposalVersionId === i.versionId) return false;
  return !tried.has(`${variationId}:${i.versionId}`);
}

export const isBehind = (saved: SavedDocument | null | undefined, versionId: string | null | undefined) =>
  !!saved && !!versionId && saved.proposalVersionId !== versionId;

/** Why the document can't be downloaded now; null when it can. A closed proposal keeps the document it closed with. */
export function downloadBlock(i: { saved: SavedDocument | null | undefined; running: boolean; status: string; versionId: string | null | undefined }): string | null {
  if (i.running) return 'The document is being written.';
  if (!i.saved) return 'There is no document yet.';
  return isEditable(i.status) && isBehind(i.saved, i.versionId) ? "The document doesn't show the latest price yet." : null;
}

export const needsRefresh = (reply: { current: boolean }, alreadyRefreshed: boolean) => !reply.current && !alreadyRefreshed;

/** The dealer's own calendar date; the engine checks it against its clock to within a day. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const MAX_INSTRUCTION = 4000;

/** The engine stops itself at 140 s and the platform cuts requests at 150 s; this is past both, so only a lost request hits it. */
export const ENGINE_TIMEOUT_MS = 165_000;

export interface TextEdit { blockId: string; changes: { before: string; after: string }[] }
export interface Revert { renderId: string; blockIds: string[] }
export interface EngineBody { proposalId: string; variationId: string; today: string; instruction?: string; selectionBlockId?: string; redraft?: true; edit?: TextEdit; revert?: Revert }

export function buildRequest(a: { proposalId: string; variationId: string; instruction?: string; selectionBlockId?: string | null; redraft?: boolean; today?: string; edit?: TextEdit; revert?: Revert }): EngineBody {
  const instruction = a.instruction?.trim();
  const body: EngineBody = { proposalId: a.proposalId, variationId: a.variationId, today: a.today ?? localDate() };
  if (instruction) {
    body.instruction = instruction.slice(0, MAX_INSTRUCTION);
    if (a.selectionBlockId) body.selectionBlockId = a.selectionBlockId;
  }
  if (a.redraft) body.redraft = true;
  if (a.edit) body.edit = a.edit;
  else if (a.revert) body.revert = a.revert;
  return body;
}

export type BlockKind = 'text' | 'items' | 'pricing' | 'signature';
export interface Block { id: string; label: string; kind: BlockKind; amounts: boolean }

/** `hasBlank`: printing draws blanks as lines, so they are elements in the page and not in its text. */
export function classifyBlock(id: string, text: string, hasBlank = false): Block {
  const t = text.replace(/\s+/g, ' ').trim();
  const kind: BlockKind = id === 'items' ? 'items' : id === 'pricing' ? 'pricing' : /signature/i.test(t) && hasBlank ? 'signature' : 'text';
  const label = kind === 'items' ? 'Items' : kind === 'pricing' ? 'Prices' : kind === 'signature' ? 'Closing and signature' : t.length > 48 ? `${t.slice(0, 48)}…` : t || id;
  return { id, label, kind, amounts: kind === 'text' && /\$\s?\d/.test(t) };
}

export function blockHint(b: Block): string | null {
  if (b.kind === 'signature') return "Your closing text prints as written. Qwohter adds the customer's signature block below it.";
  if (b.amounts) return 'Amounts come from the price. To change one, set this to Anything.';
  return null;
}

export interface LockedChange { name: string; reason: string; before: string; after: string }

/** What the engine said about the last request for a quote. */
export interface Outcome {
  note?: string;
  error?: Explained;
  changes?: LockedChange[];
  /** The engine left the document as it was and said why. */
  declined?: boolean;
}

/** The block to send with an edit: only one that is still in the document the dealer is looking at. */
export const liveSelection = (selected: string | null, blocks: { id: string }[]): string | null => (selected && blocks.some(b => b.id === selected) ? selected : null);

/** Shown when a failure's own message is gone (the outcome cache expires). */
export const GENERIC_ERROR: Explained = { text: 'The document could not be written. Try again.', style: false, fresh: false };

export const STYLE_LEAD = 'For wording like this, add it as closing text in ';

export interface Explained { text: string; style: boolean; fresh: boolean }

/** The engine's message is shown as it is; this only says what else to offer. */
export function explainError(status: number | undefined, message: string): Explained {
  const checks = status === 422 && /didn't pass our checks/i.test(message);
  const closing = status === 409 && /closing text|locked text/i.test(message);
  return { text: message, style: closing || status === 422, fresh: checks };
}
