// Suite, room, floor or unit typed with the address; Mapbox has no field for these.
const UNIT = /,?\s*(\b(?:suite|ste|unit|apt|apartment|room|rm|floor|fl|bldg|building)(?:\.\s*|\s+)#?\s*(?:[\w-]*\d[\w-]*|[a-z])\b|#\s*[\w-]*\d[\w-]*|\b\d+(?:st|nd|rd|th)\s+(?:floor|fl)\b\.?)/i;

/** Splits "123 Main St Suite 400" into the searchable part and the unit. */
export const splitUnit = (text: string) => {
  const m = text.match(UNIT);
  return m ? { search: text.replace(m[0], '').trim(), unit: (m[1] ?? '').trim() } : { search: text, unit: '' };
};

/** Puts the unit back after the street: "123 Main Street, Suite 400, Newark, NJ 07102". */
export const withUnit = (address: string, unit: string) => {
  if (!unit) return address;
  const [street, ...rest] = address.split(', ');
  return [street, unit, ...rest].join(', ');
};
