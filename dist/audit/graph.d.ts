import type { CrawlResult, LinkGraph } from '../types.js';
/** Followed internal edges: source page -> distinct target URLs (redirects count as an edge to their target). */
export declare function internalEdges(crawl: CrawlResult): Map<string, Set<string>>;
export declare function buildLinkGraph(crawl: CrawlResult): LinkGraph;
