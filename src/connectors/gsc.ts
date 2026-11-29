// Owner: Stream B. Signature is the contract; replace the body.
// Docs: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
import type {
  Deps,
  GscSitemapStatus,
  SearchAnalyticsQuery,
  SearchAnalyticsRow,
  SearchConsoleSummary,
  SeoConfig,
  UrlInspection,
} from '../types.js';
import { notImplemented } from '../core/errors.js';

export interface GoogleAuth {
  token: () => Promise<string>;
}

/** POST https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query, paging with startRow. */
export async function querySearchAnalytics(_q: SearchAnalyticsQuery, _auth: GoogleAuth, _deps?: Partial<Deps>): Promise<SearchAnalyticsRow[]> {
  return notImplemented('querySearchAnalytics');
}

/** GET https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/sitemaps */
export async function listSitemaps(_siteUrl: string, _auth: GoogleAuth, _deps?: Partial<Deps>): Promise<GscSitemapStatus[]> {
  return notImplemented('listSitemaps');
}

/** POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect (2000/day/site quota). */
export async function inspectUrl(_siteUrl: string, _url: string, _auth: GoogleAuth, _deps?: Partial<Deps>): Promise<UrlInspection> {
  return notImplemented('inspectUrl');
}

export async function searchConsoleSummary(
  _config: SeoConfig,
  _opts: { days: number },
  _auth: GoogleAuth,
  _deps?: Partial<Deps>,
): Promise<SearchConsoleSummary> {
  return notImplemented('searchConsoleSummary');
}
