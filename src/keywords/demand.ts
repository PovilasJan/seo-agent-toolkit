// Owner: Stream B. Signature is the contract; replace the body.
import type { DemandHint, KeywordCluster, SearchAnalyticsRow } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Adds GSC impressions (rows with dimension query) and any extra hints to clusters. Never invents numbers. */
export function attachDemand(
  _clusters: KeywordCluster[],
  _sources: { gscQueryRows?: SearchAnalyticsRow[]; extra?: Record<string, DemandHint[]> },
): KeywordCluster[] {
  return notImplemented('attachDemand');
}
