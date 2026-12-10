// Orchestrates one generation. Legacy: refill when values changed, patch when structure changed, draft otherwise.
// Quote: code writes every row, so the model runs only for a first document, a request, or text that no longer fits.
import { leftoverError, leftovers } from './leftovers.ts';
import { applyPatch, needsModel } from './patch.ts';
import { applyTextEdit, revertBlocks } from './edit.ts';
import { PATCH_SCHEMA, buildDraftMessages, buildPatchMessages, parseDraft, parsePatch } from './prompt.ts';
import { cleanTemplate } from './quote-css.ts';
import { NUMBERS_NOTE, keepsValues, quoteLockedErrors, termsAsked, validateQuote, wording } from './quote-validate.ts';
import { parseTemplate, renderSaved, visibleText } from './repeat.ts';
import { SLOT, lookup, render } from './slots.ts';
import { STYLE_PAGE } from './types.ts';
import type {
  DocSource, EngineDeps, EngineRequest, EngineResult, KitTerms, LatestRender, Locked, LockedEdit, LockedOverrides, ModelCall, ModelUsage, ProposalView,
} from './types.ts';
import { lockedEditErrors, validate } from './validate.ts';

export const DRAFT_MODEL = 'claude-sonnet-5-5';
export const PATCH_MODEL = 'claude-haiku-5-5';
/** AI spend allowed per active seat per month before drafts drop to Haiku. Never blocks. */
export const BUDGET_PER_SEAT_USD = 2;

/** A quote template is one row of each table, so a longer reply has gone wrong. */
const QUOTE_MAX_TOKENS = 10000;
/** With less time than this, a call would only be paid for and cut off. */
const MIN_CALL_MS = 20_000;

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
  return out;
}

/** Key-order-independent JSON, because Postgres JSONB returns stored snapshots with keys reordered. */
const canonical = (v: unknown): string => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v);

const retryText = (reply: string, errors: string[]) =>
  `Your previous reply was rejected by the renderer:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nYour previous reply was:\n${reply}\n\nFix these and reply again in the same format.`;

const UNSET = (what: string, are = 'is') =>
  `Your closing text mentions ${what}, but none ${are} set. Add ${are === 'is' ? 'it' : 'them'} in ${STYLE_PAGE}.`;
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

/** Locked text as a person reads it, one line per paragraph. */
const plainText = (html: string, view: ProposalView) => visibleText(render(html, view, {}).replace(/<br\s*\/?>|<\/(?:p|div|li|ol|ul)>/gi, '\u0001')).replace(/\s*\u0001[\s\u0001]*/g, '\n').trim();
const wordsOf = (html: string) => visibleText(html.replace(SLOT, ' '));

/** A rule worth offering: said, and not already in the company rules. */
const newRule = (rule: string | undefined, rulesMd: string) => {
  const r = rule?.trim();
  return r && !rulesMd.toLowerCase().includes(r.toLowerCase().replace(/\.$/, '')) ? r : undefined;
};

const NO_USAGE: ModelUsage = { input_tokens: 0, output_tokens: 0 };
interface Doc {
  template: string; source: DocSource; instruction?: string; model?: string; usage?: ModelUsage; cost?: number; overrides?: LockedOverrides; edits?: LockedEdit[];
  note?: string; summary?: string; remember?: string;
  /** Quote only: new terms for this quote, and the view built from them. */
  terms?: KitTerms; view?: ProposalView;
}

