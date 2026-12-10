/** Sends one variation to one customer. This is the confirm step: it names the version, total and deposit going out. */

import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useUser } from '@/auth';
import { useCustomer, useSendDocument, useSendQuote } from '@/hooks/queries/useSentLinks';
import type { Bid } from '@/services/bidsService';
import { EngineError } from '@/services/proposalDocumentService';
import { SendError, type SendInput, type SendResult } from '@/services/sendQuoteService';
import { fmtCents } from '@shared/bid/money.ts';
import { CHANGED, STALE, sendRequest } from '@shared/signing/send.ts';
import { MAYBE_SENT, NEWER } from '@shared/signing/settle.ts';
import { CopyLink } from './CopyLink';
import { wasOpened } from './documentOpened';
import { explainError } from './documentState';
import { toUserMessage } from '@/lib/userMessage';

export interface SendOption { id: string; number: string; name: string; sellCents: number }
export interface SendTo { name: string | null; email: string; company: string | null }

interface Props {
  bid: Bid;
  versions: { id: string; number: number }[];
  options: SendOption[];
  variationId: string;
  onPick: (variationId: string) => void;
  /** Who a link went to before, when sending again; otherwise the proposal's contact. */
  to?: SendTo;
  /** When it was opened, or null while closed. Each opening asks for today's document. */
  opened: number | null;
  onClose: (sent: boolean) => void;
  onLook: (variationId: string) => void;
}

const FIELDS = ['name', 'email', 'company', 'message', 'days'] as const;
type Field = typeof FIELDS[number];
const muted = 'text-sm text-[var(--content-muted-text)]';

// The server may say first that it cancelled the earlier link.
const documentMoved = (text: string | undefined) => [CHANGED, STALE].some(m => text?.endsWith(m));
const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

function explain(e: Error): { text: string; style: boolean } {
  if (/proposal kit/.test(e.message)) return { text: 'Set up your proposal style first. The document is written from it.', style: true };
  if (e instanceof EngineError && e.status && e.status < 500) return explainError(e.status, e.message);
  return { text: e instanceof EngineError && e.status === 504 ? e.message : "The document couldn't be made ready. Try again.", style: false };
}

