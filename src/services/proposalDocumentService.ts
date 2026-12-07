/** The proposal document: the saved one (read here, nothing written) and the engine that writes or edits it. */

import { supabase } from '@/integrations/supabase/client';
import { functionError } from '@/lib/functionError';
import { buildRequest, type SavedDocument } from '@/components/features/bids/documentState';
import { renderSaved } from '@shared/proposal-engine/repeat.ts';
import { LOGO_BUCKET, NO_LOGO, logoFrom } from '@shared/proposal-engine/logo.ts';

export interface LockedChange { name: string; reason: string; before: string; after: string }
export interface EngineReply extends SavedDocument {
  version: number;
  source: 'draft' | 'patch' | 'refill';
  /** False when a newer price was applied while this was written. */
  current: boolean;
  lockedChanges?: LockedChange[];
  note?: string;
}
export class EngineError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export async function fetchStyleSaved(orgId: string): Promise<boolean> {
  const { data, error } = await supabase.from('proposal_kits').select('id').eq('organization_id', orgId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** The dealer's own name, so print can tell its signature line from the customer's. */
export async function fetchCompanyName(orgId: string): Promise<string> {
  const { data, error } = await supabase.from('organizations').select('name').eq('id', orgId).maybeSingle();
  if (error) throw error;
  return data?.name ?? '';
}

async function logoOf(orgId: string): Promise<string> {
  const { data } = await supabase.from('organizations').select('logo_data').eq('id', orgId).maybeSingle();
  const path = (data?.logo_data as { logo_url?: unknown } | null)?.logo_url;
  if (typeof path !== 'string' || !path.startsWith(`${orgId}/`) || path.includes('..')) return NO_LOGO.data;
  const file = await supabase.storage.from(LOGO_BUCKET).download(path);
  // A logo that can't be read never blocks the document.
  return file.data ? (await logoFrom(new Uint8Array(await file.data.arrayBuffer()))).data : NO_LOGO.data;
}

/** The newest saved document for a variation, rebuilt without calling the engine. */
export async function fetchSavedDocument(proposalId: string, variationId: string, orgId: string): Promise<SavedDocument | null> {
  const { data, error } = await supabase.from('proposal_renders')
    .select('id, variation_id, proposal_version_id, template_html, view_snapshot')
    .eq('proposal_id', proposalId).eq('variation_id', variationId)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const snapshot = data.view_snapshot as unknown as Parameters<typeof renderSaved>[1];
  const logo = snapshot.company?.logo ? await logoOf(orgId) : '';
  return { renderId: data.id, variationId, proposalVersionId: data.proposal_version_id, html: renderSaved(data.template_html, snapshot, logo) };
}

/** Writes, edits or (with no instruction) refreshes the document. A refresh costs nothing when nothing changed. */
export async function requestDocument(args: Parameters<typeof buildRequest>[0]): Promise<EngineReply> {
  const { data, error } = await supabase.functions.invoke('proposal-engine', { body: buildRequest(args) });
  if (error) {
    const status = (error.context as Response | undefined)?.status;
    throw new EngineError(await functionError(error), status);
  }
  const r = data as Omit<EngineReply, 'variationId'> & { variationId: string };
  return { ...r, current: r.current !== false };
}
