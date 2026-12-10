/** The proposal document: the saved one (read here, nothing written) and the engine that writes or edits it. */

import { supabase } from '@/integrations/supabase/client';
import { functionError } from '@/lib/functionError';
import { ENGINE_TIMEOUT_MS, buildRequest, type LockedChange, type SavedDocument, type Signed } from '@/components/features/bids/documentState';
import { renderSaved } from '@shared/proposal-engine/repeat.ts';
import { LOGO_BUCKET, NO_LOGO, logoFrom } from '@shared/proposal-engine/logo.ts';

export { ENGINE_TIMEOUT_MS };
export type { LockedChange };
export interface EngineReply extends SavedDocument {
  version: number;
  source: 'draft' | 'patch' | 'refill' | 'edit';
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

async function logoOf(orgId: string): Promise<string> {
  const { data } = await supabase.from('organizations').select('logo_data').eq('id', orgId).maybeSingle();
  const path = (data?.logo_data as { logo_url?: unknown } | null)?.logo_url;
  if (typeof path !== 'string' || !path.startsWith(`${orgId}/`) || path.includes('..')) return NO_LOGO.data;
  const file = await supabase.storage.from(LOGO_BUCKET).download(path);
  // A logo that can't be read never blocks the document.
  return file.data ? (await logoFrom(new Uint8Array(await file.data.arrayBuffer()))).data : NO_LOGO.data;
}

/** The customer's signature on a quote proposal: the render that link pinned. Null when nobody signed. */
export async function fetchSigned(proposalId: string): Promise<Signed | null> {
  const { data, error } = await supabase.from('proposal_signing_tokens')
    .select('render_id, variation_id, client_name, proposal_version_id').eq('proposal_id', proposalId).eq('status', 'Signed')
    .not('render_id', 'is', null).order('signed_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data?.render_id ? { renderId: data.render_id, variationId: data.variation_id, clientName: data.client_name, versionId: data.proposal_version_id } : null;
}

/** A saved document for a variation (the newest, one render by id, or the newest of one version), rebuilt without calling the engine. */
export async function fetchSavedDocument(proposalId: string, variationId: string, orgId: string, renderId?: string, versionId?: string | null): Promise<SavedDocument | null> {
  const q = () => supabase.from('proposal_renders')
    .select('id, variation_id, proposal_version_id, template_html, view_snapshot')
    .eq('proposal_id', proposalId).eq('variation_id', variationId).order('created_at', { ascending: false }).limit(1);
  let { data, error } = await (renderId ? q().eq('id', renderId) : versionId ? q().eq('proposal_version_id', versionId) : q()).maybeSingle();
  // Nothing was written for that version: the newest there is.
  if (!data && !error && versionId && !renderId) ({ data, error } = await q().maybeSingle());
  if (error) throw error;
  if (!data) return null;
  const snapshot = data.view_snapshot as unknown as Parameters<typeof renderSaved>[1];
  const logo = snapshot.company?.logo ? await logoOf(orgId) : '';
  return { renderId: data.id, variationId, proposalVersionId: data.proposal_version_id, projectName: String(snapshot.info?.projectName ?? ''), html: renderSaved(data.template_html, snapshot, logo) };
}

/** Writes, edits or (with no instruction) refreshes the document. A refresh costs nothing when nothing changed. */
export async function requestDocument(args: Parameters<typeof buildRequest>[0]): Promise<EngineReply> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lost = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new EngineError('Writing the document took too long. Try again.', 504)), ENGINE_TIMEOUT_MS); });
  // A late answer is saved on the server; Retry then refreshes it for free.
  const { data, error } = await Promise.race([supabase.functions.invoke('proposal-engine', { body: buildRequest(args) }), lost]).finally(() => clearTimeout(timer));
  if (error) {
    const status = (error.context as Response | undefined)?.status;
    throw new EngineError(await functionError(error), status);
  }
  const r = data as Omit<EngineReply, 'variationId'> & { variationId: string };
  return { ...r, current: r.current !== false };
}
