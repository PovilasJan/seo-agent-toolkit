// Owner: Stream A. Sitemap parsing and fetching.
// Protocol: https://www.sitemaps.org/protocol.html
import * as cheerio from 'cheerio';
import { normaliseUrl } from '../core/url.js';
/** sitemaps.org: at most 50,000 URLs and 50 MB uncompressed per file. */
export const SITEMAP_MAX_URLS = 50_000;
function absolute(loc, errors) {
    try {
        const u = new URL(loc);
        if (u.protocol !== 'http:' && u.protocol !== 'https:')
            throw new Error('scheme');
        return normaliseUrl(loc);
    }
    catch {
        if (errors.length < 20)
            errors.push(`Invalid <loc>: ${loc.slice(0, 200)}`);
        return undefined;
    }
}
export function parseSitemap(body, sourceUrl) {
    const errors = [];
    const trimmed = body.replace(/^\uFEFF/, '').trim();
    if (!trimmed)
        return { kind: 'invalid', entries: [], children: [], errors: ['Empty sitemap'] };
    if (!trimmed.startsWith('<')) {
        // Text sitemap: one URL per line.
        const entries = [];
        for (const line of trimmed.split(/\r?\n/)) {
            const t = line.trim();
            if (!t)
                continue;
            const loc = absolute(t, errors);
            if (loc)
                entries.push({ loc, source: sourceUrl });
        }
        if (entries.length > SITEMAP_MAX_URLS)
            errors.push(`More than ${SITEMAP_MAX_URLS} URLs (${entries.length})`);
        return { kind: entries.length > 0 ? 'text' : 'invalid', entries, children: [], errors };
    }
    const $ = cheerio.load(trimmed, { xml: true });
    if ($('urlset').length > 0) {
        const entries = [];
        $('urlset > url').each((_, el) => {
            const raw = $(el).children('loc').first().text().trim();
            if (!raw) {
                if (errors.length < 20)
                    errors.push('<url> without <loc>');
                return;
            }
            const loc = absolute(raw, errors);
            if (!loc)
                return;
            const entry = { loc, source: sourceUrl };
            const lastmod = $(el).children('lastmod').first().text().trim();
            if (lastmod)
                entry.lastmod = lastmod;
            const alternates = [];
            $(el)
                .children()
                .filter((_, c) => c.name?.toLowerCase() === 'xhtml:link')
                .each((_, link) => {
                const hreflang = $(link).attr('hreflang');
                const href = $(link).attr('href');
                if (hreflang && href)
                    alternates.push({ hreflang, href });
            });
            if (alternates.length > 0)
                entry.alternates = alternates;
            entries.push(entry);
        });
        if (entries.length > SITEMAP_MAX_URLS)
            errors.push(`More than ${SITEMAP_MAX_URLS} URLs (${entries.length})`);
        return { kind: 'urlset', entries, children: [], errors };
    }
    if ($('sitemapindex').length > 0) {
        const children = [];
        $('sitemapindex > sitemap > loc').each((_, el) => {
            const loc = absolute($(el).text().trim(), errors);
            if (loc)
                children.push(loc);
        });
        if (children.length > SITEMAP_MAX_URLS)
            errors.push(`More than ${SITEMAP_MAX_URLS} sitemaps in the index (${children.length})`);
        return { kind: 'sitemapindex', entries: [], children, errors };
    }
    return { kind: 'invalid', entries: [], children: [], errors: ['Neither <urlset> nor <sitemapindex> found'] };
}
/** Fetches sitemaps (following indexes, max depth 2, max 50,000 URLs per file). `limit` caps the total entries returned. */
export async function fetchSitemaps(fetcher, urls, limit, opts = {}) {
    const files = [];
    const entries = [];
    const seenFiles = new Set();
    const seenLocs = new Set();
    const queue = urls.map((url) => ({ url, depth: 0 }));
    let capped = false;
    while (queue.length > 0 && !capped) {
        const { url, depth } = queue.shift();
        if (seenFiles.has(url))
            continue;
        seenFiles.add(url);
        if (opts.isAllowed && !opts.isAllowed(url)) {
            files.push({ url, kind: 'invalid', status: 0, entries: 0, errors: ['Not fetched: disallowed by robots.txt'] });
            continue;
        }
        const res = await fetcher.fetch(url);
        if (res.error || res.status < 200 || res.status >= 300) {
            const why = res.error ? `${res.error.code}: ${res.error.message}` : `HTTP ${res.status}`;
            files.push({ url, kind: 'invalid', status: res.status, entries: 0, errors: [why] });
            continue;
        }
        if (res.body === undefined) {
            const gz = /gzip/i.test(res.contentType ?? '') || url.endsWith('.gz');
            const why = gz ? 'Gzip-compressed sitemaps are not read in v0.x' : `Unsupported content-type ${res.contentType ?? '(none)'}`;
            files.push({ url, kind: 'invalid', status: res.status, entries: 0, errors: [why] });
            continue;
        }
        const parsed = parseSitemap(res.body, url);
        if (res.truncated)
            parsed.errors.push(`Body truncated at crawl.maxBytes (${res.bytes} bytes read); later entries are missing`);
        const file = { url, kind: parsed.kind, status: res.status, entries: parsed.entries.length + parsed.children.length, errors: parsed.errors };
        files.push(file);
        for (const e of parsed.entries) {
            if (seenLocs.has(e.loc))
                continue;
            if (entries.length >= limit) {
                capped = true;
                break;
            }
            seenLocs.add(e.loc);
            entries.push(e);
        }
        if (parsed.kind === 'sitemapindex') {
            if (depth >= 2)
                file.errors.push('Sitemap index nested deeper than 2 levels: children not followed');
            else
                for (const child of parsed.children)
                    queue.push({ url: child, depth: depth + 1 });
        }
    }
    return { files, entries };
}
//# sourceMappingURL=sitemap.js.map