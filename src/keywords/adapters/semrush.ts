// Owner: Stream B. Signature is the contract; replace the body.
// Paid. Docs: https://developer.semrush.com/api/v3/analytics/keyword-reports/ (v3 marked deprecated; check v4 before building)
import type { KeywordVolumeAdapter } from '../../types.js';
import { notImplemented } from '../../core/errors.js';

export function semrushAdapter(_creds: { apiKey: string }, _userAgent: string): KeywordVolumeAdapter {
  return notImplemented('semrushAdapter');
}
