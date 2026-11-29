// Owner: Stream B. PAID adapter, off unless DATAFORSEO_LOGIN/PASSWORD are set and the user passes --paid.
// Docs: https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/live/
// POST https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live, HTTP Basic auth, body = array with
// ONE task: {keywords (<=1000, each <=80 chars and <=10 words), location_name|location_code, language_name|language_code}.
// Success: status_code 20000 at top level and per task. Priced per request (not per keyword); Google Ads live
// endpoints allow at most 12 requests per minute per account.
import type { Deps, KeywordVolume, KeywordVolumeAdapter } from '../../types.js';
import { withDeps } from '../../core/deps.js';
import { SeoError } from '../../core/errors.js';
import { apiFetch } from '../../core/http.js';

export const DATAFORSEO_ENDPOINT = 'https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live';
export const DATAFORSEO_COST_NOTE =
  'DataForSEO charges per request (up to 1,000 keywords each); see dataforseo.com/pricing for current rates. Volumes are Google Ads estimates.';
const BATCH = 1000;
/** 12 requests/min documented limit -> at least 5 s between requests. */
const MIN_INTERVAL_MS = 5_000;

interface RawResponse {
  status_code?: number;
  status_message?: string;
  tasks?: {
    status_code?: number;
    status_message?: string;
    result?: { keyword?: string; search_volume?: number | null; location_code?: number; language_code?: string }[] | null;
  }[];
}

/** Keywords Google Ads would reject per the docs' limits; they get searchVolume null without being sent. */
export const dataForSeoAccepts = (k: string): boolean => k.length > 0 && k.length <= 80 && k.trim().split(/\s+/).length <= 10;

export function dataForSeoAdapter(creds: { login: string; password: string }, userAgent: string): KeywordVolumeAdapter {
  if (!creds?.login || !creds?.password) {
    throw new SeoError('CONFIG_MISSING', 'DataForSEO credentials are not set', { hint: 'Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (paid API).' });
  }
  const authorization = `Basic ${Buffer.from(`${creds.login}:${creds.password}`).toString('base64')}`;
  return {
    name: 'dataforseo',
    volumes: async (queries, opts, deps?: Partial<Deps>) => {
      const d = withDeps(deps);
      const location = /^\d+$/.test(opts.location) ? { location_code: Number(opts.location) } : { location_name: opts.location };
      const language = /^[a-z]{2,3}$/i.test(opts.language) ? { language_code: opts.language.toLowerCase() } : { language_name: opts.language };
      const unique = [...new Set(queries.map((q) => q.normalize('NFC').trim()).filter(Boolean))];
      const sendable = unique.filter(dataForSeoAccepts);
      const found = new Map<string, number | null>();
      for (let i = 0; i < sendable.length; i += BATCH) {
        if (i > 0) await d.sleep(MIN_INTERVAL_MS);
        const body = [{ keywords: sendable.slice(i, i + BATCH), ...location, ...language }];
        const { data } = await apiFetch<RawResponse>(DATAFORSEO_ENDPOINT, { method: 'POST', body, headers: { authorization }, userAgent }, deps);
        const task = data?.tasks?.[0];
        if (data?.status_code !== 20000 || task?.status_code !== 20000) {
          const code = task?.status_code ?? data?.status_code;
          throw new SeoError('HTTP', `DataForSEO error ${code ?? '?'}: ${task?.status_message ?? data?.status_message ?? 'unknown'}`);
        }
        // The API lower-cases keywords; match case-insensitively.
        for (const r of task.result ?? []) {
          if (r.keyword) found.set(r.keyword.toLocaleLowerCase(), typeof r.search_volume === 'number' ? r.search_volume : null);
        }
      }
      return unique.map(
        (q): KeywordVolume => ({
          query: q,
          searchVolume: found.get(q.toLocaleLowerCase()) ?? null,
          source: 'dataforseo',
          location: opts.location,
          language: opts.language,
        }),
      );
    },
  };
}
