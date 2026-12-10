/**
 * Products Tab - Orchestrator
 *
 * Line Items section (manual products) and Catalog Products section
 * (products extracted before upload was removed, kept and editable).
 *
 * Builder Mode: Disabled (no functionality)
 * Filler Mode: Full functionality - persisted via FormBuilderContext
 */

import { useState, useCallback } from 'react';
import { Plus, Package, PencilSimple } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TAB_INPUT_CLASS } from './shared/tabStyles';
import { toast } from '@/components/ui/sonner';
import type { EditorMode } from '../ProposalEditor';
import type { ExtractedProduct } from '@/services/productExtraction';
import { useFormBuilder, type Product, type PricingSection, type PricingLineItem } from '../../context/FormBuilderContext';
import { ExtractedProductEditor } from './ExtractedProductEditor';
import { trackEvent } from '@/lib/analytics';
import { LineItemsSection } from './products/LineItemsSection';
import { CatalogProductsSection } from './products/CatalogProductsSection';

interface ProductsTabProps {
  mode: EditorMode;
  onDirtyChange?: (isDirty: boolean) => void;
}

export function ProductsTab({ mode, onDirtyChange }: ProductsTabProps) {
  const isBuilderMode = mode === 'builder';

  // Context for products and pricing data persistence
  const { data, setProductsData, setPricingData } = useFormBuilder();
  const products = data.products.items;
  const pricingSections = data.pricing.sections;

  // AI-extracted product editing state
  const [aiEditDialogOpen, setAiEditDialogOpen] = useState(false);
  const [editingAiProduct, setEditingAiProduct] = useState<Product | null>(null);

  // Separate products by source
  const isAIExtractedProduct = useCallback((product: Product): boolean => {
    return !!(product.rawData?.source);
  }, []);
  const catalogProducts = products.filter(isAIExtractedProduct);
  const manualProducts = products.filter(p => !isAIExtractedProduct(p));
  const hasManualProducts = manualProducts.length > 0;
  const hasCatalogProducts = catalogProducts.length > 0;

  // ==================== Product CRUD ====================

  const addProduct = useCallback(() => {
    trackEvent('line_item_added', { method: 'manual' });
    const newProduct: Product = {
      id: Math.random().toString(36).substr(2, 9),
      name: '',
      quantity: 1,
      unit: 'ea',
      description: '',
    };
    setProductsData({ items: [...products, newProduct] });
    onDirtyChange?.(true);
  }, [products, setProductsData, onDirtyChange]);

  const updateProduct = useCallback((id: string, updates: Partial<Product>) => {
    const updatedProducts = products.map(product =>
      product.id === id ? { ...product, ...updates } : product
    );
    setProductsData({ items: updatedProducts });

    // Cascade updates to linked pricing line items
    const pricingUpdates: Partial<PricingLineItem> = {};
    if ('unitCost' in updates) pricingUpdates.unitCost = updates.unitCost || 0;
    if ('quantity' in updates) pricingUpdates.quantity = updates.quantity || 0;
    if ('name' in updates) pricingUpdates.name = updates.name || '';
    if ('discountPercent' in updates) {
      pricingUpdates.discountValue = updates.discountPercent || 0;
      pricingUpdates.discountType = 'percent';
    }
    if ('rawData' in updates && updates.rawData?.model !== undefined) {
      pricingUpdates.modelNumber = updates.rawData.model || undefined;
    }

    if (Object.keys(pricingUpdates).length > 0) {
      const updatedPricingSections = pricingSections.map(section => ({
        ...section,
        lineItems: section.lineItems.map(item =>
          item.sourceProductId === id ? { ...item, ...pricingUpdates } : item
        ),
      }));
      const hasLinkedItem = pricingSections.some(section =>
        section.lineItems.some(item => item.sourceProductId === id)
      );
      if (hasLinkedItem) {
        setPricingData({ ...data.pricing, sections: updatedPricingSections });
      }
    }
    onDirtyChange?.(true);
  }, [products, setProductsData, pricingSections, data.pricing, setPricingData, onDirtyChange]);

  const removeProduct = useCallback((id: string) => {
    setProductsData({ items: products.filter(product => product.id !== id) });
    const updatedPricingSections = pricingSections.map(section => ({
      ...section,
      lineItems: section.lineItems.filter(item => item.sourceProductId !== id),
    }));
    const hasChanges = pricingSections.some((section, i) => {
      const updatedSection = updatedPricingSections[i];
      return updatedSection && section.lineItems.length !== updatedSection.lineItems.length;
    });
    if (hasChanges) {
      setPricingData({ ...data.pricing, sections: updatedPricingSections });
      toast.info('Also removed linked pricing item(s)');
    }
    onDirtyChange?.(true);
  }, [products, setProductsData, pricingSections, data.pricing, setPricingData, onDirtyChange]);

  // ==================== Add to Pricing ====================

  const addToPricing = useCallback((product: Product, targetSectionId?: string) => {
    let updatedSections = [...pricingSections];
    let targetSection: PricingSection | undefined;
    if (targetSectionId) {
      targetSection = updatedSections.find(s => s.id === targetSectionId);
    }
    if (!targetSection) {
      targetSection = updatedSections.find(s => s.type === 'merchandise');
      if (!targetSection) {
        targetSection = {
          id: 'merchandise', name: 'Merchandise', type: 'merchandise',
          collapsed: false, lineItems: [],
        };
        updatedSections = [targetSection, ...updatedSections];
      }
    }
    // The section menu disables sections that already hold this product.
    if (targetSection.lineItems.some(item => item.sourceProductId === product.id)) return;
    const newLineItem = {
      id: `${Date.now()}`, name: product.name || 'Unnamed Product',
      modelNumber: product.rawData?.model || undefined,
      quantity: 1, sellRule: 'per_unit', unitCost: 0,
      markupValue: 0, markupType: 'percent' as const,
      isTaxable: false, sourceProductId: product.id,
      discountValue: 0, discountType: 'percent' as const,
    };
    updatedSections = updatedSections.map(s =>
      s.id === targetSection!.id ? { ...s, lineItems: [...s.lineItems, newLineItem] } : s
    );
    setPricingData({ ...data.pricing, sections: updatedSections });
    toast.success(`Added "${product.name || 'Product'}" to ${targetSection.name}`);
    onDirtyChange?.(true);
  }, [pricingSections, data.pricing, setPricingData, onDirtyChange]);

  // ==================== AI Edit ====================

  const handleEditAiProduct = useCallback((product: Product) => {
    setEditingAiProduct(product);
    setAiEditDialogOpen(true);
  }, []);

  const handleAiProductUpdate = useCallback((updatedProduct: ExtractedProduct) => {
    if (!editingAiProduct) return;
    const updatedProductData: Product = {
      ...editingAiProduct,
      name: updatedProduct.name, quantity: updatedProduct.quantity,
      unit: updatedProduct.unit, description: updatedProduct.description,
      rawData: updatedProduct.rawData, isConfigurable: updatedProduct.isConfigurable,
      options: updatedProduct.options, selectedConfiguration: updatedProduct.selectedConfiguration,
      pricing: updatedProduct.pricing,
    };
    const productRecord = updatedProductData as unknown as Record<string, unknown>;
    if (updatedProduct.frame) productRecord.frame = updatedProduct.frame;
    if (updatedProduct.closures) productRecord.closures = updatedProduct.closures;
    if (updatedProduct.seals) productRecord.seals = updatedProduct.seals;
    if (updatedProduct.track) productRecord.track = updatedProduct.track;
    if (updatedProduct.stacking) productRecord.stacking = updatedProduct.stacking;
    if (updatedProduct.performanceRatings) productRecord.performanceRatings = updatedProduct.performanceRatings;
    if (updatedProduct.appearance) productRecord.appearance = updatedProduct.appearance;
    if (updatedProduct.dimensions) productRecord.dimensions = updatedProduct.dimensions;

    setProductsData({ items: products.map(p => p.id === editingAiProduct.id ? updatedProductData : p) });
    setEditingAiProduct({ ...editingAiProduct, ...updatedProductData });
    onDirtyChange?.(true);
  }, [editingAiProduct, products, setProductsData, onDirtyChange]);

  const handleCloseAiEditDialog = useCallback(() => {
    setAiEditDialogOpen(false);
    setEditingAiProduct(null);
  }, []);

  // Input styling
  const inputClassName = TAB_INPUT_CLASS;

  // ==================== Builder Mode ====================

  if (isBuilderMode) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center text-gray-500">
          <Package className="w-12 h-12 mx-auto mb-3 text-gray-400" />
          <p className="text-lg font-medium">Products Tab</p>
          <p className="text-sm mt-1">Products are added when filling out proposals</p>
        </div>
      </div>
    );
  }

  // ==================== Filler Mode ====================

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={addProduct}
          className="text-gray-400 hover:text-coral hover:bg-coral/5 h-7 text-xs"
        >
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add Line Item
        </Button>
      </div>

      {hasManualProducts && (
        <LineItemsSection
          products={manualProducts}
          pricingSections={pricingSections}
          inputClassName={inputClassName}
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onRemoveProduct={removeProduct}
          onAddToPricing={addToPricing}
        />
      )}

      {hasCatalogProducts && (
        <CatalogProductsSection
          products={catalogProducts}
          onUpdateProduct={updateProduct}
          onRemoveProduct={removeProduct}
          onEditAiProduct={handleEditAiProduct}
        />
      )}

      {/* ==================== Dialogs ==================== */}

      {/* Edit dialog for any non-manual product — extracted, or picked from
          the product library before that was removed. */}
      <Dialog open={aiEditDialogOpen} onOpenChange={(open) => { if (!open) handleCloseAiEditDialog(); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PencilSimple className="w-5 h-5 text-purple-600" />
              Edit product
            </DialogTitle>
          </DialogHeader>
          {editingAiProduct && (() => {
            const aiProduct = editingAiProduct as unknown as Record<string, unknown>;
            return (
              <ExtractedProductEditor
                product={{
                  id: editingAiProduct.id,
                  name: editingAiProduct.name,
                  quantity: editingAiProduct.quantity || 1,
                  unit: editingAiProduct.unit || 'ea',
                  description: editingAiProduct.description,
                  isConfigurable: !!aiProduct.isConfigurable,
                  manufacturer: editingAiProduct.rawData?.manufacturer as string | undefined,
                  productDomain: editingAiProduct.rawData?.productDomain as string | undefined,
                  productLine: editingAiProduct.rawData?.productLine as string | undefined,
                  series: editingAiProduct.rawData?.series as string | undefined,
                  model: editingAiProduct.rawData?.model as string | undefined,
                  options: aiProduct.options as ExtractedProduct['options'],
                  selectedConfiguration: aiProduct.selectedConfiguration as Record<string, string>,
                  pricing: editingAiProduct.pricing,
                  dimensions: aiProduct.dimensions as ExtractedProduct['dimensions'],
                  frame: aiProduct.frame as ExtractedProduct['frame'],
                  closures: aiProduct.closures as ExtractedProduct['closures'],
                  seals: aiProduct.seals as ExtractedProduct['seals'],
                  track: aiProduct.track as ExtractedProduct['track'],
                  stacking: aiProduct.stacking as ExtractedProduct['stacking'],
                  performanceRatings: aiProduct.performanceRatings as ExtractedProduct['performanceRatings'],
                  appearance: aiProduct.appearance as ExtractedProduct['appearance'],
                  certifications: aiProduct.certifications as string[],
                  rawData: editingAiProduct.rawData,
                }}
                onChange={handleAiProductUpdate}
                isSelected={true}
                onToggleSelect={() => {}}
                onDelete={() => {
                  removeProduct(editingAiProduct.id);
                  handleCloseAiEditDialog();
                }}
              />
            );
          })()}
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t">
            <Button variant="outline" onClick={handleCloseAiEditDialog}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default ProductsTab;
