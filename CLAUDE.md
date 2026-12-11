# CLAUDE.md

Essential guidance for Claude Code when working with **Qwohter** - quoting and job management for dealers that furnish and install manufactured products (operable walls first).

Who it's for, positioning, brand and voice: [PRODUCT.md](PRODUCT.md). It stays at the repo root, where the impeccable design plugin reads it.

> **Note:** Directory names use legacy "WallQu/wall-quote-wizard" naming. Do NOT rename.

---

## Quick Commands

```bash
# Development
npm run dev                    # Dev server → remote Supabase (production DB)
npm run dev:local              # Dev server → local Supabase (127.0.0.1:54321)
npm run build                  # Production build (auto-increments version)
npm run lint && npm run build  # Validate before commits

# Testing
npm run test                   # Unit tests (watch mode)
npm run test:coverage          # Coverage report

# Supabase
supabase start                 # Start local Supabase
supabase db reset              # Reset with migrations
supabase functions serve       # Run edge functions locally

# Documentation (VitePress)
npm run docs:dev               # Dev docs site (localhost:5174)
npm run docs:build             # Build static docs site
npm run docs:preview           # Preview built docs
```

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19 + TypeScript, Vite 7, Tailwind CSS, shadcn/ui |
| Backend | Supabase (PostgreSQL + Auth + Storage + Edge Functions) |
| AI | Claude, called from edge functions (bid chat, quote reading, knowledge) |
| State | React Query (server) + Zustand (UI) |
| Payments | Stripe (subscriptions, per-seat pricing) |
| Email | Resend (transactional emails with retry) |
| Integrations | Google Docs/Drive |
| Monitoring | Sentry, Vercel Analytics, PostHog |

---

## Documentation Index

### Architecture (How it works)

| Doc | Description |
|-----|-------------|
| [APP_SHELL.md](docs/architecture/APP_SHELL.md) | Sidebar modes, top bar, profile menu, content frame |
| [AUTH.md](docs/architecture/AUTH.md) | Auth flows, sign-in/out edge cases, rate limiting, onboarding |
| [DATABASE.md](docs/architecture/DATABASE.md) | Schema overview, tables, triggers, indexes |
| [SECURITY.md](docs/architecture/SECURITY.md) | RLS policies, helper functions, security checklist |
| [STATE_MANAGEMENT.md](docs/architecture/STATE_MANAGEMENT.md) | React Query, Zustand, real-time subscriptions |
| [OBSERVABILITY.md](docs/architecture/OBSERVABILITY.md) | Sentry integration, error tracking, stale client detection |

### Features (What it does)

| Doc | Description |
|-----|-------------|
| [PROPOSALS.md](docs/features/PROPOSALS.md) | Versioning, e-signature, approval workflow, PDF export |
| [PROJECTS.md](docs/features/PROJECTS.md) | Kanban board, tasks, attachments |
| [CONTACTS.md](docs/features/CONTACTS.md) | Contact management, phone validation |
| [BIDS.md](docs/features/BIDS.md) | Bid quoting: quote files in, lines extracted and checked, pricing by chat, Apply creates versions |
| [BACK_OFFICE.md](docs/features/BACK_OFFICE.md) | After the win: shipments and tracking, receiving, work orders and scheduling, change orders, billing handoff, companies, attachments |
| [KNOWLEDGE.md](docs/features/KNOWLEDGE.md) | Help center: articles with files, read and searchable to the page; proposal style set up by chat |
| [NOTIFICATIONS.md](docs/features/NOTIFICATIONS.md) | Email/in-app notifications, retry logic, preferences |
| [SETTINGS.md](docs/features/SETTINGS.md) | All settings tabs, workflow settings |
| [BILLING.md](docs/features/BILLING.md) | Stripe subscriptions, webhooks, seat management |
| [ADMIN.md](docs/features/ADMIN.md) | Super admin panel, product catalog |
| [GOOGLE_INTEGRATION.md](docs/features/GOOGLE_INTEGRATION.md) | OAuth, Google Docs export, Drive |

### Guides (How to do things)

| Doc | Description |
|-----|-------------|
| [NEW_FEATURE_GUIDE.md](docs/guides/NEW_FEATURE_GUIDE.md) | Step-by-step checklist for adding features |
| [TESTING.md](docs/guides/TESTING.md) | Vitest setup, patterns, mocking |
| [EDGE_FUNCTIONS.md](docs/guides/EDGE_FUNCTIONS.md) | Edge function templates, all functions reference |
| [GOOGLE_RISC_SETUP.md](docs/guides/GOOGLE_RISC_SETUP.md) | Google security events configuration |
| [RESEND_SMTP_SETUP.md](docs/guides/RESEND_SMTP_SETUP.md) | Email SMTP configuration |
| [LOCAL_DEV.md](docs/guides/LOCAL_DEV.md) | Local development setup, env files, running services |
| [NEW_PROJECT_SETUP.md](docs/guides/NEW_PROJECT_SETUP.md) | Standing up a new Supabase project: schema scripts, auth config, edge function deploy |
| [DEPLOY_BID_QUOTING.md](docs/guides/DEPLOY_BID_QUOTING.md) | Production deploy of bid quoting: backup, catalog export, migration order, functions |

### Reference

| Doc | Description |
|-----|-------------|
| [ENVIRONMENT.md](docs/reference/ENVIRONMENT.md) | All environment variables |
| [LANDING_PAGE.md](docs/reference/LANDING_PAGE.md) | Landing page components, animations |

### Plans (Future work - NOT implemented)

