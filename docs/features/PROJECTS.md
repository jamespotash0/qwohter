# Projects & Board System

> **Location:** `src/services/boardService.ts`, `src/services/projectTasksService.ts`, `src/components/features/board/`

## System Overview

The codebase has **two distinct but related systems**:

1. **Project Board** - Kanban-style workflow for managing "Won" proposals
2. **Task Board** - Granular task management with custom columns

```
Proposal (status: Won, is_main_version: true)
        ↓ "Send to Board"
    Project (board item)
        ├── workflow_status (kanban column)
        ├── priority (Low/Medium/High, or none)
        ├── project_tasks[] (linked tasks)
        └── project_attachments[] (files)
```

## Data Models

### Project (Board Item)

```typescript
interface Project {
  id: string;
  organization_id: string;
  proposal_id: string;               // Link to source proposal
  workflow_status: string;           // Current kanban column
  priority: ProjectPriority | null;  // Low | Medium | High, or null for no priority
  completion_date?: string;
  board_order: number;               // Position within column
  created_at: string;
  updated_at: string;
}

type ProjectPriority = TaskPriority; // same three levels as tasks (migration 20261213500000)
```

### Project Task

```typescript
interface ProjectTask {
  id: string;
  project_id: string | null;         // Optional - can be standalone
  proposal_id: string | null;        // Optional link to proposal
  organization_id: string;
  title: string;
  description: string | null;
  status: string;                    // Board column slug (todo, in_progress, done, pending, or custom); never the words 'To Do'/'Done'
  priority: TaskPriority | null;     // Low | Medium | High, or null for no priority
  due_date: string | null;
  reference: string;                 // Auto-generated (e.g., "CW-1", "TES-2")
  position: number;                  // For drag/drop ordering
  created_by: string;
  assignee_ids: string[];            // Everyone assigned; any number
  assigned_to: string | null;        // First of assignee_ids, kept in sync by a trigger
  created_at: string;
  updated_at: string;
}

type TaskPriority = 'Low' | 'Medium' | 'High';
```

### Task Board Column

```typescript
interface TaskBoardColumn {
  id: string;
  organization_id: string;
  name: string;
  slug: string;                      // Unique within org
  color: string;                     // Hex value
  position: number;                  // Order in board
  is_default: boolean;               // Default columns can't be deleted
}
```

Default columns: `To-Do` → `In Progress` → `Done`

### Workflow Column (Project Board)

```typescript
interface WorkflowColumn {
  id: string;
  organization_id: string;
  name: string;
  position: number;
  color?: string;
}
```

Default columns: `New` → `In Progress` → `Review` → `Complete`

### Task Comments & Activity

```typescript
interface TaskComment {
  id: string;
  task_id: string;
  user_id: string;
  content: string;
  mentions: string[];                // Array of user IDs
  parent_id: string | null;          // For threaded replies
  is_edited: boolean;
  created_at: string;
  updated_at: string;
}

interface TaskAttachment {
  id: string;
  task_id: string;
  file_name: string;
  file_path: string;
  file_url: string;
  file_size: number;
  file_type: string;
  attachment_type: 'image' | 'document' | 'video' | 'other';
  uploaded_by: string;
  created_at: string;
}

interface TaskActivity {
  id: string;
  task_id: string;
  user_id: string;
  activity_type: ActivityType;
  metadata: Record<string, any>;     // Flexible change tracking
  created_at: string;
}

type ActivityType =
  | 'created'
  | 'status_changed'
  | 'assigned'
  | 'unassigned'
  | 'priority_changed'
  | 'due_date_changed'
  | 'title_changed'
  | 'description_changed'
  | 'comment_added'
  | 'attachment_added'
  | 'attachment_removed';
```

## Services

### Board Service

**Location:** `src/services/boardService.ts`

Manages projects (board items) and workflow columns:

| Function | Purpose |
|----------|---------|
| `fetchBoardItems(orgId)` | Get projects (filters to Won proposals) |
| `updateBoardItem(id, data)` | Update project |
| `deleteBoardItem(id)` | Remove from board |
| `moveBoardItem(id, columnId, position)` | Move between columns |
| `fetchWorkflowColumns(orgId)` | Get workflow columns |
| `createWorkflowColumn(data)` | Add column |
| `updateWorkflowColumn(id, data)` | Rename/recolor |
| `deleteWorkflowColumn(id)` | Remove column |
| `reorderWorkflowColumns(columns)` | Reorder all |

