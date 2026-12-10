/** One saved quote document as the full HTML the app previews, read as the caller. Feeds the PDF download and the Google Docs export. */

import { printDocument } from './print.ts';
import { renderSaved } from './repeat.ts';
import { Refused, matchesPrice, readLogo, type DownloadRequest } from '../signing/make-pdf.ts';

// deno-lint-ignore no-explicit-any
type Db = any;

// deno-lint-ignore no-explicit-any
async function read(what: string, query: PromiseLike<{ data: any; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  return data;
}

export async function savedHtml(supabase: Db, ask: DownloadRequest): Promise<{ html: string; title: string; organizationId: string; number: string; projectName: string | null }> {
  const [proposal, render] = await Promise.all([
    read('the proposal', supabase.from('proposals').select('id, organization_id, client_name, client_company').eq('id', ask.proposalId).eq('flow', 'quote').maybeSingle()),
    read('the document', supabase.from('proposal_renders').select('template_html, view_snapshot, proposal_version_id')
      .eq('id', ask.renderId).eq('proposal_id', ask.proposalId).eq('variation_id', ask.variationId).maybeSingle()),
  ]);
  if (!proposal || !render) throw new Refused(404, 'Proposal not found.');
  const [version, org] = await Promise.all([
    read('the priced version', supabase.from('proposal_versions').select('totals').eq('id', render.proposal_version_id).eq('proposal_id', proposal.id).maybeSingle()),
    read('the company', supabase.from('organizations').select('logo_data').eq('id', proposal.organization_id).single()),
  ]);
  const view = render.view_snapshot;
  if (!matchesPrice(view.pricing.total, version?.totals ?? null, ask.variationId)) throw new Refused(409, 'The document changed. Try again.');

  // Same arguments as the preview in the app, so the file is what's on screen.
  const logo = view.company?.logo ? (await readLogo(supabase, proposal.organization_id, org.logo_data)).data : '';
  const title = `${view.proposal.number} ${view.info.projectName ?? ''}`.trim();
  const html = printDocument(renderSaved(render.template_html, view, logo), title, {
    acceptedFor: [proposal.client_company, proposal.client_name].find((n: string | null) => n?.trim()) ?? undefined,
  });
  return { html, title, organizationId: proposal.organization_id, number: view.proposal.number, projectName: view.info.projectName ?? null };
}
