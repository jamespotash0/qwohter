# Environment Variables

## Frontend (Vite)

All client-side variables must be prefixed with `VITE_`.

**Location:** `.env` or `.env.local`

```bash
# Required - Supabase
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...

# Required - Stripe (publishable key)
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_...
VITE_STRIPE_PUBLISHABLE_KEY_TEST=pk_test_...

# Optional - Sentry
VITE_SENTRY_DSN=https://...@sentry.io/...

# Optional - PostHog (Product Analytics)
VITE_POSTHOG_KEY=phc_...
VITE_POSTHOG_HOST=https://us.i.posthog.com

# Optional - Google
VITE_GOOGLE_CLIENT_ID=...googleusercontent.com
```

### Usage in Code

```typescript
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const stripeKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
```

## Edge Functions (Supabase Secrets)

Set via Supabase Dashboard → Settings → Edge Functions → Secrets

Or via CLI:

```bash
supabase secrets set STRIPE_SECRET_KEY=sk_...
```

### Stripe

```bash
STRIPE_SECRET_KEY=sk_live_...           # or sk_test_... for development
STRIPE_WEBHOOK_SECRET=whsec_...         # Webhook signing secret
STRIPE_PRICE_ID=price_...               # Default subscription price
```

### Resend (Email)

```bash
RESEND_API_KEY=re_...
```

### Anthropic (Proposal engine)

```bash
ANTHROPIC_API_KEY=sk-ant-...   # read by proposal-engine
```

### Google OAuth

```bash
GOOGLE_OAUTH_CLIENT_ID=...googleusercontent.com
GOOGLE_OAUTH_CLIENT_SECRET=GOCSPX-...
```

### Sign in with Google (Supabase Auth)

Hosted: set in Supabase dashboard → Auth → Providers → Google. Local: `supabase/.env`, read by `supabase start` through `config.toml`.

```bash
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=...googleusercontent.com
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOCSPX-...
```

The Google client's authorized redirect URIs need each Supabase project's `/auth/v1/callback` (local: `http://127.0.0.1:54321/auth/v1/callback`).

### Sign in with Microsoft (Supabase Auth, off until set up)

1. Microsoft Entra admin center → App registrations → New registration. Supported account types: **any organizational directory and personal Microsoft accounts**. Redirect URI (Web): `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Certificates & secrets → new client secret; copy the **Value**, not the ID.
3. Supabase dashboard → Auth → Providers → Azure: Application (client) ID, the secret, and Azure Tenant URL `https://login.microsoftonline.com/common`.
4. Vercel (frontend): `VITE_MICROSOFT_SIGN_IN=true`, then redeploy. Without it the button shows disabled.

```bash
VITE_MICROSOFT_SIGN_IN=true
```

### Carrier tracking

All optional. With none of them set, shipments are still recorded and their
status is moved by hand — the back office does not fall over because nobody has
bought a tracking subscription.

```bash
TRACKING_PROVIDER=aftership             # aftership (default) | easypost | manual
AFTERSHIP_API_KEY=asat_...              # required when provider is aftership
AFTERSHIP_API_VERSION=2025-07           # URL-segment API version; bump without a deploy
EASYPOST_API_KEY=EZAK...                # required when provider is easypost
TRACKING_WEBHOOK_SECRET=...             # shared secret for the tracking-webhook endpoint
TRACKING_SIGNING_SECRET=...             # the provider's webhook signing secret (AfterShip/EasyPost)
```

`TRACKING_WEBHOOK_SECRET` is compared in constant time against a `?token=` query
parameter (or an `x-tracking-token` header). `TRACKING_SIGNING_SECRET` checks the
provider's HMAC on the body (`aftership-hmac-sha256` or EasyPost's `x-hmac-signature`).
Without both set, `tracking-webhook` refuses every call rather than accepting
unauthenticated status writes. Give the
provider the URL as:

```
https://<project>.supabase.co/functions/v1/tracking-webhook?token=<secret>
```

The hourly poller reaches its edge function through pg_cron, which reads two
**Supabase Vault** secrets rather than environment variables:

