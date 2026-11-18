// Orchestrates one generation: refill when values changed, patch when structure changed, draft otherwise.
import { applyPatch, needsModel } from './patch.ts';
import { PATCH_SCHEMA, buildDraftMessages, buildPatchMessages, parseDraft, parsePatch } from './prompt.ts';
import { SLOT, lookup, render } from './slots.ts';
import type { EngineDeps, EngineRequest, EngineResult, Locked, LockedEdit, LockedOverrides, ModelCall, ModelUsage, ProposalView } from './types.ts';
import { lockedEditErrors, validate } from './validate.ts';
import { buildView } from './view.ts';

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
  return out;
}

/** Key-order-independent JSON, because Postgres JSONB returns stored snapshots with keys reordered. */
const canonical = (v: unknown): string => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v);

const retryText =(reply: string, errors: string[]) =>
  `Your previous reply was rejected by the renderer:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nYour previous reply was:\n${reply}\n\nFix these and reply again in the same format.`;

export async function generate(req: EngineRequest, deps: EngineDeps): Promise<EngineResult> {
  const loaded = await deps.loadProposal(req.proposalId);
  if (!loaded) return { status: 404, error: 'Proposal not found.' };
  const kit = await deps.loadKit(loaded.orgId);
  if (!kit) return { status: 409, error: 'Set up your proposal kit first.' };

  const view = buildView(loaded.row, loaded.org);
  const latest = await deps.latestVersion(req.proposalId);
  // This proposal's locked edits survive refills, patches and redrafts; a block dropped from the kit drops its edit.
  const overrides: LockedOverrides = Object.fromEntries(Object.entries(latest?.lockedOverrides ?? {}).filter(([n]) => n in kit.locked));
  const lockedFor = (o: LockedOverrides): Locked => ({ ...kit.locked, ...Object.fromEntries(Object.entries(o).map(([n, v]) => [n, v.html])) });
  const locked = lockedFor(overrides);
  // A bad path in locked text would render blank in a contract, and no model retry can fix the kit.
  for (const [name, html] of Object.entries(locked)) {
    for (const [, path] of html.matchAll(SLOT)) {
      if (typeof lookup(view, path) !== 'string') {
        return { status: 409, error: `Fix your locked text: {{block:${name}}} uses {{${path}}}, which does not exist.` };
      }
    }
  }
  // A redraft ignores the current template but still takes the next version number.
  const prev = req.redraft ? null : latest;
  const version = latest ? latest.version + 1 : 1;
  const save = async (template: string, source: 'draft' | 'patch' | 'refill', model: string | undefined, usage: ModelUsage, cost: number,
    next: LockedOverrides = overrides, edits: LockedEdit[] = []): Promise<EngineResult> => {
    const result = await deps.saveVersion({
      proposalId: req.proposalId, orgId: loaded.orgId, version, template, view, source, instruction: req.instruction,
      model, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, costUsd: cost, lockedOverrides: next,
    });
    if (result === 'conflict') return { status: 409, error: 'A newer version was just created. Try again.' };
    const lockedChanges = edits.map(({ name, reason }) => ({ name, reason }));
    return { status: 200, version, html: render(template, view, lockedFor(next)), source, model, costUsd: cost, ...(edits.length ? { lockedChanges } : {}) };
  };

  // The kit may have changed since the last version (e.g. a new locked block), so re-check the old template.
  const staleErrors = prev ? validate(prev.template, view, locked) : [];
  // Nothing changed: hand back the current version rather than stacking identical ones.
  if (prev && !req.instruction && !staleErrors.length && canonical(prev.view) === canonical(view)) {
    return { status: 200, version: prev.version, html: render(prev.template, view, locked), source: 'refill', costUsd: 0 };
  }
  if (prev && !req.instruction && !staleErrors.length && !needsModel(prev.view, view)) {
    return save(prev.template, 'refill', undefined, { input_tokens: 0, output_tokens: 0 }, 0);
  }

  const lockedNames = Object.keys(kit.locked);
  const base = { view, locked: lockedNames, rulesMd: kit.rulesMd, samples: kit.samples, instruction: req.instruction };
  let call: ModelCall;
  let toTemplate: (text: string) => { template: string; edits?: LockedEdit[]; note?: string } | { error: string };
  if (prev) {
    const changes = describeChanges(prev.view, view);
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
      const lockedErrors = lockedEditErrors(edits, kit.locked, view);
      if (lockedErrors.length) return { error: lockedErrors.join(' ') };
      const out = applyPatch(prev.template, p);
      return 'error' in out ? out : { ...out, edits, note: p.note?.trim() || undefined };
    };
  } else {
    const spend = await deps.monthSpend(loaded.orgId);
    const over = spend.usd >= BUDGET_PER_SEAT_USD * Math.max(1, spend.seats);
    call = { model: over ? PATCH_MODEL : DRAFT_MODEL, ...buildDraftMessages(base) };
    toTemplate = (text) => ({ template: parseDraft(text) });
  }

  const total: ModelUsage = { input_tokens: 0, output_tokens: 0 };
  let cost = 0;
  let errors: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await deps.callModel(call);
    const callCost = costUsd(call.model, reply.usage);
    total.input_tokens += reply.usage.input_tokens;
    total.output_tokens += reply.usage.output_tokens;
    cost += callCost;
    await deps.recordUsage({
      orgId: loaded.orgId, proposalId: req.proposalId, model: call.model,
      inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens, costUsd: callCost,
    });
    if (reply.stopReason === 'refusal') return { status: 422, error: 'The model declined to write this proposal.' };
    const out = reply.stopReason === 'max_tokens'
      ? { error: 'The reply was cut off before it finished; write it more compactly.' }
      : toTemplate(reply.text);
    const edits = 'edits' in out ? out.edits ?? [] : [];
    const next = { ...overrides, ...Object.fromEntries(edits.map((e) => [e.name, { html: e.html, reason: e.reason }])) };
    errors = 'error' in out ? [out.error] : validate(out.template, view, lockedFor(next));
    if (!errors.length && 'template' in out) {
      const note = out.note ? { note: out.note } : {};
      // A declined or empty request: explain it rather than stack an identical version.
      if (prev && out.template === prev.template && !edits.length) {
        return { status: 200, version: prev.version, html: render(prev.template, view, locked), source: 'patch', model: call.model, costUsd: cost, ...note };
      }
      const res = await save(out.template, prev ? 'patch' : 'draft', call.model, total, cost, next, edits);
      return res.status === 200 ? { ...res, ...note } : res;
    }
    // A fresh user turn rather than replaying the assistant turn, so no thinking blocks need to be carried.
    const first = call.messages[0].content as Array<Record<string, unknown>>;
    call = { ...call, messages: [{ role: 'user', content: [...first, { type: 'text', text: retryText(reply.text, errors) }] }] };
  }
  return { status: 422, error: 'The generated proposal failed its checks twice. The previous version is unchanged.', details: errors };
}
