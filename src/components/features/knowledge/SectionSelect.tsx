/** Chooses an article's section, or adds one. */

import { useState } from 'react';
import type { ArticleType } from '@shared/knowledge/read.ts';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSections } from '@/hooks/queries/useKnowledge';
import { TYPES } from './articleTypes';
import { SectionDialog } from './SectionDialog';

/** An article is in one of our sections, which are its type, or in one of the company's own. */
export interface Place { type: ArticleType; sectionId: string | null }
const NEW = 'new';

export function SectionSelect({ id, orgId, value, onChange, className }: { id: string; orgId: string; value: Place; onChange: (p: Place) => void; className?: string }) {
  const { data: sections = [] } = useSections(orgId);
  const [adding, setAdding] = useState(false);
  const pick = (key: string) => {
    const type = TYPES.find((t) => t.type === key)?.type;
    if (key === NEW) setAdding(true);
    // Radix reports '' when the chosen item isn't in the list yet.
    else if (key) onChange(type ? { type, sectionId: null } : { type: 'general', sectionId: key });
  };
  return (
    <>
      <Select value={value.sectionId ?? value.type} onValueChange={pick}>
        <SelectTrigger id={id} {...(className ? { className } : {})}><SelectValue /></SelectTrigger>
        <SelectContent>
          {TYPES.map((t) => <SelectItem key={t.type} value={t.type}>{t.section}</SelectItem>)}
          {sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          <SelectSeparator />
          <SelectItem value={NEW}>Add a section…</SelectItem>
        </SelectContent>
      </Select>
      {adding && <SectionDialog orgId={orgId} onClose={() => setAdding(false)} onAdded={(s) => onChange({ type: 'general', sectionId: s.id })} />}
    </>
  );
}
