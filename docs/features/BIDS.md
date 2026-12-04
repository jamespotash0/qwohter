# Bids

A dealer uploads manufacturer quote files to a bid. The AI extracts lines, and code checks them against the quote's stated totals. The dealer then prices the bid by chat. Code does all the math in integer cents. The model never produces a number that reaches a total.

## Flow

1. **New bid**: `B-{n}` from `allocate_document_number(org, 'bid')`.
2. **Upload**: files go to the `attachments` table (bucket `projects-attachments`). The `bid-ingest` function classifies each file and extracts lines (a SIF or sheet parser first, Claude when needed). It runs `checkExtraction` against the quote's stated totals. Each quote becomes a `bid_documents` row and its lines `bid_lines`. Mismatches are flags, not silent passes.
3. **Review**: the workspace (`/bids/:bidId`) opens full screen over the app shell, with Back to leave. The chat is on the left and the quote sheet on the right (Part, Item with the manufacturer's options, Qty, Cost, Sell; then labor, freight and fees; a footer with cost, profit, margin and the total). Files go in through the chat (attach, drop or paste) and show in the thread with their check status; the reader decides what each file is. Anything that needs the dealer (lines to confirm, file differences to accept, lines needing a new price) appears as a card in the chat with the action on it. The header holds the quote picker (`1001.1`, `1001.2`… one per variation, with **+ New Quote**: the next upload opens it), the status (read-only; Won and Rejected are set from the Proposals table) and the version list. **New proposal** on the Proposals list creates an empty proposal and opens here. Clicking a line edits its description, quantity or unit cost. Lines keep the manufacturer quote's order (`created_at, line_no`). The footer shows the applied version's stored totals (the figure the list and dashboard show); when line edits change the live price, an "Unapplied Changes Since Version N" strip lists what changed until a price is applied in the chat. Per status the header offers one action: Draft, **Send for Submission** (always confirms, then re-checks blockers, not-priced and unapplied changes; anything open goes to the chat's review card instead of sending); Submitted, a note to set Won or Rejected from the Proposals list; Won, **Start a Change Order**. Won and Rejected proposals are locked: no uploads, edits or Apply (the server answers 409 "This proposal is locked (won/rejected)."), except through an open change order. An Apply on a suggestion that's out of date is refused ("Things changed since this suggestion — ask again."); a newer suggestion closes older open ones.
4. **Price by chat**: the chat panel on the left sends instructions to `bid-chat`. The model replies with one of:
   - `ask`: a question when it must not guess (missing days, markup vs. margin, ambiguous scope, conflicts);
   - `answer`: a reply that changes nothing;
   - `propose`: the complete list of pricing ops after the change.

   Code validates the ops and prices them with `price()`. It writes the math under the message, including "Change from vN" when a version exists.
5. **Apply**: nothing is priced into a version until the dealer clicks **Apply**. The server reloads the lines and re-prices the proposal. It then saves a `bid_versions` row with the snapshot, ops, totals and a `diff` against the previous version (`["First version"]` for v1). **Change** rejects the proposal and puts "Change: " in the input.

The workspace prices in the browser too: `price(snapshotFrom(variations, lines), currentVersion.ops)` feeds the sell column, the pricing summary (sell, profit and margin, plus the change vs. the previous version) and the version menu (`vN ▾` with each version's diff).

## Dashboard assistant

The dashboard (`/dashboard`) is only the assistant, laid out like claude.ai: with no messages, a greeting, the composer ("Ask anything, or drop a manufacturer quote…") and three suggestion chips, centred; once a conversation starts, messages scroll in their own container above a composer fixed at the bottom, with **New chat** to clear it. Replies render light markdown through `AskMarkdown` (paragraphs, lists, bold, inline code, and in-app links only, via `isAppHref`; React elements, never HTML). A failed question shows its error under it with **Retry**. Dropping or pasting files runs the new-bid flow (`useBidUpload`: create, upload, ingest) and opens the bid. A question goes to the `ask` function; the conversation lives only in the page. Every action the assistant proposes shows as a card and runs only on **Confirm**, from the browser: `create_bid` (`createBid`), `create_task` (`createProjectTask`), `set_bid_status` (`setBidStatus`, won or lost), `draft_email` (Copy or Open in mail; never sent), `open_bid_chat` (opens `/bids/:id?ask=…`, which prefills the chat input without sending). The UI says "proposal" for bids.

## Tables

| Table | Holds |
|-------|-------|
| `bids` | The bid: number, name, status, `current_version_id` |
| `bid_variations` | Alternates on one bid (e.g. one per manufacturer), ordered by `sort` |
| `bid_documents` | One per uploaded quote file (or zip entry): parser, status, stated totals, check result, extraction |
| `bid_lines` | Cost lines in integer cents; `removed_at` soft-deletes |
| `bid_versions` | Applied pricing: `snapshot` (variations + lines), `ops` (cents), `totals` (the `Priced` result), `diff` (text lines) |
| `bid_messages` | Chat history; assistant proposals carry `proposed_ops` and `state` (`proposed` / `applied` / `rejected`) |
| `manufacturer_profiles`, `product_type_packs` | Per-org manufacturer hints and product-type packs (labor methods, extraction hints) |

Members read everything under RLS. Members can't insert `bid_versions` or `bid_messages`: `bid-chat` writes them with the service role. Composite FKs keep every child row in its bid's organization.

## Code

| Where | What |
|-------|------|
| `supabase/functions/_shared/bid/` | Pure logic, tested in `src/test/bid/`: `ingest`, `extract`, `check`, `pricing` (`price`), `ops` (model ops ↔ typed ops, validation, labels), `chat` (`runChatTurn`), `math` (`describeMath`, `diffVersions`), `snapshot` (`snapshotFrom`), `money` |
| `supabase/functions/bid-ingest/` | Upload → documents and lines |
| `supabase/functions/bid-chat/` | `message` / `apply` / `reject` |
| `src/services/bidsService.ts`, `src/hooks/queries/useBids.ts` | Reads, line edits, `sendChat`, `applyProposal`, `rejectProposal` |
| `src/pages/BidWorkspace.tsx`, `src/components/features/bids/` | Workspace UI: `ChatPanel`, `ReviewCard`, `QuotePanel`, `LinesPanel`, `QuotePicker`, `StatusBadge`, `VersionMenu` |
| `src/pages/Dashboard.tsx`, `src/components/features/dashboard/`, `src/services/askService.ts` | Dashboard assistant: `AskBox`, `AskThread`, `AskMarkdown`, `ActionCard`; `ask` and `runAction` |

Every AI call logs to `proposal_ai_usage` with `bid_id` and `call` (`classify`, `extract`, `map`, `chat`).
