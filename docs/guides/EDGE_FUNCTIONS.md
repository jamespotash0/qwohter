# Edge Functions Guide

## Overview

Supabase Edge Functions run on Deno at the edge. Used for:
- External API integrations (Stripe, Resend, Google)
- Complex operations requiring service role
- Webhook handlers
- Background processing

## Directory Structure

```
supabase/functions/
├── _shared/                    # Code shared between functions (relative .ts imports only)
│   ├── bid/                    # Bid ingest logic; Vitest tests in src/test/bid/
│   ├── proposal-engine/        # Pure engine logic; Vitest tests in src/test/proposal-engine/
│   └── tracking/               # Carrier tracking providers
├── stripe-webhook/
│   └── index.ts
├── send-notification-email/
│   └── index.ts
├── generate-google-doc/
│   └── index.ts
└── ...
```

## Edge Functions Reference

### Stripe

| Function | Purpose | Auth |
|----------|---------|------|
| `stripe-webhook` | Handle Stripe events | Signature verification |
| `stripe-handler` | Create checkout sessions | JWT required |
| `create-portal-session` | Generate portal URL | JWT required |
| `manage-seats` | Set Stripe seats to the active member count | JWT, org member |
| `sync-stripe-quantities` | Retry seat counts marked pending (cron-triggered hourly via pg_cron) | Service role (cron) |

### Notifications

| Function | Purpose | Auth |
|----------|---------|------|
| `send-notification-email` | Send email via Resend | JWT required |
| `process-notification-retry` | Retry failed emails | Service role (cron) |

### Google Integration

| Function | Purpose | Auth |
|----------|---------|------|
| `generate-google-doc` | Create/update documents | JWT required |
| `google-oauth-callback` | OAuth code exchange | None (redirect) |
| `google-disconnect` | Revoke tokens | JWT required |
| `check-google-doc` | Verify doc accessibility | JWT required |
| `google-list-drive-files` | List Drive files | JWT required |
| `google-risc-receiver` | Security events | Google verification |

### Proposals

