// Landing page product images: the real app on made-up data. Every backend call is answered here, so no database is read.
// Usage: start the dev server on local Supabase (npm run dev:local), then
//   npx vite-node scripts/landing-shots.ts [http://localhost:8092]
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { price } from '@shared/bid/pricing.ts';
import { fmtCents } from '@shared/bid/money.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';
import type { PricingOp } from '@shared/bid/types.ts';

const base = process.argv[2] ?? 'http://localhost:8092';
const out = 'public/images/landing';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = id(1), ORG = id(2), BID = id(3), VAR = id(4), DOC = id(5), ATT = id(6), V1 = id(7), V2 = id(12);
const at = (min: number) => new Date(Date.UTC(2026, 11, 8, 14, min)).toISOString();

const items: [string, string, string[], number, string, number, string][] = [
  ['NP-5200', 'Operable partition, paired panels', ["48'-0\" × 10'-0\"", 'STC 52', 'Vinyl, Dove Gray'], 1, 'ea', 3864000, 'product'],
  ['NP-PD36', 'Pass door in panel', ["3'-0\" × 7'-0\"", 'Lever hardware'], 1, 'ea', 248000, 'product'],
  ['NP-TRK2', 'Suspension track', ['Aluminum, clear anodized'], 62, 'lf', 5400, 'product'],
  ['NP-PKT', 'Pocket door', ['Matching vinyl'], 2, 'ea', 167500, 'product'],
  ['NP-SEAL', 'Bottom seals, retractable', ['Quarter-turn handle'], 12, 'ea', 9500, 'product'],
  ['NP-MKR', 'Marker surface panels', ['Magnetic, white'], 4, 'ea', 41200, 'product'],
];
const lines = items.map(([part_number, description, options, quantity, unit, net, category], i) => ({
  id: id(100 + i), proposal_id: BID, organization_id: ORG, variation_id: VAR, source_document_id: DOC, manufacturer: 'Northfield Partitions',
  part_number, description, options, tag: null, product_type: null, spec_section: null, quantity, unit, list_unit_cents: null, discount_pct: null,
  net_unit_cents: net, net_ext_cents: net * quantity, category, status: 'ok', removed_at: null, created_at: at(1), line_no: i + 1, confidence: 1, source: {},
}));
const variations = [{ id: VAR, proposal_id: BID, organization_id: ORG, name: 'Vinyl panels', sort: 0, status: 'active', created_at: at(0) }];
const snapshot = snapshotFrom(variations, lines);
const ops1: PricingOp[] = [
  { type: 'markup_pct', scope: { kind: 'all_product' }, pct: 30 },
  { type: 'labor', crew: 4, ratePerDayCents: 38000, days: 3, markupPct: 25 },
];
const ops2: PricingOp[] = [...ops1, { type: 'freight', costCents: 145000, sellCents: 180000 }];
const [p1, p2] = [price(snapshot, ops1), price(snapshot, ops2)];
const message = (n: number, role: string, content: string, extra = {}) =>
  ({ id: id(200 + n), proposal_id: BID, organization_id: ORG, role, content, state: null, version_id: null, variation_id: null, proposed_totals: null, base_version_id: null, then_wording: null, created_at: at(2 + n), ...extra });

