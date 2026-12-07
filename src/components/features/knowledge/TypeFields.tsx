/** An article's section, and its manufacturer when it's a spec. */

import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SectionSelect, type Place } from './SectionSelect';

type Value = Place & { manufacturer: string | null };

export function TypeFields({ orgId, value, onChange, manufacturers }: { orgId: string; value: Value; onChange: (v: Partial<Value>) => void; manufacturers: string[] }) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${id}-type`}>Section</Label>
        <SectionSelect id={`${id}-type`} orgId={orgId} value={value} onChange={onChange} />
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