### Project Tasks Service

**Location:** `src/services/projectTasksService.ts`

| Function | Purpose |
|----------|---------|
| `fetchProjectTasks(projectId)` | Tasks for specific project |
| `fetchOrganizationTasks(orgId)` | All org tasks (includes project info) |
| `createProjectTask(data)` | Create with auto-generated reference |
| `updateProjectTask(id, data)` | Update (tracks changes for activity) |
| `deleteProjectTask(id)` | Delete task |
| `reorderTask(id, newStatus, newPosition)` | Drag/drop with position shifting |
| `assignTask(id, userId)` | Assign to user |
| `updateTaskStatus(id, status)` | Change column |
| `updateTaskPriority(id, priority)` | Change priority |

### Reference Generation

References are `{org_prefix}-{next number}`, e.g. `WAL-5`. `org_prefix` is set once when the company is created and doesn't change on rename, so references and numbering stay stable. Two companies may share a prefix: references are unique per company, not globally.

### Task Board Columns Service

**Location:** `src/services/taskBoardColumnsService.ts`

| Function | Purpose |
|----------|---------|
| `fetchTaskBoardColumns(orgId)` | Get all columns |
| `createTaskBoardColumn(data)` | Create column |
| `updateTaskBoardColumn(id, data)` | Update name/color |
| `deleteTaskBoardColumn(id)` | Delete (if not default) |
| `reorderTaskBoardColumns(columns)` | Reorder all |

### Task Comments Service

**Location:** `src/services/taskCommentsService.ts`

| Function | Purpose |
|----------|---------|
| `fetchTaskComments(taskId)` | Get comments with threading |
| `createTaskComment(data)` | Create (logs activity) |
| `updateTaskComment(id, content)` | Edit (sets is_edited) |
| `deleteTaskComment(id)` | Delete |
| `fetchTaskAttachments(taskId)` | Get attachments |
| `uploadTaskAttachment(data)` | Upload file |
| `deleteTaskAttachment(id)` | Delete file |
| `fetchTaskActivity(taskId)` | Get activity log |
| `logTaskActivity(data)` | Manual activity logging |

## React Query Hooks

### Board Hooks

**Location:** `src/hooks/queries/useBoard.ts`

| Hook | Purpose |
|------|---------|
| `useProjects(orgId)` | Fetch board items with realtime |
| `useWorkflowColumns(orgId)` | Fetch workflow columns |
| `useUpdateProject()` | Update with optimistic updates |
| `useDeleteProject()` | Delete with rollback on error |
| `useMoveBoardItem()` | Move between columns |
| `useCreateWorkflowColumn()` | Create with duplicate validation |
| `useUpdateWorkflowColumn()` | Rename with validation |
| `useDeleteWorkflowColumn()` | Delete column |

### Task Hooks

**Location:** `src/hooks/useProjectTasks.ts`

| Hook | Purpose |
|------|---------|
| `useProjectTasks(projectId)` | Fetch project-specific tasks |
| `useOrganizationTasks(orgId)` | Fetch all org tasks |
| `useCreateProjectTask()` | Create with auto-reference |
| `useDeleteProjectTask()` | Delete |
| `useAssignTask()` | Assign to user |
| `useUpdateTaskStatus()` | Change column |
| `useUpdateTaskPriority()` | Change priority |
| `useReorderTask()` | Drag/drop with position shifting |

### Task Board Columns Hooks

**Location:** `src/hooks/useTaskBoardColumns.ts`

| Hook | Purpose |
|------|---------|
| `useTaskBoardColumns(orgId)` | Fetch columns |
| `useCreateTaskBoardColumn()` | Create with toast |
| `useUpdateTaskBoardColumn()` | Update |
| `useDeleteTaskBoardColumn()` | Delete |
| `useReorderTaskBoardColumns()` | Reorder all |

### Task Collaboration Hooks

**Location:** `src/hooks/useTaskComments.ts`

| Hook | Purpose |
|------|---------|
| `useTaskComments(taskId)` | Fetch with threading |
| `useCreateTaskComment()` | Create with optimistic updates |
| `useUpdateTaskComment()` | Edit |
| `useDeleteTaskComment()` | Delete |
| `useTaskAttachments(taskId)` | Fetch attachments |
| `useUploadTaskAttachment()` | Upload file |
| `useDeleteTaskAttachment()` | Delete file |
| `useTaskActivity(taskId)` | Fetch activity log |

