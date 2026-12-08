# Proposal Editor: Design

**Status:** layout approved by James, 2026-12-07. The rest of this document needs James's approval.
**Mockup:** https://claude.ai/artifact/Pg2NsFZXiEccSdUiRKYYmZ (private to James)
**Builds on:** [BIDS.md](../../features/BIDS.md) and [send-and-sign](../plans/2026-12-06-send-and-sign.md). Starts after `bid-quoting-work` merges.

**Decided by James:** chat on the left, the rendered proposal on the right. No Quote, Document or Activity tabs. A files area on
the left. Versions, variations, sending, status, new variation and download are all on this page. Pricing is given in the chat or
in an uploaded file. "Download", not "Export". Old versions can be viewed, never edited or restored; the latest version is the
working one. The AI knows which variation is selected.

Items marked **(call)** are proposals James can change.

## Why

The proposal is what the dealer is making, but today it's a second tab with its own edit box. Uploaded files scroll away in the
chat, there's no way to download an unsent proposal, and adding a variation is hidden in a dropdown.

## Goals

1. The proposal is always on screen and updates after each change.
2. One place to type, for price and wording.
3. Every action on a proposal can be found on this page.

## Non-goals

- Typing directly into the document.
- Changing how prices are calculated, or how signing works.
- Standard rates for every job. Those belong in Knowledge.

## Anti-goals

- Cost, profit or margin on the preview, the PDF or the customer's link.
- A price that changes without **Apply to quote**.
- A preview or download whose price doesn't match the version it names.

## Approaches

| Approach | Trade-off |
|---|---|
| **1. Preview only, everything else in the chat and menus (picked by James)** | Cleanest. Costs are a click away in the chat. |
| 2. Document and Pricing tabs | Costs are easier to reach. Keeps the tabs James wants gone. |
| 3. Pricing strip under the preview | Margin is always visible, but more cluttered, and easy to show a customer by mistake. |

## The page

```
←  Conference room divider   [Draft ▾]            [Download PDF] [Send]
Files 3 ▾            Add files | 1001.1 Kwik-Wall ▾  + New variation   Version 3 ▾
-------------------------------|---------------------------------------------------
chat                           |  the proposal, as the customer gets it
[ message             Attach ] |
```

The header is about the whole proposal. The bar above the preview is about what's being shown. On a phone, the chat comes first
and the preview is below it.

### Files
- Lists every file on the proposal: its name, what it was read as, whether it was read, and which variation uses it.
- Clicking a file opens it. Files can be added here or dropped in the chat.
- Open until the first price is applied, then folded **(call)**. A file with a problem shows a warning even when folded.

### Chat
- With no part selected, a message goes to the pricing chat. If it's about wording, that chat passes it to the document writer.
- Clicking a part of the document adds "Changing: Scope of work" to the message box, and the request goes to the document writer.
  Clicking the pricing table goes to the pricing chat instead.
- A message about both gets the price suggestion first. The wording changes after Apply **(call)**.
- Wording requests and their results are saved in the same thread. Wording changes show right away, as they do now. Price changes
  wait for **Apply to quote**.
- Each price suggestion shows cost, profit, margin and customer price. **See lines** opens the line list, where quantity, cost and
  description can still be edited by hand. This is the current line table, moved.
- Line edits that aren't in a version yet show a notice above the message box, replacing the one on the Quote tab.

### The AI knows the variation
- Every message carries the selected variation. Today the chat sees all of them but isn't told which one is on screen.
- The message box names it ("Working on 1001.2 Modernfold"), and so does each price suggestion.
- A change applies to the selected variation only, unless the dealer says otherwise ("both", "all of them", "1001.1 too").
- When a rule that covers every variation is changed for one, the others keep their price. Code compares the totals before and after,
  and the suggestion lists every variation whose price would change.
- There is one thread per proposal **(call)**, so "same labor as the Kwik-Wall one" works. Each message is marked with the variation it
  was about, for the dealer and for the AI.
- The variation is fixed when the message is sent. Switching while the AI is answering doesn't move the answer.
- Wording requests and uploads also go to the selected variation, as now.

### Preview
- The document writes itself when the first price is applied, and refreshes after each Apply. A refresh that only changes numbers
  makes no AI call.
