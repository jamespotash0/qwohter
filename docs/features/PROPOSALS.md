# Proposals System

> **Location:** `src/services/proposalsService.ts`, `src/components/features/proposals/`

## Data Model

```typescript
interface Proposal {
  id: string;
  proposal_number: string;           // Auto-generated (e.g., "SR-1005.2")
  organization_id: string;
  form_id: string;                   // Form template used
  form_data: Record<string, any>;    // JSONB - all form fields

  status: 'Draft' | 'Submitted' | 'On-Hold' | 'Won' | 'Rejected' | 'Pending Approval';

  // Direct columns for querying
  project_name?: string;
  client_name?: string;
  client_company?: string;
  job_location?: string;
  total_value?: number;

  // Completion tracking
  is_complete?: boolean;             // Auto-calculated
  completed_at?: string;             // First completion timestamp

  // Versioning
  parent_proposal_id?: string;       // Links to parent version
  is_main_version: boolean;          // True for the "current" version

  // Project board
  is_on_board: boolean;              // True if sent to project board

  // Timestamps
  submitted_at?: string;
  won_at?: string;
  rejected_at?: string;
  created_at: string;
  updated_at: string;

  // Documents
  google_doc_id?: string;            // Generated document
  documents_count?: number;          // Attached files count
}
```

## Status Workflow

### Available Statuses

| Status | Description | Access |
|--------|-------------|--------|
| `Draft` | Work in progress, not sent to client | Edit allowed |
| `Pending Approval` | Awaiting admin/owner approval | View only |
| `Submitted` | Sent to client, awaiting response | View only |
| `Won` | Client accepted | View only, can send to board |
| `Rejected` | Client declined | View only, can reopen |

### Status Transitions

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│   Draft ──────────────────────────────────────► Submitted   │
│     │         (Admin/Owner direct)                  │       │
│     │                                               │       │
│     └──────────► Pending Approval ──────────────────┘       │
│                 (Member with approval required)  (Approved) │
│                                                             │
│   Submitted ──────────────► Won ◄────────────────┐         │
│       │                      │                   │         │
│       │                      ▼                   │         │
│       └─────────────────► Rejected ──────────────┘         │
│                           (Can reopen to Draft/Submitted)   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Status Change Side Effects

| Transition | Side Effects |
|------------|--------------|
| Any → Won | Sets `won_at`, auto-promotes to main version, enables "Send to Board" |
| Won → Any | Removes from project board if `is_on_board`, clears `won_at` |
| Any → Rejected | Sets `rejected_at` |
| Any → Submitted | Sets `submitted_at` |
| Status change | Triggers email & in-app notifications (async, non-blocking) |

### Approval Workflow

When `require_proposal_approval` is enabled in organization settings:

```
1. Member clicks "Submit" on proposal
2. Status changes to "Pending Approval"
3. Notification sent to Admin/Owner users
4. Admin/Owner reviews proposal
5a. Approve → Status becomes "Submitted", notification to creator
5b. Reject → Status returns to "Draft", notification to creator
```

## Proposal Numbering

**Configuration:** `src/services/numberingConfigService.ts`

### Format

`{prefix}-{number}.{version}`

| Part | Source | Example |
|------|--------|---------|
| Prefix | Document type setting | "P", "Q", "SR", "BID" |
| Number | Auto-incrementing per org | 1001, 1002, 1003 |
| Version | Revision count (optional) | .2, .3 |

### Examples

- `P-1001` - First proposal
- `Q-2050.2` - Second version of proposal 2050
- `SR-1005` - Service request

### Number Generation

```typescript
// Auto-generated on proposal creation
const proposalNumber = await generateProposalNumber(organizationId, documentType);
// Returns: "P-1001"

// Version number on revision
const versionNumber = await generateProposalVersion(parentProposalNumber);
// P-1001 → P-1001.2
```

## Versioning System

### How It Works

- Each revision creates a new proposal record
- `parent_proposal_id` links to the original
- `is_main_version` marks which version shows in table
- Table collapses version groups by default

### Version Operations

| Operation | Behavior |
|-----------|----------|
| Create version | Copies parent data, generates new number (P-1001 → P-1001.2) |
| Set main version | Updates `is_main_version` flag, old main becomes non-main |
| Delete version | If main version deleted, auto-promotes most recent |
| Delete group | Deletes all versions in the group |

### Grouping Logic

**Location:** `src/utils/proposalVersionGrouping.ts`

