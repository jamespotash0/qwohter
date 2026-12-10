// Links and redirects built from a request may only lead to our own site, or localhost in development.
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function originOf(url: string | undefined): string | null {
  try { return new URL(url ?? '').origin; } catch { return null; }
}

/** True when the URL is on the site (by origin) or on localhost. */
export function isOwnUrl(url: string | undefined, site: string): boolean {
  const o = originOf(url);
  return !!o && (o === originOf(site) || LOCAL.test(o));
}

/** The requested origin when it is a localhost one (dev), otherwise the site. */
export const appOrigin = (requested: string | undefined, site: string) =>
  LOCAL.test(requested ?? '') ? requested! : site;
