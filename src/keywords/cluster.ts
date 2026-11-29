// Owner: Stream B. Signature is the contract; replace the body.
import type { Embedder, KeywordCandidate, KeywordCluster } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Agglomerative clustering on cosine similarity; deterministic order; ids stable for the same input. */
export async function clusterQueries(_queries: KeywordCandidate[], _embedder: Embedder, _threshold: number): Promise<KeywordCluster[]> {
  return notImplemented('clusterQueries');
}
