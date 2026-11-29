// Owner: Stream B. Signature is the contract; replace the body.
// Docs: https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed
import type { Deps, PerformanceSummary, PsiStrategy } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** GET https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=...&strategy=...&category=... (key optional). */
export async function runPageSpeed(
  _url: string,
  _opts: { strategy: PsiStrategy; categories?: ('performance' | 'seo' | 'accessibility' | 'best-practices')[]; apiKey?: string; userAgent: string },
  _deps?: Partial<Deps>,
): Promise<PerformanceSummary> {
  return notImplemented('runPageSpeed');
}
