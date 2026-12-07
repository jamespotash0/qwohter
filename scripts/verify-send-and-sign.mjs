// Local end-to-end check of sending and signing: real edge functions, database, storage and PDF renderer; no AI, no email.
// Needs `supabase functions serve` WITHOUT a RESEND_API_KEY (it stops if it finds one), and scripts/render-pdf-local.mjs. See docs/guides/LOCAL_DEV.md.
// Usage: [DOCKER_CONTEXT=colima] node scripts/verify-send-and-sign.mjs [folder for the PDFs]
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { closingCases, localEnv, pagesOf, png, quoteMaker, steadyFetch, testCompany } from './lib/send-and-sign-fixtures.mjs';

const env = localEnv();
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const { admin, dealer, colleague, outsider, anon, org, cleanup } = await testCompany(env);
const BUCKET = 'proposal-documents';
const SIGNATURE = `data:image/png;base64,${png(360, 120, 'signature').toString('base64')}`;

const post = (fn, body, token) => steadyFetch(`${env.functions}/${fn}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.anonKey, ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body),
});
const call = async (fn, body, token) => {
  const res = await post(fn, body, token);
  return { status: res.status, body: await res.json() };
};
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const row = async (table, id) => must(await admin.from(table).select('*').eq('id', id).single());
const rows = async (table, proposalId) => must(await admin.from(table).select('*').eq('proposal_id', proposalId).order('created_at'));
const files = async (proposalId) => must(await admin.storage.from(BUCKET).list(`${org.id}/proposals/${proposalId}`)).map((f) => f.name);
const download = async (path, client = admin) => { const { data, error } = await client.storage.from(BUCKET).download(path); return error ? null : Buffer.from(await data.arrayBuffer()); };
const keep = (name, bytes) => out && writeFileSync(`${out}/${name}.pdf`, bytes);
const signedFiles = async (id) => (await files(id)).filter((f) => f.includes('_signed_'));
const nothingSigned = async (id) => { assert.deepEqual(await rows('proposal_signatures', id), []); assert.deepEqual(await signedFiles(id), []); };

const JANE = { name: 'Jane Hartwell', email: 'jane@example.test', company: 'Hartwell Builders' };
const requestFor = (q, over = {}) => ({ proposalId: q.id, variationId: q.variations[0], versionId: q.versionId, renderId: q.renders[0], client: JANE, ...over });
class EmailKey extends Error {}
/** `mayBeSkipped`: the check itself faked an email that just went out, so the function reports that one. */
const send = async (q, over, token = dealer.token, mayBeSkipped = false) => {
  const r = await call('send-quote', requestFor(q, over), token);
  // The server can be restarted with another env file mid-run.
  if (r.status === 200 && r.body.emailError !== 'Email service not configured' && !mayBeSkipped) throw new EmailKey(`Stopped: the server has an email key (${JSON.stringify(r.body)}).`);
  return r;
};
const sent = async (q, over, ...as) => {
  const r = await send(q, over, ...as);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ...r.body, link: r.body.signingUrl.split('/sign/')[1] };
};
const open = (link) => call('get-signing-data', { accessToken: link });
const view = (link) => call('track-signing-view', { accessToken: link });
const sign = (link, over = {}) => call('submit-signature', {
  token: link, signatureData: SIGNATURE, signatureType: 'draw', signerName: 'Jane Hartwell', signerEmail: 'jane@example.test', timeZone: 'America/New_York', ...over,
});
const refused = (r, status, text, code) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.match(r.body.error, text);
  if (code) assert.equal(r.body.code, code);
};

let failed = 0, passed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log(`ok    ${name}`); } catch (e) { if (e instanceof EmailKey) throw e; failed++; console.log(`FAIL  ${name}\n      ${e.stack}`); }
}

const makeQuote = await quoteMaker(env, { admin, org, dealer });
try {
  // ---- who may send, and what ----
  const q = await makeQuote({ number: 'T-100' });
  await check('signed out 401, another company 404, a bad address 400; nothing is saved', async () => {
    assert.equal((await call('send-quote', requestFor(q))).status, 401);
    refused(await send(q, {}, outsider.token), 404, /^Proposal not found\.$/);
    refused(await send(q, { client: { ...JANE, email: 'jane@example' } }), 400, /email address/);
    assert.deepEqual([await rows('proposal_signing_tokens', q.id), await files(q.id)], [[], []]);
    assert.equal((await row('proposals', q.id)).status, 'Draft');
  });
  await check('the legacy sender refuses a quote, and the quote sender refuses a legacy proposal', async () => {
    refused(await call('send-for-signature', { proposalId: q.id, organizationId: org.id, clientEmail: JANE.email }, dealer.token), 409, /sent from their workspace/);
    const legacy = must(await admin.from('proposals').insert({ organization_id: org.id, proposal_number: 'L-1', created_by: dealer.id, status: 'Draft' }).select('id').single());
    refused(await send({ ...q, id: legacy.id }), 404, /not found/);
  });
  await check('open issues, unapplied costs, old versions, archived variations, old documents and a new logo all stop a send', async () => {
    const b = await makeQuote({ number: 'T-101' });
    const line = (patch) => admin.from('proposal_lines').update(patch).eq('id', b.lines[0].id).then(must);
    await line({ status: 'needs_review' });
    let r = await send(b);
    refused(r, 409, /1 to fix first/);
    assert.deepEqual(r.body.issues, ['1 line needs review.']);
    await line({ status: 'ok', net_ext_cents: b.lines[0].net_ext_cents + 5000 });
    r = await send(b);
    assert.deepEqual(r.body.issues, ["Changes since version 1 aren't applied yet. Apply a price in the chat to save them."]);
    await line({ net_ext_cents: b.lines[0].net_ext_cents });
    refused(await send(b, { versionId: randomUUID() }), 409, /newer price/);
    refused(await send(b, { variationId: randomUUID() }), 409, /isn't in the current price/);
    refused(await send(b, { renderId: b.renders[1] }), 409, /^The document changed\. Look it over again before sending\.$/);
    const newer = await b.reword();
    refused(await send(b), 409, /document changed/);
    await org.setLogo('square');
    refused(await send(b, { renderId: newer }), 409, /document changed/);
    await org.setLogo('logo');
    must(await admin.from('proposal_variations').update({ status: 'archived' }).eq('id', b.variations[1]));
    refused(await send(b, { variationId: b.variations[1], renderId: b.renders[1] }), 409, /isn't in the current price/);
    assert.deepEqual([await rows('proposal_signing_tokens', b.id), await files(b.id)], [[], []]);
  });

  // ---- download ----
  const ids = (x, over = {}) => ({ proposalId: x.id, variationId: x.variations[0], renderId: x.renders[0], ...over });
  const usd = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  await check('download: the saved document as a PDF, for this company only, and nothing is recorded', async () => {
    const d = await makeQuote({ number: 'T-190' });
    assert.equal((await call('download-quote', ids(d))).status, 401);
    refused(await call('download-quote', ids(d), outsider.token), 404, /^Proposal not found\.$/);
    refused(await call('download-quote', ids(d, { renderId: d.renders[1] }), dealer.token), 404, /not found/);
    refused(await call('download-quote', ids(d, { renderId: 'x' }), dealer.token), 400, /renderId is required/);
    const res = await post('download-quote', ids(d), dealer.token);
    assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'application/pdf']);
    const bytes = Buffer.from(await res.arrayBuffer());
    keep('downloaded', bytes);
    const text = JSON.stringify(await pagesOf(bytes));
    const { totals } = await row('proposal_versions', d.versionId);
    const v = totals.variations.find((x) => x.variationId === d.variations[0]);
    assert.ok(text.includes(usd(v.sellCents)), `no ${usd(v.sellCents)} in: ${text}`);
    for (const secret of [v.costCents, v.profitCents]) assert.ok(!text.includes(usd(secret)), `${usd(secret)} must not be printed`);
    assert.deepEqual([await rows('proposal_signing_tokens', d.id), await files(d.id), (await row('proposals', d.id)).status], [[], [], 'Draft']);
    // A locked proposal can still be downloaded.
    must(await admin.from('proposals').update({ status: 'Rejected' }).eq('id', d.id));
    assert.equal((await post('download-quote', ids(d), dealer.token)).status, 200);
  });

  // ---- send ----
  let first;
  await check('send: link, pinned row, private PDF whose hash matches, Submitted, failed email reported', async () => {
    first = await sent(q, { message: 'Hi <b>Jane</b>', expiresInDays: 14 });
    assert.deepEqual([first.emailSent, first.emailError, first.resent], [false, 'Email service not configured', false]);
    assert.match(first.signingUrl, /^http:\/\/localhost:\d+\/sign\/[0-9a-f-]{36}$/);
    const t = await row('proposal_signing_tokens', first.tokenId);
    assert.deepEqual([t.proposal_version_id, t.variation_id, t.render_id, t.total_cents, t.status, t.sent_by, t.unsigned_pdf_url],
      [q.versionId, q.variations[0], q.renders[0], q.totals[0], 'Pending', dealer.id, null]);
    assert.ok(Math.abs(new Date(t.expires_at) - Date.now() - 14 * 864e5) < 60_000);
    const pdf = await download(t.unsigned_pdf_path);
    assert.equal(createHash('sha256').update(pdf).digest('hex'), t.unsigned_pdf_hash);
    keep('unsigned', pdf);
    assert.equal((await row('proposals', q.id)).status, 'Submitted');
    const [activity] = await rows('proposal_signing_activity', q.id);
    assert.deepEqual([activity.event_type, activity.event_data.email_sent], ['Sent', false]);
    // Files: the company's own members only.
    assert.ok(await download(t.unsigned_pdf_path, dealer.client));
    assert.equal(await download(t.unsigned_pdf_path, outsider.client), null);
    assert.equal(await download(t.unsigned_pdf_path, anon), null);
    assert.notEqual((await fetch(`${env.url}/storage/v1/object/public/${BUCKET}/${t.unsigned_pdf_path}`)).status, 200);
  });
  await check('sending the same document again returns the same link and leaves no extra file', async () => {
    const again = await sent(q);
    assert.deepEqual([again.tokenId, again.signingUrl, again.resent], [first.tokenId, first.signingUrl, true]);
    assert.equal((await files(q.id)).length, 1);
  });
  await check('a double click makes one link and one file', async () => {
    const d = await makeQuote({ number: 'T-102' });
    const [a, b] = await Promise.all([sent(d), sent(d)]);
    assert.equal(a.tokenId, b.tokenId);
    assert.deepEqual([a.resent, b.resent].sort(), [false, true]);
    assert.equal((await rows('proposal_signing_tokens', d.id)).length, 1);
    assert.equal((await files(d.id)).length, 1);
  });

  // ---- corrected details and messages ----
  const openLinks = async (id) => (await rows('proposal_signing_tokens', id)).filter((t) => ['Pending', 'Viewed'].includes(t.status));
  const words = async (token) => (await pagesOf(await download(token.unsigned_pdf_path))).flat().map((i) => i.str).join(' ');
  await check('a corrected company replaces the link and its PDF; an unchanged retry keeps both', async () => {
    const c = await makeQuote({ number: 'T-110' });
    const wrong = await sent(c, { client: { ...JANE, company: 'Hartwel Bilders' } }, colleague.token);
    const right = await sent(c, {}, colleague.token);
    assert.deepEqual([right.resent, right.tokenId === wrong.tokenId], [false, false]);
    refused(await open(wrong.link), 400, /replaced or cancelled/, 'revoked');
    const [t, ...more] = await openLinks(c.id);
    assert.deepEqual([more.length, t.id, t.client_company], [0, right.tokenId, 'Hartwell Builders']);
    assert.match(await words(t), /Accepted for Hartwell Builders/);
    const before = await files(c.id);
    const retry = await sent(c, { client: { name: ' Jane Hartwell ', email: 'JANE@example.test', company: ' Hartwell Builders' } }, colleague.token);
    assert.deepEqual([retry.resent, retry.tokenId], [true, right.tokenId]);
    assert.deepEqual(await files(c.id), before);
  });
  await check('two corrections at once end with one open link whose PDF names its own company', async () => {
    const c = await makeQuote({ number: 'T-111' });
    await sent(c, {}, colleague.token);
    const companies = ['Beta Co', 'Gamma Co'];
    const replies = await Promise.all(companies.map((company) => send(c, { client: { ...JANE, company } }, colleague.token)));
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409], JSON.stringify(replies.map((r) => r.body)));
    for (const r of replies) if (r.status !== 200) refused(r, 409, /^A newer link was sent to this customer while this one was being made\. Check the Sent list\.$/);
    const [t, ...more] = await openLinks(c.id);
    assert.equal(more.length, 0);
    const winner = replies[companies.indexOf(t.client_company)];
    assert.deepEqual([winner?.status, winner?.body.tokenId], [200, t.id], t.client_company);
    assert.ok((await words(t)).includes(`Accepted for ${t.client_company}`), t.client_company);
  });
  await check("correcting the details after the customer signed changes nothing", async () => {
    const c = await makeQuote({ number: 'T-112' });
    const a = await sent(c, {}, colleague.token);
    const [s, r] = await Promise.all([sign(a.link), send(c, { client: { ...JANE, company: 'Beta Co' } }, colleague.token)]);
    const won = (await row('proposals', c.id)).status === 'Won';
    const tokens = await rows('proposal_signing_tokens', c.id);
    // Either may come first; never both, and never neither.
    if (s.status === 200) { assert.ok(won); refused(r, 409, /locked/); assert.deepEqual(tokens.map((t) => t.status), ['Signed']); }
    else { assert.equal(r.status, 200); refused(s, 409, /replaced or cancelled/, 'revoked'); assert.ok(!won); await nothingSigned(c.id); }
  });
  await check('a repeat with the same message right after an email is a double click; a changed message goes out', async () => {
    const c = await makeQuote({ number: 'T-113' });
    const a = await sent(c, { message: 'Hello' }, colleague.token);
    // No email can go out here, so this stands in for one that just did.
    must(await admin.from('proposal_signing_activity').update({ event_data: { sent_by_user_id: colleague.id, email_sent: true, custom_body: 'Hello' } }).eq('signing_token_id', a.tokenId));
    const same = await sent(c, { message: ' Hello ' }, colleague.token, true);
    assert.deepEqual([same.emailSent, same.emailError, same.resent], [true, null, true]);
    assert.equal((await rows('proposal_signing_activity', c.id)).length, 1);
    const changed = await sent(c, { message: 'Hello, with the dates' }, colleague.token);
    assert.deepEqual([changed.emailError, changed.resent, changed.tokenId], ['Email service not configured', true, a.tokenId]);
    assert.equal((await rows('proposal_signing_activity', c.id)).at(-1).event_data.custom_body, 'Hello, with the dates');
  });

  // ---- what the customer sees ----
  await check('the public page gets its own fields and nothing internal', async () => {
    const r = await open(first.link);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const keys = (o) => Object.keys(o).sort();
    assert.deepEqual(keys(r.body), ['organization', 'pdfUrl', 'proposal', 'signingToken']);
    assert.deepEqual(keys(r.body.proposal), ['id', 'project_name', 'proposal_number']);
    assert.deepEqual(keys(r.body.organization), ['id', 'logo_url', 'name']);
    assert.deepEqual(keys(r.body.signingToken), ['client_company', 'client_email', 'client_name', 'expires_at', 'id', 'status']);
    assert.equal(r.body.proposal.proposal_number, 'T-100.1');
    const text = JSON.stringify(r.body);
    for (const secret of [q.versionId, q.renders[0], ...q.variations, 'cents', 'margin', 'cost', 'profit']) assert.ok(!text.toLowerCase().includes(secret), secret);
    const url = r.body.pdfUrl.replace(/^https?:\/\/[^/]+/, env.url);
    const pages = await pagesOf(Buffer.from(await (await fetch(url)).arrayBuffer()));
    const printed = pages.flat().map((i) => i.str).join(' ');
    assert.ok(printed.includes(q.totalsText[0]) && printed.includes('Sign here'));
    for (const cost of q.costTexts) assert.ok(!printed.includes(cost), `cost ${cost} is on the document`);
  });
  await check('a view is recorded once as Viewed', async () => {
    assert.deepEqual((await view(first.link)).body, { success: true, firstView: true });
    assert.deepEqual((await view(first.link)).body, { success: true, firstView: false });
    assert.equal((await row('proposal_signing_tokens', first.tokenId)).status, 'Viewed');
    assert.equal((await rows('proposal_signing_activity', q.id)).filter((a) => a.event_type === 'Viewed').length, 1);
  });
  await check('malformed and unknown links get the same answer from every public function', async () => {
    for (const [name, fn] of [['get', open], ['view', view], ['submit', sign]]) {
      const unknown = await fn(randomUUID());
      assert.equal(unknown.status, 404);
      for (const bad of ['nope', "' or 1=1 --", '../x', 12345, { a: 1 }, [first.link]]) assert.deepEqual(await fn(bad), unknown, `${name} ${JSON.stringify(bad)}`);
    }
  });

  // ---- resend, tamper, sign ----
  let current, other;
  await check('a newer version replaces the old link: it neither opens, records views nor signs', async () => {
    await q.reprice(40);
    refused(await send(q, { versionId: q.oldVersionId }), 409, /newer price/);
    current = await sent(q);
    assert.notEqual(current.tokenId, first.tokenId);
    refused(await open(first.link), 400, /replaced or cancelled/, 'revoked');
    assert.deepEqual((await view(first.link)).body, { success: true, message: 'Token already processed' });
    refused(await sign(first.link), 409, /replaced or cancelled/, 'revoked');
    assert.equal((await row('proposal_signing_tokens', first.tokenId)).status, 'Revoked');
    await nothingSigned(q.id);
    other = await sent(q, { variationId: q.variations[1], renderId: q.renders[1], client: { name: 'Sam Lee', email: 'sam@example.test' } });
    assert.equal((await open(current.link)).status, 200);
  });
  await check('a changed PDF is refused and logged; the right one then works', async () => {
    const t = await row('proposal_signing_tokens', current.tokenId);
    const real = await download(t.unsigned_pdf_path);
    const swap = (bytes) => admin.storage.from(BUCKET).update(t.unsigned_pdf_path, bytes, { contentType: 'application/pdf' }).then(must);
    await swap(Buffer.concat([real, Buffer.from('\n%')]));
    refused(await sign(current.link), 400, /integrity check failed/);
    await nothingSigned(q.id);
    assert.ok((await rows('proposal_signing_activity', q.id)).some((a) => a.event_type === 'TamperDetected'));
    await swap(real);
  });
  await check('a signature that is not an image, or a bad email, is refused before anything is stored', async () => {
    for (const signatureData of ['data:image/png;base64,AAAA', SIGNATURE.slice(0, 200), 'x']) refused(await sign(current.link, { signatureData }), 400, /add your signature again/);
    refused(await sign(current.link, { signatureType: 'stamp' }), 400, /add your signature again/);
    // The page offers the form again only when told to.
    assert.equal((await sign(current.link, { signatureData: 'x' })).body.retry, true);
    for (const signerEmail of ['jane', 'a@b.co, c@d.co', 'Jane <a@b.co>']) refused(await sign(current.link, { signerEmail }), 400, /check your name and email/);
    await nothingSigned(q.id);
  });
  await check('signing twice at once: one wins, the other hears it is already signed; Won with the signed variation, version and total', async () => {
    const results = await Promise.all([sign(current.link, { signerName: 'Zoë 李 Łukasz' }), sign(current.link, { signerName: 'Zoë 李 Łukasz' })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body)));
    refused(results.find((r) => r.status === 409), 409, /already been signed/, 'already_signed');
    const ok = results.find((r) => r.status === 200).body;
    assert.deepEqual(Object.keys(ok).sort(), ['message', 'proposalNumber', 'signedPdfUrl', 'success']);
    assert.equal(ok.proposalNumber, 'T-100.1');
    const p = await row('proposals', q.id);
    assert.deepEqual([p.status, p.won_variation_id, p.current_version_id, Math.round(p.total_value * 100)], ['Won', q.variations[0], q.versionId, q.totals[0]]);
    const [signature, ...more] = await rows('proposal_signatures', q.id);
    assert.deepEqual([more.length, signature.signer_name, signature.signing_token_id], [0, 'Zoë 李 Łukasz', current.tokenId]);
    assert.deepEqual((await signedFiles(q.id)).map((f) => signature.signed_pdf_path.endsWith(f)), [true]);
    keep('signed', await download(signature.signed_pdf_path));
    assert.equal((await rows('proposal_signing_activity', q.id)).filter((a) => a.event_type === 'Signed').length, 1);
    refused(await open(current.link), 400, /already been signed/, 'already_signed');
    refused(await sign(current.link), 409, /already been signed/, 'already_signed');
  });
  await check("the other customer's link is refused, and a won proposal can't be sent", async () => {
    refused(await open(other.link), 400, /replaced or cancelled/, 'revoked');
    refused(await sign(other.link), 409, /replaced or cancelled/, 'revoked');
    assert.equal((await rows('proposal_signatures', q.id)).length, 1);
    refused(await send(q), 409, /^This proposal is locked \(won\/rejected\)\.$/);
  });
  await check('two customers signing at once: one signature, one file', async () => {
    const r = await makeQuote({ number: 'T-103' });
    const a = await sent(r), b = await sent(r, { variationId: r.variations[1], renderId: r.renders[1], client: { name: 'Sam', email: 'sam@example.test' } });
    const results = await Promise.all([sign(a.link), sign(b.link)]);
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    const won = results[0].status === 200 ? 0 : 1;
    assert.equal((await row('proposals', r.id)).won_variation_id, r.variations[won]);
    assert.deepEqual([(await rows('proposal_signatures', r.id)).length, (await signedFiles(r.id)).length], [1, 1]);
  });
  await check('a rejected proposal and an expired link are refused; Expired is saved', async () => {
    const r = await makeQuote({ number: 'T-104' });
    const a = await sent(r);
    must(await admin.from('proposals').update({ status: 'Rejected' }).eq('id', r.id));
    refused(await open(a.link), 400, /no longer open/, 'closed');
    refused(await sign(a.link), 409, /no longer open/, 'closed');
    await nothingSigned(r.id);
    const e = await makeQuote({ number: 'T-105' });
    const late = await sent(e);
    must(await admin.from('proposal_signing_tokens').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', late.tokenId));
    refused(await open(late.link), 400, /expired/, 'expired');
    assert.equal((await row('proposal_signing_tokens', late.tokenId)).status, 'Expired');
    refused(await sign(late.link), 409, /expired/, 'expired');
    await nothingSigned(e.id);
  });

  // ---- where the signature lands ----
  for (const c of closingCases) {
    await check(`closing text with ${c.name}: signed on the customer's line`, async () => {
      const d = await makeQuote({ number: `T-${c.key}`, closing: c.html, lines: c.lines });
      const a = await sent(d);
      const t = await row('proposal_signing_tokens', a.tokenId);
      const before = await download(t.unsigned_pdf_path);
      assert.equal((await sign(a.link)).status, 200);
      const [signature] = await rows('proposal_signatures', d.id);
      const after = await download(signature.signed_pdf_path);
      keep(`${c.key}-unsigned`, before);
      keep(`${c.key}-signed`, after);
      const pages = await pagesOf(after);
      const at = t.signature_positions;
      if (c.lines) assert.ok(pages.length > 2 && at.signature.pageIndex === pages.length - 1, `page ${at.signature.pageIndex + 1} of ${pages.length}`);
      const page = pages[at.signature.pageIndex];
      const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
      const date = page.find((i) => i.str === today);
      assert.ok(date && Math.abs(date.x - at.date.x) < 5 && Math.abs(date.y - at.date.y) < 3, 'date is on its line');
      // The words nearest above and below belong to the customer's block, never the dealer's.
      const near = page.filter((i) => i.str.trim() && i.y > at.signature.y + 5).sort((x, y) => x.y - y.y)[0];
      assert.match(near.str, c.above);
      // The name is on our own rule, and nowhere else.
      const names = pages.flat().filter((i) => i.str === 'Jane Hartwell');
      assert.deepEqual(names.map((i) => Math.abs(i.x - at.printedName.x) < 5 && Math.abs(i.y - at.printedName.y) < 4), [true]);
      assert.ok(at.printedName.y < at.signature.y && at.printedName.pageIndex === at.signature.pageIndex);
      // Every word that was there is still there.
      const words = (list) => list.flat().map((i) => i.str.trim()).filter((s) => s && !['Sign here', 'Date'].includes(s));
      const left = words(pages);
      for (const w of words(await pagesOf(before))) assert.ok(left.includes(w), `"${w}" is gone`);
    });
  }

  await check('long names shrink to fit their line; letters the font lacks leave it blank', async () => {
    const LONG = 'Maximiliana Alexandrina Featherstonehaugh-Cholmondeley';
    for (const [key, signerName, printed] of [['name-long', LONG, true], ['name-script', '李小龙', false]]) {
      const d = await makeQuote({ number: `T-${key}` });
      const a = await sent(d, {}, colleague.token);
      assert.equal((await sign(a.link, { signerName })).status, 200);
      const [signature] = await rows('proposal_signatures', d.id);
      assert.equal(signature.signer_name, signerName);
      const bytes = await download(signature.signed_pdf_path);
      keep(key, bytes);
      const at = (await row('proposal_signing_tokens', a.tokenId)).signature_positions.printedName;
      const on = (await pagesOf(bytes))[at.pageIndex].filter((i) => i.str.trim() && Math.abs(i.y - at.y) < 4 && i.x >= at.x);
      assert.deepEqual(on.map((i) => i.str), printed ? [LONG] : []);
      for (const i of on) assert.ok(i.x + i.width <= at.x + at.width, 'past the end of the rule');
    }
  });

  // ---- legacy links ----
  await check('a legacy link opens, records a view, signs as before, and stops opening once signed', async () => {
    for (const placed of [true, false]) {
      const number = placed ? 'L-2' : 'L-3';
      const p = must(await admin.from('proposals').insert({ organization_id: org.id, proposal_number: number, project_name: 'Old job', created_by: dealer.id, status: 'Submitted', form_data: { keep: 1 }, google_doc_id: 'x' }).select('id').single());
      const doc = await PDFDocument.create();
      doc.addPage([612, 792]).drawText('A legacy proposal', { x: 72, y: 700 });
      const bytes = Buffer.from(await doc.save());
      const path = `${org.id}/proposals/${p.id}/${number}_unsigned_2026-12-06_120000.pdf`;
      must(await admin.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf' }));
      const t = must(await admin.from('proposal_signing_tokens').insert({
        organization_id: org.id, proposal_id: p.id, access_token: randomUUID(), client_email: JANE.email, client_name: JANE.name, status: 'Pending',
        unsigned_pdf_url: `${env.url}/storage/v1/object/public/${BUCKET}/${path}`, unsigned_pdf_path: path, sent_by: dealer.id, sent_at: new Date().toISOString(),
        unsigned_pdf_hash: createHash('sha256').update(bytes).digest('hex'), signature_positions: placed ? { signature: { pageIndex: 0, x: 72, y: 300, width: 200, height: 12 } } : null,
      }).select('*').single());
      const opened = await open(t.access_token);
      assert.deepEqual([opened.status, opened.body.proposal?.proposal_number], [200, number]);
      assert.equal((await view(t.access_token)).body.firstView, true);
      const r = await sign(t.access_token);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const [signature] = await rows('proposal_signatures', p.id);
      assert.equal(signature.signed_pdf_path, path.replace('_unsigned_', '_signed_'));
      assert.ok(signature.signed_pdf_url);
      const after = await download(signature.signed_pdf_path);
      keep(`legacy-${placed ? 'placed' : 'page'}`, after);
      assert.equal((await pagesOf(after)).length, placed ? 1 : 2);
      const saved = await row('proposals', p.id);
      assert.deepEqual([saved.status, saved.form_data.keep, saved.form_data.signed_document.signer_email], ['Won', 1, JANE.email]);
      refused(await open(t.access_token), 400, /already been signed/, 'already_signed');
      refused(await sign(t.access_token), 400, /already been signed/, 'already_signed');
    }
  });
  await check('legacy links marked revoked or expired no longer open', async () => {
    const p = must(await admin.from('proposals').insert({ organization_id: org.id, proposal_number: 'L-4', created_by: dealer.id, status: 'Submitted' }).select('id').single());
    for (const [status, code] of [['Revoked', 'revoked'], ['Expired', 'expired']]) {
      const t = must(await admin.from('proposal_signing_tokens').insert({ organization_id: org.id, proposal_id: p.id, client_email: JANE.email, status }).select('access_token').single());
      refused(await open(t.access_token), 400, /./, code);
      refused(await sign(t.access_token), 400, /./, code);
    }
  });

  await check('the 21st send in an hour is refused', async () => {
    const r = await makeQuote({ number: 'T-106' });
    must(await admin.from('proposal_signing_activity').insert(Array.from({ length: 20 }, () => ({
      organization_id: org.id, proposal_id: r.id, event_type: 'Sent', event_data: { sent_by_user_id: dealer.id },
    }))));
    refused(await send(r), 429, /20 proposals in the last hour/);
    assert.deepEqual(await files(r.id), []);
  });
} finally {
  await cleanup();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