| Function | Purpose | Auth |
|----------|---------|------|
| `send-quote` | Send one variation of a quote proposal to one customer for signature; see [below](#send-quote) | JWT required (`getUser`); checks read under the caller's RLS, writes with the service role |
| `download-quote` | One saved document of a quote proposal as a PDF. POST `{ proposalId, variationId, renderId }` → `application/pdf`, or `{ error }`: 404 if the caller can't see it or the document isn't that variation's, 409 if its printed total isn't its version's. Writes nothing and works on locked proposals. Shares `_shared/signing/make-pdf.ts` with `send-quote` | JWT required (`getUser`); reads under the caller's RLS |
| `export-google-doc` | One saved document of a quote proposal copied into the org's Google Drive as an editable Google Doc, in the proposal's folder. POST `{ proposalId, variationId, renderId }` → `{ url }`, or `{ error }`: same 404/409 as `download-quote`, 409 if Google isn't connected. Builds the HTML with `download-quote` (`_shared/proposal-engine/saved-html.ts`); Drive code is `_shared/google/drive.ts`, shared with `submit-signature` | JWT required (`getUser`); reads under the caller's RLS, reads the org's Google token with the service role |
| `get-signing-data` | What the public signing page shows: names, proposal number, logo and a one-hour PDF link. 400 `{ error, code }` for a link that can't be used | Signing link |
| `track-signing-view` | Records that a customer opened the page. A finished link is left as it is | Signing link |
| `send-for-signature` | Legacy (Google Docs) proposals only, 409 for quotes. Create signing token, scan PDF for signature markers, compute hash, send email | JWT required |
| `submit-signature` | Verify PDF hash, embed signature at detected position, process signing. Quotes: `quote.ts` stores the signed PDF, then `accept_quote_signature` takes the signature and wins the proposal; 409 `{ error, code }` and no file when it refuses. `retry: true` on an error means nothing was saved and the customer can try again | Signing link |
| `signature-reminders` | Send reminder emails for pending signatures (cron-triggered hourly via pg_cron) | Service role (cron) |
| `proposal-engine` | Write or update a proposal's document with Claude: refill (value changes, no AI), patch (Haiku), draft (Sonnet). POST `{ proposalId, variationId?, today?, instruction?, selectionBlockId?, redraft? }`; see [below](#proposal-engine). Saves each document to `proposal_renders`, spend to `proposal_ai_usage` and every instruction to `ai_prompts`. Needs a `proposal_kits` row; `organizations.proposal_engine_enabled` applies to legacy proposals only | JWT required (`getUser`); reads under the caller's RLS, writes with the service role |
| `bid-ingest` | Read an uploaded quote attachment (on a `proposal_source = 'quote'` proposal, entity_type `proposal`) (sif, csv, xlsx, pdf, docx, image, zip): classify, extract lines with a parser or Claude, check totals, write `proposal_files`, `proposal_lines`, `manufacturer_profiles` and `proposal_ai_usage` with the service role. Zip entries get one document each; files already on the bid (same sha256) are skipped and returned in `duplicates` (409 for a single duplicate file); a file whose earlier upload failed replaces that failed document (and its old attachment and storage object when no other document uses them). 409 "This proposal is locked (won/rejected)." on a won bid without an open change order or a rejected bid, checked before any download or model call | JWT required (`getUser`); bid and attachment read under the caller's RLS |
| `bid-chat` | Pricing chat for a quoting-flow proposal. `message`: one Claude turn that asks, answers, proposes pricing ops or hands a wording request back (`text` a string of at most 4000 chars, else 400; `variationId` the one on screen, 400 if it isn't a live variation of this proposal). A wording request returns `{ wording: true }` and nothing is kept; the browser sends the same words to `proposal-engine`. Otherwise it saves both messages to `proposal_messages`; a proposal stores the bid's current version and its priced totals, and marks older open proposals rejected. `apply`: re-prices the proposal on the server and saves `proposal_versions` (number max + 1, `diff` from the previous version), then sets `proposals.current_version_id` and `total_value`. `reject`: marks the proposal rejected. 409 when the proposal was already applied or rejected, when the bid's version or the re-priced totals differ from the proposal's ("Things changed since this suggestion — ask again."), or when the proposal is locked (won/rejected; checked before any action, so no model call or chat write on a locked bid). Apply sets `current_version_id` only if it still equals the version the proposal was priced against. Logs usage to `proposal_ai_usage` (`call: 'chat'`) | JWT required (`getUser`); bid read under the caller's RLS, writes with the service role |
| `ask` | Dashboard assistant. POST only (405 otherwise) `{ history, message, timeZone }` (`timeZone` an IANA name, so "Friday" means the caller's Friday; UTC if missing or unknown) (message 1 to 4000 chars, history capped at the last 20 turns; history turns over 4000 chars are dropped) returns `{ reply, actions, links, usage }`. Sonnet 5.5 with read tools (`search_records`, `list_bids`, `bid_stats` (sent, won, lost and win rate since a date, counted from `submitted_at`, `won_at`, `rejected_at`), `get_bid`, `list_jobs`, `list_tasks` (the caller's open tasks unless `everyone`), `get_schedule`; each list 25 rows max, money as cents plus `display`) and action tools that only propose: `create_bid`, `edit_bid` (drafts only), `set_bid_status`, `create_task`, `update_task`, `set_reminder`, `add_contact`, `draft_email`, `open_bid_chat` (the browser runs them on Confirm). Each prompt is written to `ai_prompts` before the model runs, and each proposed action to `ai_actions`; returned action ids are the log rows' ids. Late job: target completion date passed and proposal not complete. Chats are saved per org in the browser (`qwohter:chats:<orgId>`, last 20, action cards dropped) and listed in the dashboard's chat sidebar. Logs usage to `proposal_ai_usage` (`call: 'ask'`), including calls made before a failure | JWT required (`getUser`); every read runs under the caller's RLS and their active organization |
| `proposal-setup` | Knowledge → Proposal Style assistant. POST `{ organizationId, history, message, sampleIds? }` (caller must be Owner/Admin of that org) returns `{ reply, actions, links, usage }`. Same tool loop as `ask` (`_shared/ask/run.ts`) with read tools `read_kit`, `list_samples` and propose-only actions `save_rules`, `save_locked_block`, `set_terms`, `remove_sample` (bad proposals, e.g. locked text with disallowed markup, go back to the model). PDFs named in `sampleIds` (max 5) are sent as documents on that turn only. Logs usage to `proposal_ai_usage` (`call: 'setup'`) | JWT required; Owner/Admin only; reads under the caller's RLS |
| `knowledge-read` | Knowledge articles. Caller must be Owner/Admin of the org. POST `{ organizationId, filename, text }` returns `{ title, type, manufacturer }`; POST `{ organizationId, image }` (base64 JPEG) returns `{ text }`, or 429 after 1,000 pages in a month. Prompts and parsing in `_shared/knowledge/read.ts`; Haiku 5.5 |
| `knowledge-write` | Knowledge, Write with AI. Caller must be Owner/Admin of the org. POST `{ organizationId, article: { title, markdown }, history, message }` returns `{ reply, article, links }`; `article` is the new draft or null, and nothing is saved. Same loop as `ask`, with `_shared/knowledge/{write,search}.ts`; Sonnet 5.5 |

### proposal-engine

`proposal-engine` keeps its logic in `_shared/proposal-engine/`, which uses relative `.ts` imports and no Deno or npm APIs, so Vitest can test it. Keep new logic there and the function itself to IO.

Quote proposals (`flow = 'quote'`) need `variationId` and `today` (the dealer's date, `YYYY-MM-DD`, within a day of the
server's). Every figure comes from the proposal's current `proposal_versions` row. 200 returns
`{ renderId, version, html, source, variationId, proposalVersionId, current, lockedChanges?, note? }`; `current` is false
when a newer price was applied while the document was written, and asking again refills it without AI.

- **Template language (quote only):** the model designs one product row (`data-each="items"`, `{{item.name}}`…) and one
  price row (`data-each="pricing"`, `{{row.label}}`, `{{row.amount}}`); code in `repeat.ts` writes every row and label,
  marking price rows `data-kind="section|subtotal|tax|total"`. `data-if="<path>"` leaves an element out when its value is
  empty. Blocks `items` and `pricing` always exist. Legacy templates keep one block per item (`validate.ts`).
- **Words beside amounts (quote only):** code's too. Table headings are `{{label.*}}` slots, each over its own value
  (`quote-amounts.ts`); a price stands alone in its cell; deposit, balance, payment terms and validity appear only as
  `{{terms.summary}}`, worded in `quote-view.ts`. Slots take no filters. Prose may not mention tax, freight, discounts,
  what is free, included or by others, or units of time, because those can change without a model call.
- **Banners (quote only):** `data-band="#rrggbb"` on a top-level element. Code checks white text reaches 4.5:1 and writes
  the colours with `!important`, which a template's own CSS can't use.
- **Checks (quote only):** `quote-validate.ts` refuses markup it can't read exactly, typed numbers in digits or words, and
  any template whose rendered page doesn't show every product and price row once and in order. `quote-css.ts` allows a
  short list of CSS (dark text, light backgrounds, no positioning) and drops the rest; attempts to hide text are refused.
- **When the model runs (quote only):** a first document, an instruction, a kit change the template can't satisfy, or
  prose that names a product, maker or charge no longer there (`leftovers.ts`). Every price, item, charge or tax change is
  a refill. The model sees at most 12 products. A variation's first document is patched from the proposal's latest.
- **Closing text:** an edit keeps every number, slot and signature line in order; otherwise the text stays and `note` says
  where numbers are set. `lockedChanges` is `[{ name, reason, before, after }]`, the last two as plain text.
- **Refusals:** unpriced, locked, archived variation, or a term the kit hasn't set, all before any model call. 422 says
  whether the document was too long, declined or failed checks; 504 means it ran out of time (a request ends within 140 s).
- **Saved documents** (`view_snapshot`) include the closing text as written and a short logo reference. `renderSaved()` in
  `repeat.ts` turns one back into HTML, with the image from `logoFrom()` in `logo.ts` (PNG, JPEG, WebP or a safe SVG under
  1 MB, judged by its bytes). Show it through `printDocument()`, whose CSP blocks loading anything.

### send-quote

POST `{ proposalId, variationId, versionId, renderId, client: { name, email, company? }, message?, expiresInDays? }` (1 to 365 days, default 30)
→ `{ tokenId, signingUrl, emailSent, emailError, resent }`. Logic is in `_shared/signing/`; the function does the IO.

1. 404 if the caller can't see the proposal. 409 if it is locked, the version isn't current, the variation isn't in it, or
   anything from the workspace's own checklist is open (`{ error, issues }`).
2. `renderId` must be the newest document for that version and variation, with the company's current logo; otherwise 409
   "The document changed. Look it over again before sending." What the dealer looked at is what goes out, and no AI runs.
3. The saved document goes through `printDocument()` and `/api/render-pdf` (one retry on 503; its 422 reasons are passed on).
   The PDF must hold exactly one place to sign, or nothing is sent. Only that line's two blanks are redrawn.
4. The PDF goes to the private `proposal-documents` bucket, then `record_quote_send` saves the link and sets Submitted. The
   same document to the same address returns the link it already has (`resent: true`) and the new PDF is deleted. If the
   customer's name or company changed, which the contract prints, the open link is cancelled and a new one made (`resent: false`).
   Only a link that was open when the request began is cancelled. If one with other details was made since, it stays, the new PDF
   is deleted, nothing is emailed and the answer is 409 "A newer link was sent to this customer while this one was being made.
   Check the Sent list."
   The newest-document check runs again right before saving.
5. The link is emailed. A failure is reported in `emailError` and the link still works; sending again emails it again, except
   within a minute of an email with the same message (a double click).
6. If the database gives no answer, the PDF is kept and the reply says to check the Sent list before trying again: the send may
   have been saved (`_shared/signing/settle.ts`, also used for signatures, which are looked up for 5 seconds first). Only a definite refusal deletes the file.

At most 20 sends an hour per person and company (429). The link's address is `APP_URL`; a request can't change it, except
between localhost ports when `APP_URL` is localhost.

### Carrier tracking

| Function | Purpose | Auth |
|----------|---------|------|
| `track-shipment` | Register a number with the provider, refresh one now, or detect which carrier a number belongs to | JWT required |
| `refresh-shipment-tracking` | Poll everything `shipments_due_for_tracking()` returns (cron-triggered hourly via pg_cron) | Service role (cron) |
| `tracking-webhook` | Provider push of carrier status | Shared secret (`?token=`) |

The provider adapters live in `supabase/functions/_shared/tracking/` and are
selected by `TRACKING_PROVIDER`. Nothing outside that folder knows which vendor
is in use.

`track-shipment` uses **two clients on purpose**: reads go through a client
carrying the caller's JWT so RLS decides what they may see, and only the write
of observed carrier state uses the service role. `apply_tracking_update` is
revoked from `authenticated` — carrier status must never be typeable, or it
proves nothing in a freight claim.

## Function Template

### Authenticated Endpoint

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // 1. Verify authentication
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Parse and validate input
    const { organizationId, ...data } = await req.json();

    if (!organizationId) {
      return new Response(
        JSON.stringify({ error: 'Missing organizationId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Verify organization membership
    const { data: membership, error: memberError } = await supabase
      .from('memberships')
      .select('role, status')
      .eq('user_id', user.id)
      .eq('organization_id', organizationId)
      .single();

    if (memberError || !membership || membership.status !== 'Active') {
      return new Response(
        JSON.stringify({ error: 'Not authorized for this organization' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Perform operation
    // ... your logic here

    // 5. Return success
    return new Response(
      JSON.stringify({ success: true, data: result }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Function error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
```

### Webhook Endpoint (No JWT)

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@12.0.0?target=deno';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2023-10-16',
  httpClient: Stripe.createFetchHttpClient(),
});

serve(async (req) => {
  try {
    const signature = req.headers.get('stripe-signature');
    if (!signature) {
      return new Response('Missing signature', { status: 400 });
    }

    const body = await req.text();
    const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;

    // Verify signature
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error('Webhook signature verification failed:', err);
      return new Response('Invalid signature', { status: 400 });
    }

    // Handle event
    switch (event.type) {
      case 'customer.subscription.updated':
        await handleSubscriptionUpdate(event.data.object);
        break;
      // ... other events
    }

    return new Response(JSON.stringify({ received: true }), { status: 200 });

  } catch (error) {
    console.error('Webhook error:', error);
    return new Response('Webhook handler failed', { status: 500 });
  }
});
```

## config.toml

```toml
[functions.stripe-webhook]
verify_jwt = false

[functions.google-oauth-callback]
verify_jwt = false

[functions.google-risc-receiver]
verify_jwt = false

[functions.submit-signature]
verify_jwt = false  # Uses token verification instead

[functions.send-quote]
verify_jwt = false  # Checks the user itself

[functions.download-quote]
verify_jwt = false  # Checks the user itself

[functions.export-google-doc]
verify_jwt = false  # Checks the user itself

[functions.signature-reminders]
verify_jwt = false  # Triggered by pg_cron with service role

# All others default to verify_jwt = true
```

## Environment Secrets

Set via Supabase Dashboard → Edge Functions → Secrets:

```bash
# Stripe
STRIPE_SECRET_KEY=sk_...
STRIPE_WEBHOOK_SECRET=whsec_...

# Resend
RESEND_API_KEY=re_...

# Google
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...

# Carrier tracking (all optional)
TRACKING_PROVIDER=aftership
AFTERSHIP_API_KEY=asat_...
AFTERSHIP_API_VERSION=2025-07
EASYPOST_API_KEY=EZAK...
TRACKING_WEBHOOK_SECRET=...

# App
APP_URL=https://www.qwohter.com
```

## Local Development

```bash
# Start Supabase
supabase start

# Serve functions locally
supabase functions serve

# Test specific function
supabase functions serve my-function --env-file .env.local
```

## Invoking from Frontend

```typescript
const { data, error } = await supabase.functions.invoke('function-name', {
  body: {
    organizationId: 'org-123',
    // ... other params
  },
});

if (error) {
  console.error('Function error:', error);
  throw error;
}
```

## Error Handling

```typescript
// Standard error response format
return new Response(
  JSON.stringify({
    error: 'Human-readable error message',
    code: 'ERROR_CODE',  // Optional error code
    details: { ... },    // Optional additional details
  }),
  {
    status: 400,  // or 401, 403, 500
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  }
);
```

## CORS Headers

Each function defines these locally; there is no shared `cors.ts`.

```typescript
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
```

## Key Files

- `supabase/config.toml` - Function configuration
- `supabase/functions/_shared/` - Shared utilities
- Individual function directories under `supabase/functions/`
