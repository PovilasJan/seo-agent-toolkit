import type { Embedder } from '../types.js';
/** NFC, lower-case, collapsed whitespace: the key used to dedupe and match queries. */
export declare const normaliseQuery: (s: string) => string;
export declare function dot(a: Float32Array, b: Float32Array): number;
export declare function l2normalise(v: Float32Array): Float32Array;
/** Normalised mean of normalised vectors (cosine centroid). */
export declare function centroid(vs: Float32Array[], dims: number): Float32Array;
export declare function embedCached(embedder: Embedder, texts: string[]): Promise<Float32Array[]>;
