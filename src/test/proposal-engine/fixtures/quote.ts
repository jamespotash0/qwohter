// A priced quote and a template in the quote language. Names are invented, except where a test needs a real pattern.
import { buildQuoteView } from '../../../../supabase/functions/_shared/proposal-engine/quote-view.ts';
import { price } from '../../../../supabase/functions/_shared/bid/pricing.ts';
import type { PricingOp, SnapLine, Snapshot } from '../../../../supabase/functions/_shared/bid/types.ts';
import type { KitTerms } from '../../../../supabase/functions/_shared/proposal-engine/types.ts';
import { orgRow } from './proposal';

export const line = (id: string, variationId = 'v1', over: Partial<SnapLine> = {}): SnapLine => ({
  id, variationId, manufacturer: 'Northgate', partNumber: `PN-${id}`, description: `Item ${id}`, options: [], tag: null,
  productType: null, specSection: null, quantity: 1, unit: 'EA', netUnitCents: 100_000, netExtCents: 100_000, category: 'product', status: 'ok', ...over,
});
export const markup = (pct: number): PricingOp => ({ type: 'markup_pct', scope: { kind: 'all_product' }, pct });
export const tax: PricingOp = { type: 'tax', pct: 10 };
export const snap = (lines: SnapLine[]): Snapshot => ({ variations: [{ id: 'v1', name: 'Base bid', sort: 0 }, { id: 'v2', name: 'Coiling option', sort: 1 }], lines });

export const quoteView = (lines: SnapLine[], ops: PricingOp[] = [markup(30)], terms: KitTerms = {}, variationId = 'v1') => buildQuoteView({
  proposal: { proposal_number: 'P1', project_name: 'Library', job_location: null, due_date: null }, client: { name: 'Pat', company: 'Example Builders' },
  version: { number: 1, snapshot: snap(lines), ops, totals: price(snap(lines), ops) }, variationId, terms, today: '2026-12-06', org: { ...orgRow(), logo_data: 'logo:1' },
});

export const STYLE = '<style data-block="styles">td{padding:4px}</style>';
export const INTRO = '<header data-block="intro"><img src="{{company.logo}}" alt="{{company.name}}"><p>Thank you for the opportunity.</p></header>';
export const ITEMS = '<section data-block="items"><table><thead><tr><th>Product</th><th>Qty</th><th data-if="pricing.itemPrices">Price</th></tr></thead><tbody>'
  + '<tr data-each="items"><td>{{item.name}} <span data-if="item.tag">Tag {{item.tag}}</span></td><td>{{item.quantity}}</td><td data-if="pricing.itemPrices">{{item.price}}</td></tr></tbody></table></section>';
export const PRICING = '<section data-block="pricing"><table><tbody><tr data-each="pricing"><td>{{row.label}}</td><td>{{row.amount}}</td></tr></tbody></table></section>';
export const CLOSING = '<section data-block="closing"><p data-if="terms.depositPct">A deposit of {{terms.depositPct}}% ({{terms.depositAmount}}) is due.</p>{{block:terms}}</section>';
export const TEMPLATE = [STYLE, INTRO, ITEMS, PRICING, CLOSING].join('\n');
export const LOCKED = { terms: '<p>Terms</p>' };