| Doc | Description |
|-----|-------------|
| [OUTSTANDING.md](docs/plans/OUTSTANDING.md) | What's left to do: before go-live, tabled, not started |
| [dealer-quoting-spec.md](docs/plans/dealer-quoting-spec.md) | Product and technical spec for dealer quoting, end to end |
| [CLIENT_PORTAL_PLAN.md](docs/plans/CLIENT_PORTAL_PLAN.md) | Client portal feature plan |
| [PERMISSIONS_BITMASK_PLAN.md](docs/plans/PERMISSIONS_BITMASK_PLAN.md) | JWT + bitmask permissions (replace per-request DB role checks) |
| [COORDINATOR_AGENT_PLAN.md](docs/plans/COORDINATOR_AGENT_PLAN.md) | Email-based coordinator agent: inbox, thread→job resolution, connector, tiered writes |
| [PORTAL_CONNECTOR_PLAN.md](docs/plans/PORTAL_CONNECTOR_PLAN.md) | Read portal quotes, orders and acks into proposals and jobs via existing AI extraction; no field maps |
| [WALL_CONFIGURATOR_PLAN.md](docs/plans/WALL_CONFIGURATOR_PLAN.md) | Operable wall catalog + rules drafted by AI from manufacturer docs (cited, approved); wizard shows valid options; rule checker |
| [LEADS_PLAN.md](docs/plans/LEADS_PLAN.md) | Leads page for PlanHub and BuildingConnected invites: AI extracts cited facts from bid files, code scores fit, Start Proposal |
| [PROPOSAL_ENGINE_PLAN.md](docs/plans/PROPOSAL_ENGINE_PLAN.md) | AI-written HTML proposals from uploaded samples + rules, code-owned numbers, chat editing; replaces Google Docs |
| [PROJECT_BOARD_ALIGN_PLAN.md](docs/plans/PROJECT_BOARD_ALIGN_PLAN.md) | Rebuild the project board on the task board's shared parts: same columns, drag, card style, filters, panel details |
| [AI_TEMPLATE_AUTHORING_PLAN.md](docs/plans/AI_TEMPLATE_AUTHORING_PLAN.md) | Superseded by the proposal engine plan. Doc variables after the catalog |

---

## Quick Security Reference

**Always use RLS helper functions:**

```sql
-- Check membership
is_active_member(auth.uid(), organization_id)

-- Check role
has_org_role(auth.uid(), organization_id, ARRAY['Admin', 'Owner'])

-- Current user helpers
is_owner_or_admin()
get_current_user_organization()
get_current_user_role()
```

See [SECURITY.md](docs/architecture/SECURITY.md) for full reference.

---

## Coding Standards

### File Limits
- **Max 500 lines per file** - Break up at 400 lines
- **Single responsibility** - One concern per file

### State Management
- **Server state:** Always React Query
- **UI state:** useState (local) or Zustand (global)
- **Never mix:** Keep server and UI state separate

### Comments
- **Be concise** - A line or two. No paragraphs, no essays.
- **Explain why, not what** - The code says what it does; skip narrating it.
- **Comment the surprising** - A workaround, a non-obvious constraint, an order that matters. Obvious code needs nothing.
- **No file-header essays** - One line saying what the file is, if that isn't clear from its name.

```typescript
// Good: short, explains a non-obvious choice
// Net beats list price: taking list makes every margin wrong.

// Bad: a paragraph restating the code and its rationale at length
```

### Naming
- Services: `{feature}Service.ts`
- Hooks: `use{Feature}.ts`
- Components: PascalCase

### Error Handling

Users never see raw database, auth-server or runtime errors. Toasts (both systems) and `InlineError` pass text through `toUserMessage` (`src/lib/userMessage.ts`): technical text becomes "Something went wrong" and goes to Sentry; our own copy shows as written. Rendering an error yourself? Wrap it in `toUserMessage`.

```typescript
try {
  const result = await service.operation(data);
  toast({ title: 'Success', description: 'Done' });
} catch (error) {
  toast({
    title: 'Error',
    description: error instanceof Error ? error.message : 'Unknown error',
    variant: 'destructive',
  });
}
```

---

## Key Files

| System | Files |
|--------|-------|
| Auth | `src/auth/AuthProvider.tsx`, `src/auth/services/authService.ts` |
| Proposals | `src/services/proposalsService.ts`, `src/hooks/queries/useProposals.ts` |
| Query Client | `src/lib/queryClient.ts` |
| Realtime | `src/lib/realtimeSubscriptions.ts` |
| Types | `src/integrations/supabase/types.ts` |

---

## Branching Strategy

- **Production:** `main`, deployed to Vercel on push
- **Staging:** `develop`; changes are tested there before `main`
- **Remote:** push to `github` only. `origin` (Bitbucket) is retired
- **Hotfixes:** branch off `main` as `hotfix/{name}`

---

## Version Management

**Auto-managed** - Do NOT edit `public/version.json`

- Format: `v1.0.{buildNumber}`
- Increments on every build
- Stale client detection every 5 minutes

---

## Documentation Maintenance

**Always update documentation when making changes.** When any code change affects behavior documented in the `docs/` directory, update the relevant `.md` file(s) as part of the same change. This includes:

- New features → Add to the relevant feature doc or create a new one
- New environment variables → Update [ENVIRONMENT.md](docs/reference/ENVIRONMENT.md) and [LOCAL_DEV.md](docs/guides/LOCAL_DEV.md)
- New edge functions → Update [EDGE_FUNCTIONS.md](docs/guides/EDGE_FUNCTIONS.md) and the edge functions table in [LOCAL_DEV.md](docs/guides/LOCAL_DEV.md)
- Schema changes → Update [DATABASE.md](docs/architecture/DATABASE.md)
- Auth changes → Update [AUTH.md](docs/architecture/AUTH.md)
- New guides or setup steps → Update this file's Documentation Index

