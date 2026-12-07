// Orchestrates one generation: refill when values changed, patch when structure changed, draft otherwise.
import { emptied, leftovers } from './leftovers.ts';
import { applyPatch, needsModel } from './patch.ts';
import { PATCH_SCHEMA, buildDraftMessages, buildPatchMessages, parseDraft, parsePatch } from './prompt.ts';
import { SLOT, lookup, renderSaved } from './slots.ts';
import type {
  DocSource, EngineDeps, EngineRequest, EngineResult, LatestRender, Locked, LockedEdit, LockedOverrides, ModelCall, ModelUsage, ProposalView,
} from './types.ts';
import { lockedEditErrors, validate } from './validate.ts';

export const DRAFT_MODEL = 'claude-sonnet-5-5';
export const PATCH_MODEL = 'claude-haiku-5-5';
/** AI spend allowed per active seat per month before drafts drop to Haiku. Never blocks. */
export const BUDGET_PER_SEAT_USD = 2;

// $ per 1M tokens: input, output, cache read, cache write.
const PRICES: Record<string, [number, number, number, number]> = {
  'claude-haiku-5-5': [0.10, 0.50, 0.01, 0.125],
  'claude-sonnet-5-5': [2, 10, 0.10, 2.5],
};

export function costUsd(model: string, u: ModelUsage): number {
  const [i, o, cr, cw] = PRICES[model] ?? [0, 0, 0, 0];
  return (u.input_tokens * i + u.output_tokens * o + (u.cache_read_input_tokens ?? 0) * cr + (u.cache_creation_input_tokens ?? 0) * cw) / 1e6;
}

/** Plain-English list of structural changes, for the patch prompt. */
export function describeChanges(prev: ProposalView, next: ProposalView): string[] {
  const out: string[] = [];
  const label = (v: ProposalView, id: string) => `${id} (${v.items[id]?.name || 'unnamed'})`;
  for (const id of next.itemOrder) if (!prev.itemOrder.includes(id)) out.push(`Added item ${label(next, id)}: needs its own item-${id} block.`);
  for (const id of prev.itemOrder) if (!next.itemOrder.includes(id)) out.push(`Removed item ${label(prev, id)}: remove block item-${id} and every reference to it.`);
  const stcs = (v: ProposalView) => new Set(v.itemOrder.map((id) => v.items[id]?.stc)).size;
  if ((stcs(prev) > 1) !== (stcs(next) > 1)) out.push(next.itemOrder.length && stcs(next) > 1 ? 'Items now have different STC ratings: list STC per item.' : 'All items now share one STC rating: state it once.');
  const diff = (a: string[], b: string[], what: string) => {
    for (const k of b) if (!a.includes(k)) out.push(`Added ${what} ${k}.`);
    for (const k of a) if (!b.includes(k)) out.push(`Removed ${what} ${k}.`);
  };
  diff(prev.leadTimeOrder, next.leadTimeOrder, 'lead time');
  diff(Object.keys(prev.misc), Object.keys(next.misc), 'note');
  diff(prev.pricing.sectionOrder, next.pricing.sectionOrder, 'pricing section');
  if (!prev.pricing.tax && next.pricing.tax) out.push('Tax now applies: show {{pricing.subtotal}} and {{pricing.tax}} above the total.');
  if (prev.pricing.tax && !next.pricing.tax) out.push('Tax no longer applies: remove {{pricing.tax}} and its label.');
  return out;
}

/** Key-order-independent JSON, because Postgres JSONB returns stored snapshots with keys reordered. */
const canonical = (v: unknown): string => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v);

const retryText = (reply: string, errors: string[]) =>
  `Your previous reply was rejected by the renderer:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nYour previous reply was:\n${reply}\n\nFix these and reply again in the same format.`;

const UNSET = (what: string, are = 'is') =>
  `Your closing text mentions ${what}, but none ${are} set. Add ${are === 'is' ? 'it' : 'them'} in Settings → Proposals.`;
const UNSET_TERMS: Record<string, string> = {
  'terms.depositPct': UNSET('a deposit'), 'terms.depositAmount': UNSET('a deposit'), 'terms.balanceAmount': UNSET('a deposit'),
  'terms.validityDays': UNSET('a validity period'), 'proposal.validUntil': UNSET('a validity period'), 'terms.paymentTerms': UNSET('payment terms', 'are'),
};

/** The first slot in locked text that would print blank in a contract. */
function lockedProblem(locked: Locked, slots: object, quote: boolean): string | null {
  for (const [name, html] of Object.entries(locked)) {
    for (const [, path] of html.matchAll(SLOT)) {
      const value = lookup(slots, path!);
      if (typeof value !== 'string') return `Fix your locked text: {{block:${name}}} uses {{${path}}}, which does not exist.`;
      if (quote && !value && UNSET_TERMS[path!]) return UNSET_TERMS[path!]!;
    }
  }
  return null;
}

const NO_USAGE: ModelUsage = { input_tokens: 0, output_tokens: 0 };
interface Doc { template: string; source: DocSource; instruction?: string; model?: string; usage?: ModelUsage; cost?: number; overrides?: LockedOverrides; edits?: LockedEdit[]; note?: string }

