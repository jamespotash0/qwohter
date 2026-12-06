import { describe, expect, it } from 'vitest';
import { addressFromMapbox, formatAddress, parseAddress } from '@/lib/address';

describe('address', () => {
  it('round-trips a full address through one line', () => {
    const a = { line1: '100 Main St', line2: 'Suite 4', city: 'Tampa', state: 'FL', postalCode: '33602' };
    expect(formatAddress(a)).toBe('100 Main St, Suite 4, Tampa, FL 33602');
    expect(parseAddress(formatAddress(a))).toEqual(a);
  });
  it('reads a Mapbox-style line with a full state name and country', () => {
    expect(parseAddress('100 Main St, Tampa, Florida 33602, United States')).toEqual({
      line1: '100 Main St', line2: '', city: 'Tampa', state: 'Florida', postalCode: '33602',
    });
  });
  it('keeps text it cannot split whole in line1', () => {
    expect(parseAddress('Behind the old mill')).toEqual({ line1: 'Behind the old mill', line2: '', city: '', state: '', postalCode: '' });
    expect(parseAddress('   ')).toEqual({ line1: '', line2: '', city: '', state: '', postalCode: '' });
  });
  it('splits a picked Mapbox address into columns with the state code', () => {
    expect(addressFromMapbox({
      text: 'Main Street', address: '100', place_type: ['address'],
      context: [{ id: 'postcode.1', text: '33602' }, { id: 'place.2', text: 'Tampa' }, { id: 'region.3', text: 'Florida', short_code: 'US-FL' }],
    })).toEqual({ line1: '100 Main Street', line2: '', city: 'Tampa', state: 'FL', postalCode: '33602' });
  });
});
