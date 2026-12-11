# Project board: work like the task board

**Status:** built 2026-12-11.

## Why

The two boards were built separately. The task board (`src/pages/TaskBoard.tsx`, 459 lines) is made of shared parts. The project board (`src/pages/Board.tsx`, 1,130 lines) does everything inline and is more than twice the 500-line limit. A fix on one board doesn't reach the other: today's hover states and empty-state text only landed on the task board.

## What changes on screen

| | Project board today | After |
|---|---|---|
| Column header | Its own: rename inline, colour, collapse | `BoardColumnHeader`, same as tasks: collapse, colour, drag handle, rename, count, menu |
| Add column | Its own input | `AddColumnCard`, same as tasks |
| Dragging | Its own code in `Board.tsx` | `useBoardDrag`, same as tasks: same drop line, same column reordering |
| Card | Client, company, address, proposal #, priority pill, purple date, divider line | A `ProjectCard` built like `TaskCard`: job name and client on top; bottom row of proposal #, priority flag, due date; set values hover like the flag, empty ones appear on card hover |
| Filters | None | `TaskFilterBar` with the filters that fit projects: priority, due date, search. No people filter, since projects have no assignees |
| Empty column | "No projects active" / "No projects completed" | Same text, kept |
| Panel | `ProjectBoardOverlay`: collapsible sections, a native `<select>` for priority | Same sections (Summary, Timeline, Tasks, Payments, Documents), but the header gets the task panel's details: inline two-column rows, borderless pickers, no dividers |

Nothing changes for what a project holds or where it comes from: won proposals still land on the board.

## Decisions (agreed 2026-12-11)

1. **Priority scale.** Projects use five levels (Lowest to Highest), tasks use three (Low, Medium, High). Sharing `PriorityPicker` needs one scale. **Three for both.** A migration maps Highest → High and Lowest → Low. Production has no users, so nothing is lost in practice.
2. **Column tables stay separate.** Projects use `project_workflow_columns` (`column_order`, no slug); tasks use `task_board_columns` (`position`, `slug`). The shared parts take a small column shape (`id`, `name`, `color`) and an `onReorder`, instead of merging the tables. No data moves.

## Build order

1. Make `BoardColumnHeader`, `AddColumnCard` and `useBoardDrag` take a generic column and item, so they don't import task types. The task board keeps working unchanged (its tests are the check).
2. Priority migration and `ProjectPriority` → three levels, if decision 1 is yes.
3. `ProjectCard`, modelled on `TaskCard`.
4. Rewrite `Board.tsx` on the shared parts; target under 400 lines.
5. Project panel header: the task panel's details rows. Pull the `Row` and `field` styles out of `TaskDetailOverlay` so both panels share them.
6. Filters on the project board.
7. Update `docs/features/PROJECTS.md`.

Steps 1–4 are the bulk. Each step ships on its own and leaves both boards working.

## Not in scope

- Assignees on projects.
- Merging the two column tables.
- Changing which proposals become projects.