const sell = p2.variations[0]!.sellCents;
// The finished proposal beside the chat.
const documentHtml = `<header data-block="header"><p style="font-size:15pt;font-weight:700;margin:0;color:#2A2828">Example Wall Systems</p>
<p style="margin:2pt 0 18pt;color:#6F6863">4100 Commerce Blvd, Tampa, FL 33609</p></header>
<section data-block="intro"><h1 style="font-size:20pt;margin:0 0 4pt">Harbor Point Conference Center</h1>
<p style="margin:0 0 14pt;color:#6F6863">Proposal 1042, prepared for Dana Ortiz, Keystone Builders</p>
<p>Dana, thank you for including us on Harbor Point. We will furnish and install one operable partition dividing Conference Rooms A and B, with a pass door and a matching pocket door at each end.</p></section>
<section data-block="price"><h2 style="font-size:13pt;margin:16pt 0 6pt">Price</h2><p style="font-size:16pt;font-weight:700;margin:0">${fmtCents(sell)}</p><p>Half is due with your signed approval and the rest when the walls are working.</p></section>
<section data-block="scope"><h2 style="font-size:13pt;margin:16pt 0 6pt">What's included</h2><table><tbody>${lines.map(l => `<tr style="border-bottom:1px solid #E8E1D7"><td style="padding:6pt 0"><b>${l.description}</b><br>${l.options.join(', ')}</td><td style="padding:6pt 0;width:70pt">${l.quantity} ${l.unit}</td></tr>`).join('')}</tbody></table>
<p>Delivery to the site and installation by our own crew are included.</p></section>`;

const organization = { id: ORG, name: 'Example Wall Systems', org_prefix: 'EXA', phone_number: '(813) 555-0142', company_address: '4100 Commerce Blvd, Tampa, FL 33609', logo_data: null, created_at: at(0), updated_at: at(0) };
const member = { id: id(8), user_id: USER, organization_id: ORG, role: 'Owner', status: 'Active', joined_at: at(0), organization };
const version = (vid: string, number: number, ops: PricingOp[], totals: unknown) =>
  ({ id: vid, proposal_id: BID, organization_id: ORG, number, parent_id: number > 1 ? V1 : null, snapshot, ops, totals, diff: ['First version'], created_by: USER, created_at: at(4) });

function tables(): Record<string, unknown[]> {
  return {
    profiles: [{ id: USER, full_name: 'Sam Rivera', email: 'sam@example.test', is_super_admin: false, avatar_url: null, onboarding_completed: true }],
    memberships: [member],
    organizations: [organization],
    subscriptions: [{ id: id(9), organization_id: ORG, stripe_subscription_status: 'active', status: 'active', trial_end: null, has_payment_method: true, current_period_end: '2030-01-01T00:00:00Z' }],
    proposals: [{ id: BID, organization_id: ORG, proposal_number: '1042', project_name: 'Harbor Point Conference Center', flow: 'quote', status: 'Draft', client_name: 'Dana Ortiz', client_company: 'Keystone Builders', current_version_id: V2, won_variation_id: null, total_value: sell / 100, is_complete: true, created_by: USER, created_at: at(0), updated_at: at(5) }],
    proposal_variations: variations,
    proposal_files: [{ id: DOC, proposal_id: BID, organization_id: ORG, variation_id: VAR, attachment_id: ATT, kind: 'quote', status: 'ready', error: null, check_result: { ok: true, flags: [] }, created_at: at(1) }],
    attachments: [{ id: ATT, file_name: 'Northfield quote 88213.pdf' }],
    proposal_lines: lines,
    proposal_versions: [version(V2, 2, ops2, p2), version(V1, 1, ops1, p1)],
    proposal_messages: [
      message(0, 'user', '30% on product. 4 installers for 3 days at $380 a day, 25% on labor.'),
      message(1, 'assistant', 'Done: 30% on product, plus a 4-person crew for 3 days.', { state: 'applied', version_id: V1, variation_id: VAR, proposed_totals: p1 }),
      message(2, 'user', 'Freight costs us $1,450. Charge $1,800.'),
      message(3, 'assistant', 'Added freight at $1,800.', { state: 'applied', version_id: V2, variation_id: VAR, proposed_totals: p2, base_version_id: V1 }),
    ],
    proposal_kits: [{ id: id(10), organization_id: ORG }],
    proposal_renders: [{ id: id(11), variation_id: VAR, proposal_version_id: V2, template_html: documentHtml, view_snapshot: { company: { logo: '' }, pricing: {}, locked: {} } }],
  };
}