```typescript
// Groups proposals by base number (without version suffix)
groupProposals(proposals) → Map<baseNumber, Proposal[]>

// Determines display:
// - Main version shown in table
// - "N more" button shows count of other versions
// - Click expands to show all versions
```

## EnhancedProposalsTable

**Location:** `src/components/features/proposals/table/EnhancedProposalsTable.tsx` (~1,286 lines)

### Features

| Feature | Description |
|---------|-------------|
| **Multi-column table** | Proposal #, Project, Client, Total, Status, Created, Actions |
| **Column resizing** | Drag column borders to adjust width |
| **Data density** | Compact / Comfortable / Spacious toggle |
| **Pagination** | 10 / 20 / 30 / 50 / 100 rows per page |
| **Advanced search** | Fuse.js powered with suggestions |
| **Bulk operations** | Select one or more rows: change status, archive (restore in the archived view), export, delete |
| **Export** | CSV and PDF export with formatting |
| **Version groups** | Collapsed by default, expandable |
| **Column visibility** | Toggle which columns show |

### Search

- Fuse.js fuzzy search across all fields
- Search suggestions dropdown
- Searches: proposal_number, project_name, client_name, client_company, job_location

### Row Actions

| Action | Condition |
|--------|-----------|
| Edit | Draft status only |
| View | Any status |
| Create version | Any status |
| Set main version | Non-main versions |
| Delete | Any (confirmation required) |
| Archive | Any |
| Send to board | Won status + is_main_version |
| Remove from board | is_on_board = true |

### Status Dropdown

In-table status selector with:
- Confirmation dialogs for risky transitions
- "Pending Approval" shows approve button for Admin/Owner
- Visual status badges with colors

### Persistence

Saved to localStorage:
- Column visibility preferences
- Page size preference
- Expanded/collapsed version groups

## Proposal Completion

**Location:** `src/utils/proposalCompletion.ts`

### Requirements

| Section | Required Fields |
|---------|-----------------|
| Info | All fields except jobNotes (need jobLocation OR jobLocationName) |
| Pricing | Subtotal > $0 |
| Lead Times | At least 1 phase |
| Miscellaneous | Optional |
| Documents | Optional |

### Completion Functions

```typescript
// Simple boolean check
isProposalComplete(proposal) → boolean

// Detailed breakdown with percentages
calculateProposalCompletion(proposal) → {
  isComplete: boolean;
  percentage: number;
  sections: { info: boolean, pricing: boolean, ... };
  missing: string[];
}

// Human-readable missing items
getMissingForCompletion(proposal) → string[]
// ["Project name", "Client information", "At least one product"]
```

## E-Signature Flow

Quote proposals (`flow = 'quote'`) and legacy ones share the signing page, the link table and the PDF hash check.

