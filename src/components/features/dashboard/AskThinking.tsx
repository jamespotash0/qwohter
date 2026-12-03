/** The assistant at work: the mark's quotes breathe while a short status line says what it is doing. */

import { useEffect, useState } from 'react';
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

export function AskThinking({ question, line: first }: { question: string; line?: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const t = setInterval(() => setStep(s => Math.min(s + 1, LATER.length)), 2400);
    return () => clearInterval(t);
  }, []);
  const line = step === 0 ? first ?? statusFor(question) : LATER[step - 1];

  return (
    <div className="ask-enter flex items-center gap-3" role="status">
      <QwohterMark breathing className="shrink-0" />
      <span key={line} className="ask-enter text-sm text-[var(--content-muted-text)]">{line}</span>
    </div>
  );
}
