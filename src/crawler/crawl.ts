// Owner: Stream A. Signature is the contract; replace the body.
import type { CrawlOptions, CrawlResult, Deps, SeoConfig } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** BFS crawl: robots first, then sitemaps, then links; obeys maxPages/maxDepth/rate; never leaves the site origin. */
export async function crawlSite(_config: SeoConfig, _opts: CrawlOptions = {}, _deps?: Partial<Deps>): Promise<CrawlResult> {
  return notImplemented('crawlSite');
}
