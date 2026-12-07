// Test companies, quotes and images for verify-send-and-sign.mjs. Local Supabase only; everything made here is deleted by cleanup().
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

export function localEnv() {
  const status = Object.fromEntries(execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n').map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const env = { url: status.API_URL?.replace(/\/$/, ''), anonKey: status.ANON_KEY, serviceKey: status.SERVICE_ROLE_KEY };
  // FUNCTIONS_URL: another local server's functions, e.g. a second worktree's, against the same database.
  env.functions = process.env.FUNCTIONS_URL ?? `${env.url}/functions/v1`;
  if (![env.url, env.functions.replace('/functions/v1', '')].every((u) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u ?? ''))) throw new Error(`Refusing to test against a non-local Supabase (${env.url}).`);
  return env;
}

// Saving any function file restarts the local functions server (the gateway answers 502 for a moment), and a busy
// local machine times out storage's database connection. Neither is a result of what is tested.
const PASSING = /upstream server|connection to the database timed out/;
export async function steadyFetch(input, init) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(input, init);
    const text = res.status < 500 ? '' : await res.clone().text();
    if (attempt === 20 || !PASSING.test(text)) return res;
    // Printed, so a function that keeps crashing can't pass for a restart.
    console.log(`retry ${attempt + 1}: ${res.status} from ${String(input?.url ?? input).replace(/\?.*/, '')}: ${text.slice(0, 120)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/**
 * Stops the run unless the functions server has no email key. signature-reminders says so without sending anything;
 * with a key it would email every due reminder, so it is only asked while there are none to send.
 */
export async function requireNoEmailKey(env, admin) {
  const { count, error } = await admin.from('proposal_signing_tokens').select('id', { count: 'exact', head: true }).not('reminder_config', 'is', null).in('status', ['Pending', 'Viewed']);
  if (error || count) throw new Error(`Not started: ${error ? error.message : `${count} local links have reminders, so asking the server about its email key could send them`}.`);
  const res = await steadyFetch(`${env.functions}/signature-reminders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const answer = await res.json().catch(() => null);
  if (answer?.reason !== 'No email service') throw new Error('Not started: the functions server may have an email key. Serve the functions without RESEND_API_KEY.');
}

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