// Won jobs on the board.
const COLUMNS = ['Won', 'Awaiting Delivery', 'Installing', 'Ready to Bill'];
const JOBS: [name: string, client: string, company: string, place: string, column: number, priority: string | null, due: string][] = [
  ['Riverside High School', 'Morgan Lee', 'Riverside Schools', 'Tampa, FL', 1, 'High', '2026-12-18'],
  ['Grand Oak Ballroom', 'Alex Kim', 'Grand Oak Hotel', 'Orlando, FL', 1, null, '2027-01-08'],
  ['Northgate Offices', 'Jamie Cruz', 'Summit Builders', 'Lakeland, FL', 1, null, '2027-01-15'],
  ['First Street Church', 'Pat Nolan', 'First Street Church', 'St. Petersburg, FL', 2, 'Highest', '2026-12-11'],
  ['Bayview Library', 'Robin Shaw', 'Keystone Builders', 'Clearwater, FL', 2, null, '2026-12-14'],
  ['Summit Hotel', 'Casey Ward', 'Summit Group', 'Sarasota, FL', 0, null, '2027-02-02'],
  ['Palm Court Offices', 'Quinn Diaz', 'Palm Court LLC', 'Brandon, FL', 0, null, '2027-02-12'],
  ['Cedar Hall Events', 'Reese Ford', 'Cedar Hall', 'Ocala, FL', 2, null, '2026-12-22'],
  ['Union Street Gym', 'Taylor Reed', 'Union Street Fitness', 'Dunedin, FL', 3, null, '2026-12-02'],
  ['Lakeside Clinic', 'Drew Patel', 'Lakeside Health', 'Winter Haven, FL', 3, null, '2026-12-04'],
];
const projects = JOBS.map(([project_name, client_name, client_company, job_location, column, priority, completion_date], i) => ({
  id: id(400 + i), organization_id: ORG, workflow_status: COLUMNS[column], board_order: i, priority, completion_date, created_at: at(0), updated_at: at(0),
  proposals: { id: id(450 + i), proposal_number: String(1020 + i), project_name, client_name, client_company, job_location, status: 'Won', is_main_version: true, total_value: 48000, form_data: {} },
}));
const company = {
  ...tables(), projects,
  project_workflow_columns: COLUMNS.map((name, i) => ({ id: id(420 + i), organization_id: ORG, name, color: ['#94A3B8', '#3B82F6', '#F59E0B', '#10B981'][i], column_order: i, is_default: true })),
};

// A year of proposals behind the analytics: five a month, January to December.
const history = Array.from({ length: 60 }, (_, i) => {
  const month = Math.floor(i / 5), now = month === 11;
  const day = (d: number) => new Date(2026, month, d, 10).toISOString();
  const total = 22000 + ((i * 7919) % 46) * 1000 + month * 1500 + (now ? 18000 : 0);
  const status = (now ? ['Won', 'Won', 'Won', 'Rejected', 'Submitted'] : ['Won', 'Rejected', 'Won', i % 2 ? 'Won' : 'Rejected', 'Rejected'])[i % 5]!;
  return {
    id: id(500 + i), organization_id: ORG, proposal_number: String(960 + i), project_name: `Job ${i + 1}`, flow: null, status, is_main_version: true, version_number: 1, total_value: total,
    created_at: day(now ? 2 : 3), submitted_at: day(now ? 3 : 8), won_at: status === 'Won' ? day(now ? 7 : 20) : null, rejected_at: status === 'Rejected' ? day(now ? 7 : 22) : null,
    updated_at: day(3), form_data: { pricing: { summary: { grossProfit: Math.round(total * 0.24) } } },
  };
});

