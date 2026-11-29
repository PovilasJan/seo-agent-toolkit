// Owner: Stream B.
// Optional peer dependency @huggingface/transformers, imported lazily. Missing -> OPTIONAL_DEP_MISSING with an install hint.
// API used (published types of @huggingface/transformers@4.3.2):
// - `env.cacheDir` (file-system cache dir), `env.allowRemoteModels` (types/env.d.ts);
// - `pipeline('feature-extraction', model, { dtype })`, call with `{ pooling: 'mean', normalize: true }` -> Tensor
//   with `dims` and `data` (types/pipelines/feature-extraction.d.ts, types/utils/tensor.d.ts);
// - dtype 'q8' = 8-bit quantized weights (https://huggingface.co/docs/transformers.js/en/index).
// Default model Xenova/paraphrase-multilingual-MiniLM-L12-v2 (Apache-2.0, 384 dims, lists lt and nl). First use
// downloads about 118 MB (onnx/model_quantized.onnx) into the cache dir.
import { join } from 'node:path';
import type { Embedder, SeoConfig } from '../types.js';
import { SeoError } from '../core/errors.js';
import { l2normalise } from './vectors.js';

const PACKAGE = '@huggingface/transformers';

interface TensorLike {
  dims: number[];
  data: ArrayLike<number>;
}

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<TensorLike>;

/** The parts of transformers.js we use; injectable for tests. */
export interface TransformersLike {
  env: { cacheDir?: string | null; allowRemoteModels?: boolean };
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

export function modelCacheDir(config: SeoConfig): string {
  return config.keywords.modelCacheDir ?? join(config.dataDir, 'models');
}

/** E5 models expect "query: " / "passage: " prefixes (model card); we embed short texts as queries. */
const prefixFor = (model: string): string => (/(^|\/)(multilingual-)?e5-/i.test(model) ? 'query: ' : '');

async function importTransformers(opts?: EmbedderOptions): Promise<TransformersLike> {
  if (opts?.importModule) return opts.importModule();
  try {
    // A variable specifier keeps TypeScript from requiring the optional package at build time.
    const spec: string = PACKAGE;
    return (await import(spec)) as TransformersLike;
  } catch (e) {
    throw new SeoError('OPTIONAL_DEP_MISSING', `${PACKAGE} is not installed (needed for keyword clustering)`, {
      hint: `Run: seo-agent setup --embeddings   (or: npm i ${PACKAGE})`,
      cause: e,
    });
  }
}

/** transformers.js feature-extraction pipeline, pooling 'mean', normalize true; models cached in keywords.modelCacheDir. */
export async function createEmbedder(config: SeoConfig, opts?: EmbedderOptions): Promise<Embedder> {
  const lib = await importTransformers(opts);
  const model = config.keywords.model;
  lib.env.cacheDir = modelCacheDir(config);
  lib.env.allowRemoteModels = opts?.allowRemoteModels ?? true;
  let extractor: Extractor;
  try {
    extractor = await lib.pipeline('feature-extraction', model, { dtype: opts?.dtype ?? 'q8' });
  } catch (e) {
    throw new SeoError('NETWORK', `Could not load embedding model ${model}: ${String((e as Error)?.message ?? e).slice(0, 300)}`, {
      hint: `The first run downloads the model (about 118 MB for the default) into ${modelCacheDir(config)}. Check the network, or set SEO_AGENT_MODEL_DIR to a folder with the model files.`,
      cause: e,
    });
  }
  const prefix = prefixFor(model);
  const batchSize = Math.max(1, opts?.batchSize ?? 32);
  let dims = 0;
  const embedder: Embedder = {
    id: model,
    // 384 for the default model; updated from the first output.
    dimensions: 384,
    embed: async (texts) => {
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize).map((t) => prefix + t.normalize('NFC'));
        const t = await extractor(batch, { pooling: 'mean', normalize: true });
        const [rows, width] = t.dims.length === 2 ? (t.dims as [number, number]) : [1, t.dims[t.dims.length - 1] ?? 0];
        if (rows !== batch.length || !width) throw new SeoError('CONFIG_INVALID', `Unexpected embedding shape (is keywords.model a feature-extraction model?) [${t.dims.join(', ')}]`);
        dims = width;
        for (let r = 0; r < rows; r++) {
          out.push(l2normalise(Float32Array.from(Array.prototype.slice.call(t.data, r * width, (r + 1) * width) as number[])));
        }
      }
      if (dims) embedder.dimensions = dims;
      return out;
    },
  };
  return embedder;
}
