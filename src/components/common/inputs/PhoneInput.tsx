/** Phone number with a country picker; formats for that country as you type and reports it with its country code. */

import { useMemo, useState } from 'react';
import { AsYouType, getCountries, getCountryCallingCode, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js';
import { CaretDown } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = getCountries()
  .map((c) => ({ code: c, name: names.of(c) ?? c, dial: getCountryCallingCode(c) }))
  .sort((a, b) => a.name.localeCompare(b.name));

const format = (country: CountryCode, text: string) => new AsYouType(country).input(text);

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}

export function PhoneInput({ id, value, onChange, invalid }: Props) {
  // Read once: the parent re-keys this input when its list changes.
  const initial = useMemo(() => {
    const parsed = value ? parsePhoneNumberFromString(value) : undefined;
    if (!parsed) return { country: 'US' as CountryCode, national: value };
    const country = parsed.country ?? 'US';
    return { country, national: parsed.formatNational() };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [country, setCountry] = useState<CountryCode>(initial.country);
  const [national, setNational] = useState(initial.national);

  // Standard "+<code><number>" once it reads as a number for that country (copes with a typed trunk 0).
  const emit = (c: CountryCode, text: string) => {
    if (!/\d/.test(text)) return onChange('');
    onChange(parsePhoneNumberFromString(text, c)?.number ?? `+${getCountryCallingCode(c)} ${text}`);
  };

  const type = (text: string) => {
    // No more digits than a number in this country can have (10 for the US).
    if (text.length > national.length && validatePhoneNumberLength(text, country) === 'TOO_LONG') return;
    // Reformatting while deleting would put back the ")" or "-" just removed.
    const next = text.length < national.length ? text : format(country, text);
    setNational(next);
    emit(country, next);
  };

  const pick = (c: CountryCode) => {
    // Switching to a country with shorter numbers drops the extra digits.
    let digits = national.replace(/\D/g, '');
    while (digits && validatePhoneNumberLength(digits, c) === 'TOO_LONG') digits = digits.slice(0, -1);
    const next = format(c, digits);
    setCountry(c);
    setNational(next);
    emit(c, next);
  };

  return (
    <div className="flex gap-2">
      <div className="relative shrink-0">
        <span aria-hidden className="pointer-events-none flex h-10 items-center gap-1 rounded-md border border-input bg-background px-3 text-sm tabular-nums">
          {country} +{getCountryCallingCode(country)}
          <CaretDown className="h-3 w-3 text-muted-foreground" />
        </span>
        <select
          aria-label="Country code"
          value={country}
          onChange={(e) => pick(e.target.value as CountryCode)}
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>{c.name} (+{c.dial})</option>
          ))}
        </select>
      </div>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        value={national}
        onChange={(e) => type(e.target.value)}
        placeholder="Phone number"
        className={cn('flex-1 tabular-nums', invalid && 'border-red-500')}
      />
    </div>
  );
}