const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'sam@example.test', email_confirmed_at: at(0), app_metadata: {}, user_metadata: { full_name: 'Sam Rivera' }, created_at: at(0) };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = 4102444800;
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER, exp, role: 'authenticated' })}.${b64('x')}`, refresh_token: 'x', token_type: 'bearer', expires_in: 99999999, expires_at: exp, user };

async function open(page: Page, path: string, data: Record<string, unknown[]>) {
  // Only the dev server and its fonts are reachable; every backend call is answered from `data`.
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(base).origin || /(^|\.)(googleapis|gstatic)\.com$/.test(url.hostname) || url.protocol === 'data:') return route.continue();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: user, headers: cors });
    const table = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    if (!table) return url.pathname.startsWith('/rest/v1/rpc/') ? route.fulfill({ json: null, headers: cors }) : route.abort();
    const rows = data[table] ?? [];
    const one = req.headers()['accept']?.includes('vnd.pgrst.object');
    if (one && !rows.length) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' }, headers: cors });
    return route.fulfill({ json: one ? rows[0] : rows, headers: { ...cors, 'content-range': `0-${rows.length}/${rows.length}` } });
  });
  // Tuesday morning, so the greeting doesn't depend on when this runs.
  await page.clock.setFixedTime(new Date('2026-12-08T09:12:00'));
  const chats = [['Which proposals are due this week?', 0], ['Draft a follow-up to Keystone Builders', 0], ['What is our win rate this quarter?', 1], ['Which projects are running late?', 1], ['Who is installing at Riverside?', 4]]
    .map(([title, days], i) => ({ id: id(300 + i), title, at: new Date('2026-12-08T08:30:00').getTime() - Number(days) * 864e5 - i * 6e4, turns: [] }));
  await page.addInitScript(([s, recent, key, saved]) => {
    localStorage.setItem(key!, saved!);
    localStorage.setItem('sb-auth-token', s!);
    localStorage.setItem('theme', 'light');
    localStorage.setItem('qwohter:recent', recent!);
    document.cookie = 'sidebar:mode=expanded; path=/';
  }, [JSON.stringify(session), JSON.stringify([
    ['1042 Harbor Point Conference Center', 'Proposal'], ['Riverside High School', 'Project'], ['1039 Grand Oak Ballroom', 'Proposal'], ['First Street Church', 'Project'],
  ].map(([title, kind], i) => ({ href: `/x/${i}`, title, kind, at: 0 }))), `qwohter:chats:${ORG}`, JSON.stringify(chats)] as const);
  await page.goto(base + path, { waitUntil: 'load' });
  await page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' });
}

const browser = await chromium.launch();
// Saved at the end: writing into public/ makes Vite reload the page the next shot is waiting on.
const shots = new Map<string, Buffer>();
async function shot(name: string, path: string, data: Record<string, unknown[]>, size: { width: number; height: number }, ready: string, act?: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce' });
  page.on('pageerror', e => console.error(`${name}: ${e.message}`));
  await open(page, path, data);
  try { await page.getByText(ready).first().waitFor({ timeout: 20000 }); }
  catch (e) { await page.screenshot({ path: `${process.env.TMPDIR ?? '/tmp'}/${name}-failed.png` }); throw e; }
  await act?.(page);
  await page.waitForTimeout(1500);
  // WebP keeps these a fraction of the PNG's size; Chromium encodes it, so no image library is needed.
  const png = (await page.screenshot()).toString('base64');
  const tool = await browser.newPage();
  const webp = await tool.evaluate(async src => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.9).split(',')[1]!;
  }, png);
  shots.set(name, Buffer.from(webp, 'base64'));
  await page.close();
  await tool.close();
}

// One width for all, so the app is drawn to the same scale in every picture.
const desktop = { width: 1440, height: 850 };
await shot('app-dashboard', '/dashboard', tables(), { ...desktop, height: 760 }, 'What are we quoting today?');
await shot('app-quoting', `/bids/${BID}`, tables(), desktop, 'Applied as version 2');
await shot('app-projects', '/project-board', company, desktop, 'Riverside High School');
await shot('app-analytics', '/analytics', { ...company, proposals: history }, desktop, 'Win Rate', async page => {
  for (const n of [0, 1]) {
    await page.getByRole('combobox').nth(n).click();
    await page.getByRole('option', { name: 'Year' }).click();
  }
  // No focus ring or chart tooltip in the picture.
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
});
await browser.close();
for (const [name, file] of shots) {
  writeFileSync(`${out}/${name}.webp`, file);
  console.log(`${out}/${name}.webp ${Math.round(file.length / 1024)} KB`);
}
