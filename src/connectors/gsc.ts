// Owner: Stream B. Google Search Console API.
// searchAnalytics.query: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
// sitemaps (resource, list, submit): https://developers.google.com/webmaster-tools/v1/sitemaps
// URL Inspection: https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect
// Quotas: https://developers.google.com/webmaster-tools/limits
import type {
  Deps,
  GscSitemapStatus,
  SearchAnalyticsQuery,
  SearchAnalyticsRow,
  SearchConsoleSummary,
  SeoConfig,
  UrlInspection,
} from '../types.js';
import { withDeps } from '../core/deps.js';
import { SeoError } from '../core/errors.js';
import { apiFetch } from '../core/http.js';
import { DEFAULT_USER_AGENT } from '../core/version.js';

export interface GoogleAuth {
  token: () => Promise<string>;
}

const WEBMASTERS = 'https://www.googleapis.com/webmasters/v3';
const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
/** Documented rowLimit range is 1..25,000. */
export const GSC_MAX_ROW_LIMIT = 25_000;

const siteBase = (siteUrl: string): string => `${WEBMASTERS}/sites/${encodeURIComponent(siteUrl)}`;

async function call<T>(
  url: string,
  init: { method?: 'GET' | 'POST'; body?: unknown },
  auth: GoogleAuth,
  deps?: Partial<Deps>,
): Promise<T> {
  const token = await auth.token();
  try {
    const { data } = await apiFetch<T>(
      url,
      { method: init.method, body: init.body, headers: { authorization: `Bearer ${token}` }, userAgent: DEFAULT_USER_AGENT },
      deps,
    );
    return data;
  } catch (e) {
    throw withGscHint(e);
  }
}

function withGscHint(e: unknown): unknown {
  if (!(e instanceof SeoError)) return e;
  if (e.code === 'RATE_LIMITED') {
    return new SeoError('RATE_LIMITED', e.message, {
      hint: 'Search Console load quota exceeded: wait 15 minutes and avoid re-querying the same data.',
      details: e.details,
    });
  }
  if (e.code === 'AUTH') {
    return new SeoError('AUTH', e.message, {
      hint: 'The credentials have no access to this property. Add the service account email (or your account) as a user in Search Console, and check GSC_SITE_URL ("https://example.com/" or "sc-domain:example.com").',
      details: e.details,
    });
  }
  return e;
}

function requireSite(siteUrl: string | undefined): string {
  if (!siteUrl) {
    throw new SeoError('CONFIG_MISSING', 'No Search Console property configured', {
      hint: 'Set GSC_SITE_URL to "https://example.com/" (URL-prefix property) or "sc-domain:example.com" (Domain property).',
    });
  }
  return siteUrl;
}

interface RawRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

const toRow = (r: RawRow): SearchAnalyticsRow => ({
  keys: r.keys ?? [],
  clicks: r.clicks ?? 0,
  impressions: r.impressions ?? 0,
  ctr: r.ctr ?? 0,
  position: r.position ?? 0,
});

/**
 * POST .../sites/{siteUrl}/searchAnalytics/query, paging with startRow.
 * Page size = rowLimit (default 25,000, the documented max); stops at maxRows (default = one page) or a short page.
 * Google notes the API "does not guarantee to return all data rows" (top rows only).
 */
