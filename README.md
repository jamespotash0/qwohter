# Qwohter

Quoting and job management for dealers and specialty contractors that furnish and install manufactured products (starting with operable walls). The dealer drops in a manufacturer's quote, Qwohter reads it and checks it against its own totals, and the dealer prices it by chatting with an assistant. Every change is a version, and nothing goes to a client without the dealer approving it. After a win, the job runs through the back office: orders, shipments, crews and billing.

The AI reads and interprets; code calculates. Every number on a proposal comes from deterministic code, in integer cents.

Who it's for, positioning and brand: [PRODUCT.md](PRODUCT.md).

## Tech stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, TypeScript, Vite 7, Tailwind CSS, shadcn/ui |
| State | TanStack Query (server), Zustand (UI) |
| Backend | Supabase: PostgreSQL, Auth, Storage, Edge Functions |
| AI | Claude, called from edge functions |
| Payments | Stripe |
| Email | Resend |
| Monitoring | Sentry, Vercel Analytics, PostHog |

## Getting started

Needs Node.js 20.19+ (Vite 7), plus the Supabase CLI and Docker for a local database.

```sh
npm install
npm run dev          # app against the remote (production) Supabase
npm run dev:local    # app against local Supabase at 127.0.0.1:54321
```

Env files, local Supabase, edge functions and Stripe setup: [docs/guides/LOCAL_DEV.md](docs/guides/LOCAL_DEV.md). Every environment variable: [docs/reference/ENVIRONMENT.md](docs/reference/ENVIRONMENT.md).

## Scripts

```sh
npm run dev            # dev server
npm run build          # production build (bumps public/version.json)
npm run lint           # ESLint
npm run test           # Vitest, watch mode
npm run test:coverage  # coverage report
npm run docs:dev       # docs site at localhost:5174
```

## Documentation

All docs live in [docs/](docs/): architecture, features, guides, reference and plans. [CLAUDE.md](CLAUDE.md) indexes them and holds the coding standards.

## Deployment

The frontend deploys to Vercel on every push to `main` on the `github` remote. Edge functions deploy separately with `supabase functions deploy <name>`; see [docs/guides/EDGE_FUNCTIONS.md](docs/guides/EDGE_FUNCTIONS.md).
