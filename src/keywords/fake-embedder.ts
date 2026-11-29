// Owner: Stream B. Signature is the contract; replace the body.
// Deterministic, offline embedder for tests (character trigram hashing). Never used by default.
import type { Embedder } from '../types.js';
import { notImplemented } from '../core/errors.js';

export function createFakeEmbedder(_dimensions = 64): Embedder {
  return notImplemented('createFakeEmbedder');
}
