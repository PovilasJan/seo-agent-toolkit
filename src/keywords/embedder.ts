// Owner: Stream B. Signature is the contract; replace the body.
// Optional peer dependency: @huggingface/transformers. Import lazily; throw OPTIONAL_DEP_MISSING with an install hint when absent.
import type { Embedder, SeoConfig } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** transformers.js feature-extraction pipeline, pooling 'mean', normalize true; models cached in keywords.modelCacheDir. */
export async function createEmbedder(_config: SeoConfig): Promise<Embedder> {
  return notImplemented('createEmbedder');
}