## UI Components

### Main Board Components

**Location:** `src/components/features/board/`

| Component | Purpose |
|-----------|---------|
| `ProjectTasks.tsx` | A project's tasks in the project window, in rows up to 640px wide: title, two lines of description, then priority, due date and assignee on one line. Click one and the task panel (`TaskPanelHost`) fades in on the project window's exact frame, so only the contents appear to change, with a back link named for the project; closing it brings the project back |
| `task-detail/TaskPanelHost.tsx` | The task panel with its own data and saving, for opening a task outside the task board |
| `ProjectBoardOverlay.tsx` | The project window: a large dialog (Esc closes; `?project=<id>&tab=<tab>` opens it). Tabs: Tasks, Deliveries, Site work, Changes, Payments (admins), Documents. The right column holds job details, the overview, a collapsible Comments section (notes; pin, delete) and History (events), folded by default. Delete sits beside Close in the header |
| `ProjectOverview.tsx` | The window's right column: stage, client details, proposal link and status (board column), then priority, due date, payments, delivery, progress |
| `ProjectAttachments.tsx` | File management |
| `ProjectDeleteDialog.tsx` | Type-to-confirm delete, opened from the project window |
| `TaskCard.tsx` | A task on the Task Board: title, then one row of reference, a description icon (not the text, as Trello does), priority, due date and a folder icon when linked to a job (its name on hover); hover controls also show on keyboard focus; Enter opens it |
| `AddTaskCard.tsx` | Quick add at the foot of a column: title, description with @mentions, due date, assignees, priority |
| `AssigneePicker.tsx` | Multi-select assignees, stacked avatars |
| `taskFields.tsx` | `PriorityPicker`, `DueDatePicker`, `dueInfo` ("Dec 22, 2026", "Today", "2 days overdue"); one format for card and panel |
| `BoardColumnHeader.tsx` | Column header: collapse, colour, drag handle, rename, count, menu |
| `AddColumnCard.tsx` | Add-column button and form |
| `ProjectCard.tsx` | A project on the Project Board, built like `TaskCard`: job, client, proposal number, priority and due date pickers. No menu: delete is in the project window |
| `detailRows.tsx` | `DetailRows`, `Row`, `field`: the label/value grid both side panels use |
| `TaskFilterBar.tsx` / `taskFilters.ts` | Filter row and the pure `matchesFilters` / `matchesProjectFilters` it uses |
| `failed.ts` | `attempt()`: board actions that fail show "Couldn't …" and report to Sentry |

### Task Detail Components

**Location:** `src/components/features/board/task-detail/`

| Component | Purpose |
|-----------|---------|
| `TaskDetailOverlay.tsx` | Task panel: the project window's layout at a smaller size (Radix dialog: Esc closes, focus is trapped and returned). Description, attachments, comments and activity in one area on the left; project, status, priority, due date and assignees on the right; who created it shows in the activity list. Labelled fields save as they change; the description saves on blur and before closing; one Saving/Saved indicator |
| `TaskActivityList.tsx` | Activity in plain words (column names, not slugs) |
| `HistoryList.tsx` | Shared by task Activity and project History: dot, name and phrase with values in dark text, relative time beneath (exact time on hover) |
| `TaskComments.tsx` | Comment box and threaded list |
| `TaskCommentItem.tsx` | Single comment with threading; delete asks first |
| `MentionInput.tsx` | Text box with @mentions; Esc leaves the field |
| `TaskDeleteDialog.tsx` | Delete confirmation |

## Data Flow

```
User Action (UI)
    ↓
React Query Hook (useProjectTasks, useTaskComments, etc.)
    ↓
Service Function (projectTasksService, taskCommentsService)
    ↓
Supabase API Call
    ↓
RLS Policies (verify org membership)
    ↓
Database Operation
    ↓
Realtime Update → Hook invalidates cache
    ↓
Component Re-render with new data
```

## Realtime Subscriptions

```typescript
// Projects subscription
useRealtimeSubscription('projects', ['projects', orgId], {
  filter: `organization_id=eq.${orgId}`
});

// Tasks subscription
useRealtimeSubscription('project_tasks', ['project_tasks', projectId], {
  filter: `project_id=eq.${projectId}`
});

// Organization-wide tasks
useRealtimeSubscription('project_tasks', ['project_tasks', 'org', orgId], {
  filter: `organization_id=eq.${orgId}`
});
```

