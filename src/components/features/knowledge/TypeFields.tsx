/** An article's type, and its manufacturer when it's a spec. */

import { useId } from 'react';
import type { ArticleType } from '@shared/knowledge/read.ts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TYPES } from './articleTypes';

interface Value { type: ArticleType; manufacturer: string | null }

export function TypeFields({ value, onChange, manufacturers }: { value: Value; onChange: (v: Partial<Value>) => void; manufacturers: string[] }) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${id}-type`}>Type</Label>
        <Select value={value.type} onValueChange={(type) => onChange({ type: type as ArticleType })}>
          <SelectTrigger id={`${id}-type`}><SelectValue /></SelectTrigger>
          <SelectContent>{TYPES.map((t) => <SelectItem key={t.type} value={t.type}>{t.one}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {value.type === 'spec' && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-maker`}>Manufacturer</Label>
          {/* Offers the names in use, so one maker doesn't become two groups. */}
          <Input id={`${id}-maker`} list={`${id}-makers`} value={value.manufacturer ?? ''} onChange={(e) => onChange({ manufacturer: e.target.value })} />
          <datalist id={`${id}-makers`}>{manufacturers.map((m) => <option key={m} value={m} />)}</datalist>
        </div>
      )}
    </div>
  );
}
