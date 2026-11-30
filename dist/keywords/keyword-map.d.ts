import type { DemandHint, Embedder, KeywordCandidate, KeywordMapResult, PageData, SearchAnalyticsRow } from '../types.js';
export declare function buildKeywordMap(input: {
    queries: (string | KeywordCandidate)[];
    pages: PageData[];
    embedder: Embedder;
    clusterThreshold: number;
    pageMatchThreshold: number;
    gscQueryRows?: SearchAnalyticsRow[];
    gscPeriod?: string;
    extraDemand?: Record<string, DemandHint[]>;
}): Promise<KeywordMapResult>;