## Drag & Drop Reordering

### Task Reorder Logic

```typescript
// When task moves to new position in same or different column:
reorderTask(taskId, newStatus, newPosition)

// 1. If moving to different column:
//    - Update task status to new column
//    - Shift tasks in old column down
//    - Shift tasks in new column at/after position up

// 2. If moving within same column:
//    - Shift tasks between old and new positions
//    - Update task position

// All position updates are atomic (single transaction)
```

### Column Reorder Logic

```typescript
// Reorder all columns at once
reorderWorkflowColumns([
  { id: 'col1', position: 0 },
  { id: 'col2', position: 1 },
  { id: 'col3', position: 2 },
])
```

## Activity Logging

All task changes are automatically logged:

```typescript
// Activity types logged:
'created'           // Task created
'status_changed'    // Moved to different column
'assigned'          // User assigned
'unassigned'        // User removed
'priority_changed'  // Priority updated
'due_date_changed'  // Due date changed
'title_changed'     // Title edited
'description_changed' // Description edited
'comment_added'     // New comment
'attachment_added'  // File uploaded
'attachment_removed' // File deleted
```

Metadata captures before/after values:

```typescript
{
  activity_type: 'status_changed',
  metadata: {
    from: 'To-Do',
    to: 'In Progress'
  }
}
```

## Threaded Comments

Comments support unlimited nesting via `parent_id`:

```typescript
// Top-level comment
{ id: 'c1', parent_id: null, content: 'Main comment' }

// Reply to c1
{ id: 'c2', parent_id: 'c1', content: 'Reply to main' }

// Reply to c2 (nested reply)
{ id: 'c3', parent_id: 'c2', content: 'Reply to reply' }
```

Fetch returns flat array; UI builds tree structure client-side.

## @Mentions

**Location:** `src/components/features/board/task-detail/MentionInput.tsx`

The text shows a plain `@John Doe`; the picked names' user IDs go in the comment's `mentions` array. IDs are found by matching known names (`mentionedIds`), so words typed after a name don't drop it.

Works in comments and in the quick-add card's description. Anyone mentioned gets an `update_mention` notification; clicking it opens the task (`/task-board?task=<id>`), switching from any task already open. Mentioning doesn't assign.

## Assignees

