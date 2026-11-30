// Owner: Stream A. Helpers shared by the rule files.
import { createHash } from 'node:crypto';
/** Official docs cited by rules. Every URL here was opened by Stream A or listed as opened in notes/10-architecture.md §0. */
export const DOCS = {
    robots: 'https://www.rfc-editor.org/rfc/rfc9309.html',
    blockIndexing: 'https://developers.google.com/search/docs/crawling-indexing/block-indexing',
    canonical: 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
    redirects: 'https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes',
    title: 'https://developers.google.com/search/docs/appearance/title-link',
    snippet: 'https://developers.google.com/search/docs/appearance/snippet',
    images: 'https://developers.google.com/search/docs/appearance/google-images',
    javascript: 'https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics',
    sitemaps: 'https://www.sitemaps.org/protocol.html',
    hreflang: 'https://developers.google.com/search/docs/specialty/international/localized-versions',
    spam: 'https://developers.google.com/search/docs/essentials/spam-policies',
    sdGallery: 'https://developers.google.com/search/docs/appearance/structured-data/search-gallery',
    sd: (slug) => `https://developers.google.com/search/docs/appearance/structured-data/${slug}`,
    cwvThresholds: 'https://web.dev/articles/defining-core-web-vitals-thresholds',
    crux: 'https://developer.chrome.com/docs/crux/api',
};
/** Path + query, so finding ids and snapshot keys stay the same across hosts (e.g. staging vs production). */
export function urlKey(url) {
    if (!url)
        return '';
    try {
        const u = new URL(url);
        return u.pathname + u.search;
    }
    catch {
        return url;
    }
}
export function fingerprint(ruleId, url, discriminator = '') {
    return createHash('sha1').update(`${ruleId}|${urlKey(url)}|${discriminator}`).digest('hex').slice(0, 12);
}
export function truncate(value, max = 500) {
    if (typeof value === 'string')
        return value.length > max ? `${value.slice(0, max)}\u2026` : value;
    if (Array.isArray(value))
        return value.slice(0, 20).map((v) => truncate(v, max));
    return value;
}
export function finding(rule, input) {
    const url = input.url ?? input.page?.url;
    const template = input.template ?? input.page?.template;
    return {
        id: `${rule.id}:${fingerprint(rule.id, url, input.discriminator)}`,
        ruleId: rule.id,
        severity: input.severity ?? rule.defaultSeverity,
        category: rule.category,
        message: input.message,
        ...(url ? { url } : {}),
        ...(template ? { template } : {}),
        ...(input.relatedUrls && input.relatedUrls.length > 0 ? { relatedUrls: input.relatedUrls } : {}),
        evidence: (input.evidence ?? []).map((e) => ({ ...e, ...(e.value !== undefined ? { value: truncate(e.value) } : {}) })),
        fix: input.fix,
        docs: rule.docs,
    };
}
export function defineRule(id, title, category, defaultSeverity, docs, check) {
    const def = { id, title, category, defaultSeverity, docs };
    return { ...def, check: (ctx) => check(ctx, def) };
}
export const isHtml = (p) => !p.nonIndexableReasons.includes('non-html') && p.status > 0;
/** 200 HTML pages: every on-page rule looks at these. */
export const okPages = (ctx) => ctx.crawl.pages.filter((p) => p.status === 200 && isHtml(p));
/** 200 HTML pages that are indexable: rules about search appearance look at these. */
export const indexablePages = (ctx) => okPages(ctx).filter((p) => p.indexable);
export const pageMap = (ctx) => new Map(ctx.crawl.pages.map((p) => [p.url, p]));
export const isNoindex = (p) => p.nonIndexableReasons.includes('meta-robots-noindex') || p.nonIndexableReasons.includes('x-robots-tag-noindex');
export function resolvedCanonical(p) {
    if (!p.canonical)
        return undefined;
    try {
        const u = new URL(p.canonical, p.finalUrl);
        u.hash = '';
        return u.toString();
    }
    catch {
        return undefined;
    }
}
/** Groups items by key, keeping only groups with more than one member. */
export function duplicateGroups(items, key) {
    const groups = new Map();
    for (const it of items) {
        const k = key(it);
        if (!k)
            continue;
        groups.set(k, [...(groups.get(k) ?? []), it]);
    }
    return [...groups.values()].filter((g) => g.length > 1);
}
//# sourceMappingURL=util.js.map