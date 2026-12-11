# Knowledge

The company's help center: manufacturer specs, SOPs and anything else the team looks up, searchable to the page. `/knowledge` in the main sidebar. Everyone in the company reads; Owners and Admins edit (RLS). The dashboard assistant and Write with AI search all of it. Checking quotes against it, and the pricing chat, are parts 2 and 3 of the [design](../superpowers/specs/2026-12-07-knowledge-help-center-design.md).

## Articles

| Route | Page |
|---|---|
| `/knowledge` | Articles as square cards by section, each with a look inside (its file's first page, or how its text begins), and search (`?q=`) |
| `/knowledge/:id` | The article, read and edited on the same page. `new` is one that isn't saved yet (`?type=` or `?section=` says where it was added). `?file=<id>&page=<n>` opens a file at a page |
| `/knowledge/proposal-style` | Proposal Style. `/settings?tab=proposals` redirects here |

The cards are the only list. `KnowledgeLayout.tsx` opens a panel on the left only for Write with AI.

**Sections.** SOPs, Manufacturer specs and General are built in and follow the article's `type`. Owners and Admins can add, rename and delete their own (`knowledge_sections`). An article in one of those has the type `general`, and deleting the section moves it to General.

**The page** (`KnowledgeArticle.tsx`, `RichText.tsx`). An icon, the title, its section and manufacturer, files, then the text. Type `/` for blocks (headings, lists, checklists, tables, quotes, dividers, code, files), select text for formatting, and use the handle beside a block to drag it or open its menu. Members see the same page read-only.

**Adding files.** Once there's at least one article, dropping files on `/knowledge` makes one article per file (the first article is added by hand): the AI suggests the title, type and manufacturer, and a person confirms them before anything is saved. Files can also be attached to or dropped on an open article, which fills in an empty title the same way. Without the AI, the title is the file name. Files are up to 50 MB, and one that fails to upload doesn't stop the rest.

**Saving** (`lib/knowledge/autosave.ts`). Changes save after a short pause, one save at a time, and when leaving the page. A failed save keeps trying. Text that couldn't be saved before the page closed is kept in the tab (`lib/knowledge/unsaved.ts`) and is there when the article opens again. A save never overwrites someone else's: the page asks whether to use theirs or keep yours. If the article was deleted, the text stays on screen and saving stops.

**Write with AI** (SOPs and general articles; edge function `knowledge-write`). The dealer says how they work, and the assistant searches Knowledge, puts a draft on the page beside the chat, and asks about what's missing. The draft isn't saved until **Keep**; **Discard** puts the article back. Leave without choosing and it's still waiting when you come back, until the tab closes. Code rejects a draft with a number that isn't in the dealer's messages, the article or a Knowledge page the assistant opened; it leaves a blank such as `[cost per day?]` instead. The AI reads and writes the article as Markdown (`lib/knowledge/markdown.ts`), so anything `articleKit.ts` allows must survive that trip; if something wouldn't, the draft says the formatting may have changed. Requests show in AI Activity as Knowledge.

**The assistants' search** (`_shared/knowledge/search.ts`) covers every type of article. When few pages have all the words, it also searches each word alone, so one extra word doesn't hide a rule. Answers link only to pages that were opened.

**Reading.** The browser reads each file into pages (`src/lib/knowledge/readFile.ts`) and saves them to `knowledge_pages`:

- PDF (up to 500 pages), Word `.docx`, Excel (one page per sheet), CSV, text and images. Other types can be attached, but search can't read them.
- A page without text, such as a scan, goes to the `knowledge-read` function to be transcribed: 1,000 pages per company per calendar month (UTC), counted in `proposal_ai_usage`. Naming a dropped scan also transcribes its first page. These calls don't count towards the spending that moves proposal drafts to a cheaper model.
- If some scanned pages fail, the rest are still searchable and the file says what's missing, with **Retry**, which reads only those.
- Files are read one at a time per browser tab. Each transcribed page is saved as it's read.
- Closing the tab stops a read, so the browser asks first. A file that hasn't moved for 10 minutes also offers **Retry**.

**Search** (`search_knowledge`) covers titles, manufacturers, article text, file names and file pages. Words match from their beginning, and punctuation doesn't matter (`14'-6"`, `3/4`). Every word must match, across the article's title, the file's name and one page. A file gives at most three results.

PDFs are drawn with pdf.js, because the site's security policy blocks embedded ones. Word, Excel and text files show the text that was read.

## Proposal Style

**Location:** `/knowledge/proposal-style`, `src/components/features/knowledge/ProposalStyle.tsx`, edge function `proposal-setup`

One chat. Owners and admins drop 1–5 past proposals (PDFs, stored in the `proposal-kit-samples` bucket and `proposal_kit_samples`) or just describe how they like proposals laid out. The assistant goes one step at a time, in order: the rules, the default terms, each block of closing text (verbatim), then up to five questions about cases the samples don't settle, asked together as a numbered list. Each turn shows one card or asks questions, never both; code holds it to one card per turn. Card titles are a few words and the reply beside a card says only what was chosen or left out. Saving a card sends "Saved." to the assistant without showing it in the chat (the click is the message), and the assistant moves to the next step without acknowledging it. Long rules and closing text start clipped, with **Show more**. While it works, the chat lists its steps in order in plain words (analyzing your files, writing up how you like your proposals, keeping your wording word for word); lookups of what's saved aren't shown. Each finished step is ticked, with the last lines of the text being written under the live one. A reply taller than the window opens at its first line. Every change is a card the dealer saves (Save / Edit); there is no Skip: a card left unsaved is replaced by the next one as the chat goes on. Nothing is written until Save, and Save writes through the dealer's own client (`proposal_kits` RLS):

- `save_rules` → `proposal_kits.rules_md` (rendered; Edit opens the markdown)
- `save_locked_block` → one entry in `proposal_kits.locked_blocks` (sandboxed preview; Edit opens it as editable text, cleaned to the allowed tags as you type). Only p, div, ol, ul, li, b, i, u, br, strong, em, with no attributes or comments; the only fields allowed are `{{terms.depositPct}}`, `{{terms.validityDays}}`, `{{terms.paymentTerms}}`. No block needs a signature line: `printDocument` adds the customer's "Accepted for …" signature, date and printed-name block after the closing text, so the assistant leaves those lines out when drafting from a sample (and says so) and keeps everything else, including the dealer's own sign-off, word for word. Text already saved with a signature line stays valid and is never changed automatically; the assistant removes the line only if the dealer asks, through the normal Save card.
- `set_terms` → `proposal_kits.terms` (`depositPct`, `validityDays`, `paymentTerms`), the source of truth for the deposit; editable before saving
- `remove_sample` → deletes the sample row and file

**Learning from edits.** When a wording request in a proposal's chat reads as a standing preference ("never show unit prices", "always lead with the STC rating"), the document writer returns it as a one-line rule (`remember` in the patch). It is logged as a `remember_rule` action on the prompt and shown under the reply as "Do this on every proposal?" with Save to my style / Edit / Just this one. Save appends it under `## Learned from edits` in `rules_md` (`rememberRule` in `proposalSetupService`). Only the person who asked, and only an owner or admin, can save it; anyone else sees a pointer to this page. Rules already in `rules_md` are not offered again. Nothing is learned silently.

At most 5 samples per org (insert trigger) and 10 MB per PDF (bucket limit). Every sample on file goes to the model on every turn, attached to the chat's first message and prompt-cached, so a later step, or a later visit, can still quote them word for word. The page loads the org's last 40 answered Proposal Style prompts from the AI activity log (`ai_prompts`, `surface = 'proposal_style'`) and shows them above the greeting, each settled card as a line saying whether it was saved or skipped. The most recent unanswered cards come back as live cards, so leaving the page doesn't lose a draft; older unanswered ones were superseded and aren't shown. They also go to the assistant as history, so it picks up where the dealer left off. A turn keeps running on the server if the dealer leaves mid-answer: when they come back, its message shows with "Still working on this…" and the page checks every 3 seconds until the reply lands (sending waits until then). An unanswered prompt older than 5 minutes is treated as dead and left out. With nothing saved and earlier chat on screen, the empty-style greeting is left out. **Current style** in the header opens the saved rules, locked text, terms and samples in a side panel. A back arrow beside the title returns to Knowledge. Members see the saved style read-only. Attaching PDFs uploads them at once (each shows in the box with a spinner until it lands) but doesn't send: they wait as chips in the input so the dealer can add a note (a chip's × deletes that sample), then go with the message (or on their own if the box is empty). In the chat they show as file chips above the dealer's words. A **Samples (n)** button above the input lists the samples on file, each with × to delete it; files still waiting in the box aren't listed twice.
