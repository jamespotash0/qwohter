/**
 * Bid ingest edge function: reads an uploaded bid attachment, extracts quote lines and checks totals.
 * Logic lives in ../_shared/bid (tested in src/test/bid); this file is IO only.
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { aiLimit } from '../_shared/ai/limits.ts';
//@ts-ignore
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
//@ts-ignore
// Vendored copy (Apache-2.0, sha256 1a0fb062…): the deploy bundler refuses imports from cdn.sheetjs.com.
import * as XLSX from '../_shared/vendor/xlsx-0.20.3.mjs';
//@ts-ignore
import mammoth from 'npm:mammoth@1.11.0';
//@ts-ignore
import { unzipSync } from 'npm:fflate@0.8.2';
//@ts-ignore
import { Buffer } from 'node:buffer';
import { ingestFile } from '../_shared/bid/ingest.ts';
import { defaultNames, jobName } from '../_shared/bid/jobName.ts';
import type { IngestDeps, IngestResult } from '../_shared/bid/ingest.ts';
import { LOCKED, bidLocked } from '../_shared/bid/lock.ts';
import { toLineRows } from '../_shared/bid/rows.ts';
import type { ModelCall } from '../_shared/proposal-engine/types.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BUCKET = 'projects-attachments';
const DUPLICATE = 'This file is already uploaded to this bid.';

// deno-lint-ignore no-explicit-any
type Client = any;

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('');
}

function makeDeps(anthropic: Anthropic): IngestDeps {
  return {
    async callModel(call: ModelCall) {
      const msg = await anthropic.messages.create({
        model: call.model,
        max_tokens: 20000,
        system: call.system,
        messages: call.messages,
        output_config: { effort: 'medium', ...(call.jsonSchema ? { format: { type: 'json_schema', schema: call.jsonSchema } } : {}) },
      });
      // deno-lint-ignore no-explicit-any
      const text = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      return { text, usage: msg.usage, stopReason: msg.stop_reason };
    },
    readSheet(bytes) {
      const wb = XLSX.read(bytes, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      if (!sheet) return [];
      // deno-lint-ignore no-explicit-any
      return (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as any[][]).map(r => r.map(c => String(c ?? '')));
    },
    async docxText(bytes) {
      return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    },
    unzip(bytes) {
      // ponytail: no size cap on entries; add one if zip bombs matter.
      return Object.entries(unzipSync(bytes) as Record<string, Uint8Array>)
        .filter(([name]) => !name.endsWith('/')).map(([name, b]) => ({ name, bytes: b }));
    },
    base64: encodeBase64,
  };
}

// Newly created variation is named for the first quote that has lines.
async function resolveVariation(
  supabase: Client, admin: Client, bid: { id: string; organization_id: string },
  requested: string | undefined, results: IngestResult[], fileName: string,
): Promise<{ id: string | null; created: boolean }> {
  if (requested) return { id: requested, created: false };
  const first = results.find(r => r.extraction?.lines.length);
  if (!first) return { id: null, created: false };
  const { data: vars } = await supabase.from('proposal_variations').select('id').eq('proposal_id', bid.id);
  if (vars?.length === 1) {
    const { count } = await supabase.from('proposal_lines').select('id', { count: 'exact', head: true }).eq('variation_id', vars[0].id);
    if (!count) return { id: vars[0].id, created: false };
  }
  const { data: created, error } = await admin.from('proposal_variations')
    .insert({ organization_id: bid.organization_id, proposal_id: bid.id, name: first.extraction?.manufacturer ?? fileName, sort: vars?.length ?? 0 })
    .select('id').single();
  if (error) throw new Error(`Could not create the variation: ${error.message}`);
  return { id: created.id, created: true };
}

// Select by lower(name) then insert: the unique index is on an expression, so upsert onConflict can't target it.
async function profileId(admin: Client, orgId: string, name: string | null | undefined, known: Map<string, string>) {
  const key = name?.trim().toLowerCase();
  if (!name || !key) return null;
  const hit = known.get(key);
  if (hit) return hit;
  const { data, error } = await admin.from('manufacturer_profiles').insert({ organization_id: orgId, name: name.trim() }).select('id').single();
  if (error?.code === '23505') {
    const { data: rows } = await admin.from('manufacturer_profiles').select('id, name').eq('organization_id', orgId);
    // deno-lint-ignore no-explicit-any
    const id = (rows ?? []).find((r: any) => r.name.toLowerCase() === key)?.id ?? null;
    if (id) known.set(key, id);
    return id;
  }
  if (error) throw new Error(`Could not save the manufacturer: ${error.message}`);
  known.set(key, data.id);
  return data.id;
}

const inOrgFolder = (path: unknown, orgId: string) =>
  typeof path === 'string' && path.startsWith(`${orgId}/`) && !path.includes('..');

// The new upload is saved, so a cleanup failure only leaves the old failed row behind; log it, don't fail.
async function dropFailed(admin: Client, stale: { id: string; attachment_id: string | null }, newAttachmentId: string) {
  // Lines first: source_document_id is SET NULL, not cascade.
  const { error: lineErr } = await admin.from('proposal_lines').delete().eq('source_document_id', stale.id);
  const { error: docErr } = lineErr ? { error: lineErr } : await admin.from('proposal_files').delete().eq('id', stale.id);
  if (docErr) return console.error('[bid-ingest] failed upload not replaced', docErr.message);
  if (!stale.attachment_id || stale.attachment_id === newAttachmentId) return;
  // A zip's attachment backs its other entries' documents too.
  const { count } = await admin.from('proposal_files').select('id', { count: 'exact', head: true }).eq('attachment_id', stale.attachment_id);
  if (count) return;
  const { data: oldAtt } = await admin.from('attachments').select('file_path, organization_id').eq('id', stale.attachment_id).maybeSingle();
  if (!oldAtt || !inOrgFolder(oldAtt.file_path, oldAtt.organization_id)) return;
  const { error: fileErr } = await admin.storage.from(BUCKET).remove([oldAtt.file_path]);
  if (fileErr) return console.error('[bid-ingest] old file not removed', fileErr.message);
  const { error: attErr } = await admin.from('attachments').delete().eq('id', stale.attachment_id);
  if (attErr) console.error('[bid-ingest] old attachment not removed', attErr.message);
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);

    //@ts-ignore
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const body = await req.json() as { bidId?: string; attachmentId?: string; variationId?: string };
    if (!body?.bidId || !body?.attachmentId) return json({ error: 'bidId and attachmentId are required' }, 400);

    // The user's own client: RLS decides whether they can see the bid and file at all.
    const { data: att } = await supabase.from('attachments').select('id, organization_id, entity_type, entity_id, file_name, file_path')
      .eq('id', body.attachmentId).maybeSingle();
    const { data: bid } = await supabase.from('proposals').select('id, organization_id, status')
      .eq('id', body.bidId).eq('flow', 'quote').maybeSingle();
    if (!att || !bid || att.entity_type !== 'proposal' || att.entity_id !== bid.id || att.organization_id !== bid.organization_id) return json({ error: 'Attachment not found.' }, 404);
    // Read and later deleted with the service role, so the path must be inside this org's folder.
    if (!inOrgFolder(att.file_path, bid.organization_id)) return json({ error: 'Attachment not found.' }, 404);

    //@ts-ignore
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const orgId: string = bid.organization_id;
    // Uploads run many calls at once, so only the monthly cap applies.
    const limited = await aiLimit(admin, orgId, user.id, { hourly: false });
    if (limited) return json({ error: limited }, 429);
    if (await bidLocked(admin, bid)) return json({ error: LOCKED }, 409);

    // Checked before the paid extraction. The DB doesn't stop a same-org variation from another bid.
    if (body.variationId) {
      const { data: v } = await supabase.from('proposal_variations').select('id').eq('id', body.variationId).eq('proposal_id', bid.id).maybeSingle();
      if (!v) return json({ error: 'Unknown variation.' }, 400);
    }

    const { data: blob, error: dlError } = await admin.storage.from(BUCKET).download(att.file_path);
    if (dlError || !blob) return json({ error: 'Could not read the uploaded file.' }, 502);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const fileSha = await sha256(bytes);
    const isZip = att.file_name.toLowerCase().endsWith('.zip');

    // A failed read isn't a duplicate: re-uploading the file replaces it.
    type Existing = { id: string; sha256: string; status: string; attachment_id: string | null };
    const { data: existing } = await supabase.from('proposal_files').select('id, sha256, status, attachment_id').eq('proposal_id', bid.id);
    const failed = new Map<string, Existing>();
    const seen = new Set<string>();
    for (const d of (existing ?? []) as Existing[]) {
      if (d.status === 'failed') failed.set(d.sha256, d); else seen.add(d.sha256);
    }
    if (!isZip && seen.has(fileSha)) return json({ error: DUPLICATE }, 409);

    const [{ data: profiles }, { data: packs }] = await Promise.all([
      supabase.from('manufacturer_profiles').select('id, name, aliases, extraction_notes').eq('organization_id', orgId),
      supabase.from('product_type_packs').select('extraction_hints'),
    ]);
    const known = new Map<string, string>((profiles ?? []).map((p: { id: string; name: string }) => [p.name.toLowerCase(), p.id]));
    // The manufacturer is only known after classification, so match on the file name here.
    const lowerName = att.file_name.toLowerCase();
    const matched = (profiles ?? []).find((p: { name: string; aliases: string[] }) =>
      [p.name, ...p.aliases].some(n => n.trim() && lowerName.includes(n.trim().toLowerCase())));
    const hints = {
      manufacturerNotes: matched?.extraction_notes ?? undefined,
      packHints: (packs ?? []).map((p: { extraction_hints: string | null }) => p.extraction_hints).filter(Boolean) as string[],
    };

    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    const deps = makeDeps(anthropic);
    const results = await ingestFile({ name: att.file_name, bytes }, deps, hints);

    // Zip entries are hashed on their own bytes; a failed unzip comes back under the zip's name and uses the zip's hash.
    const entrySha = new Map<string, string>();
    if (isZip) {
      try { for (const e of deps.unzip(bytes)) entrySha.set(e.name, await sha256(e.bytes)); } catch { /* ingest already reported it */ }
    }

    const usageRows = results.flatMap(r => r.usage.map(u => ({
      organization_id: orgId, proposal_id: bid.id, call: u.call, model: u.model, user_id: user.id,
      input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd,
    })));
    if (usageRows.length) {
      const { error } = await admin.from('proposal_ai_usage').insert(usageRows);
      // Losing a usage row under-counts the budget but must not lose the user's upload.
      if (error) console.error('[bid-ingest] usage not recorded', error.message);
    }

    const fresh: { r: IngestResult; sha: string }[] = [];
    const duplicates: string[] = [];
    for (const r of results) {
      const sha = entrySha.get(r.name) ?? fileSha;
      if (seen.has(sha)) { duplicates.push(r.name); continue; }
      seen.add(sha);
      fresh.push({ r, sha });
    }

    const written: string[] = [];
    let createdVariation: string | null = null;
    const documents = [];
    const replaced: Existing[] = [];
    try {
      const v = await resolveVariation(supabase, admin, bid, body.variationId, fresh.map(f => f.r), att.file_name);
      const variationId = v.id;
      if (v.created) createdVariation = v.id;

      for (const { r, sha } of fresh) {
        const ex = r.extraction;
        const status = r.error ? 'failed' : r.check && !r.check.ok ? 'needs_review' : 'parsed';
        const manufacturerProfileId = await profileId(admin, orgId, ex?.manufacturer, known);
        const { data: doc, error } = await admin.from('proposal_files').insert({
          organization_id: orgId, proposal_id: bid.id, attachment_id: att.id, variation_id: variationId, sha256: sha,
          kind: r.kind, parser: r.parser, status, error: r.error, manufacturer_profile_id: manufacturerProfileId,
          stated_totals: ex?.totals ?? null, check_result: r.check, extraction: ex, usage: r.usage,
        }).select('id').single();
        if (error?.code === '23505') { if (!isZip) return json({ error: DUPLICATE }, 409); duplicates.push(r.name); continue; }
        if (error) throw new Error(`Could not save ${r.name}: ${error.message}`);
        written.push(doc.id);

        if (r.kind === 'quote' && ex && r.check && variationId && ex.lines.length) {
          const { error: lineError } = await admin.from('proposal_lines').insert(
            toLineRows(ex, r.check, { orgId, bidId: bid.id, variationId, documentId: doc.id }));
          if (lineError) throw new Error(`Could not save lines for ${r.name}: ${lineError.message}`);
        }
        documents.push({ id: doc.id, name: r.name, kind: r.kind, status, flags: r.check?.flags ?? [] });
        const stale = failed.get(sha);
        if (stale) { failed.delete(sha); replaced.push(stale); }
      }
    } catch (e) {
      // A saved document with no lines would block the retry (same sha256), so undo this request's writes.
      // proposal_lines.source_document_id is SET NULL, not cascade, so lines go first.
      if (written.length) {
        await admin.from('proposal_lines').delete().in('source_document_id', written);
        await admin.from('proposal_files').delete().in('id', written);
      }
      if (createdVariation) await admin.from('proposal_variations').delete().eq('id', createdVariation);
      throw e;
    }
    // Only once everything saved: a rollback above must leave the old failed rows in place.
    for (const stale of replaced) await dropFailed(admin, stale, att.id);
    const name = jobName(fresh.map(f => f.r));
    if (name) {
      // The filter is the check: a name the dealer chose, even a moment ago, stays.
      const { error } = await admin.from('proposals').update({ project_name: name }).eq('id', bid.id).eq('status', 'Draft').in('project_name', defaultNames(att.file_name));
      if (error) console.error('[bid-ingest] proposal not named', error.message);
    }
    return json({ documents, duplicates });
  } catch (error) {
    console.error('[bid-ingest]', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (message.includes(LOCKED)) return json({ error: LOCKED }, 409);
    return json({ error: message }, 502);
  }
});
