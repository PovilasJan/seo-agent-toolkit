// Owner: Stream B. Wikimedia Analytics API, per-article pageviews.
// GET https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/{project}/{access}/{agent}/{article}/{granularity}/{start}/{end}
// Examples: https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/examples/page-metrics.html
// Access policy (User-Agent with contact info required; wait for each request before the next):
// https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/documentation/access-policy.html
// Response fields (items[].timestamp, views, ...) confirmed by a live GET on 2026-11-30 (see notes/22-stream-b.md).
import type { Deps, DemandHint } from '../types.js';
import { SeoError } from '../core/errors.js';
import { apiFetch } from '../core/http.js';

export const WIKIMEDIA_BASE = 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article';
export const WIKIMEDIA_NOTE = 'Wikipedia pageviews (human users): topic interest, not search volume.';

export interface WikiOpts {
  lang: string;
  article: string;
  start: string;
  end: string;
  granularity: 'daily' | 'monthly';
  userAgent: string;
}

const day = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

export function wikiPageviewsUrl(o: WikiOpts): string {
  if (!/^[a-z][a-z0-9-]{1,15}$/.test(o.lang)) throw new SeoError('INVALID_INPUT', `Not a Wikipedia language code: ${o.lang}`);
  if (!/^\d{8}$/.test(o.start) || !/^\d{8}$/.test(o.end)) throw new SeoError('INVALID_INPUT', 'start and end must be YYYYMMDD');
  if (o.start > o.end) throw new SeoError('INVALID_INPUT', 'start must be on or before end');
  if (o.granularity !== 'daily' && o.granularity !== 'monthly') throw new SeoError('INVALID_INPUT', 'granularity must be daily or monthly');
  const title = o.article.normalize('NFC').trim().replace(/ /g, '_');
  if (!title) throw new SeoError('INVALID_INPUT', 'article is empty');
  return `${WIKIMEDIA_BASE}/${o.lang}.wikipedia.org/all-access/user/${encodeURIComponent(title)}/${o.granularity}/${o.start}/${o.end}`;
}

/** Topic-interest hint from Wikipedia pageviews (agent=user). Not search volume. One request at a time. */
export async function wikiPageviews(opts: WikiOpts, deps?: Partial<Deps>): Promise<DemandHint> {
  const url = wikiPageviewsUrl(opts);
  const subject = `${opts.lang}.wikipedia.org/wiki/${opts.article.trim().replace(/ /g, '_')}`;
  const period = `${day(opts.start)}..${day(opts.end)} ${opts.granularity}`;
  try {
    const { data } = await apiFetch<{ items?: { views?: number }[] }>(url, { userAgent: opts.userAgent }, deps);
    const views = (data?.items ?? []).reduce((a, i) => a + (typeof i.views === 'number' ? i.views : 0), 0);
    return { source: 'wikimedia-pageviews', value: views, period, note: WIKIMEDIA_NOTE, subject };
  } catch (e) {
    if (e instanceof SeoError && e.code === 'HTTP' && / -> 404$/.test(e.message)) {
      return {
        source: 'wikimedia-pageviews',
        value: 0,
        period,
        note: `${WIKIMEDIA_NOTE} No data returned (404): the article title may be wrong for this language, or it had no views.`,
        subject,
      };
    }
    throw e;
  }
}

/** Sequential batch (the access policy asks clients to wait for each request to finish). */
export async function wikiPageviewsMany(
  topics: { lang: string; article: string }[],
  opts: Omit<WikiOpts, 'lang' | 'article'>,
  deps?: Partial<Deps>,
): Promise<DemandHint[]> {
  const out: DemandHint[] = [];
  for (const t of topics) out.push(await wikiPageviews({ ...opts, ...t }, deps));
  return out;
}
