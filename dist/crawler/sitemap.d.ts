import type { SitemapEntry, SitemapFile } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
export interface ParsedSitemap {
    kind: SitemapFile['kind'];
    entries: SitemapEntry[];
    /** <sitemap><loc> children of a sitemap index. */
    children: string[];
    errors: string[];
}
/** sitemaps.org: at most 50,000 URLs and 50 MB uncompressed per file. */
export declare const SITEMAP_MAX_URLS = 50000;
export declare function parseSitemap(body: string, sourceUrl: string): ParsedSitemap;
export interface FetchSitemapsOptions {
    /** Return false to skip a sitemap URL (robots.txt). */
    isAllowed?: (url: string) => boolean;
}
/** Fetches sitemaps (following indexes, max depth 2, max 50,000 URLs per file). `limit` caps the total entries returned. */
export declare function fetchSitemaps(fetcher: PoliteFetcher, urls: string[], limit: number, opts?: FetchSitemapsOptions): Promise<{
    files: SitemapFile[];
    entries: SitemapEntry[];
}>;
