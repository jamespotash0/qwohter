// A saved operable-wall proposal in the real form_data shape. Names are invented.

const wall = (id: string, name: string, width: string, height: string, panels: number, stc: number, model: string) => ({
  id, name, quantity: 1, unit: 'each',
  rawData: {
    manufacturer: 'Kwik-Wall', series: '3000 Series', model,
    dimensions: { width, height, thickness: '4"' },
    performanceRatings: { stc },
    appearance: { finish: 'Unfinished Rift Cut White Oak Veneer', color: null, trim: 'Trimless Design' },
    materials: { face: 'Steel Faced', core: '1/2" gypsum' },
    seals: { top: null, bottom: 'Retractable Seals', perimeter: null },
    track: { type: 'Aluminum Track System' },
    stacking: { configuration: 'Bi-Fold' },
    panelCount: panels,
  },
});

export const proposalRow = () => ({
  proposal_number: '15565 LS',
  form_data: {
    info: {
      projectName: 'Library Renovation', proposalDate: '2025-06-25', validUntil: '2025-08-24',
      clientName: 'Pat Rivera', clientCompany: 'Example Builders', clientAddress: '10 Main St\nSpringfield, NJ 07081',
      jobLocation: '200 Elm Ave, Springfield, NJ', contactName: 'Sam Lee', isUnion: false, isPrevailingWage: false,
    },
    products: {
      items: [
        wall('prod-a1', 'Wall A', `48'-2"`, `10'-0"`, 12, 56, 'Model 3030GL'),
        wall('prod.b2', 'Wall B', `32'-0"`, `9'-0"`, 8, 56, 'Model 3020'),
        wall('prod-c3', 'Wall C', `24'-6"`, `10'-0"`, 6, 56, 'Model 3030GL'),
      ],
    },
    pricing: {
      sections: [
        { id: 'sec-mat', name: 'Material', type: 'material', collapsed: false, lineItems: [
          { id: 'l1', name: 'Wall A material', quantity: 1, sourceProductId: 'prod-a1', sellPrice: 40000 },
          { id: 'l2', name: 'Wall B material', quantity: 1, sourceProductId: 'prod.b2', sellPrice: 30000 },
          { id: 'l3', name: 'Wall C material', quantity: 1, sourceProductId: 'prod-c3', sellPrice: 25000 },
        ] },
        { id: 'sec-lab', name: 'Installation', type: 'labor', collapsed: false, lineItems: [
          { id: 'l4', name: 'Wall A install', quantity: 1, sourceProductId: 'prod-a1', sellPrice: 15524 },
          { id: 'l5', name: 'Freight', quantity: 1, sellPrice: 6100 },
        ] },
      ],
      salesTaxPercent: 0,
      summary: { totalCost: 90000, subtotal: 116624, grossProfit: 26624, grossProfitPercent: 22.8, totalTax: 0, grandTotal: 116624 },
    },
    leadTimes: {
      sections: [{ id: 'lt1', name: 'Schedule', collapsed: false, phases: [
        { id: 'ph-track', phaseName: 'Track delivery', duration: '1-2', durationUnit: 'weeks', estCompletionDate: '' },
        { id: 'ph-panel-install', phaseName: 'Panel installation', duration: '1', durationUnit: 'days', estCompletionDate: '' },
      ] }],
    },
    miscellaneous: { fields: [{ id: 'm1', label: 'Drop-off', value: 'Roof' }], notes: '' },
  },
});

export const orgRow = () => ({
  name: 'Example Wall Systems', phone_number: '(555) 010-0000', fax_number: '', company_address: '1 Commerce St',
  website: 'example.com', logo_data: 'data:image/png;base64,AAAA',
});
