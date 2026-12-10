/** Turns the proposal-setup stream into a status line and the text being written, for the thinking indicator. */

export type SetupEvent =
  | { type: 'tool'; name: string }
  | { type: 'input' | 'text'; text: string }
  | { type: 'done'; turn: unknown }
  | { type: 'error'; error: string };

/** steps: lines already finished, oldest first, shown above the live one. */
export interface SetupProgress { line: string; detail: string; raw: string; steps?: string[] }

const TOOL_LINES: Record<string, string> = {
  read_kit: "Checking what's saved…",
  list_samples: 'Checking your samples…',
  save_rules: 'Writing your proposal rules…',
  save_locked_block: 'Copying your closing text…',
  set_terms: 'Setting your terms…',
  remove_sample: 'Removing a sample…',
};
const REPLY = 'Writing a reply…';

/** The long text field of a tool input that is still arriving, readable: rules markdown, or a block's HTML as lines. */
export function partialText(json: string): string {
  const m = json.match(/"(?:rules_md|html)"\s*:\s*"((?:[^"\\]|\\.)*)/);
  if (!m) return '';
  let text: string;
  try { text = JSON.parse(`"${m[1]}"`); } catch { text = m[1]!.replace(/\\n/g, '\n'); }
  return text.replace(/<\/(p|li|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
}

const done = (p: SetupProgress, next: string) =>
  (p.line && p.line !== next && p.steps?.at(-1) !== p.line ? [...(p.steps ?? []), p.line] : p.steps ?? []);

export function nextProgress(p: SetupProgress, e: SetupEvent): SetupProgress {
  if (e.type === 'tool') {
    const line = TOOL_LINES[e.name] ?? 'Working…';
    return { line, detail: '', raw: '', steps: done(p, line) };
  }
  if (e.type === 'input') {
    const raw = p.raw + e.text;
    return { ...p, raw, detail: partialText(raw) };
  }
  if (e.type === 'text') {
    const raw = (p.line === REPLY ? p.raw : '') + e.text;
    return { line: REPLY, raw, detail: raw, steps: done(p, REPLY) };
  }
  return p;
}
