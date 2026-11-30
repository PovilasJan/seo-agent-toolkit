import type { Embedder, KeywordCandidate, KeywordCluster } from '../types.js';
export declare const MAX_CLUSTER_QUERIES = 5000;
/** Dedupes by normalised query (first candidate wins after a stable sort) and drops empty strings. */
export declare function dedupeCandidates(queries: KeywordCandidate[]): KeywordCandidate[];
/** Returns groups of indices. Deterministic for the same vectors in the same order. */
export declare function averageLinkage(vectors: Float32Array[], threshold: number): number[][];
export declare function clusterId(queries: KeywordCandidate[]): string;
/** Agglomerative clustering on cosine similarity; deterministic order; ids stable for the same input. */
export declare function clusterQueries(queries: KeywordCandidate[], embedder: Embedder, threshold: number): Promise<KeywordCluster[]>;
