/** Normalise for de-duplication: lower-case host, drop default port and fragment, keep the query. */
export function normaliseUrl(input: string, base?: string): string {
  const u = new URL(input, base);
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
  return u.toString();
}

export function sameOrigin(a: string, b: string): boolean {
  return new URL(a).origin === new URL(b).origin;
}

const escapeRe = (s: string): string => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Match a URL path against a template pattern: `*` = one segment, `**` = any number of segments. */
export function matchesPattern(pathname: string, pattern: string): boolean {
  const re = pattern
    .split('/')
    .map((seg) => (seg === '**' ? '.*' : seg.split('*').map(escapeRe).join('[^/]+')))
    .join('/');
  return new RegExp(`^${re}/?$`).test(pathname);
}
