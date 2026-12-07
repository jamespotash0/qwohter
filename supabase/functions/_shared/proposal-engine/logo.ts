// The company logo as a data: URL, so the preview and the PDF show it without loading anything.

export const LOGO_BUCKET = 'organization-logos';
export const MAX_LOGO_BYTES = 1024 * 1024;
/** data = what a page shows; ref = the short stand-in that prompts and saved documents carry instead. */
export interface Logo { data: string; ref: string }
export const NO_LOGO: Logo = { data: '', ref: '' };

// Browsers run no scripts and load nothing for an SVG inside <img>. This also refuses it outright, in case one is ever
// shown another way, and refuses entity definitions, which can expand to gigabytes.
const IMAGE_DATA = 'data:image/(?:png|jpe?g|webp)[;,]';
const UNSAFE_SVG = new RegExp([
  '<!ENTITY', '<(?:[\\w-]+:)?(?:script|foreignObject|iframe|embed|object)\\b', '[\\s"\'/]on\\w+\\s*=', 'javascript:', '@import',
  `href\\s*=\\s*["']\\s*(?!#|${IMAGE_DATA})`, 'attributeName\\s*=\\s*["\'][^"\']*href', `url\\(\\s*["']?\\s*(?!["'\\s]|#|${IMAGE_DATA})`,
].join('|'), 'i');

function isSafeSvg(bytes: Uint8Array): boolean {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return false; }
  const root = text.replace(/^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>[]*>\s*)*/i, '');
  // Without the namespace a browser draws a broken image.
  if (!/^<svg\b[^>]*\sxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(root)) return false;
  const char = (n: number) => (n <= 0x10ffff ? String.fromCodePoint(n) : '');
  const plain = text.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => char(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => char(Number(d)));
  return !UNSAFE_SVG.test(plain);
}

/** The type comes from the bytes: the file's name and stored type are whatever the uploader said. */
function mimeOf(b: Uint8Array): string | null {
  const at = (offset: number, sig: number[]) => sig.every((x, i) => b[offset + i] === x);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return isSafeSvg(b) ? 'image/svg+xml' : null;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function logoFrom(bytes: Uint8Array): Promise<Logo> {
  const mime = bytes.length < MAX_LOGO_BYTES ? mimeOf(bytes) : null;
  if (!mime) return NO_LOGO;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return {
    data: `data:${mime};base64,${toBase64(bytes)}`,
    ref: `logo:${[...digest.subarray(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('')}`,
  };
}
