import type { FetchResult, PageData } from '../types.js';
export interface ExtractContext {
    site: string;
    depth: number;
    inSitemap: boolean;
    template?: string;
}
/**
 * Placeholder texts that mark a client-only page in raw HTML. A short text node that starts with one of these
 * (case-insensitive) is reported in PageData.placeholders. Heuristic, from the 10-tech-audit pattern.
 */
export declare const DEFAULT_PLACEHOLDERS: string[];
/** Parse one fetched HTML page (cheerio) into PageData. Pure: no network. */
export declare function extractPage(fetched: FetchResult, ctx: ExtractContext): PageData;
