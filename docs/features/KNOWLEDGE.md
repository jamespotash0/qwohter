# Knowledge

The company's help center: manufacturer specs, SOPs and anything else the team looks up, searchable to the page. `/knowledge` in the main sidebar. Everyone in the company reads; Owners and Admins edit (RLS). The AI chats don't read articles yet; that is parts 2 and 3 of the [design](../superpowers/specs/2026-12-07-knowledge-help-center-design.md).

## Articles

| Route | Page |
|---|---|
| `/knowledge` | Articles by type (SOPs, Manufacturer specs by manufacturer, General), search, and Proposal Style |
| `/knowledge/new`, `/knowledge/:id/edit` | Title, type, text (Tiptap) and files. Nothing changes until Save |
| `/knowledge/:id` | The article. `?file=<id>&page=<n>` opens a file at a page |
| `/knowledge/proposal-style` | Proposal Style. `/settings?tab=proposals` redirects here |

**Adding files.** Dropping files on `/knowledge` makes one article per file: the AI suggests the title, type and manufacturer, and a person confirms them before anything is saved. Attaching a file to a new article fills in an empty title the same way. Without the AI, the title is the file name. Files are up to 50 MB, and one that fails to upload doesn't stop the rest.

**Reading.** The browser reads each file into pages (`src/lib/knowledge/readFile.ts`) and saves them to `knowledge_pages`:

- PDF (up to 500 pages), Word `.docx`, Excel (one page per sheet), CSV, text and images. Other types can be attached, but search can't read them.
- A page without text, such as a scan, goes to the `knowledge-read` function to be transcribed: 1,000 pages per company per calendar month (UTC), counted in `proposal_ai_usage`. Naming a dropped scan also transcribes its first page. These calls don't count towards the spending that moves proposal drafts to a cheaper model.
- If some scanned pages fail, the rest are still searchable and the file says what's missing, with **Retry**.
- Closing the tab stops a read, so the browser asks first. A file that hasn't moved for 10 minutes also offers **Retry**.

**Search** (`search_knowledge`) covers titles, manufacturers, article text and file pages. Words match from their beginning, all of them must be in the same title and text or on the same page, and a file gives at most three results.

PDFs are drawn with pdf.js, because the site's security policy blocks embedded ones. Word, Excel and text files show the text that was read.

## Proposal Style

**Location:** `/knowledge/proposal-style`, `src/components/features/knowledge/ProposalStyle.tsx`, edge function `proposal-setup`

One chat. Owners and admins drop 1–5 past proposals (PDFs, stored in the `proposal-kit-samples` bucket and `proposal_kit_samples`) or just describe how they like proposals laid out. The assistant drafts rules, asks one question at a time about cases the samples don't settle, and shows the closing text it found verbatim. Every change is a card the dealer saves (Save / Edit / Cancel); nothing is written until then, and Save writes through the dealer's own client (`proposal_kits` RLS):

- `save_rules` → `proposal_kits.rules_md` (rendered; Edit opens the markdown)
- `save_locked_block` → one entry in `proposal_kits.locked_blocks` (sandboxed preview). Only p, div, ol, ul, li, b, i, u, br, strong, em, with no attributes or comments; the only fields allowed are `{{terms.depositPct}}`, `{{terms.validityDays}}`, `{{terms.paymentTerms}}`. No block needs a signature line: `printDocument` adds the customer's "Accepted for …" signature, date and printed-name block after the closing text, so the assistant leaves those lines out when drafting from a sample (and says so) and keeps everything else, including the dealer's own sign-off, word for word. Text already saved with a signature line stays valid and is never changed automatically; the assistant removes the line only if the dealer asks, through the normal Save card.
- `set_terms` → `proposal_kits.terms` (`depositPct`, `validityDays`, `paymentTerms`), the source of truth for the deposit; editable before saving
- `remove_sample` → deletes the sample row and file

At most 5 samples per org (insert trigger) and 10 MB per PDF (bucket limit). A PDF goes to the model only on the turn it is uploaded; later turns know samples by name. Members see the saved style read-only.
