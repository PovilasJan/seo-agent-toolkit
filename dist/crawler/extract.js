// Owner: Stream A. HTML -> PageData. Pure: no network.
import * as cheerio from 'cheerio';
import { normaliseUrl } from '../core/url.js';
import { simhash, words } from '../audit/similarity.js';
/**
 * Placeholder texts that mark a client-only page in raw HTML. A short text node that starts with one of these
 * (case-insensitive) is reported in PageData.placeholders. Heuristic, from the 10-tech-audit pattern.
 */
export const DEFAULT_PLACEHOLDERS = ['Loading', 'Loading\u2026', 'Please wait'];
const HTML_TYPE = /^(text\/html|application\/xhtml\+xml)/i;
const APP_ROOTS = ['#root', '#app', '#__next', '#__nuxt', '#svelte'];
const TEXT_SAMPLE_CHARS = 2000;
/** Absolute URLs are normalised; a relative value is kept as written so rules can flag it (canonical/hreflang). */
function keepOrNormalise(href) {
    try {
        const u = new URL(href);
        return u.protocol === 'http:' || u.protocol === 'https:' ? normaliseUrl(href) : href;
    }
    catch {
        return href;
    }
}
function collapse(s) {
    return s.replace(/\s+/g, ' ').trim();
}
/** Visible text with a space between text nodes, so block elements don't glue words together. */
function visibleText(roots) {
    const parts = [];
    const walk = (nodes) => {
        for (const n of nodes) {
            if (n.type === 'text')
                parts.push(n.data ?? '');
            else if (Array.isArray(n.children))
                walk(n.children);
        }
    };
    walk(roots);
    return collapse(parts.join(' ')).normalize('NFC');
}
function flattenTypes(node, out) {
    if (Array.isArray(node)) {
        for (const n of node)
            flattenTypes(n, out);
        return;
    }
    if (!node || typeof node !== 'object')
        return;
    const obj = node;
    const t = obj['@type'];
    for (const v of Array.isArray(t) ? t : t === undefined ? [] : [t]) {
        if (typeof v === 'string')
            out.push(v.replace(/^(https?:\/\/schema\.org\/|schema:)/i, ''));
    }
    if (obj['@graph'] !== undefined)
        flattenTypes(obj['@graph'], out);
}
function emptyPage(fetched, ctx, reasons) {
    return {
        url: normaliseUrl(fetched.requestedUrl),
        finalUrl: normaliseUrl(fetched.finalUrl || fetched.requestedUrl),
        status: fetched.status,
        ...(fetched.contentType ? { contentType: fetched.contentType } : {}),
        depth: ctx.depth,
        ...(ctx.template ? { template: ctx.template } : {}),
        inSitemap: ctx.inSitemap,
        indexable: false,
        nonIndexableReasons: reasons,
        h1: [],
        headings: [],
        hreflang: [],
        links: [],
        images: [],
        jsonLd: [],
        openGraph: {},
        wordCount: 0,
        textSample: '',
        simhash: '0'.repeat(16),
        placeholders: [],
        bytes: fetched.bytes,
    };
}
/** Parse one fetched HTML page (cheerio) into PageData. Pure: no network. */
export function extractPage(fetched, ctx) {
    const isHtml = HTML_TYPE.test(fetched.contentType ?? '') || (!fetched.contentType && /^\s*<(!doctype html|html)/i.test(fetched.body ?? ''));
    const statusReasons = fetched.status === 200 ? [] : ['non-200'];
    if (fetched.body === undefined || !isHtml) {
        return emptyPage(fetched, ctx, [...statusReasons, ...(isHtml ? [] : ['non-html'])]);
    }
    const $ = cheerio.load(fetched.body);
    const pageUrl = fetched.finalUrl || fetched.requestedUrl;
    const baseHref = $('base[href]').first().attr('href');
    let base = pageUrl;
    try {
        if (baseHref)
            base = new URL(baseHref, pageUrl).toString();
    }
    catch {
        /* keep page URL */
    }
    const siteOrigin = new URL(ctx.site).origin;
    const title = $('head title').first().text() || $('title').first().text();
    const metaDescription = $('meta[name="description" i]').first().attr('content');
    const robotsMetas = $('meta[name="robots" i], meta[name="googlebot" i]')
        .map((_, el) => $(el).attr('content') ?? '')
        .get()
        .filter(Boolean);
    const metaRobots = robotsMetas.length > 0 ? robotsMetas.join(', ') : undefined;
    const xRobotsTag = fetched.headers['x-robots-tag'];
    let canonical = $('link[rel~="canonical" i]').first().attr('href')?.trim();
    if (!canonical && fetched.headers['link']) {
        const m = /<([^>]+)>\s*;[^,]*rel="?canonical"?/i.exec(fetched.headers['link']);
        if (m?.[1])
            canonical = new URL(m[1], pageUrl).toString();
    }
    if (canonical)
        canonical = keepOrNormalise(canonical);
    const htmlLang = $('html').attr('lang')?.trim() || undefined;
    const metaCharset = $('meta[charset]').first().attr('charset') ??
        /charset=([\w-]+)/i.exec($('meta[http-equiv="content-type" i]').first().attr('content') ?? '')?.[1];
    const headerCharset = /charset=([\w-]+)/i.exec(fetched.contentType ?? '')?.[1];
    const charset = (metaCharset ?? headerCharset)?.toLowerCase();
    const hreflang = $('link[rel~="alternate" i][hreflang]')
        .map((_, el) => ({ hreflang: ($(el).attr('hreflang') ?? '').trim(), href: keepOrNormalise(($(el).attr('href') ?? '').trim()) }))
        .get()
        .filter((h) => h.hreflang && h.href);
    const pageNofollow = /\b(nofollow|none)\b/i.test(metaRobots ?? '');
    const links = [];
    $('a[href]').each((_, el) => {
        if (links.length >= 2000)
            return;
        const raw = ($(el).attr('href') ?? '').trim();
        if (!raw || raw.startsWith('#') || /^(javascript|mailto|tel|data|sms):/i.test(raw))
            return;
        let abs;
        try {
            abs = new URL(raw, base);
        }
        catch {
            return;
        }
        if (abs.protocol !== 'http:' && abs.protocol !== 'https:')
            return;
        const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        links.push({
            href: normaliseUrl(abs.toString()),
            text: collapse($(el).text()).slice(0, 200),
            rel,
            internal: abs.origin === siteOrigin,
            nofollow: pageNofollow || rel.includes('nofollow'),
        });
    });
    const images = [];
    $('img').each((_, el) => {
        if (images.length >= 1000)
            return;
        const rawSrc = $(el).attr('src') ?? $(el).attr('data-src') ?? '';
        let src = rawSrc;
        try {
            if (rawSrc && !rawSrc.startsWith('data:'))
                src = new URL(rawSrc, base).toString();
        }
        catch {
            /* keep raw */
        }
        const alt = $(el).attr('alt');
        const width = $(el).attr('width');
        const height = $(el).attr('height');
        images.push({
            src,
            alt: alt === undefined ? null : alt,
            ...(width ? { width } : {}),
            ...(height ? { height } : {}),
            hasSrcset: $(el).attr('srcset') !== undefined,
        });
    });
    const jsonLd = [];
    $('script[type="application/ld+json" i]').each((_, el) => {
        const raw = $(el).text().trim();
        const block = { raw: raw.slice(0, 20_000), types: [] };
        try {
            block.parsed = JSON.parse(raw);
            flattenTypes(block.parsed, block.types);
        }
        catch (e) {
            block.parseError = e.message.slice(0, 300);
        }
        jsonLd.push(block);
    });
    const openGraph = {};
    $('meta[property^="og:"]').each((_, el) => {
        const p = $(el).attr('property');
        const c = $(el).attr('content');
        if (p && c !== undefined && !(p in openGraph))
            openGraph[p] = c;
    });
    const headings = [];
    $('h1, h2, h3, h4, h5, h6').each((_, el) => {
        if (headings.length >= 200)
            return;
        headings.push({ level: Number(el.tagName.slice(1)), text: collapse($(el).text()).normalize('NFC') });
    });
    const h1 = headings.filter((h) => h.level === 1).map((h) => h.text);
    // Visible text: drop non-content elements, then prefer <main>, else body without nav/header/footer/aside.
    $('script, style, noscript, template, svg, iframe').remove();
    const placeholders = [];
    const placeholderRe = new RegExp(`^(${DEFAULT_PLACEHOLDERS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
    $('body *')
        .contents()
        .each((_, n) => {
        if (n.type !== 'text' || placeholders.length >= 5)
            return;
        const t = collapse(n.data);
        if (t && t.length <= 80 && placeholderRe.test(t))
            placeholders.push(t);
    });
    for (const sel of APP_ROOTS) {
        const el = $(sel).first();
        if (el.length > 0 && el.children().length === 0 && collapse(el.text()) === '')
            placeholders.push(`empty ${sel} container`);
    }
    let main = $('main').first();
    if (main.length === 0)
        main = $('[role="main"]').first();
    if (main.length === 0) {
        $('body nav, body header, body footer, body aside').remove();
        main = $('body').first();
    }
    const text = visibleText(main.toArray());
    const wordCount = words(text).length;
    const noindexMeta = /\b(noindex|none)\b/i.test(metaRobots ?? '');
    const noindexHeader = /\b(noindex|none)\b/i.test(xRobotsTag ?? '');
    const reasons = [...statusReasons];
    if (noindexMeta)
        reasons.push('meta-robots-noindex');
    if (noindexHeader)
        reasons.push('x-robots-tag-noindex');
    if (canonical) {
        try {
            if (normaliseUrl(canonical, pageUrl) !== normaliseUrl(pageUrl))
                reasons.push('canonical-elsewhere');
        }
        catch {
            /* unparsable canonical: flagged by the canonical rules */
        }
    }
    return {
        url: normaliseUrl(fetched.requestedUrl),
        finalUrl: normaliseUrl(pageUrl),
        status: fetched.status,
        ...(fetched.contentType ? { contentType: fetched.contentType } : {}),
        depth: ctx.depth,
        ...(ctx.template ? { template: ctx.template } : {}),
        inSitemap: ctx.inSitemap,
        indexable: reasons.length === 0,
        nonIndexableReasons: reasons,
        ...(title ? { title: collapse(title).normalize('NFC') } : {}),
        ...(metaDescription !== undefined ? { metaDescription: collapse(metaDescription).normalize('NFC') } : {}),
        h1,
        headings,
        ...(canonical ? { canonical } : {}),
        ...(metaRobots ? { metaRobots } : {}),
        ...(xRobotsTag ? { xRobotsTag } : {}),
        ...(htmlLang ? { htmlLang } : {}),
        ...(charset ? { charset } : {}),
        hreflang,
        links,
        images,
        jsonLd,
        openGraph,
        wordCount,
        textSample: text.slice(0, TEXT_SAMPLE_CHARS),
        simhash: simhash(text),
        placeholders,
        bytes: fetched.bytes,
    };
}
//# sourceMappingURL=extract.js.map