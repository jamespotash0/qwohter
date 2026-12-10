# Admin Panel

> **Location:** `src/features/admin/`

## Access Control

**Requirement:** `is_super_admin = true` in profiles table

Only super admins can access the admin panel. This is a global flag, not organization-specific.

Super admins sign in at `/sign-in` like anyone else and land on `/admin` (email and Google both). Opening `/admin` signed out goes straight to `/sign-in`. The sidebar's **Sign out** ends the session.

## Routes

| Route | Component | Description |
|-------|-----------|-------------|
| `/admin` | AdminDashboard | Main admin dashboard |
| `/admin/appinvite` | AppInvite | Send signup invitations |
| `/admin/ai-costs` | AdminAICostsPage | AI spend this month or last: by company (with per-seat and % of the $10/seat cap), feature, model and person, from `admin_ai_costs()` |

## Features

### App Invitations

**Location:** `src/features/admin/pages/AppInvite.tsx`

Super admins can invite new users to create accounts:

```typescript
interface SignupInvite {
  id: string;
  email: string;
  token: string;                    // Unique invite token
  invited_by: string;               // Super admin who sent
  expires_at: string;               // 7 days from creation
  used_at?: string;
  created_at: string;
}
```

**Invite Flow:**
1. Super admin enters email → Creates `signup_invites` record
2. Email sent with link: `/create-account?appinvite=TOKEN`
3. User clicks link → Pre-fills email, validates token
4. User completes signup → Token marked as used

**Not used yet:** below the form, a table lists every invite not used or revoked: email, sent date, expiry (expired ones in red), whether the email went out, copy link, and **Revoke** (sets `revoked_at`). `src/features/admin/components/PendingInvites.tsx`.

## Admin Dashboard

**Location:** `src/features/admin/pages/AdminDashboard.tsx`

Overview metrics:
- Total organizations
- Total users
- Active subscriptions
- Recent signups
- System health

## Protected Route

Admin routes are protected by:

```typescript
// In router
{
  path: '/admin/*',
  element: (
    <ProtectedRoute requireSuperAdmin>
      <AdminLayout />
    </ProtectedRoute>
  )
}
```

## Key Files

- `src/features/admin/` - Admin feature module
- `src/features/admin/pages/AdminDashboard.tsx` - Main dashboard
- `src/features/admin/pages/AppInvite.tsx` - Signup invitations
- `src/features/admin/components/` - Admin UI components
