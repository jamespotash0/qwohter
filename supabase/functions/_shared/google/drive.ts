/** The org's Google Drive connection: a fresh access token, the proposal's folder, and uploads. */

// deno-lint-ignore no-explicit-any
type Db = any;

const DRIVE = 'https://www.googleapis.com/drive/v3/files';

/** A valid access token for the org and the folder its files go in. Null when Google isn't connected or can't be refreshed. */
export async function getOrgGoogleAccessToken(admin: Db, organizationId: string): Promise<{ accessToken: string; folderId: string | null } | null> {
  const token = await freshToken(admin, organizationId);
  if (!token) return null;
  return { accessToken: token.accessToken, folderId: await orgFolder(admin, token.id, token.accessToken, token.folderId) };
}

/**
 * The org's folder, made as "Qwohter" when it has none or the app can't reach it. drive.file only reaches folders the
 * app made, so a folder ID typed in before the scope narrowed is replaced, not written into. Null (Drive's root) if Drive refuses.
 */
export async function orgFolder(admin: Db, tokenId: string, accessToken: string, folderId: string | null): Promise<string | null> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  try {
    if (folderId) {
      const seen = await fetch(`${DRIVE}/${encodeURIComponent(folderId)}?fields=id,trashed`, { headers });
      if (seen.ok && !(await seen.json()).trashed) return folderId;
    }
    // A disconnect deletes the stored ID, but the folder the app made before is still reachable: reuse it.
    const q = "name='Qwohter' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false";
    const found = await fetch(`${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=createdTime`, { headers });
    let id: string | undefined = found.ok ? (await found.json()).files?.[0]?.id : undefined;
    if (!id) {
      const made = await fetch(`${DRIVE}?fields=id`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Qwohter', mimeType: 'application/vnd.google-apps.folder' }),
      });
      if (!made.ok) {
        console.error('[google] org folder not made:', await made.text());
        return null;
      }
      id = (await made.json()).id as string;
    }
    await admin.from('google_oauth_tokens').update({ drive_folder_id: id }).eq('id', tokenId);
    return id;
  } catch (error) {
    console.error('[google] org folder error:', error);
    return null;
  }
}

async function freshToken(admin: Db, organizationId: string): Promise<{ id: string; accessToken: string; folderId: string | null } | null> {
  // Not filtered by is_valid: an invalid token may still refresh.
  const { data: token } = await admin.from('google_oauth_tokens').select('*').eq('organization_id', organizationId).maybeSingle();
  if (!token) return null;
  const folderId: string | null = token.drive_folder_id;
  const now = new Date();
  const expired = new Date(token.token_expires_at).getTime() - 5 * 60_000 <= now.getTime();

  if (token.is_valid && !expired) {
    await admin.from('google_oauth_tokens').update({ last_used_at: now.toISOString() }).eq('id', token.id);
    return { id: token.id, accessToken: token.access_token, folderId };
  }

  //@ts-ignore Deno global
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
  //@ts-ignore Deno global
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret || !token.refresh_token) return null;

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: token.refresh_token, grant_type: 'refresh_token' }),
    });
    if (!res.ok) {
      console.error('[google] token refresh failed:', await res.text());
      return null;
    }
    const fresh: { access_token: string; expires_in: number } = await res.json();
    await admin.from('google_oauth_tokens').update({
      access_token: fresh.access_token,
      token_expires_at: new Date(Date.now() + fresh.expires_in * 1000).toISOString(),
      last_used_at: new Date().toISOString(),
      is_valid: true,
    }).eq('id', token.id);
    return { id: token.id, accessToken: fresh.access_token, folderId };
  } catch (error) {
    console.error('[google] token refresh error:', error);
    return null;
  }
}

/** The proposal's folder ("P-001_Project Name") inside the org's folder, made if missing. Null if Drive refuses. */
export async function getOrCreateProposalFolder(accessToken: string, parentFolderId: string | null, proposalNumber: string, projectName: string | null): Promise<string | null> {
  const project = projectName?.replace(/[<>:"/\\|?*]/g, '').trim().substring(0, 50);
  const name = project ? `${proposalNumber}_${project}` : proposalNumber;
  // Drive's query language escapes quotes with a backslash.
  const quoted = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `name='${quoted}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentFolderId ? ` and '${parentFolderId}' in parents` : ''}`;
  const headers = { Authorization: `Bearer ${accessToken}` };
  try {
    const found = await fetch(`${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id)`, { headers });
    if (found.ok) {
      const id = (await found.json()).files?.[0]?.id;
      if (id) return id;
    }
    const made = await fetch(`${DRIVE}?fields=id`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parentFolderId ? { parents: [parentFolderId] } : {}) }),
    });
    if (!made.ok) {
      console.error('[google] folder not made:', await made.text());
      return null;
    }
    return (await made.json()).id;
  } catch (error) {
    console.error('[google] folder error:', error);
    return null;
  }
}

/**
 * Uploads one file. `saveAs` is the type Drive stores: a Google Doc's type converts the upload (HTML in, Doc out).
 * Throws with Drive's message when refused.
 */
export async function uploadToDrive(
  accessToken: string,
  file: { name: string; folderId: string | null; body: Uint8Array | string; contentType: string; saveAs?: string }
): Promise<{ fileId: string; webViewLink: string }> {
  const boundary = `qwohter-${crypto.randomUUID()}`;
  const metadata = { name: file.name, mimeType: file.saveAs ?? file.contentType, ...(file.folderId ? { parents: [file.folderId] } : {}) };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${file.contentType}\r\n\r\n`,
    file.body as BlobPart,
    `\r\n--${boundary}--`,
  ]);
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!res.ok) throw new Error(`Drive refused the upload (${res.status}): ${await res.text()}`);
  const data = await res.json();
  return { fileId: data.id, webViewLink: data.webViewLink };
}
