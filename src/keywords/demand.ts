// Owner: Stream B. Attaches demand hints to clusters. Every hint names its source; nothing is estimated or invented.
import type { DemandHint, KeywordCluster, SearchAnalyticsRow } from '../types.js';
import { normaliseQuery } from './vectors.js';

export const GSC_IMPRESSIONS_NOTE = 'Search Console impressions for this exact query on your own site (not total market search volume).';

/**
 * Adds GSC impressions (rows with dimension query) and any extra hints to clusters. Never invents numbers.
 * - `gscQueryRows`: rows from searchAnalytics with `dimensions: ['query']` (keys[0] is the query). Rows are matched to
 *   cluster queries by normalised text (NFC, lower-case, collapsed spaces). Duplicate rows are summed.
 * - `gscPeriod`: label for the rows' date range, e.g. "2026-10-01..2026-10-28".
 * - `extra`: hints keyed by cluster id, cluster label, or a member query.
 * Returns new cluster objects; the input is not mutated.
 */
export function attachDemand(
  clusters: KeywordCluster[],
  sources: { gscQueryRows?: SearchAnalyticsRow[]; extra?: Record<string, DemandHint[]>; gscPeriod?: string },
): KeywordCluster[] {
  const impressions = new Map<string, { query: string; value: number }>();
  for (const r of sources.gscQueryRows ?? []) {
    const q = r.keys[0];
    if (q === undefined || !Number.isFinite(r.impressions)) continue;
    const k = normaliseQuery(q);
    const prev = impressions.get(k);
    impressions.set(k, { query: prev?.query ?? q, value: (prev?.value ?? 0) + r.impressions });
  }
  const extra = new Map<string, DemandHint[]>();
  for (const [k, v] of Object.entries(sources.extra ?? {})) extra.set(normaliseQuery(k), [...(extra.get(normaliseQuery(k)) ?? []), ...v]);

  return clusters.map((cl) => {
    const demand: DemandHint[] = [...cl.demand];
    for (const q of cl.queries) {
      const hit = impressions.get(normaliseQuery(q.query));
      if (hit) {
        demand.push({
          source: 'gsc-impressions',
          value: hit.value,
          period: sources.gscPeriod ?? 'Search Console query period',
          note: GSC_IMPRESSIONS_NOTE,
          subject: hit.query,
        });
      }
    }
    const keys = new Set([cl.id, cl.label, ...cl.queries.map((q) => q.query)].map(normaliseQuery));
    for (const k of keys) demand.push(...(extra.get(k) ?? []));
    return { ...cl, queries: [...cl.queries], demand };
  });
}
