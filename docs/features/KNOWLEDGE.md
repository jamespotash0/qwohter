# Knowledge

What the AI knows about how the dealer works. `/knowledge` in the main sidebar (`src/pages/Knowledge.tsx`), open to every role; Owners and Admins edit. Proposal Style is the only section so far. Old `/settings?tab=proposals` links redirect here.

## Proposal Style

**Location:** `src/components/features/knowledge/ProposalStyle.tsx`, edge function `proposal-setup`

One chat. Owners and admins drop 1–5 past proposals (PDFs, stored in the `proposal-kit-samples` bucket and `proposal_kit_samples`) or just describe how they like proposals laid out. The assistant drafts rules, asks one question at a time about cases the samples don't settle, and shows the closing text it found verbatim. Every change is a card the dealer saves (Save / Edit / Cancel); nothing is written until then, and Save writes through the dealer's own client (`proposal_kits` RLS):

- `save_rules` → `proposal_kits.rules_md` (rendered; Edit opens the markdown)
- `save_locked_block` → one entry in `proposal_kits.locked_blocks` (sandboxed preview). Only p, div, ol, ul, li, b, i, u, br, strong, em, with no attributes or comments; the only fields allowed are `{{terms.depositPct}}`, `{{terms.validityDays}}`, `{{terms.paymentTerms}}`. No block needs a signature line: `printDocument` adds the customer's "Accepted for …" signature, date and printed-name block after the closing text, so the assistant leaves those lines out when drafting from a sample (and says so) and keeps everything else, including the dealer's own sign-off, word for word. Text already saved with a signature line stays valid and is never changed automatically; the assistant removes the line only if the dealer asks, through the normal Save card.
- `set_terms` → `proposal_kits.terms` (`depositPct`, `validityDays`, `paymentTerms`), the source of truth for the deposit; editable before saving
- `remove_sample` → deletes the sample row and file

At most 5 samples per org (insert trigger) and 10 MB per PDF (bucket limit). A PDF goes to the model only on the turn it is uploaded; later turns know samples by name. Members see the saved style read-only.
