// Integer-cents money helpers; floats never leave this file.

// Half away from zero; the epsilon stops 1.005-style float error rounding down.
export const roundHalfAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n) * (1 + Number.EPSILON));

export function toCents(v: number | string | null | undefined): number | null {
  if (v == null) return null;
  let n: number;
  if (typeof v === 'number') n = v;
  else {
    const s = v.trim();
    if (!s) return null;
    const paren = /^\(.*\)$/.test(s);
    const body = s.replace(/[()$,\s]/g, '');
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(body)) return null;
    n = (paren ? -1 : 1) * Number(body);
  }
  if (!Number.isFinite(n)) return null;
  return roundHalfAway(n * 100) || 0;
}

export function fmtCents(c: number): string {
  const s = (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${c < 0 ? '−' : ''}$${s}`;
}

export const extCents = (qty: number, unitCents: number): number => roundHalfAway(qty * unitCents) || 0;

export const pct1 = (n: number): string => `${(n * 100).toFixed(1)}%`;