/** A small RGB PNG on white, like the signing page's canvas makes. */
export function png(width, height, kind) {
  const ink = {
    signature: (x, y) => x > 20 && x < width - 20 && Math.abs(y - height / 2 - Math.sin(x / 9) * (34 - x / 14)) < 3,
    logo: (x, y) => (x + y) % 40 < 20,
    square: (x, y) => x > 8 && y > 8,
  }[kind];
  const raw = Buffer.alloc((width * 3 + 1) * height, 255);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) if (ink(x, y)) raw.set([20, 40, 120], y * (width * 3 + 1) + 1 + x * 3);
  }
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); return Buffer.concat([u32(data.length), body, u32(crc(body))]); };
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.concat([u32(width), u32(height), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A dealer and a colleague in one company, and an outsider in another. Refuses to start if the server could email anyone. */
export async function testCompany(env) {
  const options = { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: steadyFetch } };
  const admin = createClient(env.url, env.serviceKey, options);
  await requireNoEmailKey(env, admin);
  const run = randomUUID().slice(0, 8);
  const users = [], orgs = [];
  const person = async (role, joins) => {
    const email = `send-${role}-${run}@example.test`, password = `Local-${randomUUID()}`;
    const { user } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
    users.push(user.id);
    must(await admin.from('profiles').upsert({ id: user.id, email, full_name: role }, { onConflict: 'id' }));
    const org = joins ?? must(await admin.from('organizations').insert({ name: `Send Test ${role} ${run}`, org_prefix: 'SND' }).select('id, name').single());
    if (!joins) orgs.push(org.id);
    must(await admin.from('memberships').insert({ user_id: user.id, organization_id: org.id, role: 'Member', status: 'Active' }));
    const client = createClient(env.url, env.anonKey, options);
    const { session } = must(await client.auth.signInWithPassword({ email, password }));
    return { id: user.id, token: session.access_token, client, org };
  };

  async function cleanup() {
    for (const id of orgs) {
      for (const bucket of ['proposal-documents', 'organization-logos']) {
        const walk = async (dir) => {
          for (const f of must(await admin.storage.from(bucket).list(dir, { limit: 1000 }))) {
            if (f.id) must(await admin.storage.from(bucket).remove([`${dir}/${f.name}`])); else await walk(`${dir}/${f.name}`);
          }
        };
        await walk(id);
      }
      const ids = must(await admin.from('proposals').select('id').eq('organization_id', id)).map((p) => p.id);
      // Its reference to the organization has no cascade.
      must(await admin.from('proposal_status_transitions').delete().eq('organization_id', id));
      for (const p of ids) must(await admin.from('proposals').delete().eq('id', p));
      must(await admin.from('proposal_status_transitions').delete().eq('organization_id', id));
      must(await admin.from('organizations').delete().eq('id', id));
    }
    for (const id of users) must(await admin.auth.admin.deleteUser(id));
  }

  try {
    const dealer = await person('dealer'), outsider = await person('outsider');
    // A second member, because one person can only send 20 an hour.
    const colleague = await person('colleague', dealer.org);
    const org = { ...dealer.org, logoRef: '' };
    org.setLogo = async (kind) => {
      const path = `${org.id}/${kind}.png`;
      must(await admin.storage.from('organization-logos').upload(path, png(160, 60, kind), { contentType: 'image/png', upsert: true }));
      must(await admin.from('organizations').update({ logo_data: { logo_url: path } }).eq('id', org.id));
    };
    await org.setLogo('logo');
    return { admin, dealer, colleague, outsider, anon: createClient(env.url, env.anonKey, options), org, cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}

const TEMPLATE = `<style data-block="styles">td{padding:4px;border-bottom:1px solid #ccc}</style>
<header data-block="intro"><img src="{{company.logo}}" alt="{{company.name}}"><h1>Proposal {{proposal.number}}</h1><p>{{info.projectName}}, {{proposal.date}}</p></header>
<section data-block="items"><table><thead><tr><th>{{label.item}}</th><th>{{label.quantity}}</th><th data-if="pricing.itemPrices">{{label.price}}</th></tr></thead><tbody><tr data-each="items"><td>{{item.name}}</td><td>{{item.quantity}}</td><td data-if="pricing.itemPrices">{{item.price}}</td></tr></tbody></table></section>
<section data-block="pricing"><table><tbody><tr data-each="pricing"><td>{{row.label}}</td><td>{{row.amount}}</td></tr></tbody></table></section>
<section data-block="closing">{{block:terms}}</section>`;

const ONE = '<p>By signing you accept this proposal and its terms.</p><p>Signature: ________________ Date: ________</p><p>Thank you for your business.</p>';
/** `above`: the words that must sit right over the signature. */
export const closingCases = [
  { key: 'one', name: 'one line', html: ONE, above: /^Accepted for Hartwell Builders$/ },
  { key: 'none', name: 'no signature line', html: '<p>Prices hold for 30 days.</p>', above: /^Accepted for Hartwell Builders$/ },
  { key: 'both', name: "a dealer's and a customer's line", html: '<p>Dealer</p><p>Signature: ________________ Date: ________</p><p>Customer</p><p>Signature: ________________ Date: ________</p>', above: /^Accepted for Hartwell Builders$/ },
  { key: 'names', name: 'its own "Printed name" line', html: '<p>Printed name: ________________</p><p>Signature: ________________</p><p>Printed name: ________________</p>', above: /^Accepted for Hartwell Builders$/ },
  { key: 'long', name: 'one line after 120 products', html: ONE, lines: 120, above: /^Accepted for Hartwell Builders$/ },
];

/** Priced quotes with two variations and a saved document for each, written the way the engine saves them. */
export async function quoteMaker(env, { admin, org, dealer }) {
  const { createServer } = await import('vite');
  const root = new URL('../..', import.meta.url).pathname;
  const vite = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' });
  const load = (file) => vite.ssrLoadModule(`/supabase/functions/_shared/${file}`);
  const [{ price }, { snapshotFrom }, { fmtCents }, { buildQuoteView }, { logoFrom }] =
    await Promise.all(['bid/pricing.ts', 'bid/snapshot.ts', 'bid/money.ts', 'proposal-engine/quote-view.ts', 'proposal-engine/logo.ts'].map(load));
  await vite.close();
  const logo = (await logoFrom(new Uint8Array(png(160, 60, 'logo')))).ref;
  const own = { organization_id: org.id };

  return async ({ number, closing = ONE, lines: count = 3 }) => {
    const q = { closing };
    const proposal = must(await admin.from('proposals').insert({ ...own, proposal_number: number, project_name: 'Lobby & Hall', flow: 'quote', created_by: dealer.id, status: 'Draft', is_complete: true }).select('*').single());
    q.id = proposal.id;
    const variations = must(await admin.from('proposal_variations').insert([{ ...own, proposal_id: q.id, name: 'Base', sort: 0 }, { ...own, proposal_id: q.id, name: 'Upgrade', sort: 1 }]).select('*')).sort((a, b) => a.sort - b.sort);
    q.variations = variations.map((v) => v.id);
    q.lines = must(await admin.from('proposal_lines').insert(q.variations.flatMap((variation_id, v) => Array.from({ length: count }, (_, i) => ({
      ...own, proposal_id: q.id, variation_id, manufacturer: 'Northgate', part_number: `NG-${v}${i}`, description: `Operable wall ${v + 1}-${i + 1}`,
      quantity: 1, unit: 'EA', net_unit_cents: 123457 + i * 1111 + v * 50000, net_ext_cents: 123457 + i * 1111 + v * 50000, category: 'product', status: 'ok', line_no: i + 1,
    })))).select('*'));
    const snapshot = snapshotFrom(variations, q.lines);
    q.costTexts = q.lines.map((l) => fmtCents(l.net_ext_cents));

    let versionNumber = 0, renderNumber = 0, version;
    const save = async (variationId, note = '') => {
      const view = buildQuoteView({
        proposal, client: { name: 'Jane Hartwell', company: 'Hartwell Builders' }, version, variationId, terms: {}, today: new Date().toISOString().slice(0, 10),
        org: { name: org.name, logo_data: logo },
      });
      return must(await admin.from('proposal_renders').insert({
        ...own, proposal_id: q.id, version: ++renderNumber, template_html: TEMPLATE, view_snapshot: { ...view, locked: { terms: q.closing + note } }, source: 'draft', variation_id: variationId, proposal_version_id: version.id,
      }).select('id').single()).id;
    };
    q.reprice = async (pct) => {
      const ops = [{ type: 'markup_pct', scope: { kind: 'all_product' }, pct }, { type: 'tax', pct: 7 }];
      const totals = price(snapshot, ops);
      version = must(await admin.from('proposal_versions').insert({ ...own, proposal_id: q.id, number: ++versionNumber, snapshot, ops, totals }).select('*').single());
      must(await admin.from('proposals').update({ current_version_id: version.id }).eq('id', q.id));
      q.oldVersionId = q.versionId;
      q.versionId = version.id;
      q.totals = totals.variations.map((v) => v.sellCents);
      q.totalsText = q.totals.map(fmtCents);
      q.renders = [await save(q.variations[0]), await save(q.variations[1])];
    };
    q.reword = () => save(q.variations[0], '<p>Reworded.</p>');
    await q.reprice(30);
    return q;
  };
}

/** Each page's text runs with their positions. */
export async function pagesOf(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    pages.push(items.filter((i) => 'str' in i).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], width: i.width })));
  }
  await pdf.destroy();
  return pages;
}
