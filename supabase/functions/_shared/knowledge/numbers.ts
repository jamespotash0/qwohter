// Finds numbers in a draft that nobody gave: in digits, words or fractions.

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const FRACTIONS: Record<string, string> = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const ones = ONES.join('|');
const NUMBER = new RegExp([
  '\\d+[ -]\\d+/\\d+', '\\d+/\\d+', '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?(?!\\d)', '\\d+(?:\\.\\d+)?', '\\.\\d+',
  `\\b(?:${TENS.join('|')})(?:[- ](?:${ones}))?\\b`, `\\b(?:${ones}|dozen)\\b`,
].join('|'), 'gi');

const plain = (text: string) => text.replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (f) => ` ${FRACTIONS[f]}`).replace(/(\d) {2,}(\d+\/)/g, '$1 $2');
const ratio = (f: string) => { const [a, b] = f.split('/').map(Number); return a! / b!; };

function value(raw: string): number {
  const n = raw.toLowerCase();
  if (n === 'dozen') return 12;
  if (/[a-z]/.test(n)) { const [a, b] = n.split(/[- ]/); const ten = TENS.indexOf(a!); return ten < 0 ? ONES.indexOf(a!) : (ten + 2) * 10 + (b ? ONES.indexOf(b) : 0); }
  if (!n.includes('/')) return Number(n.replace(/,/g, ''));
  const [whole, part] = n.split(/[ -]/);
  return part ? Number(whole) + ratio(part) : ratio(whole!);
}

/** Numbers in the draft that are in none of its sources, as written. Links, list and step numbering, and "one" as a word don't count. */
export function inventedNumbers(draft: string, sources: string): string[] {
  const known = new Set<number>();
  for (const n of plain(sources).match(NUMBER) ?? []) {
    known.add(value(n));
    // "14 1/2" also gives 14.
    for (const part of n.match(/\d+(?!\d*,)/g) ?? []) if (/[ /-]/.test(n)) known.add(Number(part));
  }
  const text = plain(draft).replace(/\]\([^)]*\)/g, ']').replace(/^[\s>]*\d{1,2}[.)]\s/gm, '').replace(/\b(?:step|phase|part|option|section|rule)\s+\d{1,2}\b/gi, '');
  return [...new Set((text.match(NUMBER) ?? []).filter((n) => n.toLowerCase() !== 'one' && !known.has(value(n))))];
}
