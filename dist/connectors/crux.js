import { SeoError } from '../core/errors.js';
import { apiFetch } from '../core/http.js';
import { DEFAULT_USER_AGENT } from '../core/version.js';
export const CRUX_ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';
export const CRUX_HISTORY_ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord';
const pad = (n) => String(n).padStart(2, '0');
export const cruxDate = (d) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
function requestBody(target, extra = {}) {
    if (!!target.origin === !!target.url) {
        throw new SeoError('INVALID_INPUT', 'Pass exactly one of origin or url');
    }
    return {
        ...(target.origin ? { origin: target.origin } : { url: target.url }),
        ...(target.formFactor ? { formFactor: target.formFactor } : {}),
        ...extra,
    };
}
function requireKey(apiKey) {
    if (!apiKey) {
        throw new SeoError('CONFIG_MISSING', 'CrUX needs an API key', { hint: 'Set CRUX_API_KEY (Google Cloud API key with the Chrome UX Report API enabled).' });
    }
}
/**
 * The CrUX docs don't state the status for "no data". Any 404, or a Google error body with status NOT_FOUND,
 * is treated as "not enough traffic" (architect's note, not verified against a live response).
 */
function isNoData(e) {
    if (!(e instanceof SeoError) || e.code !== 'HTTP')
        return false;
    const err = e.details?.error;
    return err?.code === 404 || err?.status === 'NOT_FOUND' || / -> 404$/.test(e.message);
}
/** POST .../records:queryRecord?key=... Returns null when CrUX has no data. */
export async function queryCrux(target, apiKey, deps) {
    requireKey(apiKey);
    const body = requestBody(target);
    let data;
    try {
        ({ data } = await apiFetch(`${CRUX_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, { method: 'POST', body, userAgent: DEFAULT_USER_AGENT }, deps));
    }
    catch (e) {
        if (isNoData(e))
            return null;
        throw e;
    }
    const rec = data?.record;
    if (!rec)
        return null;
    const metrics = {};
    for (const [name, m] of Object.entries(rec.metrics ?? {})) {
        // Only histogram/percentile metrics; fraction metrics (form_factors, navigation_types) have no p75.
        if (!m.percentiles && !m.histogram)
            continue;
        metrics[name] = { p75: m.percentiles?.p75 ?? null, ...(m.histogram ? { histogram: m.histogram } : {}) };
    }
    return {
        key: rec.key ?? { ...(target.origin ? { origin: target.origin } : { url: target.url }) },
        metrics,
        ...(rec.collectionPeriod
            ? { collectionPeriod: { firstDate: cruxDate(rec.collectionPeriod.firstDate), lastDate: cruxDate(rec.collectionPeriod.lastDate) } }
            : {}),
    };
}
/** POST .../records:queryHistoryRecord?key=... (collectionPeriodCount 1..40, default 25). Null when no data. */
export async function queryCruxHistory(target, apiKey, deps) {
    requireKey(apiKey);
    const count = target.collectionPeriodCount;
    if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 40)) {
        throw new SeoError('INVALID_INPUT', 'collectionPeriodCount must be an integer 1..40');
    }
    const body = requestBody(target, count !== undefined ? { collectionPeriodCount: count } : {});
    let data;
    try {
        ({ data } = await apiFetch(`${CRUX_HISTORY_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, { method: 'POST', body, userAgent: DEFAULT_USER_AGENT }, deps));
    }
    catch (e) {
        if (isNoData(e))
            return null;
        throw e;
    }
    const rec = data?.record;
    if (!rec)
        return null;
    const p75 = {};
    for (const [name, m] of Object.entries(rec.metrics ?? {})) {
        if (m.percentilesTimeseries?.p75s)
            p75[name] = m.percentilesTimeseries.p75s;
    }
    return {
        key: rec.key ?? {},
        periods: (rec.collectionPeriods ?? []).map((p) => ({ firstDate: cruxDate(p.firstDate), lastDate: cruxDate(p.lastDate) })),
        p75,
    };
}
//# sourceMappingURL=crux.js.map