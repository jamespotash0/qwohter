/** Gets a proposal's document out of the app: a PDF on the dealer's computer, or a Doc in their Google Drive. */

import { supabase } from '@/integrations/supabase/client';
import { functionError } from '@/lib/functionError';
import { NO_PDF } from '@shared/signing/make-pdf.ts';

/** "1001.1 Conference room divider.pdf", without the characters Windows and macOS refuse. */
export function pdfName(number: string, project: string | null): string {
  // eslint-disable-next-line no-control-regex -- control characters are what this removes
  const clean = `${number} ${project ?? ''}`.replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${clean || 'Proposal'}.pdf`;
}

export function saveFrom(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
}

export async function downloadQuote({ fileName, ...ids }: { proposalId: string; variationId: string; renderId: string; fileName: string }): Promise<void> {
  const { data, error } = await supabase.functions.invoke('download-quote', { body: ids });
  if (error) throw new Error(await functionError(error));
  if (!(data instanceof Blob)) throw new Error(NO_PDF);
  const url = URL.createObjectURL(data);
  saveFrom(url, fileName);
  // Safari reads the link after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export interface ExportDoc { proposalId: string; variationId?: string; renderId?: string }

/** The document to export: the one given, else the newest saved one (of that variation, if given). */
async function savedIds({ proposalId, variationId, renderId }: ExportDoc) {
  if (variationId && renderId) return { proposalId, variationId, renderId };
  let q = supabase.from('proposal_renders').select('id, variation_id').eq('proposal_id', proposalId);
  if (variationId) q = q.eq('variation_id', variationId);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.variation_id) throw new Error('This proposal has no document yet. Open it to make one.');
  return { proposalId, variationId: data.variation_id, renderId: data.id };
}

/** Copies the saved document into the org's Google Drive as an editable Doc; returns its link. Edits there never come back. */
export async function exportGoogleDoc(doc: ExportDoc): Promise<string> {
  const { data, error } = await supabase.functions.invoke('export-google-doc', { body: await savedIds(doc) });
  if (error) throw new Error(await functionError(error));
  if (typeof data?.url !== 'string') throw new Error("The Google Doc couldn't be made. Try again.");
  return data.url;
}
