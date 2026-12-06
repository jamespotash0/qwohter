// What an older template still says about products, options or sections this document no longer has.
import { blockIds } from './patch.ts';
import { SLOT, lookup } from './slots.ts';
import type { ProposalView } from './types.ts';
import { wording } from './validate.ts';

// quote-view's own section names: ordinary words any proposal may use ("Installation by others").
const ORDINARY = new Set(['freight', 'installation', 'discount', 'additional work', 'additional charge']);

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const within = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

/** The model can't type digits, so "Oak door 36x80" would stay behind as "Oak door": look for the wordy parts too. */
function phrases(value: string, minWords: number): string[] {
  const parts = value.split(/[,;:()/\n]|\S*\d\S*/).map(plain).filter((p) => p.includes(' '));
  const rest = plain(value.replace(/\S*\d\S*/g, ' '));
  return [...parts, ...(rest.split(' ').length >= minWords ? [rest] : [])].filter((p) => p.length >= 3);
}

const itemTexts = (v: ProposalView) => v.itemOrder.flatMap((id) => {
  const i = v.items[id];
  return i ? [i.name, i.manufacturer, i.model, i.tag, ...i.options.split('\n')] : [];
}).filter(Boolean);
const sectionNames = (v: ProposalView) => v.pricing.sectionOrder.map((k) => v.pricing.sections[k]?.name ?? '').filter(Boolean);

function goneNames(prev: ProposalView, next: ProposalView, others: string[]): string[] {
  const now = [...itemTexts(next), ...sectionNames(next), ...Object.values(next.info), next.company.name].map(plain);
  const items = itemTexts(prev).flatMap((t) => [plain(t), ...phrases(t, 1)]).filter((p) => !now.some((n) => within(n, p)));
  // "Base bid" is still the wrong heading for "Base bid, upgraded", so a section's own name must match exactly.
  const sections = [...sectionNames(prev), ...others].flatMap((t) => [
    ...(now.includes(plain(t)) ? [] : [plain(t)]), ...phrases(t, 2).filter((p) => p !== plain(t) && !now.some((n) => within(n, p))),
  ]).filter((p) => !ORDINARY.has(p));
  return [...new Set([...items, ...sections])].filter((p) => p.length >= 3);
}

/** Errors for the model: names and blocks from `prev` that `next` doesn't have but the html still shows.
 *  others: more names it may not show, e.g. the variation a borrowed template was written for. */
export function leftovers(html: string, prev: ProposalView, next: ProposalView, others: string[] = []): string[] {
  // Tags as spaces and as nothing, so neither "Base<b>bid</b>" nor "<b>Ba</b>se bid" slips by.
  const texts = [plain(wording(html)), plain(wording(html, ''))];
  const blocks = new Set(blockIds(html));
  return [
    ...prev.itemOrder.filter((id) => !next.itemOrder.includes(id) && blocks.has(`item-${id}`))
      .map((id) => `Block "item-${id}" is for a product this proposal doesn't have; remove it.`),
    ...goneNames(prev, next, others).filter((p) => texts.some((t) => within(t, p)))
      .map((p) => `The text still says "${p}", which is not in this proposal; take it out or use a slot.`),
  ];
}

/** Slots the template shows that had a value and now have none: refilling would leave "a % deposit". */
export function emptied(template: string, prev: ProposalView, next: ProposalView): string[] {
  const paths = new Set([...template.matchAll(SLOT)].map((m) => m[1]!));
  return [...paths].filter((p) => p !== 'company.logo' && lookup(prev, p) && lookup(next, p) === '')
    .map((p) => `{{${p}}} is now empty: take it out, with its label and punctuation.`);
}