Board hooks: `useBoardDrag` (card and column drag and drop, generic over tasks and projects), `useTaskPanel` (the panel's comments, attachments, activity and comment notifications).


A task can have several assignees (`AssigneePicker`, on the card, the quick-add card and the detail panel). New tasks default to the creator, and **Unassign** hands a task back to its creator, so every task shows on someone's board. People added get a `task_assigned` notification, never the person who added them. The filter bar above the board (`TaskFilterBar`, logic in `taskFilters.ts`) combines:
- **Search** across title, reference, description and job name
- **Assigned to**: you (the default) and any teammates, ticked together; the pick is remembered in the browser, and none ticked means anyone
- one **Filter** menu of checkbox sub-menus (tick several in each; none ticked means any) for **Assigned to**, **Priority** (any mix, including no priority), **Due** (overdue, today, next 7 days, no date) and **Job** (a job, or not linked)
- **Clear filters** at the foot of the Filter menu, once any filter is set; it leaves the search alone

The Project Board is built from the same parts: same columns, drag, card style and filter bar (search on job, client, company and proposal number; Priority and Due filters, Due meaning the completion date). Its columns stay in their own table.

Columns sit 8px apart on one grey surface and run the full height of the board, like Jira's. Commenting notifies every assignee except the commenter.

## File Attachments

### Project Attachments

- Max file size: 50MB
- Storage path: `projects/{project_id}/{filename}`
- Signed URLs for secure access
- Supported: images, PDFs, documents

### Task Attachments

- Max file size: 25MB
- Storage path: `tasks/{task_id}/{filename}`
- Automatic attachment_type detection (image, document, video, other)

## Key Files

### Types
- `src/lib/types/projectTasks.ts` - Task types
- `src/lib/types/taskBoardColumns.ts` - Column types
- `src/lib/types/projectAttachments.ts` - Attachment types
- `src/lib/types/taskComments.ts` - Comment/activity types

### Services
- `src/services/boardService.ts` - Board CRUD
- `src/services/projectTasksService.ts` - Task CRUD + reorder
- `src/services/taskBoardColumnsService.ts` - Column management
- `src/services/taskCommentsService.ts` - Comments + activity
- `src/services/projectAttachmentsService.ts` - File uploads

### Hooks
- `src/hooks/queries/useBoard.ts` - Board-level hooks
- `src/hooks/useProjectTasks.ts` - Task hooks
- `src/hooks/useTaskBoardColumns.ts` - Column hooks
- `src/hooks/useTaskComments.ts` - Comment/activity hooks

### Components
- `src/components/features/board/` - Board UI
- `src/components/features/board/task-detail/` - Task detail UI

## Database Schema

```sql
-- projects table
id                uuid PRIMARY KEY
organization_id   uuid REFERENCES organizations(id)
proposal_id       uuid REFERENCES proposals(id)
workflow_status   text NOT NULL
priority          text  -- Low | Medium | High, or NULL (CHECK projects_priority_check)
completion_date   timestamptz
board_order       integer DEFAULT 0
created_at        timestamptz
updated_at        timestamptz

-- project_tasks table
id                uuid PRIMARY KEY
project_id        uuid REFERENCES projects(id) ON DELETE CASCADE
proposal_id       uuid REFERENCES proposals(id)
organization_id   uuid REFERENCES organizations(id)
title             text NOT NULL
description       text
status            text NOT NULL
priority          text DEFAULT 'Medium'  -- nullable: no priority
due_date          date
reference         text NOT NULL  -- Unique per org
position          integer DEFAULT 0
created_by        uuid REFERENCES profiles(id)
assignee_ids      uuid[] NOT NULL DEFAULT '{}'  -- GIN indexed
assigned_to       uuid REFERENCES profiles(id)  -- = assignee_ids[1], trigger sync_task_assignees
created_at        timestamptz
updated_at        timestamptz

-- task_board_columns table
id                uuid PRIMARY KEY
organization_id   uuid REFERENCES organizations(id)
name              text NOT NULL
slug              text NOT NULL  -- Unique per org
color             text NOT NULL
position          integer DEFAULT 0
is_default        boolean DEFAULT false
created_at        timestamptz

-- task_comments table
id                uuid PRIMARY KEY
task_id           uuid REFERENCES project_tasks(id) ON DELETE CASCADE
user_id           uuid REFERENCES profiles(id)
content           text NOT NULL
mentions          text[]
parent_id         uuid REFERENCES task_comments(id)
is_edited         boolean DEFAULT false
created_at        timestamptz
updated_at        timestamptz

-- task_attachments table
id                uuid PRIMARY KEY
task_id           uuid REFERENCES project_tasks(id) ON DELETE CASCADE
file_name         text NOT NULL
file_path         text NOT NULL
file_url          text
file_size         bigint
file_type         text
attachment_type   text
uploaded_by       uuid REFERENCES profiles(id)
created_at        timestamptz

-- task_activities table
id                uuid PRIMARY KEY
task_id           uuid REFERENCES project_tasks(id) ON DELETE CASCADE
user_id           uuid REFERENCES profiles(id)
activity_type     text NOT NULL
metadata          jsonb
created_at        timestamptz

-- Unique constraints
UNIQUE (organization_id, reference) ON project_tasks
UNIQUE (organization_id, slug) ON task_board_columns
```

---

## The project as the hub

Once a quote is won the project stops being a card on a board. Everything a
dealer does afterwards already carries its id — sales orders, manufacturer
orders, receipts, site visits, tasks, attachments, payment jobs — and
the project window on the board is where that graph is read back as one thing.
`/projects/:projectId` redirects there.

### Two statuses, on purpose

| | What it is |
|---|---|
| `projects.workflow_status` | The Kanban column somebody dragged the card into. An **intention** |
| `project_progress.stage` | Derived from what has actually happened. A **fact** |

They disagree constantly, and the disagreement is the useful part: a job sitting
in "Installing" with nothing received is a job somebody has stopped looking at.
`workflow_status` is the name of an org-configurable column
(`project_workflow_columns`), so it cannot carry a fixed lifecycle — which is
exactly why the derived stage sits beside it rather than replacing it.

Stages run Won → Awaiting delivery → Receiving → Installing → Ready to bill
(every live site visit complete), and are chosen by what has happened
**latest**, not by what is still incomplete. A job with product arriving and a
crew on site reads `Installing`, because that is what a PM needs to know. See
[BACK_OFFICE.md](BACK_OFFICE.md).

### Activity is derived, not logged

`project_activity` UNIONs `project_notes` with events read from the tables that
already hold those facts — shipments, receipts, change orders, site visits.

A written activity log would be a second copy of those facts, and the copy is
what goes stale, drifts, or silently stops being written when a code path
changes. Deriving costs a little on read and cannot lie.

The exception is a project's own fields, whose old values are gone once
changed. `project_changes` logs status, priority and due date edits, written
by an `AFTER UPDATE` trigger on `projects` so board drags and every other path
record alike. Every History title is a lowercase phrase read after the
person's name ("Jane Doe changed priority from High to Low", "received a
delivery from UPS"); with no one to name it is capitalized ("Project created",
"Site visit completed").

