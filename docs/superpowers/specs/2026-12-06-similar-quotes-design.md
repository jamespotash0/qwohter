# Similar Past Quotes: Design

**Status:** draft for James's approval, 2026-12-06.
**Builds on:** [BIDS.md](../../features/BIDS.md) and [2026-12-02-bid-quoting-design.md](2026-12-02-bid-quoting-design.md).

**Decided by James:** suggestions after the manufacturer quote, approach 1, the limits of 10 sent and three similar
quotes, and crew cost per person with a choice of day or hour.

Items marked **(call)** were not decided by James. They are proposals he can change.

## Why

Dealers price similar jobs from scratch each time. Once the manufacturer quote is uploaded, the app should find
similar past quotes and suggest markup and the usual charges from them, with links to the quotes it used.

## Goals

- Suggest markup and the dealer's usual charges (installation, freight, permits and so on) after the manufacturer quote is read, when material cost is known.
- Start only once the dealer has enough quotes to learn from.
- Work for any product the dealer quotes **(call: James asked for "abstract quoting", read this way)**. Operable walls
  are tuned and tested first.
- For operable walls, compare by wall type, height, panel count, size and material cost. Tall walls, many panels and expensive walls
  usually cost more to install.
- Account for location: NYC can cost more than New Jersey or Long Island.
- Work for a dealer anywhere in the US, with no setup, whether they install with their own crew, use a subcontractor or
  only supply the walls.
- Link every suggestion to its reference quotes.
- Stay a suggestion. Nothing is priced until the dealer clicks **Apply to quote**.

## Non-goals

- Ballpark prices before a manufacturer quote exists.
- Estimating manufacturer cost.
- Rate tables or location percentages.
- Suggesting tax.
- Sharing prices between companies. A new dealer gets no suggestions until they have history of their own.
- Legacy proposals. They don't have the saved pricing steps this needs.

## Anti-goals

- A suggested number the AI made up.
- A suggestion with no visible source.
- Past customers, costs or markups appearing on a customer document.

## Approaches

| Approach | Trade-off |
|---|---|
| **1. Save job details; code matches and calculates (picked by James)** | Consistent and explainable. Most upfront work. |
| 2. Give the AI past quotes and let it decide | Quickest to build. Picks and numbers can change each time, and cost grows with history. |
| 3. Rate table | Works without history. Every dealer has to set it up and maintain it. |

## What the dealer sees

