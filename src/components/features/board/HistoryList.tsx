// History for tasks and projects: "Jane Doe changed priority from High to Low", the time in grey beneath.
import type { ReactNode } from 'react';
import { differenceInMinutes, format, isToday, isYesterday } from 'date-fns';

export interface HistoryItem {
  key: string;
  /** Null when no one did it (a carrier scan, a finished site visit); the text then starts the sentence. */
  who: string | null;
  text: string;
  at: string;
}

// Recent reads relative, older reads as a date; the exact time is on hover.
function when(iso: string): string {
  const d = new Date(iso);
  const mins = differenceInMinutes(new Date(), d);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (isToday(d)) return `${Math.floor(mins / 60)}h ago`;
  if (isYesterday(d)) return `Yesterday, ${format(d, 'h:mm a')}`;
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'MMM d, h:mm a' : 'MMM d, yyyy');
}

const strong = (s: string, key: number) => <span key={key} className="font-medium text-[var(--content-header-text)]">{s}</span>;

// Values stand out from the verbs: what follows from / to / via, and any " · " detail.
// ponytail: first-match split, so a value that itself contains " to " ("Ready to bill" as a from-value) splits early.
export function emphasize(text: string): ReactNode[] {
  const [phrase = '', ...details] = text.split(' · ');
  const out: ReactNode[] = [];
  const m = /^(.*?)( from | to | via )(.*)$/.exec(phrase);
  if (!m) out.push(phrase);
  else {
    const [, verb = '', sep = '', rest = ''] = m;
    out.push(verb + sep);
    const to = sep === ' from ' ? rest.indexOf(' to ') : -1;
    if (to >= 0) out.push(strong(rest.slice(0, to), 1), ' to ', strong(rest.slice(to + 4), 2));
    else out.push(strong(rest, 1));
  }
  details.forEach((d, i) => out.push(' · ', strong(d, 10 + i)));
  return out;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function HistoryList({ items }: { items: HistoryItem[] }) {
  if (items.length === 0) return <p className="py-2 text-sm text-[var(--content-muted-text)]">No activity yet</p>;
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.key} className="flex gap-2.5 text-sm">
          {/* A marker per entry, centred on the first line of text; no rail between them. */}
          <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gray-300 dark:bg-gray-600" />
          <div className="min-w-0">
            <p className="text-[var(--content-muted-text)]">
              {item.who && <>{strong(item.who, 0)} </>}
              {emphasize(item.who ? item.text : capitalize(item.text))}
            </p>
            <time dateTime={item.at} title={format(new Date(item.at), 'EEEE, MMM d, yyyy h:mm a')} className="text-xs text-[var(--content-muted-text)]">
              {when(item.at)}
            </time>
          </div>
        </li>
      ))}
    </ul>
  );
}
