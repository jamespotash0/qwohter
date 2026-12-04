/** Types example questions into an idle composer's placeholder: type, hold, erase, next. Null when it shouldn't run. */

import { useEffect, useState } from 'react';

const TYPE_MS = 45;
const ERASE_MS = 18;
const HOLD_MS = 1800;
const GAP_MS = 450;

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function useTypedPlaceholder(examples: string[] | undefined, active: boolean): string | null {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !examples?.length || reducedMotion()) {
      setText(null);
      return undefined;
    }
    let i = 0;
    let shown = 0;
    let erasing = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      // A hidden tab shouldn't spin; check back once it's visible.
      if (document.hidden) {
        timer = setTimeout(tick, 1000);
        return;
      }
      const target = examples[i % examples.length] ?? '';
      if (!erasing) {
        shown += 1;
        setText(target.slice(0, shown));
        if (shown >= target.length) {
          erasing = true;
          timer = setTimeout(tick, HOLD_MS);
          return;
        }
        timer = setTimeout(tick, TYPE_MS);
      } else {
        shown -= 1;
        setText(target.slice(0, Math.max(shown, 0)));
        if (shown <= 0) {
          erasing = false;
          i += 1;
          timer = setTimeout(tick, GAP_MS);
          return;
        }
        timer = setTimeout(tick, ERASE_MS);
      }
    };
    timer = setTimeout(tick, GAP_MS);
    return () => clearTimeout(timer);
  }, [active, examples]);

  return text;
}