**Pinned notes lead regardless of age.** Dock hours, elevator bookings, and
COI requirements stay true for months; burying them under a week of status
updates is how an install day gets lost.

### Change orders

The customer wants something different after signing. The reason it belongs in
the system is the gap between *requested* and *priced* — that is where a dealer
does work nobody has agreed to pay for, so the panel warns on unpriced ones and
`sell_delta` stays `NULL` rather than showing a confident zero.

Statuses are `open → sent → signed | declined` (design §20); on a won proposal a
change order starts a new version rather than editing the signed one, so the
record of what the customer agreed to survives. `signed` and `declined`
require a `responded_at`, enforced by a CHECK.

### At a glance

The window's right column shows the stage, client details, the proposal link and status (its board column, editable), then priority, due date, the payment plan
(paid of contract, next phase and its due date; admins), the next shipment (carrier, tracking status,
ETA or what needs attention) and shipped / received / installed counts. Each line opens its tab; actions like
Add shipment live in their tab. Comments sit below, collapsible, on every tab.

### Key files

| Thing | Where |
|-------|-------|
| Window | `src/components/features/board/ProjectBoardOverlay.tsx`, `ProjectOverview.tsx` |
| Activity feed | `src/components/features/projects/ProjectActivityFeed.tsx` |
| Change orders | `src/components/features/projects/ChangeOrdersPanel.tsx` |
| Service / hooks | `src/services/projectHubService.ts`, `src/hooks/queries/useProjectHub.ts` |
| Migration | `supabase/migrations/20261204100000_back_office.sql` (push 2; see [DEPLOY_BID_QUOTING.md](../guides/DEPLOY_BID_QUOTING.md)) |

---

## Billing handoff

**Where:** the project's **Billing** tab. `src/lib/billing/milestones.ts`

The last link in the chain the project hub describes: a job that has been
signed, delivered, and installed becomes money owed.

### Prompted, never automatic

The project's stage is derived, and deriving a *status* is safe in a way that
creating *financial records* off one is not. A job that reads "Ready to bill"
for a moment because a quantity was corrected must not quietly produce an
invoice schedule somebody then has to unpick. So the handoff offers, and a
person accepts.

### Phases release on events, not dates

The default schedule is **milestone-triggered**, because a deposit is earned
when the contract is signed, not on the 15th:

| Phase | Releases on | Reads |
|-------|-------------|-------|
| Deposit on signing | 50% | a signature or a Won proposal — labelled "Won / signed" |
| On delivery | 40% | anything received |
| Final on completion | 10% | every site visit complete, or (no site visits) every shipment delivered or received |

`delivered` fires on the **first** delivery, not the last. Holding a delivery
payment until the final carton arrives finances the manufacturer's back-order
out of the dealer's own working capital.

A job with neither site visits nor shipments never reads as complete.

An **unrecognised milestone key never qualifies**. Guessing would invoice a
customer for something that may not have happened, which is the one mistake in
this system a *customer* notices.

### Amounts

`billing_phases.resolved_amount` is a **snapshot taken at invoice time**, not a
computed column — so `phaseValue()` resolves a percentage against the contract
total while a phase is unbilled, and returns the snapshotted figure once it has
been. A change order can move the contract afterwards, and an issued invoice
must not silently restate itself.

`unbilledValue()` reports genuinely valueless phases separately rather than
folding them into the total: an unpriced phase is not a free one.
