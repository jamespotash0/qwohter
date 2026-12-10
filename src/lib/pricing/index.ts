// Pricing library: pure calculation for priced line items.

export {
  round2,
  calculateDealerCost,
  discountToMultiplier,
  multiplierToDiscount,
  resolveUnitCost,
  calculateLineListTotal,
  calculateLineCost,
  calculateSellPrice,
  calculateLineTax,
  calculateSubtotal,
  calculateTotalCost,
  enrichSections,
  summarizeSections,
  calculatePricing,
  calculateCostMarkupPercent,
  formatCurrency,
} from './calculate';

export {
  FULFILLMENT_TYPES,
  FULFILLMENT_TYPE_LABELS,
  inferFulfillmentType,
  resolveFulfillmentType,
  isPurchasable,
  isWorkOrderLine,
} from './fulfillment';

export type {
  PricingLineItem,
  PricingSection,
  PricingSummary,
  PricingData,
  PricingMode,
  FulfillmentType,
  LineSpecMetadata,
} from '@/lib/types/pricing';