export async function querySearchAnalytics(q: SearchAnalyticsQuery, auth: GoogleAuth, deps?: Partial<Deps>): Promise<SearchAnalyticsRow[]> {
  requireSite(q.siteUrl);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(q.endDate)) {
    throw new SeoError('INVALID_INPUT', 'startDate and endDate must be YYYY-MM-DD (Pacific Time)');
  }
  const pageSize = Math.min(Math.max(1, Math.floor(q.rowLimit ?? GSC_MAX_ROW_LIMIT)), GSC_MAX_ROW_LIMIT);
  const maxRows = Math.max(1, Math.floor(q.maxRows ?? pageSize));
  const out: SearchAnalyticsRow[] = [];
  for (let startRow = 0; out.length < maxRows; ) {
    const rowLimit = Math.min(pageSize, maxRows - out.length);
    const body: Record<string, unknown> = {
      startDate: q.startDate,
      endDate: q.endDate,
      rowLimit,
      startRow,
      ...(q.dimensions?.length ? { dimensions: q.dimensions } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.dataState ? { dataState: q.dataState } : {}),
      ...(q.filters?.length ? { dimensionFilterGroups: [{ groupType: 'and', filters: q.filters }] } : {}),
    };
    const data = await call<{ rows?: RawRow[] }>(`${siteBase(q.siteUrl)}/searchAnalytics/query`, { method: 'POST', body }, auth, deps);
    const rows = data?.rows ?? [];
    out.push(...rows.slice(0, rowLimit).map(toRow));
    if (rows.length < rowLimit) break;
    startRow += rows.length;
  }
  return out;
}

interface RawSitemap {
  path?: string;
  lastSubmitted?: string;
  lastDownloaded?: string;
  isPending?: boolean;
  isSitemapsIndex?: boolean;
  warnings?: string | number;
  errors?: string | number;
  contents?: { type?: string; submitted?: string | number }[];
}

// warnings/errors/submitted are documented as "long"; Google JSON APIs may serialise them as strings, so coerce.
const num = (v: string | number | undefined): number => (v === undefined ? 0 : Number(v) || 0);

/** GET .../sites/{siteUrl}/sitemaps */
export async function listSitemaps(siteUrl: string, auth: GoogleAuth, deps?: Partial<Deps>): Promise<GscSitemapStatus[]> {
  requireSite(siteUrl);
  const data = await call<{ sitemap?: RawSitemap[] }>(`${siteBase(siteUrl)}/sitemaps`, {}, auth, deps);
  return (data?.sitemap ?? []).map((s) => ({
    path: s.path ?? '',
    ...(s.lastSubmitted ? { lastSubmitted: s.lastSubmitted } : {}),
    ...(s.lastDownloaded ? { lastDownloaded: s.lastDownloaded } : {}),
    isPending: s.isPending ?? false,
    isSitemapsIndex: s.isSitemapsIndex ?? false,
    warnings: num(s.warnings),
    errors: num(s.errors),
    submitted: (s.contents ?? []).reduce((a, c) => a + num(c.submitted), 0),
  }));
}

export interface SitemapSubmitResult {
  dryRun: boolean;
  method: 'PUT';
  /** Request URL (no credentials in it). */
  url: string;
  status?: number;
}

/**
 * PUT .../sites/{siteUrl}/sitemaps/{feedpath}. Side effect: only sent when `opts.submit === true`;
 * otherwise returns the request it would send. Needs the read/write scope (GSC_WRITE_SCOPE).
 */
export async function submitSitemap(
  siteUrl: string,
  feedpath: string,
  auth: GoogleAuth,
  opts: { submit: boolean },
  deps?: Partial<Deps>,
): Promise<SitemapSubmitResult> {
  requireSite(siteUrl);
  let feed: URL;
  try {
    feed = new URL(feedpath);
  } catch {
    throw new SeoError('INVALID_INPUT', 'feedpath must be the absolute URL of the sitemap');
  }
  const url = `${siteBase(siteUrl)}/sitemaps/${encodeURIComponent(feed.toString())}`;
  if (opts.submit !== true) return { dryRun: true, method: 'PUT', url };
  const d = withDeps(deps);
  const token = await auth.token();
  let res: Response;
  try {
    res = await d.fetch(url, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'user-agent': DEFAULT_USER_AGENT },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new SeoError('NETWORK', `PUT ${url} failed: ${(e as Error).name}`);
  }
  const text = await res.text();
  if (!res.ok) {
    let details: unknown = text;
    try {
      details = JSON.parse(text);
    } catch {
      /* keep text */
    }
    const code = res.status === 401 || res.status === 403 ? 'AUTH' : res.status === 429 ? 'RATE_LIMITED' : 'HTTP';
    throw withGscHint(new SeoError(code, `PUT ${url} -> ${res.status}`, { details }));
  }
  return { dryRun: false, method: 'PUT', url, status: res.status };
}

