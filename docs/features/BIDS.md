# Bids

A dealer uploads manufacturer quote files to a proposal (internally "bid": TS names and `/bids/...` routes keep the old word). Quoting-flow proposals are rows of the ordinary `proposals` table with `flow = 'quote'` (`proposal_source` stays the legacy lead source), so the Proposals list is one query over one table. The AI extracts lines, and code checks them against the quote's stated totals. The dealer then prices the bid by chat. Code does all the math in integer cents. The model never produces a number that reaches a total.

## Flow

1. **New proposal**: the next number in the org's one proposal series (`allocateProposalNumber`), status `Draft`, `created_by` the dealer. A typed customer (the assistant's create action can carry a name, email and company) goes through `find_or_create_customer` first, so it lands in Contacts and Companies and the proposal links to them; `client_name` / `client_company` hold the typed names and become a display copy of the linked rows (trigger). A name that matches two or more contacts gets a new contact, and the action result says so ("There are 2 John Smiths. I made a new one; merge if it's the same person.").
2. **Upload**: files go to the `attachments` table (bucket `projects-attachments`). The `bid-ingest` function classifies each file and extracts lines (a SIF or sheet parser first, Claude when needed). It runs `checkExtraction` against the quote's stated totals. The file is an `attachments` row on the proposal (entity_type `proposal`). Each quote becomes a `proposal_files` row and its lines `proposal_lines`. Mismatches are flags, not silent passes.
3. **Review**: the editor (`/bids/:bidId`) opens full screen; see [The editor](#the-editor). Anything that needs the dealer (lines to confirm, file differences to accept, lines needing a new price) is a card in the chat with the action on it. Lines keep the manufacturer quote's order (`created_at, line_no`). **New proposal** on the Proposals list creates an empty proposal and opens here. Won and Rejected proposals are locked: no uploads, edits or Apply (409 "This proposal is locked (won/rejected)."), except through an open change order. An Apply on a suggestion that's out of date is refused ("Things changed since this suggestion — ask again."); a newer suggestion closes older open ones.
4. **Price by chat**: the chat panel on the left sends instructions to `bid-chat`. The model replies with one of:
   - `ask`: a question when it must not guess (missing days, markup vs. margin, ambiguous scope, conflicts);
   - `answer`: a reply that changes nothing;
   - `propose`: the complete list of pricing ops after the change, with `alsoVariations` (others the dealer asked to change) and `thenWording` (the wording half of a mixed request);
   - `wording`: the request is only about how the document reads.

   Code validates the ops and prices them with `price()`. `PriceCard` shows the figures under the message from `proposed_totals`.
5. **Apply**: nothing is priced into a version until the dealer clicks **Apply**. The server reloads the lines and re-prices the proposal. It then saves a `proposal_versions` row with the snapshot, ops, totals and a `diff` against the previous version (`["First version"]` for v1). Apply also sets `proposals.total_value` to the highest quote's sell (dollars), so legacy lists, exports and stats show it. The Proposals table, the Proposals and Analytics panels and the Analytics page don't rely on that column: they price quote rows from the current version via `withAllQuoteDetails` (`src/utils/bidProposalRows.ts`), so rows applied before the column was written still count. **Change** rejects the proposal and puts "Change: " in the input.

The workspace prices in the browser too: `price(snapshotFrom(variations, lines), currentVersion.ops)` feeds the lines' sell column and the notice about line changes that aren't in a version yet.

## The editor

The chat is on the left and the proposal, as the customer gets it, is always on the right. There are no tabs. Below `lg` the chat comes first. `BidWorkspace` loads the proposal; `ProposalEditor` is the page. Design: [proposal editor](../superpowers/specs/2026-12-07-proposal-editor-design.md).

- **Header** (the whole proposal): name, number, customer, `StatusMenu`, **Download PDF**, **Copy to…**, **Send**. The status is a dropdown with **On-Hold**, **Won** and **Rejected**; sending sets Submitted by itself. Won and Rejected lock the proposal, so they ask first; won also asks which variation and saves `won_variation_id`. On-Hold doesn't ask: the proposal stays editable, nobody can sign meanwhile, and **Take off hold** returns it to Submitted (Draft if it was never sent). Sending from On-Hold also makes it Submitted. Once a link has been sent, **Sent links** is in the same menu. A won proposal has **Open project** and **Start change order** there ([Change orders](BACK_OFFICE.md#change-orders)).
- **Bar above the preview** (what's being shown): the variation, **+ New variation** (the next upload opens it) and the versions, each with its change, price, date and who applied it. Old versions can't be opened yet.
- **Files** (`FilesPanel`): every file, what it was read as, and which variation uses it. Open until the first version, then folded, with a warning if a file has a problem. Only quotes are used for pricing.
- **See lines** (`LinesDialog`): the variation's lines with cost and sell. Clicking one edits its quantity, unit cost or description. It's there as soon as lines exist.
- **Which variation**: every message carries the one on screen (`variation_id` on the message). Code compares the prices before and after (`changedVariations`), so a change that reaches another variation the dealer didn't ask for goes back to the model once, then becomes a question. When a rule that covers every variation changes for one, the others get their own copy of the old rule. There is one thread per proposal, and the model sees which variation each earlier message was about. Switching while it answers doesn't move the answer.
- **Price or wording** (`routeMessage`): a picked text part goes straight to `proposal-engine`. Everything else goes to `bid-chat`; on `wording` the browser sends the dealer's own words to the engine, which logs them in `ai_prompts`, and `bid-chat` keeps no copy. `buildThread` merges both logs. `thenWording` runs once, after Apply. A declined or failed request puts the words back in the box.
- **Download PDF**: the document on screen through `download-quote`, or the signed file once signed. Off while there's no document, while one is being written, and while it's behind the applied price.
- **Copy to…**: a menu of the apps a document can be copied to (`ExportMenu`, one entry per app; Google Docs today). An app that isn't connected says **Connect** and opens Settings › Integrations. **Google Docs** sends the document on screen through `export-google-doc`: an editable Doc in the proposal's Drive folder, opened in a new tab. A copy only: edits there never come back, and signing always uses the saved document. Off when Download PDF's document is. The proposals table has the same menu inside each row's ⋯ actions (**Copy to…**); with two or more variations it asks which, and it takes that variation's newest document. Selected rows have **⋯ › Copy to Google Docs** (`useBulkCopy`): every variation's newest document of each selected proposal, one after another, then one toast with the count (no tabs open). Proposals with no document yet count as not copied. CSV/PDF export in the same menu exports the list itself.

## The preview

`PreviewPanel` shows the document for the variation on screen.

- **Saved first.** Opening it reads `proposal_renders` (`fetchSavedDocument`) and rebuilds the document with `renderSaved`, so looking never writes. Only a **Draft** or **Submitted** proposal with a priced quote and a saved Proposal Style calls `proposal-engine`, once per quote and version: for a first draft, or to bring a document that is behind the applied version up to date (free when only numbers moved). Unpriced, style-less, Won and Rejected proposals make no call. A Submitted proposal stays editable, since dealers revise and resend (the sent PDF is stored apart, so an edit cannot change what the customer has); the preview says changes reach the customer when sent again. **Won and Rejected** are read-only and show the document that was signed: the render pinned on the `Signed` row of `proposal_signing_tokens` (members can read it). If the picked quote isn't the signed one, the tab says which quote was signed and offers to switch. With no signed link it shows the newest saved render.
- **The frame.** The HTML (wrapped by `printDocument`, the same wrapper as the PDF) loads by `srcdoc` into `<iframe sandbox="allow-same-origin">`: no scripts, and the app attaches its listeners from outside. Link clicks are cancelled. The app reads block ids and plain text from it and never puts any of it into its own DOM as HTML. It shows at Letter width, scaled down to fit, with the 0.6in page margin added in the preview only (print gets it from `@page`). The signature block Qwohter appends for the customer is not a document block and can't be selected.
- **Fonts and alignment.** The template sets its own fonts and alignment, matching the samples. Print embeds Open Sans plus open twins of Word's fonts under Word's names (`api/_word-fonts.ts`: Times New Roman, Arial, Calibri, Cambria), so line breaks match a sample made in Word or Docs. `printDocument` keeps only those names in each `font-family`, then Open Sans: a saved template naming another font prints as Open Sans (or Times New Roman for a `serif`). The preview uses the viewer's own copies of those fonts where they have them. The signature block stays 10pt Open Sans, which signing relies on.
- **Header slots.** Beside the company's own details, a template can show `company.contactName` and `company.contactEmail` (the proposal's creator) and `info.clientAddress` (the linked contact's first address), each empty when unknown.
- **Picking a part.** Hover outlines a part, a click picks it for the next message, Escape clears, arrow keys move between parts, and the **Change** list above the message box reaches every part from the keyboard. It goes out as `selectionBlockId`. Closing text prints as written, and Qwohter adds the customer's signature block below it.
- **Typing into it.** Double-click any text part to edit it in place; Enter or clicking away saves, Escape cancels. Amounts (`span.f`), item and price rows, and closing text can't be typed into. The browser sends each changed text node as `{ before, after }`; `proposal-engine` matches them in order to the template's text between tags and slots (`_shared/proposal-engine/edit.ts`), runs the usual checks and saves a render with `source = 'edit'`. No model runs and it isn't charged. Text that lands somewhere the template has no text (typed after deleting a bold word) isn't saved, and the page reloads.
- **Reviewing an AI edit.** After a chat request changes the document, each changed part is marked in the page: words added and removed, parts added, and removed parts shown where they were, each with **Keep** and **Undo**, plus **Keep all** and **Undo all** above the page. The change is already saved; Keep just clears the mark. Undo sends `revert: { renderId, blockIds }`, which puts those parts back as the render before the AI edit had them and saves that as a new `edit` render. Nothing can be typed until the review is settled. The review lives in memory (`docKeys.review`), so a reload counts as kept.
- **What comes back.** The engine's `note` or error shows above the document and the typed text stays for rephrasing, with a pointer to closing text in Knowledge → Proposal Style. `lockedChanges` always show, before and after, until dismissed. One request runs at a time and is never retried automatically; a typed request waits for the one running. If bringing the document up to date fails, the preview says which version it still shows, with **Retry**.
- **Numbers in a wording request.** Proposal Style holds defaults; one quote can differ. A request can set this quote's own deposit %, days valid or payment terms (`terms` in the patch), saved on the render as `terms_overrides` and carried to the quote's later documents. Code works out the deposit, balance and dates from them, and the model never writes an amount. A figure is taken only when the dealer's own words state it (`termsAsked`), so "lower the deposit" is refused with a note asking for the figure, and "30% deposit on this one" goes through. Closing text works the same way (`keepsValues`): its slots and signature lines never change, and a number in it changes, appears or goes only when the request states it. Such an edit is marked `asked` and stays when the kit's own text changes later. When a request adds something the sample proposals usually have, the engine offers to remember it as a rule.
- **Stale replies.** Replies are cached under the quote they were written for, so switching quotes or versions mid-request cannot show one quote's document under another's name. A reply with `current: false` triggers one free refresh, never a loop.
- The Send step asks for the current document with `requestDocument({ proposalId, variationId })` (no instruction: a free refresh that returns `renderId` and `proposalVersionId`).

## Sending

`SendDialog` sends one variation to one customer, and is the confirm step.

- **The document**: each opening asks the engine for it through `holdSlot`, so it waits behind a draft or edit still being written, and its date is today's. There is no AI call when the saved document still fits. The dialog shows the number, total and deposit printed on that document and sends its `renderId`. **Look It Over** closes the dialog and shows it in the preview; what was typed is kept. Sending a link again carries its customer through that look, until another price is applied or another variation is picked. If the server says the document or price changed, Look It Over replaces Send.
- **Open it first**: a document the AI wrote can't be sent until this person has opened it. `OpenedWatch` records that once the document has loaded and is on screen, with no dialog over it. The mark names the render the AI wrote (`fetchWrittenId`: the newest `draft` or `patch` at or before this one), so a refresh by code (`refill`) doesn't ask again and new AI text does. It is kept per person and variation in the browser's storage, and in memory when storage is blocked. It guards against mistakes; the server doesn't check it.
- **Fields**: the customer comes from the proposal's contact. The link expires after the proposal style's validity days, else 30. Fields are checked with the server's own `sendRequest`. The document prints the proposal's customer; if the typed name or company differs from what it prints, the dialog says so but still sends. A draft's customer is changed through the dashboard assistant.
- **After sending**: the link, with Copy. If the email failed the link is kept and **Try Again** repeats the same send, which returns the same link. A send is never retried by itself or held back while offline. Only an answer with our own `error` is a refusal; a gateway error, a dropped connection or no answer within 160 seconds says we couldn't confirm it. The Sent list refreshes after every send, refused or not. If someone's later send with another name or company finished first, the server keeps that link and the dialog says to check the Sent list.
- **Sent links** (`SentLinks`, opened from the status menu): every link with its customer, variation, version, total and dates. `linkStatus` picks the status: Sent, Viewed, Signed, Expired (by date, whatever the row says), Replaced (a newer link took its place), Paused (the proposal is on hold; the link works again once it's off), Closed (another customer's signature ended it, or it is still open but the proposal isn't Submitted) or Cancelled (any other revoked link). Cancel sets `Revoked`, only on an open link. The signed PDF opens through a 60-second URL. Applying a new price does not cancel open links; sending the new version does. Until then (`olderOffers`, only while Submitted) the link's row and a line above the preview say who can still sign which older version and at what total; above the preview, further links are only counted. Nothing is blocked.
- **Live updates**: `proposals` is in the realtime publication, so a signature shows as Won by itself. Signing links are not, so open ones are fetched again every 15 seconds. They are never saved in browser storage.
- **One workspace per proposal**: the page remounts when the proposal changes, so nothing typed for one reaches another. A quote without a price is refused, never swapped for another.
- **Won and Rejected** show the current version's snapshot (`lockedDetail`), not live lines: a customer can sign an older link, and signing makes that version current.

The server side is in [EDGE_FUNCTIONS.md](../guides/EDGE_FUNCTIONS.md).

## Dashboard assistant

The dashboard (`/dashboard`) is only the assistant, laid out like claude.ai: with no messages, a greeting, the composer ("Ask anything, or drop a manufacturer quote…") and three suggestion chips, centred; once a conversation starts, messages scroll in their own container above a composer fixed at the bottom. A chat list sits on the left (`ChatHistory`; below `lg` it opens from **Chats**): **New chat** returns to the greeting, and past chats are grouped Today, Yesterday, Previous 7 Days and Older. Switching is locked while an answer is loading. Replies render light markdown through `AskMarkdown` (paragraphs, lists, bold, inline code, and in-app links only, via `isAppHref`; React elements, never HTML). A failed question shows its error under it with **Retry**. Dropping or pasting files runs the new-bid flow (`useBidUpload`: create, upload, ingest) and opens the bid. A question goes to the `ask` function; chats are saved in the browser, last 20 per organization (`src/lib/askChats.ts`). Every action the assistant proposes shows as a card and runs only on **Confirm**, from the browser: `create_bid` (`createBid`, with an optional customer), `create_task` (`createProjectTask`), `set_bid_status` (`setBidStatus`: won → `Won`, lost → `Rejected`), `draft_email` (Copy or Open in mail; never sent), `open_bid_chat` (opens `/bids/:id?ask=…`, which prefills the chat input without sending). The UI says "proposal" for bids.

It can also list and update tasks, set reminders (one with no task gets a task due that day), add contacts
(matched with `find_or_create_customer`, so a known email or name isn't doubled) and edit a draft's name, due
date, job site and customer. Every change waits for Confirm and runs through the same services as the app's
screens; a draft's status is checked again when it saves.

## AI activity

Who asked the AI for what, and what changed:

- **In the proposal**, for every active member: the chat thread has each prompt and wording request with what came of it, and the
  version menu says who applied each version (`proposal_ai_history`).
- **Settings → AI Activity** (`AiActivityTab`), Owner/Admin only, enforced by RLS: every prompt across the company,
  filtered by person, type and date, with each proposed change and its outcome.

The server logs a prompt from the verified login before the model runs. Confirm is logged before the change runs,
and nothing runs if that fails. Members can't edit or delete entries. Old → new values are reported by the app after
it saves, so they are a record, not proof against a tampered browser. A chat question the AI failed to answer isn't
kept, and deleting a proposal deletes its chat history.

## Tables

| Table | Holds |
|-------|-------|
| `proposals` | The proposal: `proposal_number`, `project_name`, `job_location`, status (`Draft` / `Submitted` / `On-Hold` / `Won` / `Rejected`; `archived` boolean), `contact_id`, `company_id`, `due_date`, `current_version_id`, `won_variation_id`; `flow = 'quote'` |
| `proposal_variations` | Alternates on one proposal (e.g. one per manufacturer), ordered by `sort` |
| `proposal_files` | One per uploaded quote file (or zip entry): parser, status, stated totals, check result, extraction |
| `proposal_lines` | Cost lines in integer cents; `removed_at` soft-deletes |
| `proposal_versions` | Applied pricing: `snapshot` (variations + lines), `ops` (cents), `totals` (the `Priced` result), `diff` (text lines) |
| `proposal_messages` | Chat history; assistant proposals carry `proposed_ops` and `state` (`proposed` / `applied` / `rejected`) |
| `product_type_packs` | Product-type packs (labor methods, extraction hints) |

Members read everything under RLS. Members can't insert `proposal_versions` or `proposal_messages`: `bid-chat` writes them with the service role. Composite FKs keep every child row in its proposal's organization. The proposals list (`src/pages/Proposals.tsx`) reads `proposals` once and adds variation sub-rows and prices for quote rows (`withQuoteDetails`); bulk status and delete use the ordinary proposal mutations for every row.

## Code

| Where | What |
|-------|------|
| `supabase/functions/_shared/bid/` | Pure logic, tested in `src/test/bid/`: `ingest`, `extract`, `check`, `pricing` (`price`), `ops` (model ops ↔ typed ops, validation, labels), `chat` (`runChatTurn`), `math` (`diffVersions`), `variation` (`changedVariations`), `snapshot` (`snapshotFrom`), `money` |
| `supabase/functions/bid-ingest/` | Upload → documents and lines |
| `supabase/functions/bid-chat/` | `message` / `apply` / `reject` |
| `src/services/bidsService.ts`, `src/hooks/queries/useBids.ts` | Reads, line edits, `sendChat`, `applyProposal`, `rejectProposal` |
| `src/services/sendQuoteService.ts`, `src/hooks/queries/useSentLinks.ts` | Sending, sent links, `linkStatus`; UI in `SendDialog`, `SentLinks`, `CopyLink` |
| `src/pages/BidWorkspace.tsx`, `src/components/features/bids/` | The editor: `ProposalEditor`, `EditorHeader`, `StatusMenu`, `PreviewBar`, `QuotePicker`, `VersionMenu`, `ChatPanel`, `MessageHeader`, `FilesPanel`, `PriceCard`, `ReviewCard`, `LinesDialog`, `PreviewPanel`, `DocumentFrame`, `DocumentNotice`; pure rules, tested: `documentState`, `routeMessage`, `thread`; `proposalDocumentService.ts`, `useProposalDocument.ts` |
| `src/pages/Dashboard.tsx`, `src/components/features/dashboard/`, `src/services/askService.ts` | Dashboard assistant: `AskBox`, `AskThread`, `ChatHistory`, `AskMarkdown`, `ActionCard`; `ask` and `runAction` |

Every AI call logs to `proposal_ai_usage` with `proposal_id` and `call` (`classify`, `extract`, `map`, `chat`).

## Lock rules

Only `flow = 'quote'` proposals are locked. Rejected is locked; Won and Paid are locked unless a change order is
open. A locked quote proposal's status can only leave Won / Paid / Rejected while a change order is open (Won → Paid
is allowed, it stays locked). No proposal's `flow` changes after insert. Legacy proposals keep their old free status changes.

## Known

- If the proposal insert fails after the customer was resolved, the new contact/company stays (an orphan).
- `client_name` / `client_company` are copied when the link is set; renaming the contact later doesn't update them.
