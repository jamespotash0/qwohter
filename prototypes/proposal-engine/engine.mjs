// Deterministic half of the engine: slot values, filling, and the checks the AI's template must pass.
import { readFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);

// ponytail: company details hardcoded for the prototype; per-org settings row in the real app.
const LOGO = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="100"><rect x="2" y="2" width="336" height="96" fill="none" stroke="#99a" stroke-dasharray="6"/><text x="170" y="56" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#778">COMPANY LOGO</text></svg>');
const COMPANY = {
  name: 'Contemporary Wall Systems', logo: LOGO, address: '567 Commerce St,\nFranklin Lakes, NJ, 07417',
  phone: '(973) 884-0474', fax: '(973) 884-1606', website: 'contemporarywalls.com',
};

const ONES = 'ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE THIRTEEN FOURTEEN FIFTEEN SIXTEEN SEVENTEEN EIGHTEEN NINETEEN'.split(' ');
const TENS = ' _ TWENTY THIRTY FORTY FIFTY SIXTY SEVENTY EIGHTY NINETY'.split(' ');
const words = n => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : String(n);
const counted = n => { n = Math.max(0, Math.floor(Number(n) || 0)); return `${words(n)} (${n})`; };
const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const fmtDate = d => { const t = new Date(d + 'T00:00:00Z'); return isNaN(t) ? String(d ?? '') : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };
const str = v => String(v ?? '');
const strings = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, str(v)]));

/** Every value the document may show, already formatted. The AI only ever references these by path. */
export function buildView(d) {
  const walls = d.walls ?? [];
  const wallSum = walls.reduce((s, w) => s + (Number(w.price) || 0), 0);
  const t = d.terms ?? {};
  return {
    company: COMPANY,
    contact: str(d.contact), date: fmtDate(d.date), proposalNumber: str(d.proposalNumber), jobLocation: str(d.jobLocation),
    billedTo: strings(d.billedTo), leadTimes: strings(d.leadTimes),
    terms: { ...strings(t), paymentShopDrawings: `${str(t.paymentShopDrawings)}%`, paymentTrackInstall: `${str(t.paymentTrackInstall)}%` },
    wallCount: { words: counted(walls.length) },
    walls: walls.map(w => ({
      ...strings(w), panelCount: counted(w.panelCount), price: money(w.price),
      alternates: (w.alternates ?? []).map(a => ({ description: str(a.description), amount: money(a.amount) })),
    })),
    freight: money(d.freight),
    totals: { walls: money(wallSum), total: money(wallSum + (Number(d.freight) || 0)) },
  };
}

/** Locked blocks: legal text the AI places by name and never writes. */
export function loadLocked() {
  const src = readFileSync(new URL('locked.html', here), 'utf8');
  return Object.fromEntries([...src.matchAll(/<template id="(\w+)">([\s\S]*?)<\/template>/g)].map(m => [m[1], m[2].trim()]));
}

const SLOT = /\{\{\s*([\w.]+)\s*\}\}/g;
const BLOCK = /\{\{\s*block:(\w+)\s*\}\}/g;
const lookup = (view, path) => path.split('.').reduce((a, k) => a?.[k], view);
const esc = v => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Problems with an AI-written template. Empty array = safe to render. */
export function validate(template, view, locked) {
  const errors = [];
  if (/<script|<iframe|\son\w+\s*=|javascript:/i.test(template)) errors.push('Scripts, iframes and event handlers are not allowed.');
  for (const [, name] of template.matchAll(BLOCK)) if (!locked[name]) errors.push(`Unknown locked block {{block:${name}}}.`);
  for (const name of Object.keys(locked)) {
    const n = [...template.matchAll(BLOCK)].filter(m => m[1] === name).length;
    if (n !== 1) errors.push(`Locked block {{block:${name}}} must appear exactly once (found ${n}).`);
  }
  for (const [, path] of template.replace(BLOCK, '').matchAll(SLOT)) {
    if (typeof lookup(view, path) !== 'string') errors.push(`Slot {{${path}}} does not exist or is not a single value.`);
  }
  view.walls.forEach((w, i) => {
    if (!template.includes(`walls.${i}.`)) errors.push(`${w.label || `Wall #${i + 1}`} (walls.${i}) is missing from the document.`);
  });
  // The AI may not type a single digit into visible text: every number must be a slot.
  const visible = template.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(BLOCK, '').replace(SLOT, '');
  for (const m of visible.matchAll(/\d/g)) {
    errors.push(`Typed number in text near "…${visible.slice(Math.max(0, m.index - 30), m.index + 20).replace(/\s+/g, ' ').trim()}…" — use a slot.`);
    if (errors.length > 12) break;
  }
  return [...new Set(errors)];
}

/** Insert locked blocks, then fill slots. Slots in text get a highlight span; slots inside tags (e.g. img src) don't. */
export function render(template, view, locked) {
  const withBlocks = template.replace(BLOCK, (_, n) => locked[n] ?? '');
  return withBlocks.split(/(<[^>]*>)/).map(part => part.startsWith('<')
    ? part.replace(SLOT, (_, p) => esc(str(lookup(view, p))))
    : part.replace(SLOT, (_, p) => `<span class="f">${esc(str(lookup(view, p))).replace(/\n/g, '<br>')}</span>`)).join('');
}

const flatten = (o, pre = '', out = {}) => {
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) flatten(v, pre ? `${pre}.${k}` : k, out);
  else out[pre] = o;
  return out;
};

/** Paths whose value differs between two data snapshots. */
export function changedPaths(a, b) {
  const fa = flatten(a), fb = flatten(b);
  return [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter(k => fa[k] !== fb[k]);
}

// Changes that can't alter wording or layout: refill the slots, skip the model.
const VALUE_ONLY = /^(contact|date|proposalNumber|jobLocation|freight|billedTo\.\w+|leadTimes\.(trackWeeks|panelWeeks)|terms\.(paymentShopDrawings|paymentTrackInstall|firmDays)|walls\.\d+\.(label|price|width|height|panelCount|quantity)|walls\.\d+\.alternates\.\d+\.(description|amount))$/;
export function needsModel(prev, next) {
  if (!prev) return true;
  const shape = d => JSON.stringify((d.walls ?? []).map(w => (w.alternates ?? []).length));
  if (shape(prev) !== shape(next)) return true;
  return changedPaths(prev, next).some(p => !VALUE_ONLY.test(p));
}
