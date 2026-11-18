#!/usr/bin/env node
// Local only: creates a dev user, org, operable-wall proposal and proposal kit for the proposal engine.
// Usage: node scripts/proposal-kit-seed.mjs   (prints the login and ids as JSON)
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n').map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const url = env.API_URL;
if (!url || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error(`Refusing to seed a non-local Supabase (${url ?? 'unknown'}).`);
  process.exit(1);
}
const admin = createClient(url, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };

const proto = new URL('../prototypes/proposal-engine/', import.meta.url);
const email = 'engine-dev@example.test';
const password = 'engine-dev-password';

const existing = must(await admin.auth.admin.listUsers(), 'list users').users.find((u) => u.email === email);
const user = existing ?? must(await admin.auth.admin.createUser({ email, password, email_confirm: true }), 'create user').user;

// memberships.user_id references profiles, which the hosted signup flow creates; locally we make it.
must(await admin.from('profiles').upsert({ id: user.id, email }, { onConflict: 'id' }), 'profile');

const org = must(await admin.from('organizations').insert({
  name: 'Example Wall Systems', phone_number: '(555) 010-0000', company_address: '1 Commerce St, Springfield, NJ',
  website: 'example.com', proposal_engine_enabled: true,
}).select('id').single(), 'create org');
must(await admin.from('memberships').insert({ user_id: user.id, organization_id: org.id, role: 'Owner', status: 'Active' }), 'membership');

const wall = (id, name, width, height, panels, stc, model, finish) => ({
  id, name, quantity: 1, unit: 'each',
  rawData: {
    manufacturer: 'Kwik-Wall', series: '3000 Series', model, dimensions: { width, height, thickness: '4"' },
    performanceRatings: { stc }, appearance: { finish, trim: 'Trimless Design' },
    materials: { face: 'Steel Faced', core: '1/2" gypsum' }, seals: { bottom: 'Retractable Seals' },
    track: { type: 'Aluminum Track System' }, stacking: { configuration: 'Bi-Fold' }, panelCount: panels,
  },
});
const formData = {
  info: {
    projectName: 'Library Renovation', proposalDate: '2025-06-25', validUntil: '2025-08-24', contactName: 'Sam Lee',
    clientName: 'Pat Rivera', clientCompany: 'Example Builders', clientAddress: '10 Main St\nSpringfield, NJ 07081',
    jobLocation: '200 Elm Ave, Springfield, NJ', isUnion: false, isPrevailingWage: false,
  },
  products: { items: [
    wall('wall-a', 'Wall A', `48'-2"`, `10'-0"`, 12, 56, 'Model 3030GL', 'Unfinished Rift Cut White Oak Veneer'),
    wall('wall-b', 'Wall B', `32'-0"`, `9'-0"`, 8, 56, 'Model 3020', 'Vinyl Fabric'),
  ] },
  pricing: {
    sections: [
      { id: 'sec-walls', name: 'Walls, furnished and installed', type: 'material', collapsed: false, lineItems: [
        { id: 'l1', name: 'Wall A', quantity: 1, sourceProductId: 'wall-a', sellPrice: 55524 },
        { id: 'l2', name: 'Wall B', quantity: 1, sourceProductId: 'wall-b', sellPrice: 38750 },
      ] },
      { id: 'sec-freight', name: 'Estimated Inbound Freight + Local Delivery', type: 'freight', collapsed: false, lineItems: [
        { id: 'l3', name: 'Freight', quantity: 1, sellPrice: 6100 },
      ] },
    ],
    salesTaxPercent: 0,
    summary: { totalCost: 0, subtotal: 100374, grossProfit: 0, grossProfitPercent: 0, totalTax: 0, grandTotal: 100374 },
  },
  leadTimes: { sections: [{ id: 'lt', name: 'Schedule', collapsed: false, phases: [
    { id: 'track-delivery', phaseName: 'Track delivery after shop drawing approval', duration: '1-2', durationUnit: 'weeks', estCompletionDate: '' },
    { id: 'panel-delivery', phaseName: 'Panel delivery', duration: '3-4', durationUnit: 'weeks', estCompletionDate: '' },
    { id: 'track-install', phaseName: 'Track installation', duration: '3-4', durationUnit: 'days', estCompletionDate: '' },
    { id: 'panel-install', phaseName: 'Panel installation', duration: '1', durationUnit: 'days', estCompletionDate: '' },
  ] }] },
  miscellaneous: { fields: [{ id: 'dropoff', label: 'Drop-off location', value: 'Roof' }], notes: '' },
};
const proposal = must(await admin.from('proposals').insert({
  organization_id: org.id, proposal_number: `DEV-${Date.now() % 100000}`, form_data: formData,
  project_name: 'Library Renovation', client_name: 'Pat Rivera', status: 'Draft', created_by: user.id,
}).select('id, proposal_number').single(), 'create proposal');

const lockedSrc = readFileSync(new URL('locked.html', proto), 'utf8');
// The prototype kept these in its own `terms` data; the engine's view has no `terms`, so map or fix them here.
const TERMS = { laborType: '{{info.isUnion}}', wageRates: '{{info.isPrevailingWage}}', dropOff: 'Roof', paymentShopDrawings: '33%', paymentTrackInstall: '33%' };
const locked = Object.fromEntries([...lockedSrc.matchAll(/<template id="(\w+)">([\s\S]*?)<\/template>/g)]
  .map((m) => [m[1], m[2].trim().replace(/\{\{terms\.(\w+)\}\}/g, (all, k) => TERMS[k] ?? all)]));
must(await admin.from('proposal_kits').upsert({
  organization_id: org.id, rules_md: readFileSync(new URL('RULES.md', proto), 'utf8'), locked_blocks: locked,
}, { onConflict: 'organization_id' }), 'kit');

const samplesDir = new URL('samples/', proto);
for (const f of readdirSync(samplesDir).filter((n) => !n.startsWith('.'))) {
  const mime = f.endsWith('.pdf') ? 'application/pdf' : 'text/plain';
  const path = `${org.id}/${f}`;
  must(await admin.storage.from('proposal-kit-samples').upload(path, readFileSync(new URL(f, samplesDir)), { contentType: mime, upsert: true }), `upload ${f}`);
  must(await admin.from('proposal_kit_samples').insert({ organization_id: org.id, storage_path: path, filename: f, mime }), `sample row ${f}`);
}

console.log(JSON.stringify({ email, password, orgId: org.id, proposalId: proposal.id, proposalNumber: proposal.proposal_number }, null, 2));