A card in the proposal chat, for a quote that has lines but no markup or labor yet. It appears only once the
company has enough quotes (see [When it starts](#when-it-starts)):

```
Similar past quotes
Markup   30%                              (past: 28–32%)
Install  3 people × 4 days at $400 a day  (past: 9–15 installer days)
         Day cost from Crew A. Similar quotes used $450.  [Use $450]
Permit   $450                             (past: $400–$500)

Used for these numbers
#1042  New York City · 14' high · 12 panels · 3 × 4 days · 30% · Won
#1031  New York City · 12' high · 10 panels · 3 × 3 days · 28% · Won
#1027  New York City · 15' high · 13 panels · 3 × 5 days · 32% · Submitted

Also similar, not used
#1018  New Jersey · 14' high · 12 panels · Different area

[Use as starting point]   [Dismiss]
```

- Each number opens that proposal.
- **Use as starting point** adds a normal suggestion to the chat, with the math and the same links. The dealer then
  clicks **Apply to quote** or **Change**, as today.
- The card shows the details it read for this quote, and the dealer can correct them.
- **No job site:** the card asks for it. Until it's set, it can suggest markup but not other charges.
- **A charge that isn't usual on similar quotes:** its row is left out. A supply-only dealer sees no Install row.
- **Markup from other areas:** the row says so, e.g. "30% (past: 28–32%, includes other areas)".
- **Past quote with no job site:** it's listed as "Area not set", and the dealer can set the area there.
- **Fewer than three similar quotes:** "Not enough similar quotes to suggest a price yet", with links to any it found.

## When it starts

Both limits were agreed with James:

1. **10 sent quotes in the company** (Submitted, Won or Paid, with an applied price). Before that there is no card, and no
   past quotes are read, so it costs nothing.
2. **Three similar quotes for each number.** The company total isn't enough: 50 glass fronts say nothing about an
   operable wall. With one or two, the card shows links and no number.

"Learning" means using more of the dealer's own quotes as they're sent. No AI model is trained on them.

## Reading job details

Haiku 5.5 reads the saved quote lines (description, options, part number, quantity, source text) and returns the main
product type and the details to compare for it. Which details matter is data on `product_type_packs`, not code:

| Product type | Details compared |
|---|---|
| Operable wall | wall type, tallest height, total panels, total wall area (STC and model are shown, not compared) |
| Other types with a pack | a short list per type, e.g. linear feet and door count for a glass front |
| No pack | manufacturer and total quantity |

Anything not in the text stays empty. It also sorts each past quote's added charges into kinds (installation, freight,
permit, equipment, other), so "Install" and "Installation labor" count as the same charge. It never supplies an amount.

It also turns the job site into an area. There is no built-in list: each company's areas build up from its own job
sites. A New York dealer might get "New York City" and "Long Island", and a California dealer "Los Angeles" and "Bay
Area". The AI is given the company's existing areas and reuses one when it fits. The dealer can change a quote's area.

The result is saved once per quote and read again only if its lines, charges or job site change. Dealer corrections
always win. Once the company reaches the starting limit, past quotes are read newest first, a limited batch per request,
so there is no separate import.

## Matching (code)

Compared per quote, because labor is saved per quote, not per wall or line.

Apart from the minimum of three, all thresholds are **(call)**, kept in one place so they can be tuned on real quotes:

- **Required:** same company, same product type, an applied price. Details that are names, such as wall type or
  manufacturer, must be the same.
- **Similar:** material cost within 35%, height within 20%, and other measurements within 35%. A missing detail is
  skipped, but material cost and at least one measurement must be known on both sides.
- **Status:** Submitted, Won and Paid count. Rejected is shown only. Drafts are ignored.
- **Charges:** same area only, because labor, freight and permits are local.
- **Markup:** same area first. With fewer than three there, quotes from any area are used, and the card says so.
- **Minimum:** three usable quotes for each number.
- A proposal counts once: its won quote if set, otherwise its closest one.
- The closest five are used.

## The numbers (code)

- **Markup:** the median of what was actually charged on product over its cost, after discounts. This also covers quotes
  priced by margin, target total or line override.
- **Charges:** one is suggested when at least three usable quotes have it and that is more than half of them. It follows
  the way those quotes most often priced it, which at least three must share:
  - **Crew and days:** the median installer days (crew × days), crew and labor markup. Days = installer days ÷ crew,
    rounded up to a half day. The day cost per person comes from Crews (below).
  - **Per unit:** the median cost and price per unit, times this quote's quantity.
  - **Flat price, including subcontractors:** the median cost and sell price.
- "Other" charges are one-offs and are never suggested.
- A charge already on the manufacturer quote is never suggested on top.
- Higher local costs come through because charges are compared within the same area. No adjustment is added.

## Crew cost

Settings > Crews already holds a cost per crew, but pricing doesn't use it. The field is also unclear: the screen says
"Burdened cost per hour" and the database comment says per crew-hour.

- The field becomes **Cost per person**, with a **Day / Hour** choice. New crews start on Day **(call)**.
- An hourly cost is multiplied by 8 to get a day cost **(call)**.
- Existing numbers could mean either a person or the whole crew, so they are never converted silently. The crew shows its
  old number with a prompt to confirm it, and pricing ignores it until then.
- The suggestion uses an active Install or Mixed crew with a confirmed cost, the one closest in size to the suggested
  crew **(call)**. The dealer can pick another on the card.
- When similar quotes used a different day cost, the card shows it and can switch to it. With no confirmed crew cost, the
  median from similar quotes is used.
- Crews supply cost only. Labor markup comes from similar quotes. Availability doesn't affect price.

## How it fits

| Piece | Change |
|---|---|
| Database | One new table, one row per quote: product type, details, charge kinds, area, a fingerprint of what it was read from, and dealer corrections. Members read it under RLS. Writes go through the server. It's separate from `proposals`, so the lock on won proposals is untouched. `product_type_packs` gains the list of details to compare. `crews` gains a cost per person and its unit; the old `hourly_cost` stays until every crew is confirmed. All in a new migration. |
| `_shared/bid/` | Two pure modules: reading job details (prompt and parser), and matching plus numbers. |
| `bid-chat` | New actions: get suggestions, save corrections, use a suggestion. "Use" recalculates on the server and never trusts numbers from the browser. |
| Workspace | One new card beside `ReviewCard` in `ChatPanel`. |
| Settings > Crews | Cost per person, Day / Hour, and the confirm prompt. |
| Docs | `BIDS.md`, `BACK_OFFICE.md`, `SETTINGS.md`, `DATABASE.md`, `EDGE_FUNCTIONS.md`. |

Using a suggestion keeps the proposal's other pricing steps and adds markup and the suggested charges to this quote only.
Charges get plain labels ("Installation", "Permit"), since labels print on the customer's proposal.

If reading details fails, the card says so with **Retry**. Uploading and pricing by chat keep working. Each AI call is
logged to `proposal_ai_usage`.

## Testing

- **Starting:** nothing is shown or read below 10 sent quotes; links only below three similar ones.
- **Matching:** same-area charges, the markup fallback to other areas, each kind of detail, missing details, a product
  type with no pack, Rejected and Draft handling, and one count per proposal.
- **Numbers:** markup from each pricing style, discounts, crew, per-unit and flat charges, supply-only quotes, charges
  already on the manufacturer quote, and steps limited to one quote.
- **Crew cost:** day and hour units, unconfirmed costs ignored, crew choice, switching to the past rate, and no crews set.
- **Access:** another company's quotes never appear.
- **Real quotes:** check the reader on James's sample quotes before trusting the thresholds.

## Left to the builder

Table and action names, batch size, card layout within the existing chat style, and how Dismiss is remembered.
