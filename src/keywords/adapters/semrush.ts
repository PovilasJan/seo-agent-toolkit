// Owner: Stream B. PAID adapter, off unless SEMRUSH_API_KEY is set and the user passes --paid.
// v3 keyword reports are deprecated (https://developer.semrush.com/api/v3/analytics/keyword-reports/); this uses
// v4 Keyword Metrics (https://developer.semrush.com/api/v4/seo/keyword-reports/):
// GET https://api.semrush.com/apis/v4/keywords/v1/metrics?keyword=...&country=XX, header "Authorization: Apikey <key>".
// One keyword and one country per request; 20 API units per request. Response: {meta, data: {search_volume, ...}};
// with no data, `data` has only empty arrays.
import type { Deps, KeywordVolume, KeywordVolumeAdapter } from '../../types.js';
import { SeoError } from '../../core/errors.js';
import { apiFetch } from '../../core/http.js';

export const SEMRUSH_ENDPOINT = 'https://api.semrush.com/apis/v4/keywords/v1/metrics';
export const SEMRUSH_COST_NOTE = 'Semrush v4 keyword metrics cost 20 API units per keyword (one request per keyword and country).';

export function semrushAdapter(creds: { apiKey: string }, userAgent: string): KeywordVolumeAdapter {
  if (!creds?.apiKey) throw new SeoError('CONFIG_MISSING', 'Semrush API key is not set', { hint: 'Set SEMRUSH_API_KEY (paid API units).' });
  return {
    name: 'semrush',
    volumes: async (queries, opts, deps?: Partial<Deps>) => {
      // `location` is the ISO 3166-1 alpha-2 country; Semrush v4 has no language parameter on this endpoint.
      const country = opts.location.trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) throw new SeoError('INVALID_INPUT', 'Semrush needs location as a two-letter country code, e.g. LT');
      const unique = [...new Set(queries.map((q) => q.normalize('NFC').trim()).filter((q) => q.length >= 1 && q.length <= 255))];
      const out: KeywordVolume[] = [];
      for (const keyword of unique) {
        const qs = new URLSearchParams({ keyword, country });
        const { data } = await apiFetch<{ data?: { search_volume?: number | null } }>(
          `${SEMRUSH_ENDPOINT}?${qs}`,
          { headers: { authorization: `Apikey ${creds.apiKey}` }, userAgent },
          deps,
        );
        const v = data?.data?.search_volume;
        out.push({ query: keyword, searchVolume: typeof v === 'number' ? v : null, source: 'semrush', location: country, language: opts.language });
      }
      return out;
    },
  };
}
