// Owner: Stream A. robots.txt parser and matcher.
// RFC 9309: https://www.rfc-editor.org/rfc/rfc9309.html
import type { RobotsGroup, RobotsTxt } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';

/** Product token of a User-Agent string: "seo-agent-toolkit/0.1.0 (+https://...)" -> "seo-agent-toolkit" (RFC 9309 2.2.1). */
export function productToken(userAgent: string): string {
  return (userAgent.trim().split(/[\s/]/)[0] ?? '').toLowerCase();
}

/** Parse robots.txt text. status: HTTP status of the fetch (0 = unreachable). */
export function parseRobots(text: string, url: string, status: number): RobotsTxt {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const invalidLines: RobotsTxt['invalidLines'] = [];
  let current: RobotsGroup | undefined;
  let lastWasAgent = false;
  // Only a 2xx body holds rules (2.3.1.1); other statuses are handled by isAllowed.
  const body = status >= 200 && status < 300 ? text.replace(/^\uFEFF/, '') : '';
  body.split(/\r\n|\r|\n/).forEach((rawLine, i) => {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) return;
    const colon = line.indexOf(':');
    if (colon <= 0) {
      invalidLines.push({ line: i + 1, text: rawLine.slice(0, 200) });
      return;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { userAgents: [], rules: [] };
        groups.push(current);
      }
      current.userAgents.push(value.toLowerCase());
      lastWasAgent = true;
      return;
    }
    if (key === 'sitemap') {
      try {
        sitemaps.push(new URL(value, url).toString());
      } catch {
        invalidLines.push({ line: i + 1, text: rawLine.slice(0, 200) });
      }
      return;
    }
    if (key === 'allow' || key === 'disallow') {
      lastWasAgent = false;
      if (!current) {
        invalidLines.push({ line: i + 1, text: rawLine.slice(0, 200) });
        return;
      }
      // An empty path matches nothing, so it is not stored.
      if (value) current.rules.push({ type: key, path: value });
      return;
    }
    // Other records (crawl-delay, host, ...) are permitted by 2.2.4 and ignored here.
    lastWasAgent = false;
  });
  return { url, status, groups, sitemaps, invalidLines };
}

function normalisePath(p: string): string {
  try {
    return encodeURI(decodeURI(p));
  } catch {
    return p;
  }
}

function patternToRegExp(path: string): RegExp {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((s) => normalisePath(s).replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Groups that apply to this UA (2.2.1): product-token matches merged, else "*", else none. */
export function groupsFor(robots: RobotsTxt, userAgent: string): RobotsGroup[] {
  const token = productToken(userAgent);
  const exact = robots.groups.filter((g) => g.userAgents.includes(token));
  return exact.length > 0 ? exact : robots.groups.filter((g) => g.userAgents.includes('*'));
}

/** Longest-match wins, allow wins ties, * and $ supported, /robots.txt always allowed. */
export function isAllowed(robots: RobotsTxt, url: string, userAgent: string): boolean {
  const u = new URL(url);
  if (u.pathname === '/robots.txt') return true;
  // 2.3.1.3 / 2.3.1.4: 4xx (and unresolved redirects) = allow all; 5xx or unreachable = disallow all.
  if (robots.status === 0 || robots.status >= 500) return false;
  if (robots.status < 200 || robots.status >= 300) return true;
  const target = normalisePath(u.pathname + u.search);
  let best: { len: number; allow: boolean } | undefined;
  for (const group of groupsFor(robots, userAgent)) {
    for (const rule of group.rules) {
      if (!patternToRegExp(rule.path).test(target)) continue;
      const len = rule.path.length;
      const allow = rule.type === 'allow';
      if (!best || len > best.len || (len === best.len && allow)) best = { len, allow };
    }
  }
  return best ? best.allow : true;
}

/** Fetches /robots.txt through the shared fetcher (it follows redirects; the crawler creates it with maxRedirects 5 per 2.3.1.2). */
export async function fetchRobots(fetcher: PoliteFetcher, origin: string): Promise<RobotsTxt> {
  const url = new URL('/robots.txt', origin).toString();
  const res = await fetcher.fetch(url);
  const status = res.error ? 0 : res.status;
  return parseRobots(res.body ?? '', url, status);
}
