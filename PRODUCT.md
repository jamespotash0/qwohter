# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: an **estimator at a desk** at a dealer or specialty contractor that furnishes and installs manufactured products (beachhead: CSI Division 10 operable and demountable walls; the same dealers also sell Division 08 glass fronts and Division 12 furniture). They work on a laptop or large monitor most of the day, building and revising proposals from manufacturer quotes. Secondary: the dealer's owner and project managers, who follow won jobs through ordering, delivery, install and billing.

## Product Purpose

A manufacturer quote in, a dealer proposal out: fast and correct, through every revision. The dealer drops in the manufacturer's quote (PDF, spreadsheet, SIF, any format), the system reads it, checks it against its own stated totals, and the dealer prices it by talking to an assistant ("30% on product, 5 installers for 3 days"). Every change is a version; nothing goes to a client without the dealer approving it. Success: a custom quote that took hours in Excel and Word takes minutes, with zero arithmetic mistakes. After a win, the same job runs through the back office (orders, acknowledgments, shipments, crews, billing).

## Positioning

The AI reads and interprets; code calculates. Every number on a proposal is computed by deterministic code from the manufacturer's own figures and the dealer's instructions, and every extracted quote is reconciled against its stated totals before it can be used. Manufacturer tools stop at the quote; generic AI tools invent numbers. Qwohter turns the dealer's cost into a priced, branded proposal and redoes it on every change without retyping.

## Operating Context

- Inputs: manufacturer quotes as PDF, scans, XLSX/CSV, SIF, DOCX, ZIP; drawings, specs and site photos attached to a bid.
- A **Bid** holds one job from first upload to won/lost. **Variations** are separately priced versions of the job (fabric vs glass), each from its own manufacturer quote; sent as one combined proposal or separate proposals. Revisions are versions; add-ons are settled by the dealer through chat as a new version.
- Pricing vocabulary dealers use: list, net, discount off list, markup vs margin, freight, labor (crew × rate × days), alternates, change orders.
- Proposals go out for e-signature with deposit terms; a won bid becomes a project (job) in the back office.
- Estimators live in tables of line items and money; numbers must be scannable, aligned and exact to the cent.

## Capabilities and Constraints

- Web app: React 18 + TypeScript + Vite + Tailwind + shadcn/ui; Supabase backend; Claude models for reading files and pricing chat.
- Money is integer cents end to end; the model never produces a number that reaches a total.
- Every applied pricing change needs an explicit Apply from the dealer; sending is blocked while any line needs review or a new manufacturer price.
- Legacy proposals (pre-bids) remain readable in the old editor.
- Undecided: whether "variation" is the word dealers use; the shape of an org-wide "ask anything" assistant.

## Brand Commitments

- Name: **Qwohter** (fixed). Logo: current assets in `public/logos/` and `public/favicon.svg` (fixed).
- Voice: **warm assistant** — friendly and helpful, like a sharp coworker who has the dealer's back; plain trade words, shows the math, never hypes "AI magic".
- Colours stay close to the logo (James, 2026-12-03): coral `#EE6C4D`, cream `#F7F2E9`, charcoal `#2A2828` are the brand; the app's palette derives from them. A replacement visual world was offered and declined.
- Typography is open.

## Evidence on Hand

- Real product spec: `docs/plans/dealer-quoting-spec.md`; design: `docs/superpowers/specs/2026-12-02-bid-quoting-design.md`.
- A sample dealer proposal (stand-in): `prototypes/proposal-engine/samples/` (on the proposal-engine branch).
- Results from current users (James, 2026-12-07): 50%+ fewer quoting errors, 2.5x quoting output. No customer testimonials, logos or case studies exist yet; do not fabricate any.

## Product Principles

1. **Exact before fast.** A wrong number costs the dealer a job or their margin; every figure is traceable to a document or an instruction.
2. **The dealer decides.** The assistant proposes; nothing changes or goes out without a click.
3. **Meet them where they work.** Accept any file, use their words, fit the Excel-and-email workflow instead of replacing it with settings screens.
4. **Show the math.** Totals, profit and margin are always one glance away, with the delta from the last version.
5. **Flags, not surprises.** Anything uncertain is shown where it is, never silently passed.