export async function generate(req: EngineRequest, deps: EngineDeps): Promise<EngineResult> {
  const loaded = await deps.loadProposal(req.proposalId);
  if (!loaded) return { status: 404, error: 'Proposal not found.' };
  if ('error' in loaded) return loaded;
  const { orgId, view, logo, quote } = loaded;
  const kit = await deps.loadKit(orgId);
  if (!kit) return { status: 409, error: 'Set up your proposal kit first.' };

  // Wall views carry blank terms only to fit the type; using one would print a blank.
  const slots = quote ? view : { ...view, terms: undefined };
  const { latest, nextVersion } = await deps.latestVersion(req.proposalId, quote?.variationId);
  const isOwn = (r: LatestRender | null) => !!r && (!quote || r.variationId === quote.variationId);
  const borrowed = !!latest && !isOwn(latest);

  // This proposal's locked edits survive refills, patches and redrafts; a block dropped from the kit drops its edit.
  const edited = Object.entries(latest?.lockedOverrides ?? {}).filter(([n]) => n in kit.locked);
  const fits = ([, { html }]: [string, { html: string }]) => !quote
    || ([...html.matchAll(SLOT)].every(([, path]) => typeof lookup(view, path!) === 'string') && !(borrowed && leftovers(html, latest!.view, view, quote.otherNames).length));
  const overrides: LockedOverrides = Object.fromEntries(edited.filter(fits));
  const carryNote = edited.every(fits) ? undefined : 'An earlier change to the closing text was about other products, so this document uses your standard closing text.';
  const lockedFor = (o: LockedOverrides): Locked => ({ ...kit.locked, ...Object.fromEntries(Object.entries(o).map(([n, v]) => [n, v.html])) });
  const locked = lockedFor(overrides);
  // No model retry can fix the kit, so this stops before one runs.
  const problem = lockedProblem(locked, slots, !!quote);
  if (problem) return { status: 409, error: problem };

  const done = async (renderId: string, version: number, d: Doc): Promise<EngineResult> => {
    const note = [d.note, carryNote].filter(Boolean).join(' ');
    return {
      status: 200, renderId, version, html: renderSaved(d.template, { ...view, locked: lockedFor(d.overrides ?? overrides) }, logo),
      source: d.source, model: d.model, costUsd: d.cost ?? 0,
      ...(quote ? { variationId: quote.variationId, proposalVersionId: quote.versionId, current: (await deps.currentVersionId(req.proposalId)) === quote.versionId } : {}),
      ...(d.edits?.length ? { lockedChanges: d.edits.map(({ name, reason }) => ({ name, reason })) } : {}),
      ...(note ? { note } : {}),
    };
  };
  const save = async (d: Doc): Promise<EngineResult> => {
    let version = nextVersion;
    for (let attempt = 0; ; attempt++) {
      const result = await deps.saveVersion({
        proposalId: req.proposalId, orgId, version, template: d.template, view, source: d.source, instruction: d.instruction,
        model: d.model, inputTokens: (d.usage ?? NO_USAGE).input_tokens, outputTokens: (d.usage ?? NO_USAGE).output_tokens, costUsd: d.cost ?? 0,
        lockedOverrides: d.overrides ?? overrides,
        ...(quote ? { variationId: quote.variationId, proposalVersionId: quote.versionId, locked: lockedFor(d.overrides ?? overrides) } : {}),
      });
      if (result !== 'conflict') return done(result.id, version, d);
      // Variations share the numbering. Another variation taking this number is no reason to lose a paid document;
      // a newer document for this one is, or its wording would be overwritten.
      const now = await deps.latestVersion(req.proposalId, quote?.variationId);
      const own = (r: LatestRender | null) => (isOwn(r) ? r!.renderId : null);
      if (attempt === 2 || own(now.latest) !== own(latest)) return { status: 409, error: 'A newer version was just created. Try again.' };
      version = now.nextVersion;
    }
  };

  // A redraft ignores the current template but still takes the next version number.
  const prev = req.redraft ? null : latest;
  // Quote documents also may not keep names or products this version doesn't have.
  const stray = (html: string) => (prev && quote ? leftovers(html, prev.view, view, borrowed ? quote.otherNames : []) : []);
  // The kit may have changed since the last version (e.g. a new locked block), so re-check the old template.
  const staleErrors = prev ? [...validate(prev.template, slots, locked), ...stray(prev.template), ...(quote ? emptied(prev.template, prev.view, view) : [])] : [];
  // The saved document already shows exactly this: same variation, version, values and closing text.
  const unchanged = !!prev && !borrowed && canonical(prev.view) === canonical(view)
    && (!quote || (prev.proposalVersionId === quote.versionId && canonical(prev.locked ?? {}) === canonical(locked)));
  if (prev && !borrowed && !req.instruction && !staleErrors.length) {
    const refill: Doc = { template: prev.template, source: 'refill' };
    // Hand back the current version rather than stacking identical ones.
    if (unchanged) return done(prev.renderId, prev.version, refill);
    if (!needsModel(prev.view, view)) return save(refill);
  }

  /** Runs the model. applied: whether the user's request changed the document. */
  const write = async (): Promise<{ result: EngineResult; applied: boolean }> => {
    const notApplied = (result: EngineResult) => ({ result, applied: false });
    const base = { quote: !!quote, view, locked: Object.keys(kit.locked), rulesMd: kit.rulesMd, samples: await deps.loadSamples(orgId), instruction: req.instruction };
    let call: ModelCall;
    let toTemplate: (text: string) => { template: string; edits?: LockedEdit[]; note?: string } | { error: string };
    if (prev) {
      const changes = describeChanges(prev.view, view);
      if (borrowed) changes.unshift('This template was written for another option of this quote. Keep its wording and layout, but rewrite everything about that option\'s products, names and sections for this one.');
      if (staleErrors.length) changes.push(`The current template no longer passes the checks, so fix this too: ${staleErrors.join(' ')}`);
      const prompt = buildPatchMessages({
        ...base, template: prev.template, changes, selectionBlockId: req.selectionBlockId, lockedText: req.instruction ? locked : undefined,
      });
      call = { model: PATCH_MODEL, ...prompt, jsonSchema: PATCH_SCHEMA };
      toTemplate = (text) => {
        const p = parsePatch(text);
        if ('error' in p) return p;
        const edits = p.locked ?? [];
        // Data changes never touch legal text; only a user's own request can, and the kit rules say whether it may.
        if (edits.length && !req.instruction) return { error: 'Locked text changes only when the user asks for it; return "locked": [].' };
        const asLocked = Object.fromEntries(edits.map((e) => [e.name, e.html]));
        const blank = lockedProblem(asLocked, slots, !!quote);
        const lockedErrors = [...lockedEditErrors(edits, kit.locked, slots), ...edits.flatMap((e) => stray(e.html)), ...(blank && quote ? [blank] : [])];
        if (lockedErrors.length) return { error: lockedErrors.join(' ') };
        const out = applyPatch(prev.template, p);
        return 'error' in out ? out : { ...out, edits, note: p.note?.trim() || undefined };
      };
    } else {
      const spend = await deps.monthSpend(orgId);
      const over = spend.usd >= BUDGET_PER_SEAT_USD * Math.max(1, spend.seats);
      call = { model: over ? PATCH_MODEL : DRAFT_MODEL, ...buildDraftMessages(base) };
      toTemplate = (text) => ({ template: parseDraft(text) });
    }

    const usage: ModelUsage = { ...NO_USAGE };
    let cost = 0;
    let errors: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await deps.callModel(call);
      const callCost = costUsd(call.model, reply.usage);
      usage.input_tokens += reply.usage.input_tokens;
      usage.output_tokens += reply.usage.output_tokens;
      cost += callCost;
      await deps.recordUsage({
        orgId, proposalId: req.proposalId, model: call.model,
        inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens, costUsd: callCost,
      });
      if (reply.stopReason === 'refusal') return notApplied({ status: 422, error: 'The model declined to write this proposal.' });
      const out = reply.stopReason === 'max_tokens'
        ? { error: 'The reply was cut off before it finished; write it more compactly.' }
        : toTemplate(reply.text);
      const edits = 'edits' in out ? out.edits ?? [] : [];
      const next = { ...overrides, ...Object.fromEntries(edits.map((e) => [e.name, { html: e.html, reason: e.reason }])) };
      errors = 'error' in out ? [out.error] : [...validate(out.template, slots, lockedFor(next)), ...stray(out.template)];
      if (!errors.length && 'template' in out) {
        const doc = { template: out.template, source: prev ? 'patch' as const : 'draft' as const, model: call.model, cost, note: out.note };
        // A declined or empty request: explain it rather than stack an identical version, but never on old figures.
        if (prev && out.template === prev.template && !edits.length) {
          return notApplied(unchanged ? await done(prev.renderId, prev.version, doc) : await save({ ...doc, usage }));
        }
        return { result: await save({ ...doc, instruction: req.instruction, usage, overrides: next, edits }), applied: true };
      }
      // A fresh user turn rather than replaying the assistant turn, so no thinking blocks need to be carried.
      const first = call.messages[0]!.content as Array<Record<string, unknown>>;
      call = { ...call, messages: [{ role: 'user', content: [...first, { type: 'text', text: retryText(reply.text, errors) }] }] };
    }
    return notApplied({ status: 422, error: 'The generated proposal failed its checks twice. The previous version is unchanged.', details: errors });
  };

  if (!req.instruction) return (await write()).result;
  const promptId = await deps.logPrompt(orgId, req.instruction);
  let outcome: Awaited<ReturnType<typeof write>>;
  try { outcome = await write(); } catch (e) { await deps.logFailed(promptId); throw e; }
  const { result, applied } = outcome;
  if (result.status === 200) await deps.logDocument(promptId, applied ? result.renderId : null, result.note);
  else await deps.logFailed(promptId);
  return result;
}
