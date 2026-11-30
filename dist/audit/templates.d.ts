import type { CrawlResult, LinkGraph, PageData, TemplateDef, TemplateSummary } from '../types.js';
/** Default content.thin threshold (visible words) when a template sets none. A heuristic starting value. */
export declare const DEFAULT_MIN_WORDS = 150;
/** Near-duplicate: SimHash Hamming distance at or below this inside one template. A heuristic starting value. */
export declare const NEAR_DUPLICATE_MAX_DISTANCE = 3;
/** Pages with fewer words are not compared for near-duplicates (SimHash is unstable on tiny texts). */
export declare const NEAR_DUPLICATE_MIN_WORDS = 5;
/**
 * When no templates are configured, infer them from URL shapes (e.g. /listings/a, /listings/b -> /listings/*).
 * A template needs at least 2 URLs that share every path segment but one; the first segment is never a wildcard.
 * The name is the fixed segments joined by "-" (e.g. "listings", "cities-boats" for /cities/x/boats).
 */
export declare function inferTemplates(urls: string[]): TemplateDef[];
/** First template whose pattern matches the URL path. */
export declare function assignTemplate(url: string, templates: TemplateDef[]): string | undefined;
/** Groups of near-duplicate pages (union-find over pairs with Hamming distance <= NEAR_DUPLICATE_MAX_DISTANCE). */
export declare function nearDuplicateGroups(pages: PageData[]): string[][];
export declare function summariseTemplates(crawl: CrawlResult, templates: TemplateDef[], graph: LinkGraph): TemplateSummary[];