- Before that, it says what's missing: a quote, a price, or a Proposal Style, with the action to fix it.
- While it's being written, the previous document stays visible with "Updating".
- Won and Rejected proposals are read-only and show the signed document when there is one, as now.

### Variations
- The menu lists each variation's number, name and price. **+ New variation** is always visible.
- **Copy this one** copies its lines and its pricing, including prices set on single lines. It saves a new version, so the copy has
  a price right away.
- **Start from another quote** waits for an upload, as **+ New Quote** does now.
- Variations can be renamed from the menu **(call)**.

### Versions
- A version covers the price of every variation, as today. The menu shows each one's change, price, date and who applied it.
- Picking one shows the document as it last looked at that version, with **Back to latest**. If no document was saved for it, its
  prices are shown in the current wording, and the page says so.
- Old versions are view-only. The message box, Send and selecting parts of the document are off until **Back to latest**. Download
  still works.
- A variation added after that version says it didn't exist yet.
- Wording changes don't make a new version number **(call)**.

### Status and sending
- The status menu shows each person it was sent to, with viewed and signed dates, **Copy link**, **Send again**, **Cancel link** and
  **Open signed PDF**. This is the current Sent tab, moved.
- The status is a dropdown: **On-Hold**, **Won**, **Rejected** (James, 2026-12-07). Sending sets Submitted by itself. Won and Rejected
  ask first, because they lock the proposal. Won also asks which variation, if there are several. Sent links open from the same menu.
- Send keeps its current checks and dialog. The requirement to open a new document before sending is met by the preview.
- Only the latest version can be sent.

### Download PDF
- Downloads the variation and version on screen, as `1001.1 Conference room divider.pdf`. It doesn't change the status.
- It uses the same PDF maker as sending, so the two match. The server builds it from the saved document, never from HTML sent by
  the browser.
- A signed proposal downloads the signed PDF.
- Off until there's a document, and while one is being written.
- Needs `PDF_RENDER_URL` and `PDF_RENDER_SECRET` in production, as sending does.

### Activity
The History tab goes. The thread and the version menu cover what members need. Settings > AI Activity still has every prompt, for
Owners and Admins.

## Pricing files

- A new file type, "Your pricing", for a sheet or PDF of markups, labor, freight or fees **for this job (call)**.
- The chat reads it and makes a price suggestion that names the file. It still needs **Apply to quote**.
- If it's unclear whether a figure is a cost or a price, or markup or margin, the chat asks.
- The file is data. Instructions inside it aren't followed.

## Around the page

- **Dashboard:** when the assistant creates a proposal, the job details and pricing instructions from that conversation come with it.
  They're typed into the message box, not sent, as price changes are now **(call)**.
- **Proposals list:** Export stays there **(call)**, since it exports the list. Each proposal's menu gets **Download PDF**.
- **Knowledge > Proposal Style:** a visible **Sample proposals** list with Upload, Open and Remove, above the chat. Same 1 to 5 PDFs.
  Coordinate with `feature/knowledge`, which moves this page.

## Order

| Part | Ships | Done when |
|---|---|---|
| 1 | The new page, files, one chat that knows the variation, status menu, Download PDF | A quote goes from upload to a downloaded PDF and a sent link without leaving the page |
| 2 | Copy a variation, view old versions | A copied variation is repriced without changing the original, and each old version still shows its own prices |
| 3 | Pricing files, fixing a line by chat, the dashboard handoff, the sample list | A job is priced from an uploaded sheet |

Hand editing under **See lines** covers line fixes until part 3.

## Testing

- **Privacy:** no cost, profit or margin in the preview, PDF or signing page.
- **Routing:** price, wording and mixed messages, with and without a part selected.
- **Variation:** a change on one leaves the others' totals alone, including when it replaces a rule that covered all of them. "Both"
  changes both. Switching variation mid-answer.
- **Versions:** an old version shows its own lines and prices after later edits, and nothing on the page can change it.
- **Copying:** rules for one variation, one line and the whole job price the copy the same as the original.
- **Download:** matches what's on screen and what's sent, is refused for another company's proposal, and gives a clear message when
  the PDF maker is down.
- **Locked proposals:** nothing on the page changes them.
- **Screens:** phone width, dark mode, keyboard only.

## Left to the builder

Component split, function and column names, how wording requests are stored in the thread, and exact spacing within the app's 8pt
grid. Mockup text and sample data are placeholders.
