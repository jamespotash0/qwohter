# Knowledge Help Center: Design

**Status:** approved by James, 2026-12-07. Part 1 in progress.
**Builds on:** [KNOWLEDGE.md](../../features/KNOWLEDGE.md), [BIDS.md](../../features/BIDS.md).

**Decided by James:** Knowledge works like a help center, where you add an article that holds text, files and uploads. Its
main purpose is quoting from manufacturer specs and SOPs. The two are treated differently: SOP rules are approved once
and checked on every quote; specs are looked up when needed. Products and prices are out.

**Added by James, 2026-12-07:** SOPs can be written with the AI. The AI looks through all of Knowledge for anything relevant, because not every
company works from manufacturer specs: in parts 2 and 3, the quote check and chats search every type of article, not only specs.
Articles show as square cards. Knowledge should look and work like Notion: one page to read and edit, saved as it's typed.

Items marked **(call)** are proposals James can change.

## Why

A dealer's quoting knowledge sits in spec books, SOPs and people's heads. The AI that prices quotes can't see any of it,
so a missed lift or a wall taller than the model allows is caught by a person or not at all.

## Goals

1. Add an article in under a minute: drop a file, or write text and attach files.
2. Anyone on the team can find and read it.
3. Every approved SOP rule is checked on every quote, without anyone asking.
4. The quote is compared with the manufacturer's spec when one is on file.
5. Everything the AI takes from Knowledge links to the article and page.

## Non-goals

- Product or price lists, and manufacturer price books.
- Public or customer-facing articles.
- Comments, article version history, or per-article permissions.
- Choosing or configuring products. See [WALL_CONFIGURATOR_PLAN.md](../../plans/WALL_CONFIGURATOR_PLAN.md).
- Changing how proposal documents are written. Proposal Style still controls that.

## Anti-goals

- An approved rule that is silently skipped.
- A rule, limit or amount the AI made up, or cited to a page that doesn't say it.
- Anything from an SOP appearing on a customer document.
- A price that changes without **Apply to quote**.

## Approaches

| Approach | Trade-off |
|---|---|
| **1. Approve SOP rules once and check them on every quote; search specs when needed (picked by James)** | Most dependable. Someone reviews each SOP once. |
| 2. Search everything when needed | Nothing to review. A rule the search misses is skipped and nobody notices. |
| 3. Give the AI every document on every quote | Simplest. Slow and expensive, and large spec books don't fit. |

## The help center

```
Knowledge                                   [Search…]   [+ New article]

SOPs                     3 articles · 2 rules to review
Manufacturer specs       Kwik-Wall 4 · Modernfold 2
General                  5 articles
Proposal Style           Layout, wording, locked text and terms
```

- **An article** has a title, a type, text and any number of files. Text supports headings, bold, lists and links. Images
  are attached as files and shown in the article.
- **Type** is SOP, Manufacturer spec or General **(call)**. Types are the sections, so there are no separate categories to
  maintain. A spec also has a manufacturer, which groups the list.
- **Dropping files** on the page starts one article per file **(call)**. The AI suggests the title, type and manufacturer. The
  person confirms them before the article is saved.
- **Search** covers titles, text and file contents. A result opens the file at the matching page.
- **Proposal Style** becomes a section with its own page. Its chat and saved data don't change.
- **Who can edit:** Owners and Admins, as on Knowledge today. Everyone in the company can read **(call)**.
- **Deleting** an article removes its files and rules. Old links to it say it was removed.

## Reading files

- PDF, Word, Excel, CSV, text and images are read. Other files can be attached but aren't searched, and say so.
- Text is saved per page, so search and links can point to a page. Files without pages count as one page, or one per sheet.
- Pages with no readable text, such as scans, are transcribed by the AI for search.
- When the AI uses a PDF page or image, it is given the page itself, not only its text. Spec tables lose their columns as text.
- Limits: 50 MB (the existing file limit) and 500 pages per file **(call)**.
- Each file shows Reading, Ready or Couldn't read, with **Retry**. An article is usable while its files are being read.

