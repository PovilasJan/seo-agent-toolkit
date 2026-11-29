// Owner: Stream B. Small vector helpers shared by clustering and page mapping.
import type { Embedder } from '../types.js';

/** NFC, lower-case, collapsed whitespace: the key used to dedupe and match queries. */
export const normaliseQuery = (s: string): string => s.normalize('NFC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += (a[i] as number) * (b[i] as number);
  return s;
}

export function l2normalise(v: Float32Array): Float32Array {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s);
  if (n > 0) for (let i = 0; i < v.length; i++) v[i] = (v[i] as number) / n;
  return v;
}

/** Normalised mean of normalised vectors (cosine centroid). */
export function centroid(vs: Float32Array[], dims: number): Float32Array {
  const c = new Float32Array(dims);
  for (const v of vs) for (let i = 0; i < dims; i++) c[i] = (c[i] as number) + (v[i] ?? 0);
  return l2normalise(c);
}

// Per-embedder memo so clustering and page mapping don't embed the same text twice in one run.
const memo = new WeakMap<Embedder, Map<string, Float32Array>>();

export async function embedCached(embedder: Embedder, texts: string[]): Promise<Float32Array[]> {
  let m = memo.get(embedder);
  if (!m) memo.set(embedder, (m = new Map()));
  const missing = [...new Set(texts.filter((t) => !m.has(t)))];
  if (missing.length > 0) {
    const vs = await embedder.embed(missing);
    if (vs.length !== missing.length) throw new Error(`Embedder returned ${vs.length} vectors for ${missing.length} texts`);
    missing.forEach((t, i) => m.set(t, vs[i] as Float32Array));
  }
  return texts.map((t) => m.get(t) as Float32Array);
}
