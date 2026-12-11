# Google Integration

> **Location:** `src/services/googleDocsIntegrationService.ts`, `supabase/functions/`

## Overview

One admin connects Google for the entire organization. Quote proposals use it two ways: **Copy to… › Google Docs** (proposal header, each row's ⋯ menu in the proposals table, and in bulk for selected rows) copies the saved document into Drive as an editable Doc (`export-google-doc`, HTML converted by Drive, no template), and signed PDFs are copied to the proposal's Drive folder. Edits in the Doc never come back to the app.

Template-based generation (Google Docs templates with `{{variables}}` filled from the old form-based editor) has been removed, along with its functions.

## Scopes and the Drive folder

The app asks only for `drive.file` (files and folders the app itself made), `userinfo.email` and `userinfo.profile`. `drive.file` is
non-sensitive, so the consent screen needs no sensitive or restricted scopes and no yearly security assessment. Nothing reads a
user's other Drive files.

Files go in a "Qwohter" folder the app makes on first use and stores in `google_oauth_tokens.drive_folder_id`, with one subfolder
per proposal. `_shared/google/drive.ts` checks the stored folder on every use. If the app can't reach it (trashed, or a folder ID typed in
before the scope narrowed), it reuses a "Qwohter" folder it made earlier in the root of that Drive, else makes one. Reconnecting
keeps the stored folder (`google-oauth-callback` doesn't write it), and disconnect-then-connect finds the old folder again. There is no folder setting; share the Qwohter folder in Drive to give
the team access.

Organizations connected before 2026-12-10 hold tokens with the old, broader scopes. They keep working; reconnecting gives a narrow one.

## OAuth Flow

```
1. Admin clicks "Connect Google" → getGoogleAuthUrl()
2. Generates secure URL with state nonce
3. User authorizes in Google consent screen
4. Callback → google-oauth-callback edge function
5. Exchanges code for tokens
6. Tokens stored in google_oauth_tokens table
7. Organization marked as connected
```

## Token Storage

**Table:** `google_oauth_tokens`

```typescript
interface GoogleOAuthToken {
  id: string;
  organization_id: string;          // One per org, not per user
  access_token: string;             // Encrypted
  refresh_token: string;            // Encrypted
  expires_at: string;
  scope: string;
  created_at: string;
  updated_at: string;
}
```

### Token Refresh

- Tokens auto-refresh 5 minutes before expiry
- Refresh handled in edge functions before API calls
- If refresh fails, user must reconnect

## Edge Functions

| Function | Purpose |
|----------|---------|
| `export-google-doc` | Copy a quote proposal's document into Drive |
| `google-oauth-callback` | Handle OAuth code exchange |
| `google-disconnect` | Revoke tokens, delete from DB |
| `google-risc-receiver` | Handle Google security events (RISC) |

## RISC (Cross-Account Protection)

**Location:** `supabase/functions/google-risc-receiver/`

Google sends security events when:
- User revokes access
- Account is compromised
- Tokens are invalidated

Handler automatically disconnects affected organizations.

See `docs/guides/GOOGLE_RISC_SETUP.md` for configuration.

## React Query Hooks

**Location:** `src/hooks/queries/useGoogleDocs.ts`

| Hook | Purpose |
|------|---------|
| `useGoogleConnection(orgId)` | Check if connected |
| `useConnectGoogle()` | Initiate OAuth flow |
| `useDisconnectGoogle()` | Revoke connection |
| `useDriveFolders(orgId)` | List Drive folders |

## Key Files

- `src/services/googleDocsIntegrationService.ts` - Client-side service
- `src/hooks/queries/useGoogleDocs.ts` - React Query hooks
- `supabase/functions/export-google-doc/` - Copy to Google Docs
- `supabase/functions/google-oauth-callback/` - OAuth handler
- `supabase/functions/google-disconnect/` - Disconnect handler
- `supabase/functions/google-risc-receiver/` - Security events
- `docs/guides/GOOGLE_RISC_SETUP.md` - RISC configuration guide
