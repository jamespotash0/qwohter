/** The facts under an article's title: its type, manufacturer and last change. */

import { useId, type ReactNode } from 'react';
import type { ArticleType } from '@shared/knowledge/read.ts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { typeLabel, TYPES } from './articleTypes';

interface Value { type: ArticleType; manufacturer: string | null }
interface Props { value: Value; updatedAt: string | undefined; canEdit: boolean; makers: string[]; onChange: (v: Partial<Value>) => void }

const quiet = 'h-8 w-full rounded-md border-0 bg-transparent px-2 dark:bg-transparent text-sm text-[var(--content-header-text)] shadow-none hover:bg-[var(--sidebar-nav-bg-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

export function ArticleProperties({ value, updatedAt, canEdit, makers, onChange }: Props) {
  const id = useId();
  const row = (label: string, htmlFor: string | undefined, content: ReactNode) => (
    <div className="flex min-h-8 items-center">
      <label htmlFor={htmlFor} className="w-32 shrink-0 text-sm text-[var(--content-muted-text)]">{label}</label>
      <div className="min-w-0 flex-1 text-sm text-[var(--content-header-text)]">{content}</div>
    </div>
  );
  const text = (t: string) => <span className="px-2">{t}</span>;
  return (
    <div className="mb-8 mt-4 border-b border-[var(--line)] pb-4">
      {row('Type', `${id}-type`, canEdit ? (
        <Select value={value.type} onValueChange={(type) => onChange({ type: type as ArticleType })}>
          <SelectTrigger id={`${id}-type`} className={`${quiet} max-w-64`}><SelectValue /></SelectTrigger>
          <SelectContent>{TYPES.map((t) => <SelectItem key={t.type} value={t.type}>{t.one}</SelectItem>)}</SelectContent>
        </Select>
      ) : text(typeLabel(value.type)))}
      {value.type === 'spec' && row('Manufacturer', `${id}-maker`, canEdit ? (
        <>
          {/* Offers the names in use, so one maker isn't spelled two ways. */}
          <input id={`${id}-maker`} list={`${id}-makers`} value={value.manufacturer ?? ''} placeholder="Add a name" onChange={(e) => onChange({ manufacturer: e.target.value })} className={`${quiet} max-w-64 placeholder:text-[var(--content-muted-text)]`} />
          <datalist id={`${id}-makers`}>{makers.map((m) => <option key={m} value={m} />)}</datalist>
        </>
      ) : text(value.manufacturer ?? 'Not set'))}
      {updatedAt && row('Last changed', undefined, text(new Date(updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })))}
    </div>
  );
}
