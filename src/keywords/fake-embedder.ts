// Owner: Stream B.
// Deterministic, offline embedder for tests (character trigram hashing). Never used by default.
// It captures spelling overlap, not meaning: good enough for fixtures, useless for real keyword research.
import type { Embedder } from '../types.js';
import { l2normalise, normaliseQuery } from './vectors.js';

/** FNV-1a 32-bit. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function createFakeEmbedder(dimensions = 64): Embedder {
  if (!Number.isInteger(dimensions) || dimensions < 8) throw new Error('dimensions must be an integer >= 8');
  const embedOne = (text: string): Float32Array => {
    const v = new Float32Array(dimensions);
    for (const word of normaliseQuery(text).split(' ').filter(Boolean)) {
      const chars = [...` ${word} `]; // code points, so ą/č count as one character
      for (let i = 0; i + 3 <= chars.length; i++) {
        const h = fnv1a(chars.slice(i, i + 3).join(''));
        v[h % dimensions] = (v[h % dimensions] as number) + (h & 0x80000000 ? -1 : 1);
      }
    }
    return l2normalise(v);
  };
  return {
    id: 'fake',
    dimensions,
    embed: async (texts) => texts.map(embedOne),
  };
}
