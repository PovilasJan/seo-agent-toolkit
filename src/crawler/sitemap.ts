// Owner: Stream A. Signature is the contract; replace the body.
// Protocol: https://www.sitemaps.org/protocol.html
import type { SitemapEntry, SitemapFile } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
import { notImplemented } from '../core/errors.js';

export interface ParsedSitemap {
  kind: SitemapFile['kind'];
  entries: SitemapEntry[];
  /** <sitemap><loc> children of a sitemap index. */
  children: string[];
  errors: string[];
}

export function parseSitemap(_body: string, _sourceUrl: string): ParsedSitemap {
  return notImplemented('parseSitemap');
}

/** Fetches sitemaps (following indexes, max depth 2, max 50,000 URLs per file). */
export async function fetchSitemaps(
  _fetcher: PoliteFetcher,
  _urls: string[],
  _limit: number,
): Promise<{ files: SitemapFile[]; entries: SitemapEntry[] }> {
  return notImplemented('fetchSitemaps');
}
