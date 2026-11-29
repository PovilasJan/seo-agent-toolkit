// Owner: Stream B. Signature is the contract; replace the body.
// Paid. Docs: https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/live/
import type { KeywordVolumeAdapter } from '../../types.js';
import { notImplemented } from '../../core/errors.js';

export function dataForSeoAdapter(_creds: { login: string; password: string }, _userAgent: string): KeywordVolumeAdapter {
  return notImplemented('dataForSeoAdapter');
}
