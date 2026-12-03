/** The assistant's light markdown as React elements: no HTML is ever parsed, so model text cannot inject markup. */

import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isAppHref } from '@shared/ask/tools.ts';

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out.push(text.slice(last, m.index));
    const k = m.index;
    if (m[1]) out.push(<strong key={k} className="font-semibold">{inline(m[1])}</strong>);
    else if (m[2]) out.push(<code key={k} className="rounded bg-[var(--accent-cream)] px-1 py-0.5 font-mono text-[13px]">{m[2]}</code>);
    // Model-supplied: only an in-app path becomes a link; anything else stays plain text.
    else if (isAppHref(m[4])) out.push(<Link key={k} to={m[4]} className="font-medium text-[var(--brand-coral-ink)] underline underline-offset-2">{m[3]}</Link>);
    else out.push(m[3]);
    last = k + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter(n => n !== '');
}

// One fragment per line: inline keys are match offsets, which repeat from line to line.
const withBreaks = (lines: string[]) => lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>);

type Block = { kind: 'p' | 'ul' | 'ol'; lines: string[] };
const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

export function AskMarkdown({ text }: { text: string }) {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^#{1,6}\s+(.*)$/, '**$1**'); // headings read as bold lines in a chat reply
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : line.trim() ? 'p' : null;
    const prev = blocks[blocks.length - 1];
    if (!kind) blocks.push({ kind: 'p', lines: [] });
    else if (prev?.kind === kind && prev.lines.length) prev.lines.push(line);
    else blocks.push({ kind, lines: [line] });
  }

  return (
    <div className="space-y-3 text-[15px] leading-[1.6] text-[var(--content-header-text)]">
      {blocks.filter(b => b.lines.length).map((b, i) => {
        if (b.kind === 'p') return <p key={i}>{withBreaks(b.lines)}</p>;
        const marker = b.kind === 'ul' ? BULLET : NUMBER;
        const items = b.lines.map((l, n) => <li key={n} className="pl-1">{inline(l.replace(marker, ''))}</li>);
        return b.kind === 'ul'
          ? <ul key={i} className="list-disc space-y-1 pl-6">{items}</ul>
          // A list the model broke with a paragraph keeps its numbering.
          : <ol key={i} start={parseInt(b.lines[0] ?? "", 10) || 1} className="list-decimal space-y-1 pl-6">{items}</ol>;
      })}
    </div>
  );
}
