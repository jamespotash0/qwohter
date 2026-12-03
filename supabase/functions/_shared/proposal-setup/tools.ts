// Tools for the proposal setup assistant. Read tools run server-side; actions are confirm-gated cards.
import { action, str, tool, type ToolDef } from '../ask/tools.ts';
import type { AssistantConfig } from '../ask/run.ts';
import { unsafeErrors } from '../proposal-engine/validate.ts';
import { SETUP_SYSTEM } from './prompt.ts';

const num = (description: string) => ({ type: 'number', description });

export const SETUP_READ_TOOLS: ToolDef[] = [
  tool('read_kit', 'The saved proposal style: rules markdown, locked blocks and default terms.', {}),
  tool('list_samples', 'Past proposals uploaded as samples: id, filename, uploaded date.', {}),
];

export const SETUP_ACTION_TOOLS: ToolDef[] = [
  action('save_rules', 'Propose replacing the proposal rules with this complete markdown.', { rules_md: str('The whole rules markdown') }, ['rules_md']),
  action('save_locked_block', 'Propose saving one locked block of text, word for word.', { name: str('Block name, e.g. terms or acceptance'), html: str('The text as simple HTML') }, ['name', 'html']),
  action('set_terms', 'Propose default terms. Include only the values being set.', {
    depositPct: num('Deposit, percent of the total (0-100)'), validityDays: num('Days a proposal stays valid'), paymentTerms: str('Payment terms, e.g. Net 30'),
  }),
  action('remove_sample', 'Propose removing an uploaded sample.', { id: str('Sample id from list_samples') }, ['id']),
];

/** The acceptance block's signature line, which signing finds and fills. */
export const SIGNATURE_MARKER = /Signature:\s*_{4,}/;

export function lockedBlockErrors(name: string, html: string): string[] {
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(name)) return ['Block names are short, lowercase words, e.g. terms or acceptance.'];
  if (!html.trim()) return ['The block is empty.'];
  const errors = unsafeErrors(html);
  if (name === 'acceptance' && !SIGNATURE_MARKER.test(html)) errors.push('The acceptance block needs a signature line written as "Signature: ____" (at least four underscores).');
  return errors;
}

const isPct = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100;
const isDays = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 365;

function termsErrors(p: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (p.depositPct === undefined && p.validityDays === undefined && p.paymentTerms === undefined) errors.push('Set at least one term.');
  if (p.depositPct !== undefined && !isPct(p.depositPct)) errors.push('depositPct must be a number from 0 to 100.');
  if (p.validityDays !== undefined && !isDays(p.validityDays)) errors.push('validityDays must be a whole number of days from 1 to 365.');
  if (p.paymentTerms !== undefined && (typeof p.paymentTerms !== 'string' || !p.paymentTerms.trim())) errors.push('paymentTerms must be text.');
  return errors;
}

/** Shared by the server (bad proposals go back to the model) and the card (Save stays off). */
export function setupActionErrors(name: string, p: Record<string, unknown>): string[] {
  switch (name) {
    case 'save_rules': return typeof p.rules_md === 'string' && p.rules_md.trim() ? [] : ['rules_md must be the whole rules markdown.'];
    case 'save_locked_block': return lockedBlockErrors(String(p.name ?? ''), typeof p.html === 'string' ? p.html : '');
    case 'set_terms': return termsErrors(p);
    case 'remove_sample': return typeof p.id === 'string' && p.id ? [] : ['id is required.'];
    default: return [];
  }
}

export const SETUP_CONFIG: AssistantConfig = {
  system: SETUP_SYSTEM, readTools: SETUP_READ_TOOLS, actionTools: SETUP_ACTION_TOOLS, call: 'setup', actionErrors: setupActionErrors,
};
