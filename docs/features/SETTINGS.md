# Settings System

> **Location:** `src/pages/Settings.tsx`, `src/components/features/settings/`

## Overview

Settings are organized into sections with role-based access control. Some sections are only visible to Admin/Owner roles.

### Navigation

Settings uses an **inner sidebar** (`src/components/features/settings/SettingsSidebar.tsx`)
that sits *beside* the main app sidebar rather than replacing it. It lists the
sections vertically and carries a Back button that returns to the previous page
(falling back to `/dashboard` on a cold deep-link). The active section is
mirrored in the `?tab=` query param, so deep links still work.

Settings is reached from the profile menu in the app top bar; it is not a main
sidebar item.

## Settings Tabs

| Tab | Access | Description |
|-----|--------|-------------|
| Account | All users | Profile, email, password |
| Organization | Admin+ | Company info, logo, numbering config |
| Team | Admin+ | Invite/manage members, roles |
| Plan & Billing | Admin+ | Subscription, invoices, payment method |
| Notifications | All users | Email preferences per notification type |
| Integrations | Admin+ | Google Docs, QuickBooks connections |
| Appearance | All users | Theme settings (light/dark/system) |
| AI Activity | Owner/Admin | What the team asks the AI and what it changed ([BIDS.md](BIDS.md#ai-activity)) |
| Proposals (Quoting group) | All users read; Owner/Admin edit | Proposal style set up by chatting with an assistant |

## Account Settings

**Location:** `src/components/features/settings/AccountTab.tsx`

### Profile

- Full name
- Email (requires re-verification if changed)
- Avatar upload

### Password

- Current password verification
- New password with strength requirements
- Confirmation field

### Danger Zone

- Delete account (requires password confirmation)
- Transfers ownership if user is org owner

## Organization Settings

**Location:** `src/components/features/settings/OrganizationTab.tsx`

### Company Information

```typescript
interface OrganizationInfo {
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  phone?: string;
  website?: string;
  logo_url?: string;
}
```

### Logo Upload

- Supported formats: PNG, JPG, SVG
- Max size: 2MB
- Stored in Supabase Storage
- Used in proposals, emails, landing page

### Proposal Numbering

```typescript
interface NumberingConfig {
  prefix: string;              // e.g., "SR", "Q", "EST"
  startNumber: number;         // Next number to use
  digitPadding: number;        // e.g., 4 → "SR-0001"
  includeYear: boolean;        // e.g., "SR-2024-0001"
}
```

## Team Settings

**Location:** `src/components/features/settings/TeamTab.tsx`

### Member Management

- View all organization members
- Change member roles (Admin/Owner only)
- Remove members (updates Stripe seat count)
- View pending invitations

### Invitations

```typescript
interface Invitation {
  id: string;
  email: string;
  role: 'Admin' | 'Member';
  invited_by: string;
  expires_at: string;          // 48 hours from creation
  status: 'pending' | 'accepted' | 'expired';
}
```

### Role Permissions

| Permission | Owner | Admin | Member |
|------------|-------|-------|--------|
| View proposals | ✅ | ✅ | ✅ |
| Create proposals | ✅ | ✅ | ✅ |
| Delete proposals | ✅ | ✅ | ❌ |
| Manage team | ✅ | ✅ | ❌ |
| Billing access | ✅ | ✅ | ❌ |
| Organization settings | ✅ | ✅ | ❌ |
| Transfer ownership | ✅ | ❌ | ❌ |

## Workflow Settings

**Location:** Organization settings or dedicated workflow tab

### Proposal Approval

```typescript
interface WorkflowSettings {
  require_proposal_approval: boolean;
}
```

When enabled:
1. Members submit proposals → Status: `Pending Approval`
2. Admin/Owner must approve before sending to client
3. Approved → Status: `Submitted`
4. Rejected → Returns to `Draft` with feedback

## Billing Settings

**Location:** `src/components/features/settings/BillingTab.tsx`

See [BILLING.md](./BILLING.md) for comprehensive billing documentation.

### Quick Overview

- Current plan and status
- Next billing date
- Payment method management
- Invoice history
- Manage subscription (via Stripe Portal)

## Notification Settings

**Location:** `src/components/features/settings/NotificationsTab.tsx`

See [NOTIFICATIONS.md](./NOTIFICATIONS.md) for notification types.

### Preferences UI

- Global email toggle
- Per-type toggles (signature events, proposals, tasks, etc.)
- Custom email address option

## Integration Settings

**Location:** `src/components/features/settings/IntegrationsTab.tsx`

### Google Docs

- Connection status
- Connect/Disconnect buttons
- Template folder selection

See [GOOGLE_INTEGRATION.md](./GOOGLE_INTEGRATION.md) for details.

### QuickBooks

- Connection status (if implemented)
- Sync settings

## Appearance Settings

**Location:** `src/components/features/settings/AppearanceTab.tsx`

```typescript
interface AppearanceSettings {
  theme: 'light' | 'dark' | 'system';
  // Future: custom accent colors, density
}
```

Persisted to Zustand store with localStorage.

## Proposals (Quoting)

**Location:** `src/components/features/settings/QuotingTab.tsx`, edge function `proposal-setup`

One chat. Owners and admins drop 1–5 past proposals (PDFs, stored in the `proposal-kit-samples` bucket and `proposal_kit_samples`) or just describe how they like proposals laid out. The assistant drafts rules, asks one question at a time about cases the samples don't settle, and shows the closing text it found verbatim. Every change is a card the dealer saves (Save / Edit / Cancel); nothing is written until then, and Save writes through the dealer's own client (`proposal_kits` RLS):

- `save_rules` → `proposal_kits.rules_md` (rendered; Edit opens the markdown)
- `save_locked_block` → one entry in `proposal_kits.locked_blocks` (sandboxed preview). Only p, div, ol, ul, li, b, i, u, br, strong, em, with no attributes or comments; the only fields allowed are `{{terms.depositPct}}`, `{{terms.validityDays}}`, `{{terms.paymentTerms}}`. The `acceptance` block must contain `Signature: ____` (4+ underscores).
- `set_terms` → `proposal_kits.terms` (`depositPct`, `validityDays`, `paymentTerms`), the source of truth for the deposit; editable before saving
- `remove_sample` → deletes the sample row and file

At most 5 samples per org (insert trigger) and 10 MB per PDF (bucket limit). A PDF goes to the model only on the turn it is uploaded; later turns know samples by name. Members see the saved style read-only.

## Key Files

- `src/pages/Settings.tsx` - Main settings page with tab routing
- `src/components/features/settings/AccountTab.tsx`
- `src/components/features/settings/OrganizationTab.tsx`
- `src/components/features/settings/TeamTab.tsx`
- `src/components/features/settings/BillingTab.tsx`
- `src/components/features/settings/NotificationsTab.tsx`
- `src/components/features/settings/IntegrationsTab.tsx`
- `src/components/features/settings/AppearanceTab.tsx`