interface RawInspection {
  inspectionResult?: {
    inspectionResultLink?: string;
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      robotsTxtState?: string;
      indexingState?: string;
      lastCrawlTime?: string;
      pageFetchState?: string;
      googleCanonical?: string;
      userCanonical?: string;
      crawledAs?: string;
    };
    richResultsResult?: {
      verdict?: string;
      detectedItems?: { richResultType?: string; items?: { name?: string; issues?: { issueMessage?: string; severity?: string }[] }[] }[];
    };
  };
}

/** POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect (2000/day/site quota). */
export async function inspectUrl(siteUrl: string, url: string, auth: GoogleAuth, deps?: Partial<Deps>): Promise<UrlInspection> {
  requireSite(siteUrl);
  const data = await call<RawInspection>(INSPECT, { method: 'POST', body: { inspectionUrl: url, siteUrl } }, auth, deps);
  const r = data?.inspectionResult ?? {};
  const s = r.indexStatusResult ?? {};
  const out: UrlInspection = { url, verdict: s.verdict ?? 'VERDICT_UNSPECIFIED' };
  const copy = ['coverageState', 'robotsTxtState', 'indexingState', 'pageFetchState', 'lastCrawlTime', 'googleCanonical', 'userCanonical', 'crawledAs'] as const;
  for (const k of copy) if (s[k] !== undefined) out[k] = s[k];
  const detected = r.richResultsResult?.detectedItems;
  if (detected) {
    out.richResults = detected.map((d) => ({
      type: d.richResultType ?? 'unknown',
      issues: (d.items ?? []).flatMap((i) => (i.issues ?? []).map((x) => (x.severity ? `${x.severity}: ${x.issueMessage ?? ''}` : (x.issueMessage ?? '')))),
    }));
  }
  if (r.inspectionResultLink) out.inspectionResultLink = r.inspectionResultLink;
  return out;
}

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * Date window for a summary: ends yesterday (UTC date) and spans `days` days.
 * Assumption: GSC dates are Pacific Time and recent days may be incomplete; `dataState` defaults to final data.
 */
export function gscDateRange(days: number, now: number, endOffsetDays = 1): { startDate: string; endDate: string } {
  const DAY = 86_400_000;
  const end = now - endOffsetDays * DAY;
  return { startDate: isoDay(end - (Math.max(1, Math.floor(days)) - 1) * DAY), endDate: isoDay(end) };
}

export async function searchConsoleSummary(
  config: SeoConfig,
  opts: { days: number; endOffsetDays?: number },
  auth: GoogleAuth,
  deps?: Partial<Deps>,
): Promise<SearchConsoleSummary> {
  const siteUrl = requireSite(config.google.gscSiteUrl);
  const { startDate, endDate } = gscDateRange(opts.days, withDeps(deps).now(), opts.endOffsetDays);
  const base = { siteUrl, startDate, endDate };
  // Sequential on purpose (GSC load quota).
  const totalsRows = await querySearchAnalytics({ ...base, rowLimit: 1 }, auth, deps);
  const topQueries = await querySearchAnalytics({ ...base, dimensions: ['query'], rowLimit: 25 }, auth, deps);
  const topPages = await querySearchAnalytics({ ...base, dimensions: ['page'], rowLimit: 25 }, auth, deps);
  const sitemaps = await listSitemaps(siteUrl, auth, deps);
  const t = totalsRows[0];
  return {
    siteUrl,
    startDate,
    endDate,
    totals: { clicks: t?.clicks ?? 0, impressions: t?.impressions ?? 0, ctr: t?.ctr ?? 0, position: t?.position ?? 0 },
    topQueries,
    topPages,
    sitemaps,
  };
}
