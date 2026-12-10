/** The assistant at work: the mark's quotes breathe while a short status line says what it is doing. */

import { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import { QwohterMark } from './QwohterMark';

const FIRST: [RegExp, string][] = [
  [/\b(quote|pdf|file|upload|manufacturer|sif)\b/i, 'Reading your quote…'],
  [/pric|total|margin|markup|cost|discount|freight|labor|\$/i, 'Checking the numbers…'],
  [/\b(email|draft|write|reply|message)\b/i, 'Drafting that for you…'],
  [/\b(task|today|needs me|overdue|late|plate)\b/i, "Checking what's on your plate…"],
  [/\b(proposal|bid|due|won|lost|client|job)s?\b/i, 'Looking through your proposals…'],
];
const LATER = ['Pulling it together…', 'Almost there…'];

export const statusFor = (question: string) => FIRST.find(([re]) => re.test(question))?.[1] ?? 'On it…';

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Props {
  question: string;
  line?: string;
  /** The line is what the assistant is really doing, so it stays instead of cycling. */
  live?: boolean;
  /** Text being written right now; its last lines show under the status. */
  detail?: string;
  /** Finished steps, in order, above the live line. */
  steps?: string[];
}

export function AskThinking({ question, line: first, live, detail, steps }: Props) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (live || reducedMotion()) return undefined;
    const t = setInterval(() => setStep(s => Math.min(s + 1, LATER.length)), 2400);
    return () => clearInterval(t);
  }, [live]);
  const line = live || step === 0 ? first ?? statusFor(question) : LATER[step - 1];

  return (
    <div className="ask-enter flex items-start gap-3" role="status">
      <QwohterMark breathing className="shrink-0" />
      <div className="min-w-0 flex-1 space-y-2">
        {steps?.map((s, i) => (
          <span key={i} className="flex items-center gap-2 text-sm leading-6 text-[var(--content-muted-text)]">
            <Check className="h-3.5 w-3.5 shrink-0" weight="bold" />{s.replace(/…$/, '')}
          </span>
        ))}
        <span key={line} className="ask-enter block text-sm leading-6 text-[var(--content-muted-text)]">{line}</span>
        {detail?.trim() && (
          // Bottom-anchored so the newest line stays in view; the reader sees it being written.
          <div aria-hidden className="flex max-h-40 flex-col justify-end overflow-hidden rounded-lg border border-[var(--line)] px-4 py-2 [mask-image:linear-gradient(to_bottom,transparent,black_40%)]">
            <p className="whitespace-pre-wrap text-[13px] leading-5 text-[var(--content-muted-text)]">{detail.trimEnd()}</p>
          </div>
        )}
      </div>
    </div>
  );
}