```sql
select vault.create_secret('https://<project>.supabase.co/functions/v1', 'edge_functions_base_url');
select vault.create_secret('<service role key>', 'service_role_key');
```

Without `edge_functions_base_url` the scheduled job logs a warning and does
nothing — deliberately, so a misconfigured environment fails loudly instead of
silently never polling. `track-shipment` still works from the UI meanwhile.

### Application

```bash
APP_URL=https://www.qwohter.com         # Base URL for links in emails
```

### Usage in Edge Functions

```typescript
const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
const resendKey = Deno.env.get('RESEND_API_KEY');
```

## Supabase Auth (SMTP)

Configure in Supabase Dashboard → Authentication → SMTP Settings

For Resend:

```
Host: smtp.resend.com
Port: 465
Username: resend
Password: <RESEND_API_KEY>
Sender email: noreply@qwohter.com
Sender name: Qwohter
```

## Local Development

### Dev Scripts

| Command | Database | Env File |
|---------|----------|----------|
| `npm run dev` | Remote Supabase (production) | `.env.development` |
| `npm run dev:local` | Local Supabase (`127.0.0.1:54321`) | `.env.localdb` |

`dev:local` uses Vite's `--mode localdb` to load `.env.localdb` instead of `.env.development`. Both modes get identical dev settings (sourcemaps, no minification, `__DEV__` = true).

### .env.localdb

```bash
# Local Supabase (used by npm run dev:local)
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<local anon key from supabase start>
```

### Edge Functions Local

Create `supabase/.env.local`:

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
RESEND_API_KEY=re_...
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
APP_URL=http://localhost:5173
```

Run with:

```bash
supabase functions serve --env-file supabase/.env.local
```

## Vercel (Production)

Set in Vercel Dashboard → Project → Settings → Environment Variables

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_...
VITE_SENTRY_DSN=https://...
VITE_POSTHOG_KEY=phc_...
VITE_POSTHOG_HOST=https://us.i.posthog.com
VITE_GOOGLE_CLIENT_ID=...
```

### PDF renderer (`/api/render-pdf`)

Server-side only, never `VITE_`. `send-quote` calls it, so the edge functions need the same secret and the address: `PDF_RENDER_URL=https://<app>/api/render-pdf`.

```bash
PDF_RENDER_SECRET=<long random string>   # required; the function answers 401 to everything while it is unset
CHROME_PATH=...                          # local only: use this Chrome instead of @sparticuz/chromium
CHROME_PROFILE_DIR=...                   # local only: temporary profile directory for that Chrome
PDF_RENDER_TIMEOUT_MS=30000              # optional; default 30000, answers 504 when exceeded
PDF_RENDER_MAX_RSS_MB=1400               # optional; Chrome is killed (422) if its processes grow past this
```

The function (`memory` and `maxDuration` are set for it in `vercel.json`) needs Node 22 or newer, which `@sparticuz/chromium` requires (`engines` in package.json).
It renders with JavaScript off and aborts every request except `data:` URLs, so the document must carry its logo and any image inline.
Answers: 401 bad or missing secret, 413 over 2 MB, 422 with a reason when the document can't be printed legibly (a table too wide to read, text hidden by a fixed-size box, over 60 pages, or too heavy to lay out), 503 with `retry-after` if Chrome died mid-render (retry), 504 on timeout.

## Validation

### Frontend Startup

```typescript
// src/config/env.ts
const required = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_STRIPE_PUBLISHABLE_KEY',
];

for (const key of required) {
  if (!import.meta.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}
```

### Edge Function Startup

```typescript
const required = ['STRIPE_SECRET_KEY', 'RESEND_API_KEY'];

for (const key of required) {
  if (!Deno.env.get(key)) {
    throw new Error(`Missing required secret: ${key}`);
  }
}
```

## Security Notes

1. **Never commit secrets** - Use `.env.local` (gitignored)
2. **Never expose server secrets** - Don't prefix with `VITE_`
3. **Rotate compromised keys** - Immediately if leaked
4. **Use test keys** for development - Stripe test mode, etc.