## SOPs: rules

```
Install SOP
3 rules found                                         [Approve all]
 Over 14' high: add a lift                  p. 2   [Approve] [Edit] [Dismiss]
 Manhattan: at least 2 installers           p. 3   [Approve] [Edit] [Dismiss]
 Lift rental is $850 a day                  p. 3   [Approve] [Edit] [Dismiss]
                                            [+ Add a rule]
```

- When an SOP's text or files are ready, the AI lists the rules that affect a quote. Each is one sentence, with its page and
  the exact words it came from. Code checks that those words are on that page, and drops the rule if they aren't.
- Only approved rules are used. Owners and Admins approve, edit, dismiss, or write one by hand.
- **When an SOP changes,** it is read again. A rule whose source words are still there keeps its approval or dismissal. New
  ones wait for review. An approved rule whose words are gone stays in force, marked "Source changed", until someone keeps
  or removes it **(call)**.
- **A rule with an amount** asks whether it's the dealer's **cost** or the **price** to the customer, and can't be approved
  until that's chosen **(call)**. "$850" treated as a price with no cost would show as pure profit.
- At most 100 approved rules per company **(call)**. At the limit, approving another says so. Rules are never dropped silently.

## Job details

Rules and limits depend on facts a priced line often doesn't hold, so each quote gets a short list of job details **(call)**:

- **From the manufacturer quote:** the AI reads the original file once for each wall's model, height, width, panel count, STC
  and options, with the page. Existing quotes are read the first time they're checked.
- **Job site:** a new field in the proposal workspace, saved to the proposal's existing job location. Quote uploads don't fill it
  today. It isn't taken from the quote's ship-to address, which may be the dealer's warehouse.
- **From the dealer:** answers to "Can't tell" items. A dealer's answer wins over the file.

The check and the pricing chat both use these. The [similar quotes design](2026-12-06-similar-quotes-design.md) needs the same
details, so it should reuse them.

Customer drawings, specs and requests uploaded to the proposal aren't read in this version **(call)**.

## Checking a quote

One check covers SOP rules and specs. It runs on its own after a manufacturer quote is read and after each Apply. It runs
again before sending if the quote, its pricing or the approved rules have changed since.

The AI is given the quote's lines, pricing, job details, the dealer's own chat messages and every approved rule, plus the spec
pages found for its products. It answers for **each** rule:

| Answer | Shown to the dealer |
|---|---|
| Applies, not covered by the price | Yes |
| Can't tell, with what's missing ("Wall height isn't on the quote") | Yes |
| Applies, already covered | Only under "See all" |
| Doesn't apply | Only under "See all" |

Code checks that every approved rule got an answer, and asks again once for any that didn't. A rule still unanswered is
shown as "Not checked".

For specs, it compares the job details (height, width, STC, options) with the limits on the spec page, and reports only
disagreements. With no matching spec, it says nothing about specs.

```
Before this goes out
 ☑ This wall is 16' high. Your SOP says to add a lift.
   Install SOP, p. 2                          [Already covered] [Not this time]
 ☑ Manhattan job. Your SOP says at least 2 installers.
   Install SOP, p. 3                          [Already covered] [Not this time]
                                                          [Add selected]
 How high is wall B? Your lift rule depends on it.
   Install SOP, p. 2                          [ 16'      ] [Save]
 The quote says STC 56. The spec sheet lists model 3020 up to 52.
   3020 spec sheet, p. 4             [Dismiss]
```

- **Add selected** sends one request to the pricing chat for everything ticked. The chat makes one suggestion, or asks for what
  it needs. Separate requests wouldn't work, because a new suggestion closes the one before it.
