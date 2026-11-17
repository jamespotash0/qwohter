// Value formatting for proposal slots. Pure: shared by the edge function (Deno) and Vitest.

const ONES = 'ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE THIRTEEN FOURTEEN FIFTEEN SIXTEEN SEVENTEEN EIGHTEEN NINETEEN'.split(' ');
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

const words = (n: number): string =>
  n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : String(n);

/** "TWELVE (12)": the spelled-out count proposals use. */
export function counted(n: unknown): string {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  return `${words(v)} (${v})`;
}

export function money(n: unknown): string {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : Number(n);
  return (Number.isFinite(v) ? v : 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function fmtDate(iso: string): string {
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime())
    ? iso
    : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// Acronyms read by letter name: "an STC", "a UL".
const VOWEL_SOUND_LETTERS = 'AEFHILMNORSX';

export function article(word: string): 'a' | 'an' {
  const first = word.trim().split(/[\s-]/)[0] ?? '';
  if (first.length > 1 && first === first.toUpperCase() && /^[A-Z]+$/.test(first)) {
    return VOWEL_SOUND_LETTERS.includes(first[0]) ? 'an' : 'a';
  }
  const w = first.toLowerCase();
  if (/^(hour|honest|heir)/.test(w)) return 'an';
  if (/^(uni|use|usu|eu|one)/.test(w)) return 'a';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}

/** "1 day", "3-4 days". */
export function countUnit(value: string, unit: string): string {
  const v = String(value ?? '').trim();
  return `${v} ${v === '1' ? unit : `${unit}s`}`;
}
