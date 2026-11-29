// Owner: Stream B. Signature is the contract; replace the body.
// Docs: https://developer.chrome.com/docs/crux/api (key required, 150 QPM)
import type { CruxFormFactor, CruxRecord, Deps } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** POST https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=... Returns null when CrUX has no data. */
export async function queryCrux(
  _target: { origin?: string; url?: string; formFactor?: CruxFormFactor },
  _apiKey: string,
  _deps?: Partial<Deps>,
): Promise<CruxRecord | null> {
  return notImplemented('queryCrux');
}
