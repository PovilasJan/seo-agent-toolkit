// Owner: Stream B. Signature is the contract; replace the body.
// Docs: https://www.indexnow.org/documentation . Dry-run unless submit === true.
import type { Deps, IndexNowRequest, IndexNowResult } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Validates key format and URL hosts; POSTs only when opts.submit is true. Max 10,000 URLs. */
export async function submitIndexNow(
  _req: IndexNowRequest,
  _opts: { endpoint: string; submit: boolean; userAgent: string },
  _deps?: Partial<Deps>,
): Promise<IndexNowResult> {
  return notImplemented('submitIndexNow');
}
