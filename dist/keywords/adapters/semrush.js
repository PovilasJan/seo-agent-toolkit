import { SeoError } from '../../core/errors.js';
import { apiFetch } from '../../core/http.js';
export const SEMRUSH_ENDPOINT = 'https://api.semrush.com/apis/v4/keywords/v1/metrics';
export const SEMRUSH_COST_NOTE = 'Semrush v4 keyword metrics cost 20 API units per keyword (one request per keyword and country).';
export function semrushAdapter(creds, userAgent) {
    if (!creds?.apiKey)
        throw new SeoError('CONFIG_MISSING', 'Semrush API key is not set', { hint: 'Set SEMRUSH_API_KEY (paid API units).' });
    return {
        name: 'semrush',
        volumes: async (queries, opts, deps) => {
            // `location` is the ISO 3166-1 alpha-2 country; Semrush v4 has no language parameter on this endpoint.
            const country = opts.location.trim().toUpperCase();
            if (!/^[A-Z]{2}$/.test(country))
                throw new SeoError('INVALID_INPUT', 'Semrush needs location as a two-letter country code, e.g. LT');
            const unique = [...new Set(queries.map((q) => q.normalize('NFC').trim()).filter((q) => q.length >= 1 && q.length <= 255))];
            const out = [];
            for (const keyword of unique) {
                const qs = new URLSearchParams({ keyword, country });
                const { data } = await apiFetch(`${SEMRUSH_ENDPOINT}?${qs}`, { headers: { authorization: `Apikey ${creds.apiKey}` }, userAgent }, deps);
                const v = data?.data?.search_volume;
                out.push({ query: keyword, searchVolume: typeof v === 'number' ? v : null, source: 'semrush', location: country, language: opts.language });
            }
            return out;
        },
    };
}
//# sourceMappingURL=semrush.js.map