export async function generate(req: EngineRequest, deps: EngineDeps): Promise<EngineResult> {
  const loaded = await deps.loadProposal(req.proposalId);
  if (!loaded) return { status: 404, error: 'Proposal not found.' };
  if ('error' in loaded) return loaded;
  const { orgId, logo, quote } = loaded;
  const kit = await deps.loadKit(orgId);
  if (!kit) return { status: 409, error: 'Set up your proposal kit first.' };

  const { latest, nextVersion } = await deps.latestVersion(req.proposalId, quote?.variationId);
  const isOwn = (r: LatestRender | null) => !!r && (!quote || r.variationId === quote.variationId);
  const borrowed = !!latest && !isOwn(latest);
  // Terms the dealer set for this quote carry to its next document; the kit's terms fill the rest. Code does the math.
  const ownTerms: KitTerms = quote && isOwn(latest) ? latest!.termsOverrides ?? {} : {};
  const viewFor = (own: KitTerms) => (quote && Object.keys(own).length ? quote.withTerms(own) : loaded.view);
  const view = viewFor(ownTerms);
  // Wall views carry blank terms only to fit the type; using one would print a blank.
  const slots = quote ? view : { ...view, terms: undefined };

  // Names of things this proposal no longer has. Closing text may keep the ones the kit's own text uses.
  const gone = (text: string) => (quote && latest ? leftovers(text, latest.view, view, borrowed ? quote.otherNames : []) : []);
  const goneFromLocked = (name: string, html: string) => {
    const standard = gone(wordsOf(kit.locked[name] ?? ''));
    return gone(wordsOf(html)).filter((n) => !standard.includes(n));
  };

  // This proposal's locked edits survive refills, patches and redrafts; a block dropped from the kit drops its edit.
  const edited = Object.entries(latest?.lockedOverrides ?? {}).filter(([n]) => n in kit.locked);
  // On a quote it also gives way when the kit's figures changed since, or when it names something now gone.
  // Figures the dealer gave stay even when the kit's change.
  const fits = ([name, { html, reason, asked }]: [string, LockedOverrides[string]]) => !quote
    || ((asked || keepsValues({ name, html, reason }, kit.locked)) && !goneFromLocked(name, html).length);
  const overrides: LockedOverrides = Object.fromEntries(edited.filter(fits));
  const carryNote = edited.every(fits) ? undefined : 'An earlier change to the closing text no longer fits this proposal, so this document uses your standard closing text.';
  const lockedFor = (o: LockedOverrides): Locked => ({ ...kit.locked, ...Object.fromEntries(Object.entries(o).map(([n, v]) => [n, v.html])) });
  const locked = lockedFor(overrides);
  // No model retry can fix the kit, so this stops before one runs.
  const problem = lockedProblem(locked, slots, !!quote);
  if (problem) return { status: 409, error: problem };

  const done = async (renderId: string, version: number, d: Doc): Promise<EngineResult> => {
    const note = [d.note, carryNote].filter(Boolean).join(' ');
    const shown = d.view ?? view;
    return {
      status: 200, renderId, version, html: renderSaved(d.template, { ...shown, locked: lockedFor(d.overrides ?? overrides) }, logo),
      source: d.source, model: d.model, costUsd: d.cost ?? 0,
      ...(quote ? { variationId: quote.variationId, proposalVersionId: quote.versionId, current: (await deps.currentVersionId(req.proposalId)) === quote.versionId } : {}),
      ...(d.edits?.length ? { lockedChanges: d.edits.map(({ name, html, reason }) => ({ name, reason, before: plainText(locked[name] ?? '', shown), after: plainText(html, shown) })) } : {}),
      ...(note ? { note } : {}),
      ...(d.summary || note ? { reply: note || d.summary } : {}),
      ...(d.remember ? { remember: d.remember } : {}),
    };
  };
  const save = async (d: Doc): Promise<EngineResult> => {
    let version = nextVersion;
    for (let attempt = 0; ; attempt++) {
      const result = await deps.saveVersion({
        proposalId: req.proposalId, orgId, version, template: d.template, view: d.view ?? view, source: d.source, instruction: d.instruction,
        model: d.model, inputTokens: (d.usage ?? NO_USAGE).input_tokens, outputTokens: (d.usage ?? NO_USAGE).output_tokens, costUsd: d.cost ?? 0,
        lockedOverrides: d.overrides ?? overrides,
        ...(quote ? { variationId: quote.variationId, proposalVersionId: quote.versionId, locked: lockedFor(d.overrides ?? overrides), termsOverrides: d.terms ?? ownTerms } : {}),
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
  const check = (template: string, texts: Locked, shown = view): string[] => {
    if (!quote) return validate(template, slots, texts);
    const errors = validateQuote(template, shown, texts);
    return errors.length || !prev ? errors : gone(wording(parseTemplate(template))).map(leftoverError);
  };
  // The dealer's own change: no model, and only to this variation's own document.
  if (req.edit || req.revert) {
    if (!prev || borrowed) return { status: 409, error: 'There is no document to change yet.' };
    let out: { template: string } | { error: string };
    if (req.edit) out = applyTextEdit(prev.template, req.edit.blockId, req.edit.changes);
    else {
      const base = await deps.loadRender(req.proposalId, req.revert!.renderId);
      if (!base || (quote && base.variationId !== quote.variationId)) return { status: 404, error: 'That earlier document is gone. Reload and try again.' };
      out = revertBlocks(prev.template, base.template, req.revert!.blockIds);
    }
    if ('error' in out) return { status: 409, error: out.error };
    const errors = check(out.template, locked);
    if (errors.length) return { status: 422, error: "That change didn't pass the document's checks, so it wasn't saved. Ask in the chat instead.", details: errors };
    if (out.template === prev.template) return done(prev.renderId, prev.version, { template: prev.template, source: 'edit' });
    return save({ template: out.template, source: 'edit' });
  }

  // The kit may have changed since the last version (e.g. a new locked block), so re-check the old template.
  const staleErrors = prev ? check(prev.template, locked) : [];
  // The saved document already shows exactly this: same variation, version, values and closing text.
  const unchanged = !!prev && !borrowed && canonical(prev.view) === canonical(view)
    && (!quote || (prev.proposalVersionId === quote.versionId && canonical(prev.locked ?? {}) === canonical(locked)));
  if (prev && !borrowed && !req.instruction && !staleErrors.length) {
    const refill: Doc = { template: prev.template, source: 'refill' };
    // Hand back the current version rather than stacking identical ones.
    if (unchanged) return done(prev.renderId, prev.version, refill);
    if (quote || !needsModel(prev.view, view)) return save(refill);
  }

  const standing = isOwn(latest) ? 'Your current document is unchanged.' : 'No document was saved.';
  const tooSlow: EngineResult = { status: 504, error: `Writing the document took too long. ${standing} Try again.` };

  /** Runs the model. applied: whether the user's request changed the document. */
  const write = async (): Promise<{ result: EngineResult; applied: boolean }> => {
    const notApplied = (result: EngineResult) => ({ result, applied: false });
    const base = { quote: !!quote, view, locked: Object.keys(kit.locked), rulesMd: kit.rulesMd, samples: await deps.loadSamples(orgId), instruction: req.instruction };
    let call: ModelCall;
    let toTemplate: (text: string) => { template: string; edits?: LockedEdit[]; note?: string; summary?: string; remember?: string; terms?: KitTerms } | { error: string };
    if (prev) {
      const changes = quote ? [] : describeChanges(prev.view, view);
      if (borrowed) changes.unshift('This template was written for another option of this quote. Keep its wording and layout, but rewrite any sentence about that option or its products so that it fits this one.');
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
        const lockedErrors = quote
          ? [...quoteLockedErrors(edits, locked), ...edits.flatMap((e) => goneFromLocked(e.name, e.html).map(leftoverError))]
          : lockedEditErrors(edits, kit.locked, slots);
        if (lockedErrors.length) return { error: lockedErrors.join(' ') };
        const out = applyPatch(prev.template, p);
        if ('error' in out) return out;
        const note = p.note?.trim() || undefined;
        const said = { summary: p.summary?.trim() || undefined, remember: newRule(p.remember, kit.rulesMd) };
        if (!quote) return { ...out, edits, note, ...said };
        // A figure the dealer didn't give is never taken, and another try wouldn't help: keep the text and say so.
        const kept = edits.filter((e) => e.html !== locked[e.name] && keepsValues(e, locked, req.instruction))
          .map((e) => (keepsValues(e, locked) ? e : { ...e, asked: true }));
        const terms = termsAsked(p.terms, ownTerms, { ...quote.terms, ...ownTerms }, req.instruction ?? '');
        const refused = terms.refused || edits.some((e) => !keepsValues(e, locked, req.instruction));
        return {
          ...said, template: cleanTemplate(out.template), edits: kept, terms: terms.own,
          note: refused && !note?.includes(NUMBERS_NOTE) ? [note, NUMBERS_NOTE].filter(Boolean).join(' ') : note,
        };
      };
    } else {
      const spend = await deps.monthSpend(orgId);
      const over = spend.usd >= BUDGET_PER_SEAT_USD * Math.max(1, spend.seats);
      call = { model: over ? PATCH_MODEL : DRAFT_MODEL, ...buildDraftMessages(base) };
      toTemplate = (text) => ({ template: quote ? cleanTemplate(parseDraft(text)) : parseDraft(text) });
    }

    const usage: ModelUsage = { ...NO_USAGE };
    let cost = 0;
    let errors: string[] = [];
    let cutOff = false;
    if (quote) call.maxTokens = QUOTE_MAX_TOKENS;
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deps.timeLeft();
      if (left < MIN_CALL_MS) return notApplied(tooSlow);
      const reply = await deps.callModel(call, left);
      if (reply.stopReason === 'timeout') return notApplied(tooSlow);
      const callCost = costUsd(call.model, reply.usage);
      usage.input_tokens += reply.usage.input_tokens;
      usage.output_tokens += reply.usage.output_tokens;
      cost += callCost;
      await deps.recordUsage({
        orgId, proposalId: req.proposalId, model: call.model,
        inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens, costUsd: callCost,
      });
      if (reply.stopReason === 'refusal') return notApplied({ status: 422, error: quote ? `The AI declined to write this document. ${standing}` : 'The model declined to write this proposal.' });
      cutOff = reply.stopReason === 'max_tokens';
      const out = cutOff
        ? { error: 'The reply was cut off before it finished; write it more compactly.' }
        : toTemplate(reply.text);
      const edits = 'edits' in out ? out.edits ?? [] : [];
      const next = { ...overrides, ...Object.fromEntries(edits.map((e) => [e.name, { html: e.html, reason: e.reason, ...(e.asked ? { asked: true } : {}) }])) };
      const terms = ('terms' in out && out.terms) || ownTerms;
      const termsChanged = canonical(terms) !== canonical(ownTerms);
      const shown = viewFor(terms);
      errors = 'error' in out ? [out.error] : check(out.template, lockedFor(next), shown);
      if (!errors.length && 'template' in out) {
        const doc = { template: out.template, source: prev ? 'patch' as const : 'draft' as const, model: call.model, cost, note: out.note };
        const said = 'summary' in out ? { summary: out.summary, remember: out.remember } : {};
        // A declined or empty request: explain it rather than stack an identical version, but never on old figures.
        if (prev && out.template === prev.template && !edits.length && !termsChanged) {
          return notApplied(unchanged ? await done(prev.renderId, prev.version, doc) : await save({ ...doc, usage }));
        }
        return { result: await save({ ...doc, ...said, instruction: req.instruction, usage, overrides: next, edits, terms, view: shown }), applied: true };
      }
      // A fresh user turn rather than replaying the assistant turn, so no thinking blocks need to be carried.
      const first = call.messages[0]!.content as Array<Record<string, unknown>>;
      call = { ...call, messages: [{ role: 'user', content: [...first, { type: 'text', text: retryText(reply.text, errors) }] }] };
    }
    const error = !quote ? 'The generated proposal failed its checks twice. The previous version is unchanged.'
      : `${cutOff ? 'The document came out too long to finish.' : "The AI's document didn't pass our checks."} ${standing} Try again.`;
    return notApplied({ status: 422, error, details: errors });
  };

  if (!req.instruction) return (await write()).result;
  const promptId = await deps.logPrompt(orgId, req.instruction);
  let outcome: Awaited<ReturnType<typeof write>>;
  try { outcome = await write(); } catch (e) { await deps.logFailed(promptId); throw e; }
  const { result, applied } = outcome;
  if (result.status === 200) await deps.logDocument(promptId, applied ? result.renderId : null, result.reply, applied ? result.remember : undefined);
  else await deps.logFailed(promptId);
  return result;
}
