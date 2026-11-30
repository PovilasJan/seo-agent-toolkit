import { withDeps } from '../core/deps.js';
import { SeoError } from '../core/errors.js';
import { apiFetch } from '../core/http.js';
export const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
/** PSI loadingExperience -> CrUX-like record. Metric names are kept as PSI returns them (e.g. FIRST_CONTENTFUL_PAINT_MS). */
export function loadingExperienceToRecord(le, key) {
    if (!le?.metrics || Object.keys(le.metrics).length === 0)
        return undefined;
    const metrics = {};
    for (const [name, m] of Object.entries(le.metrics)) {
        metrics[name] = {
            p75: m.percentile ?? null,
            ...(m.distributions
                ? {
                    histogram: m.distributions.map((d) => ({
                        start: d.min ?? 0,
                        ...(d.max !== undefined ? { end: d.max } : {}),
                        density: d.proportion ?? 0,
                    })),
                }
                : {}),
        };
    }
    return { key, metrics };
}
/** GET .../runPagespeed?url=...&strategy=...&category=... (key optional). Lab data from Lighthouse, field data when Google has enough traffic. */
export async function runPageSpeed(url, opts, deps) {
    try {
        new URL(url);
    }
    catch {
        throw new SeoError('INVALID_INPUT', `Not an absolute URL: ${url}`);
    }
    const qs = new URLSearchParams({ url, strategy: opts.strategy });
    // Assumption: `category` is repeated once per category (standard for repeated Google API query params).
    for (const c of opts.categories ?? ['performance', 'seo'])
        qs.append('category', c);
    if (opts.apiKey)
        qs.set('key', opts.apiKey);
    let data;
    try {
        ({ data } = await apiFetch(`${PSI_ENDPOINT}?${qs}`, { userAgent: opts.userAgent, timeoutMs: 120_000 }, deps));
    }
    catch (e) {
        if (e instanceof SeoError && e.code === 'RATE_LIMITED' && !opts.apiKey) {
            throw new SeoError('RATE_LIMITED', e.message, { hint: 'Set PSI_API_KEY: unauthenticated PSI requests share a small quota.', details: e.details });
        }
        throw e;
    }
    const cats = data?.lighthouseResult?.categories ?? {};
    const audits = data?.lighthouseResult?.audits ?? {};
    const score = (k) => (typeof cats[k]?.score === 'number' ? cats[k]?.score : undefined);
    const metric = (k) => (typeof audits[k]?.numericValue === 'number' ? audits[k]?.numericValue : undefined);
    const lab = {};
    const set = (k, v) => {
        if (v !== undefined)
            lab[k] = v;
    };
    set('performance', score('performance'));
    set('seo', score('seo'));
    set('accessibility', score('accessibility'));
    set('bestPractices', score('best-practices'));
    set('lcpMs', metric('largest-contentful-paint'));
    set('cls', metric('cumulative-layout-shift'));
    set('tbtMs', metric('total-blocking-time'));
    const field = loadingExperienceToRecord(data?.loadingExperience, { url: data?.loadingExperience?.id ?? url });
    return {
        url,
        strategy: opts.strategy,
        lab,
        ...(field ? { field } : {}),
        fetchedAt: data?.analysisUTCTimestamp ?? new Date(withDeps(deps).now()).toISOString(),
    };
}
//# sourceMappingURL=psi.js.map