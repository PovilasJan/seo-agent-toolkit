import type { DemandHint, KeywordCluster, SearchAnalyticsRow } from '../types.js';
export declare const GSC_IMPRESSIONS_NOTE = "Search Console impressions for this exact query on your own site (not total market search volume).";
/**
 * Adds GSC impressions (rows with dimension query) and any extra hints to clusters. Never invents numbers.
 * - `gscQueryRows`: rows from searchAnalytics with `dimensions: ['query']` (keys[0] is the query). Rows are matched to
 *   cluster queries by normalised text (NFC, lower-case, collapsed spaces). Duplicate rows are summed.
 * - `gscPeriod`: label for the rows' date range, e.g. "2026-10-01..2026-10-28".
 * - `extra`: hints keyed by cluster id, cluster label, or a member query.
 * Returns new cluster objects; the input is not mutated.
 */
export declare function attachDemand(clusters: KeywordCluster[], sources: {
    gscQueryRows?: SearchAnalyticsRow[];
    extra?: Record<string, DemandHint[]>;
    gscPeriod?: string;
}): KeywordCluster[];