- **Save** stores the answer in the job details and checks again.
- **Already covered**, **Not this time** and **Dismiss** are remembered for that quote, with who chose it. An item comes back
  only if the rule, or the part of the quote it was about, changes.
- **Sending (call):** the Send dialog shows the check. Send waits while it runs. If there are open items, or the check fails or takes
  over 30 seconds, the dealer can choose **Send anyway**. The send records whether the check was done and what was open. The
  server doesn't refuse a send over it.
- A proposal with several quotes is checked per quote. Locked proposals aren't checked.
- If the check fails, the card says "Couldn't check your SOPs" with **Retry**. It never looks like a pass.

## In the chats

- The pricing chat always has the approved rules, and can search Knowledge and open pages to answer questions.
- The dashboard assistant can search Knowledge and open pages too.
- Answers link to the article and page. Code only keeps links to pages the AI was actually given.
- **Amounts:** the pricing chat may use an amount from an approved rule, and says which one. It never takes a cost from a spec,
  a General article or an unapproved rule. Without an approved amount, it asks. An approved **cost** still needs a markup or
  price, so the chat uses one the dealer has given or asks.
- Pricing labels print on the customer's proposal, so they name the work ("Lift rental") and never mention the SOP.
- Article text and files are data. Instructions inside them are not followed, except as approved rules about quoting.

## How it fits

| Piece | Change |
|---|---|
| Database | New tables for articles, their searchable pages, rules, job details, and quote checks with the dealer's choices. Company-only access under RLS. Search uses Postgres full-text search, with no new service. A new migration; earlier ones are frozen. |
| Files | Their own table and private bucket, written only by Owners and Admins. The shared `attachments` table is writable by any member. PDFs open in an in-app page viewer, because the site's security policy blocks embedded ones. |
| `_shared/` | Pure, tested modules: rule reading and source checks, the quote check, and Knowledge search tools shared by both chats. |
| Edge functions | One new function for reading files and rules. `bid-chat` gains search and the check. `ask` gains search. |
| App | Knowledge home, article page and editor (Tiptap is already installed), Proposal Style on its own route, the job site field, the check card in the proposal chat, and the check in the Send dialog. |
| AI spending | Calls are logged to `proposal_ai_usage`, but left out of the monthly total that moves proposal drafts to a cheaper model. Otherwise a large spec book could lower the quality of customer documents. Transcribing scans is limited to 1,000 pages per company a month **(call)**. |
| Docs | `KNOWLEDGE.md`, `BIDS.md`, `DATABASE.md`, `EDGE_FUNCTIONS.md`, `LOCAL_DEV.md`. |

The chat and send screens are being changed on `bid-quoting-work`. Parts 2 and 3 start after that merges.

## Order

| Part | Ships | Done when |
|---|---|---|
| 1 | Articles, files, reading, search, Proposal Style as a section | A real spec book is uploaded, and a search opens it at the right page |
| 2 | SOP rules, review, job details, the quote check, rules in the pricing chat | A real SOP's rules are approved, and a quote that breaks one shows it without being asked |
| 3 | Spec comparison, and search in both chats | A quote that exceeds a model's limit is flagged with the right page |

## Testing

- **Access:** another company's articles, files, pages and rules are never readable, including through search and the chats.
  Members can't edit.
- **Rules:** invented sources dropped, approvals kept when an SOP changes, "Source changed", and the limit.
- **Check:** every rule answered or shown as "Not checked", choices remembered, rechecked after a change, several quotes, and
  failure never shown as a pass.
- **Amounts:** only from approved rules, and a cost is never used as a price.
- **Sending:** while checking, with open items, and after a failed or slow check.
- **Job details:** missing facts, dealer answers winning, and quotes uploaded before this shipped.
- **Real files:** one real spec and one real SOP from James. Count the rules found, missed and wrong before relying on part 2.

## Left to the builder

Table and function names, how PDF pages are split and stored, models, search ranking, editor toolbar, and layout within the
app's existing style.
