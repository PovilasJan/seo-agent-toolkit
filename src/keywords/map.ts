// Owner: Stream B. Signature is the contract; replace the body.
import type { ClusterPageMatch, Embedder, KeywordCluster, PageData } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Embeds title + h1 + first 300 chars of textSample per indexable page; gap = 0 pages >= threshold, cannibalised = 2+. */
export async function mapClustersToPages(
  _clusters: KeywordCluster[],
  _pages: PageData[],
  _embedder: Embedder,
  _threshold: number,
): Promise<ClusterPageMatch[]> {
  return notImplemented('mapClustersToPages');
}
