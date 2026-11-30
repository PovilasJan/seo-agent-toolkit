import type { CrawlOptions, CrawlResult, Deps, SeoConfig } from '../types.js';
/**
 * BFS crawl: robots first, then sitemaps, then links; obeys maxPages/maxDepth/rate; never leaves the site origin.
 * - The start URL is probed once: if it 301/308s to a www/apex/https variant of itself, that origin becomes the crawl origin
 *   (recorded as a HostCheck) and its robots.txt is fetched.
 * - Redirects are not followed inside one fetch: a 3xx page is recorded (finalUrl = Location) and its target is queued,
 *   so every hop is checked against robots.txt and the origin.
 * - A time limit is the caller's AbortSignal (opts.signal); on abort the partial result is returned.
 * - After the crawl, PageData.depth is the link depth from the start URL (-1 = not reachable by followed links).
 */
export declare function crawlSite(config: SeoConfig, opts?: CrawlOptions, deps?: Partial<Deps>): Promise<CrawlResult>;
