import type { Deps, DemandHint } from '../types.js';
export declare const WIKIMEDIA_BASE = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article";
export declare const WIKIMEDIA_NOTE = "Wikipedia pageviews (human users): topic interest, not search volume.";
export interface WikiOpts {
    lang: string;
    article: string;
    start: string;
    end: string;
    granularity: 'daily' | 'monthly';
    userAgent: string;
}
export declare function wikiPageviewsUrl(o: WikiOpts): string;
/** Topic-interest hint from Wikipedia pageviews (agent=user). Not search volume. One request at a time. */
export declare function wikiPageviews(opts: WikiOpts, deps?: Partial<Deps>): Promise<DemandHint>;
/** Sequential batch (the access policy asks clients to wait for each request to finish). */
export declare function wikiPageviewsMany(topics: {
    lang: string;
    article: string;
}[], opts: Omit<WikiOpts, 'lang' | 'article'>, deps?: Partial<Deps>): Promise<DemandHint[]>;
