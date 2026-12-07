// The words beside an amount. Only a short list of headings may be typed in the block that holds the price rows
// or {{terms.summary}}; any other sentence there could end up saying something the amounts contradict.
import { type El, INLINE, type TplNode, attr, decode, isEl } from './repeat.ts';
import { BLOCK_REF, SLOT } from './slots.ts';

const PRICING = ['pricing', 'price', 'investment', 'cost summary', 'proposal total', 'summary', 'description', 'item', 'amount'];
const PAYMENT = ['payment', 'payment terms', 'terms of payment', 'deposit and payment'];

const holds = (nodes: TplNode[], test: (n: TplNode) => boolean): boolean => nodes.some((n) => test(n) || (isEl(n) && holds(n.children, test)));
const isRepeat = (kind: string) => (n: TplNode) => isEl(n) && attr(n, 'data-each') === kind;
const isSummary = (n: TplNode) => typeof n === 'string' && [...n.matchAll(SLOT)].some((m) => m[1] === 'terms.summary');
const norm = (t: string) => decode(t).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/\s*:$/, '');

/** Refuses other typed text; the headings it accepts come back blanked, so the prose rules don't judge them again. */
export function headingScope(nodes: TplNode[]): { errors: string[]; nodes: TplNode[] } {
  const errors: string[] = [];
  const scrub = (list: TplNode[], allowed: string[]): TplNode[] => list.map((n) => {
    if (isEl(n)) return n.tag === 'style' || attr(n, 'data-each') !== undefined ? n : { ...n, children: scrub(n.children, allowed) };
    const typed = n.replace(BLOCK_REF, ' ').replace(SLOT, ' ');
    if (!/[\p{L}\p{N}]/u.test(decode(typed))) return n;
    if (allowed.includes(norm(typed))) return '';
    errors.push(`Beside the amounts only a heading may be typed (${allowed.map((a) => `"${a}"`).join(', ')}), not "${typed.trim().slice(0, 40)}".`);
    return n;
  });

  // With a product repeat in the block too, only the text next to the slot is judged: the paragraph, its neighbours and its parent's own text.
  const near = (block: El, allowed: string[]): El => {
    let container: El | undefined;
    let parent: El | undefined;
    const find = (el: El, up: El[]) => el.children.forEach((c) => {
      if (isEl(c)) find(c, [...up, el]);
      else if (isSummary(c) && !container) { container = [...up, el].reverse().find((e) => !INLINE.has(e.tag)); parent = [...up, el].reverse().find((e) => e !== container && !INLINE.has(e.tag)); }
    });
    find(block, []);
    if (!container || !parent || container === block) return { ...block, children: scrub(block.children, allowed) };
    const go = (el: El): El => {
      if (el !== parent) return { ...el, children: el.children.map((c) => (isEl(c) ? go(c) : c)) };
      const els = el.children.filter(isEl);
      const at = els.indexOf(container!);
      const close = new Set<TplNode>([container!, els[at - 1]!, els[at + 1]!]);
      return { ...el, children: el.children.map((c) => (isEl(c) ? (close.has(c) ? scrub([c], allowed)[0]! : go(c)) : scrub([c], allowed)[0]!)) };
    };
    return go(block);
  };

  const out = nodes.map((n) => {
    if (!isEl(n) || n.tag === 'style') return n;
    const pricing = holds([n], isRepeat('pricing'));
    const summary = holds(n.children, isSummary);
    if (!pricing && !summary) return n;
    const allowed = [...(pricing ? PRICING : []), ...(summary ? PAYMENT : [])];
    return summary && !pricing && holds([n], isRepeat('items')) ? near(n, allowed) : { ...n, children: scrub(n.children, allowed) };
  });
  return { errors, nodes: out };
}
