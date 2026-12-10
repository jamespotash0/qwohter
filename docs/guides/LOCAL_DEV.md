# Local Development Setup

Complete guide for running Qwohter locally.

---

## Prerequisites

| Tool | Install |
|------|---------|
| Node.js 20.19+ (Vite 7) | [nodejs.org](https://nodejs.org) |
| Supabase CLI | `npm install -g supabase` |
| Stripe CLI | `brew install stripe/stripe-cli/stripe` |
| Docker | Required by Supabase CLI ([docker.com](https://docker.com)) |

---

## 1. Install Dependencies

```bash
npm install
```

---

## 2. Environment Files

There are **three** environment files that need to be configured. None of these should be committed to git.

### Frontend: `.env.development.local`

Vite loads `.env.development` automatically in dev mode. Create `.env.development.local` to override with local Supabase values:

```bash
# .env.development.local
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<your-local-anon-key>   # Get from: supabase status
```

> **How Vite loads env files:** `.env.development` (shared defaults) is loaded first, then `.env.development.local` (your local overrides) is layered on top. The `.local` file takes precedence and is gitignored.

### Edge Functions: `supabase/.env`

This file is automatically read by `supabase functions serve`. Add all secrets your edge functions need:

```bash
# supabase/.env

# Stripe
STRIPE_SECRET_KEY=sk_test_...
STRIPE_CLI_WEBHOOK_SECRET=whsec_...

# Resend (email)
RESEND_API_KEY=re_...

# App URL (used for links in emails)
APP_URL=http://localhost:8080

# Mapbox
MAPBOX_PUBLIC_TOKEN=pk_...

# Sign in with Google (read by `supabase start`, not the functions)
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=...googleusercontent.com
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOCSPX-...
```

Sign in with Microsoft is off by default: it needs the `azure` provider in `supabase/config.toml` and `VITE_MICROSOFT_SIGN_IN=true` in the frontend env. Setup is in [ENVIRONMENT.md](../reference/ENVIRONMENT.md).

> **Where to get these keys:**
> - `STRIPE_SECRET_KEY` — [Stripe Dashboard](https://dashboard.stripe.com/test/apikeys) (use test mode)
> - `STRIPE_CLI_WEBHOOK_SECRET` — Output of `stripe listen` (starts with `whsec_`)
> - `RESEND_API_KEY` — [Resend Dashboard](https://resend.com) → API Keys → Create API Key (starts with `re_`)
> - `MAPBOX_PUBLIC_TOKEN` — [Mapbox Account](https://account.mapbox.com/access-tokens/)

### Production overrides: `.env.production`

Used only for production builds. Points to the hosted Supabase instance.

---

## 3. Start Local Services

Start services in this order:

### Step 1: Start Supabase

```bash
supabase start
```

This starts local PostgreSQL, Auth, Storage, and the API gateway on `http://127.0.0.1:54321`.

After it starts, note the `anon key` and `service_role key` from the output (or run `supabase status`). Add the `anon key` to `.env.development.local` as `VITE_SUPABASE_ANON_KEY`.

### Step 2: Serve Edge Functions

```bash
supabase functions serve
```

This serves all edge functions at `http://127.0.0.1:54321/functions/v1/<function-name>` and automatically reads secrets from `supabase/.env`.

> **Note:** `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by the CLI. You do not need to set them in `supabase/.env`.

### Step 3: Start Stripe Webhook Listener (optional)

Only needed if testing Stripe webhooks (subscriptions, payments):

```bash
stripe listen --forward-to http://127.0.0.1:54321/functions/v1/stripe-webhook
```

Copy the `whsec_...` secret it outputs into `supabase/.env` as `STRIPE_CLI_WEBHOOK_SECRET`, then restart `supabase functions serve`.

### Step 4: Start Vite Dev Server

```bash
npm run dev
```

App runs at `http://localhost:8080` (or the port shown in terminal).

---

## 4. Reset Local Database

To reset the database and re-run all migrations + seed data:

```bash
supabase db reset
```

A reset empties `auth.users`, so re-create the demo login afterwards:

```bash
DOCKER_CONTEXT=colima node scripts/seed-local-demo.mjs   # DOCKER_CONTEXT only if `supabase status` needs it
```

It signs you in as `engine-dev@example.test` / `localdemo123`: Owner of "Example Wall Systems" (phone and address set, so onboarding is skipped) with an active
subscription and task columns, it clears `auth_rate_limits` and reloads the PostgREST schema cache (a reset can leave it stale: PGRST205). It refuses any URL but `127.0.0.1`/`localhost`,
reads the service key from `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` or `supabase status`, and is safe to re-run.
The password is only set when the user is created (the local password policy rejects it on update), so if an
older user with another password exists, delete it in Studio and run the script again.

---

## PDF Renderer (`/api/render-pdf`)

The proposal engine's HTML becomes a PDF in a Vercel function (`api/render-pdf.ts`), not an edge function. Locally the same handler runs on :8787:

```bash
# Use a headless build (e.g. Playwright's chrome-headless-shell), never the installed Chrome app: it opens windows.
# Vercel uses @sparticuz/chromium instead.
PDF_RENDER_SECRET=dev CHROME_PATH=/path/to/chrome-headless-shell node scripts/render-pdf-local.mjs

curl -H 'x-render-secret: dev' --data-binary '{"html":"<p>Hi</p>"}' localhost:8787/api/render-pdf -o out.pdf
```

Page CSS, the Content-Security-Policy and the signature block live in `supabase/functions/_shared/proposal-engine/print.ts`. `printDocument(body, title, { acceptedFor })` prints the body's words as written and always adds one block after them, whole on one page: "Accepted for …", signature, date and printed name. It is added even when the closing text has signature lines of its own. Blanks in the body (runs of underscores) are drawn as rules, so the finished PDF has exactly one place to sign: ours. What code adds is marked `data-qw`, an attribute templates can't use, so its CSS never touches the dealer's text.
Latin text uses an embedded font (`api/_fonts.ts`), so it prints the same on every machine. Other scripts (Chinese, Arabic, Hebrew and so on) fall back to whatever fonts the machine has, so they differ between a Mac and Vercel and may print as boxes there.

### Sending and signing, end to end

```bash
# Serve the functions with an env file that has NO RESEND_API_KEY, so nothing is emailed, plus:
#   APP_URL=http://localhost:8092
#   PDF_RENDER_URL=http://host.docker.internal:8787/api/render-pdf
#   PDF_RENDER_SECRET=dev
node scripts/verify-send-and-sign.mjs [folder for the PDFs]   # with the renderer above running
```

`FUNCTIONS_URL` points it at another local functions server, e.g. a second worktree's. It makes its own companies, downloads, sends and signs quotes and legacy links through the real functions, and deletes everything. It refuses a non-local Supabase and makes no AI calls.
It stops if the functions server has an email key, and prints every retry. If `send-quote` keeps answering 502, the functions container has probably run out of memory (`docker ps -a` shows `Exited (137)`): a full run needs about 500 MB free in a 2 GB Colima VM. Saving a function file starts it again.
The `proposal-documents` bucket comes from `scripts/seed-local-demo.mjs`, which runs `supabase/scripts/new-app-storage.sql`.

The real-Chrome tests (`src/test/api/browser.test.ts`) run when `CHROME_PATH` is set and `puppeteer-core` is installed; otherwise they show as skipped with the reason. See [ENVIRONMENT.md](../reference/ENVIRONMENT.md) for the variables.

---

## Edge Functions Reference

All edge functions live in `supabase/functions/<name>/index.ts`. The local gateway routes requests to `http://127.0.0.1:54321/functions/v1/<name>`.

| Function | Purpose | Required Secrets |
|----------|---------|-----------------|
| `send-invite` | Team invitation emails | `RESEND_API_KEY` |
| `send-notification-email` | Notification emails | `RESEND_API_KEY` |
| `send-signup-invite` | Signup invitation emails | `RESEND_API_KEY` |
| `contact-us` | Contact form emails | `RESEND_API_KEY` |
| `stripe-handler` | Create checkout sessions | `STRIPE_SECRET_KEY` |
| `stripe-webhook` | Process Stripe events | `STRIPE_SECRET_KEY`, `STRIPE_CLI_WEBHOOK_SECRET` |
| `create-portal-session` | Stripe customer portal | `STRIPE_SECRET_KEY` |
| `create-trial-subscription` | Free trial setup | `STRIPE_SECRET_KEY` |
| `get-invoices` | Fetch Stripe invoices | `STRIPE_SECRET_KEY` |
| `manage-seats` | Seat-based billing | `STRIPE_SECRET_KEY` |
| `sync-stripe-quantities` | Sync seat counts | `STRIPE_SECRET_KEY` |
| `dev-impersonate` | Dev-only user impersonation. Local only: never deploy it, it signs in as any user | `DEV_IMPERSONATE_SECRET` |
| `send-quote` | Send a quote proposal for signature | `PDF_RENDER_URL`, `PDF_RENDER_SECRET`, `APP_URL`, `RESEND_API_KEY` (without it the link is made but not emailed) |
| `download-quote` | Download a quote proposal's document as a PDF | `PDF_RENDER_URL`, `PDF_RENDER_SECRET` |
| `export-google-doc` | Copy a quote proposal's document into Google Drive as a Google Doc | Google OAuth secrets |
| `proposal-engine` | AI-written proposal documents (draft, patch, refill) | `ANTHROPIC_API_KEY` |
| `bid-ingest` | Extract lines from uploaded bid quote files | `ANTHROPIC_API_KEY` |
| `bid-chat` | Pricing chat, Apply / reject of proposed changes, bid versions | `ANTHROPIC_API_KEY` |
| `ask` | Dashboard assistant: read tools plus propose-only actions | `ANTHROPIC_API_KEY` |
| `proposal-setup` | Knowledge → Proposal Style assistant: drafts the proposal kit, propose-only saves | `ANTHROPIC_API_KEY` |
| `knowledge-read` | Knowledge articles: suggests a title and type for a file, transcribes pages without text | `ANTHROPIC_API_KEY` |
| `knowledge-write` | Knowledge, Write with AI: drafts an article from what the dealer says and what's in Knowledge | `ANTHROPIC_API_KEY` |
| `google-oauth-callback` | Google OAuth flow | Google OAuth secrets |
| `get-mapbox-token` | Mapbox proxy | `MAPBOX_PUBLIC_TOKEN` |
| `track-shipment` | Register / refresh / detect carrier tracking | `AFTERSHIP_API_KEY` (or `EASYPOST_API_KEY`) |
| `refresh-shipment-tracking` | Hourly tracking poll (pg_cron) | Same, plus service role |
| `tracking-webhook` | Carrier status push from the provider | `TRACKING_WEBHOOK_SECRET`, `TRACKING_SIGNING_SECRET` |

---

## Troubleshooting

### CORS errors calling edge functions

Edge function calls from the frontend must go through `http://127.0.0.1:54321/functions/v1/<name>`. If the URL is missing `/functions/v1/`, the request hits the API gateway root which doesn't return CORS headers. Verify `VITE_SUPABASE_URL` is set correctly.

### "Email service not configured"

`RESEND_API_KEY` is not set in `supabase/.env`. Add it and restart `supabase functions serve`.

### "Stripe secret key not configured"

`STRIPE_SECRET_KEY` is not set in `supabase/.env`. Add your test-mode secret key from the Stripe Dashboard.

### Edge function changes not reflecting

Restart `supabase functions serve`. The CLI watches for file changes but occasionally needs a restart for env changes.

### Database migrations out of sync

```bash
supabase db reset
```

This drops and recreates the local database with all migrations applied.