export function SendDialog({ bid, versions, options, variationId, onPick, to, opened, onClose, onLook }: Props) {
  const doc = useSendDocument(bid.id, variationId, opened);
  const contact = useCustomer(bid.contact_id).data;
  const send = useSendQuote(bid.id);
  // Only what was typed; everything else keeps following its default as the contact and document load.
  const [typed, setTyped] = useState<Partial<Record<Field, string>>>({});
  const [invalid, setInvalid] = useState<{ field?: Field; text: string } | null>(null);
  const [error, setError] = useState<{ text: string; issues: string[] } | null>(null);
  const [sent, setSent] = useState<{ request: SendInput; result: SendResult; retried: boolean } | null>(null);
  const userId = useUser()?.id ?? '';
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const ready = doc.isFetching || doc.error ? undefined : doc.data;
  const customer = to ?? { name: contact?.full_name ?? bid.client_name, email: contact?.emails?.[0] ?? '', company: [bid.client_company, contact?.company_name].find(Boolean) };
  const values: Record<Field, string> = {
    name: customer.name ?? '', email: customer.email, company: customer.company ?? '', message: '', days: String(Math.min(ready?.validityDays ?? 30, 365)), ...typed,
  };
  const unread = !!ready && !wasOpened(userId, ready);
  const mustLook = unread || documentMoved(error?.text);
  const { name: printedName, company: printedCompany } = ready?.madeOutTo ?? {};
  const otherCustomer = (!!printedName && !same(printedName, values.name)) || (!!printedCompany && !same(printedCompany, values.company));
  const problem = doc.error && !doc.isFetching ? explain(doc.error) : null;

  async function run(request: SendInput, retried: boolean) {
    // Two clicks can land before the pending state renders.
    if (sending.current) return;
    sending.current = true;
    setError(null);
    try {
      setSent({ request, result: await send.mutateAsync(request), retried });
    } catch (e) {
      const text = e instanceof Error ? toUserMessage(e.message) : MAYBE_SENT;
      setError({ text, issues: e instanceof SendError ? e.issues : [] });
      // Fetch the newer document now, so Look It Over shows the one that would go out.
      if (documentMoved(text)) void doc.refetch();
    } finally {
      sending.current = false;
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || send.isPending || mustLook) return;
    const { name, email, company, message, days } = values;
    // The server's own check, so both give the same answer in the same words.
    const request = sendRequest({
      proposalId: bid.id, variationId: ready.variationId, versionId: ready.versionId, renderId: ready.renderId,
      client: { name, email, company }, message, expiresInDays: Number(days),
    });
    if ('error' in request) {
      const field = FIELDS.find(f => request.error.includes(f));
      setInvalid({ field, text: request.error });
      if (field) form.current?.querySelector<HTMLElement>(`#send-${field}`)?.focus();
      return;
    }
    setInvalid(null);
    void run(request, false);
  }

  const field = (name: Field) => ({
    id: `send-${name}`, value: values[name], disabled: send.isPending,
    onChange: (e: { target: { value: string } }) => { setTyped(t => ({ ...t, [name]: e.target.value })); setInvalid(null); },
    'aria-invalid': invalid?.field === name, 'aria-describedby': invalid?.field === name ? 'send-invalid' : undefined,
  });
  const wrong = (name?: Field) => invalid && invalid.field === name && <p id="send-invalid" role="alert" className="text-sm text-red-600">{invalid.text}</p>;
  const failure = error && (
    <div role="alert" className="space-y-2 text-sm text-red-600">
      <p>{error.text}</p>
      {error.issues.length > 0 && <ul className="list-disc space-y-1 pl-4">{error.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}
    </div>
  );
  // Trying the email again found someone's later link, so the one shown here was replaced.
  const replaced = error?.text === NEWER;
  const version = versions.find(v => v.id === ready?.versionId)?.number;
  const close = () => { setError(null); onClose(!!sent); };
  const look = () => { setError(null); setSent(null); onLook(variationId); };

  return (
    <Dialog open={opened !== null} onOpenChange={open => { if (!open && !send.isPending) close(); }}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        {sent ? (
          <>
            <DialogHeader>
              <DialogTitle>{sent.result.emailSent ? 'Proposal Sent' : 'Email Not Sent'}</DialogTitle>
              <DialogDescription role="status" className="break-words">
                {replaced ? 'The link from this send no longer works.' : !sent.result.emailSent
                  ? `The link is ready, but the email to ${sent.request.client.email} didn't go out. Copy the link and send it yourself, or try again.`
                  : sent.result.resent && !sent.retried
                    ? `${sent.request.client.name} already has this link at ${sent.request.client.email}. It still expires on the same day.`
                    : `${sent.request.client.name} gets this link by email at ${sent.request.client.email}.`}
              </DialogDescription>
            </DialogHeader>
            {!replaced && (
              <div className="flex flex-wrap gap-2">
                <Input autoFocus readOnly aria-label="Signing link" value={sent.result.signingUrl} onFocus={e => e.target.select()} className="min-w-0 flex-1" />
                <CopyLink url={sent.result.signingUrl} shown />
              </div>
            )}
            {failure}
            <DialogFooter>
              {documentMoved(error?.text) ? (
                <Button variant="outline" disabled={!ready} onClick={look}>Look It Over</Button>
              ) : !sent.result.emailSent && !replaced && (
                <Button variant="outline" disabled={send.isPending} onClick={() => run(sent.request, true)}>{send.isPending ? 'Sending…' : 'Try Again'}</Button>
              )}
              <Button disabled={send.isPending} onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form ref={form} noValidate onSubmit={submit} className="grid min-w-0 gap-4">
            <DialogHeader>
              <DialogTitle>Send Proposal</DialogTitle>
              <DialogDescription>The customer gets a link to read and sign it.</DialogDescription>
            </DialogHeader>

            {options.length > 1 && (
              <div className="grid gap-2">
                <Label htmlFor="send-variation">Variation</Label>
                <Select value={variationId} onValueChange={v => { onPick(v); setError(null); }} disabled={send.isPending}>
                  <SelectTrigger id="send-variation" aria-label="Variation"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {options.map(o => <SelectItem key={o.id} value={o.id}><span className="tabular-nums">{o.number} {o.name}, {fmtCents(o.sellCents)}</span></SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2 rounded-md border border-[var(--line)] p-4">
              {ready ? (
                <>
                  <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm tabular-nums">
                    <Fact label={`Proposal ${ready.number}`} value={version ? `Version ${version}` : 'Newest version'} />
                    {options.length === 1 && <Fact label="Variation" value={options[0]!.name} />}
                    <Fact label="Total" value={ready.total} />
                    {ready.deposit && <Fact label="Deposit" value={ready.deposit} />}
                  </dl>
                  {unread && <p className="text-sm text-[var(--content-header-text)]">The AI wrote this document and you haven't opened it yet. Look it over, then send it.</p>}
                  {otherCustomer && (
                    <p className="text-sm text-[var(--content-header-text)]">
                      The document is made out to {[printedName, printedCompany].filter(Boolean).join(', ')}.
                      {bid.status === 'Draft' && " If that's wrong, ask the dashboard chat to change this proposal's customer."}
                    </p>
                  )}
                  {ready.note && <p className={muted}>{ready.note}</p>}
                </>
              ) : problem ? (
                <div role="alert" className="space-y-2 text-sm">
                  <p className="text-red-600">{problem.text}</p>
                  {problem.style && <p><Link to="/knowledge/proposal-style" className="underline">Open Knowledge → Proposal Style</Link></p>}
                  <Button type="button" size="sm" variant="outline" onClick={() => doc.refetch()}>Try Again</Button>
                </div>
              ) : (
                <p role="status" className={muted}>{doc.waiting ? 'The document is still being written. This can take a minute.' : 'Getting the document ready. The first one can take a minute.'}</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <Label htmlFor="send-name">Customer name</Label>
                <Input {...field('name')} maxLength={200} placeholder="Jane Hartwell" />
                {wrong('name')}
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="send-company">Company (optional)</Label>
                <Input {...field('company')} maxLength={200} placeholder="Hartwell Builders" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="send-email">Email</Label>
              <Input {...field('email')} type="email" maxLength={254} placeholder="jane@hartwell.com" />
              {wrong('email')}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="send-message">Message (optional)</Label>
              <Textarea {...field('message')} rows={3} maxLength={5000} placeholder="Here is the proposal we talked about. Call me with any questions." />
              {wrong('message')}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="send-days">Days until the link expires</Label>
              <Input {...field('days')} type="number" inputMode="numeric" min={1} max={365} className="w-24" />
              {wrong('days')}
            </div>
            {wrong(undefined)}
            {failure}
            {send.isPending && <p role="status" className={muted}>Making the PDF and sending it. This can take a minute.</p>}

            <DialogFooter>
              <Button type="button" variant={mustLook ? 'default' : 'outline'} disabled={!ready || send.isPending} onClick={look}>Look It Over</Button>
              {!mustLook && (
                <Button type="submit" disabled={!ready || send.isPending} className="min-w-0 max-w-full">
                  <span className="truncate">{send.isPending ? 'Sending…' : values.email.includes('@') ? `Send to ${values.email.trim()}` : 'Send'}</span>
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-[var(--content-muted-text)]">{label}</dt>
      <dd className="font-medium text-[var(--content-header-text)]">{value}</dd>
    </div>
  );
}
