import type { Deps, GscSitemapStatus, SearchAnalyticsQuery, SearchAnalyticsRow, SearchConsoleSummary, SeoConfig, UrlInspection } from '../types.js';
export interface GoogleAuth {
    token: () => Promise<string>;
}
/** Documented rowLimit range is 1..25,000. */
export declare const GSC_MAX_ROW_LIMIT = 25000;
/**
 * POST .../sites/{siteUrl}/searchAnalytics/query, paging with startRow.
 * Page size = rowLimit (default 25,000, the documented max); stops at maxRows (default = one page) or a short page.
 * Google notes the API "does not guarantee to return all data rows" (top rows only).
 */
export declare function querySearchAnalytics(q: SearchAnalyticsQuery, auth: GoogleAuth, deps?: Partial<Deps>): Promise<SearchAnalyticsRow[]>;
/** GET .../sites/{siteUrl}/sitemaps */
export declare function listSitemaps(siteUrl: string, auth: GoogleAuth, deps?: Partial<Deps>): Promise<GscSitemapStatus[]>;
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
export declare function submitSitemap(siteUrl: string, feedpath: string, auth: GoogleAuth, opts: {
    submit: boolean;
}, deps?: Partial<Deps>): Promise<SitemapSubmitResult>;
/** POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect (2000/day/site quota). */
export declare function inspectUrl(siteUrl: string, url: string, auth: GoogleAuth, deps?: Partial<Deps>): Promise<UrlInspection>;
/**
 * Date window for a summary: ends yesterday (UTC date) and spans `days` days.
 * Assumption: GSC dates are Pacific Time and recent days may be incomplete; `dataState` defaults to final data.
 */
export declare function gscDateRange(days: number, now: number, endOffsetDays?: number): {
    startDate: string;
    endDate: string;
};
export declare function searchConsoleSummary(config: SeoConfig, opts: {
    days: number;
    endOffsetDays?: number;
}, auth: GoogleAuth, deps?: Partial<Deps>): Promise<SearchConsoleSummary>;
