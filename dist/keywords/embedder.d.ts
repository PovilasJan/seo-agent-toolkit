import type { Embedder, SeoConfig } from '../types.js';
interface TensorLike {
    dims: number[];
    data: ArrayLike<number>;
}
type Extractor = (texts: string[], opts: {
    pooling: 'mean';
    normalize: boolean;
}) => Promise<TensorLike>;
/** The parts of transformers.js we use; injectable for tests. */
export interface TransformersLike {
    env: {
        cacheDir?: string | null;
        allowRemoteModels?: boolean;
    };
    pipeline: (task: 'feature-extraction', model: string, opts?: Record<string, unknown>) => Promise<Extractor>;
}
export interface EmbedderOptions {
    /** Test seam: replaces `import('@huggingface/transformers')`. */
    importModule?: () => Promise<TransformersLike>;
    /** false = never download; only use files already in the cache dir. Default true. */
    allowRemoteModels?: boolean;
    /** Texts per forward pass. Default 32. */
    batchSize?: number;
    dtype?: 'q8' | 'fp32' | 'fp16' | 'q4';
}
export declare function modelCacheDir(config: SeoConfig): string;
/** transformers.js feature-extraction pipeline, pooling 'mean', normalize true; models cached in keywords.modelCacheDir. */
export declare function createEmbedder(config: SeoConfig, opts?: EmbedderOptions): Promise<Embedder>;
export {};
