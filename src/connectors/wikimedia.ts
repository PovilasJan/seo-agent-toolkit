// Owner: Stream B. Signature is the contract; replace the body.
// GET https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/{project}/{access}/{agent}/{article}/{granularity}/{start}/{end}
import type { Deps, DemandHint } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Topic-interest hint from Wikipedia pageviews (agent=user). Not search volume. One request at a time. */
export async function wikiPageviews(
  _opts: { lang: string; article: string; start: string; end: string; granularity: 'daily' | 'monthly'; userAgent: string },
  _deps?: Partial<Deps>,
): Promise<DemandHint> {
  return notImplemented('wikiPageviews');
}