| | Legacy (Google Docs) | Quote |
|---|---|---|
| Sent by | `send-for-signature` (removed 2026-12-10: no new links; ones already sent still sign) | `send-quote` (see [EDGE_FUNCTIONS.md](../guides/EDGE_FUNCTIONS.md#send-quote)) |
| Document | Google Doc export | The saved document (`proposal_renders`), printed by `/api/render-pdf` |
| Link is for | The proposal | One version, variation, document and total, which can't change |
| Sending again | Adds a link; older ones keep working | Same document, same details: the same link. Otherwise replaces that customer's link, and every link to an older version |
| Place to sign | First `Signature: ____` found, else an added page | The "Accepted for …" block `printDocument()` adds after the closing text; the date and the signer's printed name go on their own blanks (the name stays blank if it doesn't fit or the font lacks its letters) |
| Signing | Separate writes | One database step, after the signed PDF is stored. Refused: no signature row and no file are kept |

**Links that can't be used** (`_shared/signing/status.ts`, both flows): signed, replaced or cancelled (`Revoked`), and expired
links don't open, record views, sign or get reminders. A quote's link also needs its proposal to be `Submitted`. The page
shows the reason. An unknown link and a malformed one get the same answer.

**When signing fails** (both flows), `submit-signature` adds `retry: true` only if nothing was saved and trying again can work. The
page then shows the message on the form and keeps the name, signature and checkbox. Every other answer ends the form: a link that can't be used,
a document that can't be signed, and "We couldn't confirm that your signature was saved", which asks the customer to open the link
again first. A gateway error or a lost connection counts as that last one; only our own function answers with `error`.

**After signing** (both flows), the customer gets a copy, the person who sent the link (else the proposal's creator) is told, and
a creator who is someone else gets their own email if their preferences allow it: one email per person. Each carries the signed PDF, byte for byte the stored file, named
like "P1003 signed.pdf". The download button in them works for 7 days. Over 10 MB the email has the button only and says so
(`_shared/signing/signed-email.ts`). A failed email never undoes a signature.

The steps below are the legacy flow. Its sender, `send-for-signature` (Google Doc export), was removed on 2026-12-10, so step 1 no longer happens; links already sent still go through steps 2 to 5.

**Location:** `src/services/proposalSigningService.ts`

```
1. sendForSignature(proposalId, clientEmail)
   └─ Creates signing token in proposal_signing_tokens
   └─ Exports Google Doc as PDF
   └─ Computes SHA-256 hash of unsigned PDF → stored as unsigned_pdf_hash
   └─ Scans PDF for "Signature: ____" markers (from {{SIGNATURE_BLOCK}})
   └─ Stores detected positions in signature_positions (JSONB)
   └─ White-outs marker text and adds "[ Sign Here ]" indicator
   └─ Uploads unsigned PDF to storage
   └─ Emails client with signing link (/sign/:token)

2. Client clicks link → viewSigningPage(token)
   └─ Token validated
   └─ Rate limited (20 views/min via check_auth_rate_limit)
   └─ Logs signature_viewed event

3. Client signs → submitSignature(token, signatureData)
   └─ Rate limited (5 submissions/min)
   └─ Verifies unsigned PDF hash (tamper detection)
   └─ Embeds signature at detected position (or appends page if no markers)
   └─ Uploads signed PDF
   └─ Updates proposal status to "Won"
   └─ Sends notification to creator

4. Token expires after 30 days
5. Reminder emails sent on schedule (if enabled)
```

### Auto-Detect Signature Placement

When a legacy link was sent, the system scanned the exported PDF for signature markers:

1. Uses `pdfjs-dist` to parse the PDF and locate `"Signature: ____"` text (placed via the `{{SIGNATURE_BLOCK}}` template variable)
2. Records the page number and coordinates of each detected marker
3. White-outs the marker text and renders a `"[ Sign Here ]"` indicator at the same position
4. Stores detected positions in `proposal_signing_tokens.signature_positions` (JSONB)
5. When the signer submits their signature, it is placed at the detected coordinates instead of appending a separate signature page
6. Falls back to `'page'` mode (signature on a new appended page) if no markers are detected

### PDF Tamper Detection

Prevents modification of the unsigned PDF between send and sign:

1. A **SHA-256 hash** is computed from the unsigned PDF bytes when the legacy link was sent
2. Hash stored in `proposal_signing_tokens.unsigned_pdf_hash`
3. Before embedding the signature in `submit-signature`, the stored hash is compared against a fresh hash of the current PDF in storage
4. If the hashes do not match, signing is **rejected** and a `'TamperDetected'` event is logged in `proposal_signing_activity`

### Signature Reminders

Automated email reminders for unsigned proposals:

**Configuration UI:** `ManageRemindersDialog` (Proposals › row menu › reminders) for links already sent; quote links take theirs from `send-quote`:
- Checkbox to enable/disable reminders (default: enabled)
- Interval selector (default: every 3 days)
- Maximum reminders cap (default: 3)

**Storage:** `proposal_signing_tokens.reminder_config` (JSONB):
```json
{
  "enabled": true,
  "interval_days": 3,
  "max_reminders": 3
}
```

**Tracking columns:**
- `last_reminder_sent_at` - timestamp of most recent reminder
- `reminder_count` - number of reminders sent so far

**Processing:** The `signature-reminders` edge function runs hourly via `pg_cron`. It:
1. Queries tokens with `status = 'Pending'` or `'Viewed'` where reminders are enabled, and skips expired ones and quotes that are no longer `Submitted`
2. Checks if enough time has elapsed since `last_reminder_sent_at` (or `created_at` for the first reminder)
3. Skips tokens that have reached `max_reminders`
4. Sends reminder email via Resend
5. Logs a `'Reminder'` event in `proposal_signing_activity`

### Rate Limiting on Signing Endpoints

Signing endpoints are rate-limited using the existing `auth_rate_limits` table and `check_auth_rate_limit()` function:

| Action | Key | Limit |
|--------|-----|-------|
| Get signing data | `signing-get` | 10 requests/minute |
| Submit signature | `signing-submit` | 5 requests/minute |
| Track signing view | `signing-view` | 20 requests/minute |

- Returns HTTP 429 if the rate limit is exceeded
- Fails open on errors (signing proceeds if the rate limit check itself fails)
- The `auth_rate_limits` CHECK constraint was extended to include the new action types

### Signing Token Table

```sql
proposal_signing_tokens
├── id (uuid, PK)
├── proposal_id (FK → proposals)
├── token (unique signing URL token)
├── client_email
├── expires_at (typically 30 days)
├── signed_at
├── signature_data (JSONB - signature image, metadata)
├── signature_positions (JSONB - detected marker coordinates)
├── unsigned_pdf_hash (text - SHA-256 hash for tamper detection)
├── reminder_config (JSONB - {enabled, interval_days, max_reminders})
├── last_reminder_sent_at (timestamptz)
├── reminder_count (integer, default 0)
└── created_at
```

## React Query Hooks

**Location:** `src/hooks/queries/useProposals.ts`

### Query Hooks

| Hook | Purpose |
|------|---------|
| `useProposals(orgId)` | Fetch all proposals with realtime |
| `useProposal(id)` | Single proposal by ID |
| `useArchivedProposals(orgId)` | Archived proposals |

### Mutation Hooks

| Hook | Purpose |
|------|---------|
| `useCreateProposal()` | Create new proposal |
| `useUpdateProposal()` | Update proposal data |
| `useDeleteProposal()` | Delete proposal |
| `useUpdateProposalStatus()` | Status changes with notifications |
| `useArchiveProposal()` | Archive (soft delete) |
| `useUnarchiveProposal()` | Restore from archive |
| `useCreateProposalVersion()` | Create revision |
| `useDeleteVersionGroup()` | Delete all versions |
| `useDeleteVersionWithPromotion()` | Delete with auto-promotion |
| `useSetMainVersion()` | Designate main version |

### Query Keys

```typescript
proposalQueryKeys = {
  all: ['proposals'],
  lists: () => ['proposals', 'list'],
  list: (orgId, filters) => ['proposals', 'list', orgId, filters],
  details: () => ['proposals', 'detail'],
  detail: (id) => ['proposals', 'detail', id],
  archived: (orgId) => ['proposals', 'archived', orgId],
}
```

## Project Board Integration

When proposal status changes to "Won":

1. "Send to Project Board" button becomes available
2. Click creates project linked via `proposal_id`
3. Sets `is_on_board = true` on proposal
4. Project appears in first workflow column
5. Proposal shows "On Board" indicator

When proposal leaves "Won" status:
1. Automatically removed from project board
2. `is_on_board` set to false
3. Associated project record deleted (or unlinked)

## Statistics Dashboard

**Location:** `src/pages/Proposals.tsx`

| Stat | Calculation |
|------|-------------|
| Total proposals | Count of main versions only |
| Submitted | Count with status = 'Submitted' |
| Won this month | Count won in current month |
| Active value | Sum of total_value where status = 'Draft' OR 'Submitted' |

## Key Files

### Services
- `src/services/proposalsService.ts` - Core CRUD, versioning, status (~1,200 lines)
- `src/services/proposalSigningService.ts` - E-signature logic
- `src/services/numberingConfigService.ts` - Proposal numbering

### Components
- `src/components/features/proposals/table/EnhancedProposalsTable.tsx` - Main table (~1,286 lines)
- `src/features/proposals/components/ProposalEditor.tsx` - Form editor (~751 lines)

### Hooks
- `src/hooks/queries/useProposals.ts` - React Query hooks (~390 lines)

### Utilities
- `src/utils/proposalVersionGrouping.ts` - Version grouping logic (~248 lines)
- `src/utils/proposalCompletion.ts` - Completion calculation (~248 lines)

### Pages
- `src/pages/Proposals.tsx` - Main page with stats and handlers (~570 lines)

## Database Schema

```sql
-- proposals table
id                   uuid PRIMARY KEY
proposal_number      text UNIQUE
organization_id      uuid REFERENCES organizations(id)
form_id              uuid REFERENCES forms(id)
form_data            jsonb
status               text CHECK (status IN ('Draft', 'Submitted', 'On-Hold', 'Won', 'Rejected', 'Pending Approval'))
project_name         text
client_name          text
client_company       text
job_location         text
total_value          numeric
is_complete          boolean DEFAULT false
completed_at         timestamptz
parent_proposal_id   uuid REFERENCES proposals(id)
is_main_version      boolean DEFAULT true
is_on_board          boolean DEFAULT false
google_doc_id        text
submitted_at         timestamptz
won_at               timestamptz
rejected_at          timestamptz
created_by           uuid REFERENCES profiles(id)
created_by_name      text  -- Denormalized for deleted user display
created_at           timestamptz
updated_at           timestamptz
is_archived          boolean DEFAULT false
```
