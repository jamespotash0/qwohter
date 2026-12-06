/** One-line addresses over the split billing_* / shipping_* columns: format for display, read back for saving. */

export interface AddressParts {
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
}

export const EMPTY_ADDRESS: AddressParts = { line1: '', line2: '', city: '', state: '', postalCode: '' };

/** "100 Main St, Suite 4, Tampa, FL 33602" — empty parts are skipped. */
export function formatAddress(a: AddressParts): string {
  const tail = [a.state, a.postalCode].filter(Boolean).join(' ');
  return [a.line1, a.line2, a.city, tail].map(s => s.trim()).filter(Boolean).join(', ');
}

/**
 * Best-effort split of a typed address. The last part is read as "STATE ZIP" when it ends in a ZIP,
 * the one before it as the city, the first as the street and anything between as suite/floor.
 * Text it can't read stays whole in line1, so nothing typed is lost.
 */
export function parseAddress(text: string): AddressParts {
  const parts = text.split(',').map(s => s.trim()).filter(Boolean).filter(p => !/^(united states|usa|us)$/i.test(p));
  if (!parts.length) return { ...EMPTY_ADDRESS };
  const stateZip = parts[parts.length - 1]!.match(/^(.*?)\s*(\d{5}(?:-\d{4})?)$/);
  if (!stateZip || parts.length < 3) return { ...EMPTY_ADDRESS, line1: parts.join(', ') };
  return {
    line1: parts[0]!,
    line2: parts.slice(1, -2).join(', '),
    city: parts[parts.length - 2]!,
    state: stateZip[1]!.trim(),
    postalCode: stateZip[2]!,
  };
}

interface MapboxContext { id: string; text: string; short_code?: string }
export interface MapboxFeature {
  text: string;
  address?: string;
  place_type?: string[];
  properties?: { address?: string };
  context?: MapboxContext[];
}

/** A picked Mapbox suggestion, split into columns (state as its two-letter code). */
export function addressFromMapbox(f: MapboxFeature): AddressParts {
  const ctx = (kind: string) => f.context?.find(c => c.id.startsWith(`${kind}.`));
  const street = f.place_type?.includes('poi') ? (f.properties?.address ?? f.text) : [f.address, f.text].filter(Boolean).join(' ');
  const region = ctx('region');
  return {
    line1: street,
    line2: '',
    city: ctx('place')?.text ?? '',
    state: region?.short_code?.split('-')[1] ?? region?.text ?? '',
    postalCode: ctx('postcode')?.text ?? '',
  };
}
