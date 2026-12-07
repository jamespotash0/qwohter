// Names of products, makers, options and sections that a text still uses though the proposal no longer has them.
import type { ProposalView } from './types.ts';

// Words many makers share, so they can't tell one from another.
const COMMON = new Set(('the and of for by co company corp corporation inc incorporated llc ltd limited lp plc group holdings international national american america usa north south east west '
  + 'general united universal global first best quality custom commercial industrial architectural building builders construction contractors '
  + 'manufacturing manufacturers manufacturer mfg industries industry products product systems system solutions services service supply supplies specialties enterprises associates partners brothers bros sons '
  + 'door doors wall walls window windows glass partition partitions panel panels hardware furniture flooring floor floors ceiling ceilings lighting shade shades storage interior interiors exterior '
  + 'steel metal metals wood aluminum iron stone folding operable movable overhead rolling design designs works').split(' '));

const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const within = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

/** Prose can't hold digits, so "Oak door 36x80" would stay behind as "Oak door": look for the wordy parts too. */
function phrases(value: string, minWords: number): string[] {
  const parts = value.split(/[,;:()/\n]|\S*\d\S*/).map(plain).filter((p) => p.includes(' '));
  const rest = plain(value.replace(/\S*\d\S*/g, ' '));
  return [plain(value), ...parts, ...(rest.split(' ').length >= minWords ? [rest] : [])];
}
const SUFFIX = /\b(?:the|co|company|corp|corporation|inc|incorporated|llc|ltd|limited|lp|plc)\b/g;
/** Its distinctive words, and its name as people say it: "Overhead Door" is all common words, but not together. */
const makerWords = (name: string) => [...plain(name).split(' ').filter((w) => !COMMON.has(w)), ...[plain(plain(name).replace(SUFFIX, ' '))].filter((n) => n.includes(' '))];

const items = (v: ProposalView) => v.itemOrder.flatMap((id) => v.items[id] ?? []);
const itemTexts = (v: ProposalView) => items(v).flatMap((i) => [i.name, i.model, i.tag, ...i.options.split('\n')]).filter(Boolean);
const makers = (v: ProposalView) => [...new Set(items(v).map((i) => i.manufacturer).filter(Boolean))];
const sectionNames = (v: ProposalView) => v.pricing.sectionOrder.map((k) => v.pricing.sections[k]?.name ?? '').filter(Boolean);

/** text: the words typed, without slots. others: more names it may not use, e.g. of the variation it was borrowed from. */
export function leftovers(text: string, prev: ProposalView, next: ProposalView, others: string[] = []): string[] {
  const said = plain(text);
  const found = (list: string[]) => [...new Set(list)].filter((p) => p.length >= 3 && within(said, p));
  const loose = found([...itemTexts(prev).flatMap((t) => phrases(t, 1)), ...makers(prev).flatMap((m) => [plain(m), ...makerWords(m)])]);
  const names = [...sectionNames(prev), ...others];
  const strict = found(names.map(plain));
  const parts = found(names.flatMap((n) => phrases(n, 2)));
  if (!loose.length && !strict.length && !parts.length) return [];

  const current = [...itemTexts(next), ...makers(next), ...sectionNames(next), ...Object.values(next.info), next.company.name].map(plain);
  const gone = (p: string) => !current.some((c) => within(c, p));
  // "Base bid" is still the wrong heading for "Base bid, upgraded", so a section's whole name must match exactly.
  return [...new Set([...loose.filter(gone), ...strict.filter((p) => !current.includes(p)), ...parts.filter((p) => !strict.includes(p) && gone(p))])];
}

export const leftoverError = (name: string) => `The text still says "${name}", which is not in this proposal; take it out.`;
