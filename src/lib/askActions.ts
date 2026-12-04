/** Checks the params the assistant filled for an action before anything runs. The model's output is untrusted. */

export type ParsedAction =
  | { type: 'create_bid'; name: string; customer_name?: string; customer_email?: string; company?: string }
  | { type: 'create_task'; title: string; due?: string; project_id?: string }
  | { type: 'set_bid_status'; bid_id: string; status: 'won' | 'lost' }
  | { type: 'open_bid_chat'; bid_id: string; instruction: string }
  | { type: 'draft_email'; to: string; subject: string; body: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The UI calls bids proposals.
const label = (key: string) => (key === 'bid_id' ? 'proposal' : key.replace(/_id$/, '').replace(/_/g, ' '));

function text(p: Record<string, unknown>, key: string): string {
  const v = p[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`The assistant left out ${label(key)}.`);
  return v.trim();
}
const optional = (p: Record<string, unknown>, key: string) =>
  typeof p[key] === 'string' && p[key].trim() ? p[key].trim() : undefined;
function id(value: string | undefined, key: string) {
  if (value !== undefined && !UUID.test(value)) throw new Error(`The ${label(key)} the assistant gave is not a valid record.`);
  return value;
}

export function parseAction(type: string, params: Record<string, unknown> | null | undefined): ParsedAction {
  const p = params ?? {};
  switch (type) {
    case 'create_bid':
      return {
        type, name: text(p, 'name'),
        customer_name: optional(p, 'customer_name'), customer_email: optional(p, 'customer_email'), company: optional(p, 'company'),
      };
    case 'create_task':
      return { type, title: text(p, 'title'), due: optional(p, 'due'), project_id: id(optional(p, 'project_id'), 'project_id') };
    case 'set_bid_status': {
      const bid_id = id(text(p, 'bid_id'), 'bid_id')!;
      const status = text(p, 'status');
      if (status !== 'won' && status !== 'lost') throw new Error(`"${status}" is not won or lost.`);
      return { type, bid_id, status };
    }
    case 'open_bid_chat':
      return { type, bid_id: id(text(p, 'bid_id'), 'bid_id')!, instruction: text(p, 'instruction') };
    case 'draft_email':
      return { type, to: text(p, 'to'), subject: text(p, 'subject'), body: text(p, 'body') };
    default:
      throw new Error(`I don't know how to run "${type}".`);
  }
}
