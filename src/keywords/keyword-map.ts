// Owner: Stream B. One call that runs cluster -> page map -> demand and returns the contract's KeywordMapResult,
// always with the disclaimer. The CLI and MCP tool can call this instead of wiring the steps themselves.
import type { DemandHint, Embedder, KeywordCandidate, KeywordMapResult, PageData, SearchAnalyticsRow } from '../types.js';
import { clusterQueries } from './cluster.js';
import { attachDemand } from './demand.js';
import { KEYWORD_DISCLAIMER } from './disclaimer.js';
import { mapClustersToPages } from './map.js';

export async function buildKeywordMap(input: {
  queries: (string | KeywordCandidate)[];
  pages: PageData[];
  embedder: Embedder;
  clusterThreshold: number;
  pageMatchThreshold: number;
  gscQueryRows?: SearchAnalyticsRow[];
  gscPeriod?: string;
  extraDemand?: Record<string, DemandHint[]>;
}): Promise<KeywordMapResult> {
  const candidates = input.queries.map((q): KeywordCandidate => (typeof q === 'string' ? { query: q, source: 'user' } : q));
  const clustered = await clusterQueries(candidates, input.embedder, input.clusterThreshold);
  const clusters = attachDemand(clustered, {
    ...(input.gscQueryRows ? { gscQueryRows: input.gscQueryRows } : {}),
    ...(input.gscPeriod ? { gscPeriod: input.gscPeriod } : {}),
    ...(input.extraDemand ? { extra: input.extraDemand } : {}),
  });
  const matches = await mapClustersToPages(clusters, input.pages, input.embedder, input.pageMatchThreshold);
  return {
    model: input.embedder.id,
    clusterThreshold: input.clusterThreshold,
    pageMatchThreshold: input.pageMatchThreshold,
    clusters,
    matches,
    disclaimer: KEYWORD_DISCLAIMER,
  };
}
