// Shape of an extracted product, still stored on old proposals and edited in the Products tab.

export interface ExtractedProductOption {
  optionName: string;
  optionCategory: string;
  values: Array<{
    label: string;
    priceDelta?: number | null;
    absolutePrice?: number | null;
    isSelected?: boolean;
  }>;
}

export interface ExtractedPricing {
  material?: {
    subtotal?: number | null;
    components?: Record<string, number>;
    pricePerUnit?: number | null;
    pricePerSqFt?: number | null;
  };
  freight?: {
    items?: Record<string, number>;
    total?: number | null;
  };
  escalation?: {
    terms?: string | null;
    percentage?: number | null;
    validUntil?: string | null;
  };
  unitPrice?: number | null;
  totalPrice?: number | null;
}

export interface ExtractedProduct {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  description?: string;
  isConfigurable: boolean;

  // Product hierarchy
  manufacturer?: string | null;
  productDomain?: string | null;
  productLine?: string | null;
  series?: string | null;
  model?: string | null;

  // For configurable products
  options?: ExtractedProductOption[];
  selectedConfiguration?: Record<string, string>;
  pricing?: ExtractedPricing;

  // Dimensions
  dimensions?: {
    height?: string | null;
    width?: string | null;
    length?: string | null;
    thickness?: string | null;
    area?: string | null;
    panelCount?: number | null;
    weight?: string | null;
    weightPerSqFt?: number | null;
  };

  // Selected specifications (for configurable products)
  frame?: {
    type?: string | null;
    material?: string | null;
  };
  closures?: {
    left?: string | null;
    right?: string | null;
  };
  seals?: {
    top?: string | null;
    bottom?: string | null;
    perimeter?: string | null;
  };
  track?: {
    type?: string | null;
    hangingWeight?: number | null;
  };
  stacking?: {
    configuration?: string | null;
    direction?: string | null;
  };

  // Performance
  performanceRatings?: {
    stc?: number | null;
    fireRating?: string | null;
    acousticRating?: string | null;
  };

  // Appearance
  appearance?: {
    color?: string | null;
    finish?: string | null;
    trim?: string | null;
    surface?: string | null;
  };

  // Materials (for simple products)
  materials?: {
    core?: string | null;
    face?: string | null;
    frame?: string | null;
  };

  certifications?: string[];
  specifications?: Record<string, unknown>;

  // Raw data for backward compatibility
  rawData?: {
    manufacturer?: string | null;
    productDomain?: string | null;
    productLine?: string | null;
    series?: string | null;
    model?: string | null;
    dimensions?: {
      height?: string | null;
      width?: string | null;
      length?: string | null;
      thickness?: string | null;
    };
    performanceRatings?: {
      stc?: number | null;
      fireRating?: string | null;
      acousticRating?: string | null;
    };
    appearance?: {
      color?: string | null;
      finish?: string | null;
      trim?: string | null;
    };
    materials?: {
      core?: string | null;
      face?: string | null;
      frame?: string | null;
    };
    certifications?: string[];
    specifications?: Record<string, unknown>;
  };
}
