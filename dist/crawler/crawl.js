import { withDeps } from '../core/deps.js';
import { PoliteFetcher } from '../core/http.js';
import { matchesPattern, normaliseUrl } from '../core/url.js';
import { buildLinkGraph } from '../audit/graph.js';
import { assignTemplate, inferTemplates } from '../audit/templates.js';
import { extractPage } from './extract.js';
import { checkHostVariants, deriveHostVariants, isHostVariant } from './hosts.js';
import { createRenderer, diffRendered } from './render.js';
import { fetchRobots, isAllowed } from './robots.js';
import { fetchSitemaps } from './sitemap.js';
/** Total sitemap entries read per crawl (for orphan / sitemap checks; only maxPages of them are fetched). */
const SITEMAP_ENTRY_LIMIT = 50_000;
/** render: 'auto' renders at most this many skeleton-looking pages per run. */
const AUTO_RENDER_LIMIT = 10;
/** Skipped URLs recorded per reason, so a huge sitemap doesn't bloat the crawl file. */
const SKIPPED_PER_REASON = 1000;
const looksLikeSkeleton = (p) => p.status === 200 && (p.placeholders.length > 0 || (p.h1.length === 0 && p.wordCount < 50));
/**
 * BFS crawl: robots first, then sitemaps, then links; obeys maxPages/maxDepth/rate; never leaves the site origin.
 * - The start URL is probed once: if it 301/308s to a www/apex/https variant of itself, that origin becomes the crawl origin
 *   (recorded as a HostCheck) and its robots.txt is fetched.
 * - Redirects are not followed inside one fetch: a 3xx page is recorded (finalUrl = Location) and its target is queued,
 *   so every hop is checked against robots.txt and the origin.
 * - A time limit is the caller's AbortSignal (opts.signal); on abort the partial result is returned.
 * - After the crawl, PageData.depth is the link depth from the start URL (-1 = not reachable by followed links).
 */
export async function crawlSite(config, opts = {}, deps) {
    const d = withDeps(deps);
    const startedAt = d.now();
    const ua = config.userAgent;
    const fetcher = new PoliteFetcher({
        userAgent: ua,
        ratePerSecond: config.crawl.ratePerSecond,
        timeoutMs: config.crawl.timeoutMs,
        maxBytes: config.crawl.maxBytes,
        maxRedirects: 5,
        deps: d,
    });
    const renderer = config.crawl.render === 'off' ? undefined : await createRenderer({ userAgent: ua, timeoutMs: config.crawl.timeoutMs });
    let start = normaliseUrl(config.site);
    let origin = new URL(start).origin;
    const hostChecks = [];
    const skipped = [];
    const skipCount = new Map();
    const skip = (url, reason) => {
        const n = skipCount.get(reason) ?? 0;
        skipCount.set(reason, n + 1);
        if (n < SKIPPED_PER_REASON)
            skipped.push({ url, reason });
    };
    const stats = { requested: 0, fetched: 0, errors: 0, durationMs: 0 };
    const prefetched = new Map();
    let robots = await fetchRobots(fetcher, origin);
    const allowed = (u) => isAllowed(robots, u, ua);
    const finish = (pages, sitemaps, sitemapUrls) => {
        stats.durationMs = d.now() - startedAt;
        return {
            site: start,
            startedAt: new Date(startedAt).toISOString(),
            finishedAt: new Date(d.now()).toISOString(),
            userAgent: ua,
            robots,
            sitemaps,
            sitemapUrls,
            pages,
            skipped,
            hostChecks,
            stats,
        };
    };
    // RFC 9309 2.3.1.4: robots.txt unreachable or 5xx = complete disallow. Nothing else is fetched.
    if (robots.status === 0 || robots.status >= 500) {
        skip(start, 'robots');
        await renderer?.close();
        return finish([], [], []);
    }
    // Host canonicalisation: does the configured start URL redirect to a www/apex/https variant?
    if (allowed(start)) {
        stats.requested++;
        const probe = await fetcher.fetch(start, { followRedirects: false });
        const loc = probe.headers['location'];
        if (!probe.error && probe.status >= 300 && probe.status < 400 && loc) {
            const target = normaliseUrl(loc, start);
            const targetOrigin = new URL(target).origin;
            if (targetOrigin !== origin && isHostVariant(start, target)) {
                hostChecks.push({ url: start, status: probe.status, location: target, redirectsToCanonical: probe.status === 301 || probe.status === 308 });
                start = target;
                origin = targetOrigin;
                robots = await fetchRobots(fetcher, origin);
                if (robots.status === 0 || robots.status >= 500) {
                    skip(start, 'robots');
                    await renderer?.close();
                    return finish([], [], []);
                }
            }
            else {
                prefetched.set(start, probe);
            }
        }
        else {
            prefetched.set(start, probe);
        }
    }
    const variants = (config.crawl.hostVariants.length > 0 ? config.crawl.hostVariants : deriveHostVariants(start)).filter((v) => new URL(v).origin !== origin && !hostChecks.some((h) => new URL(h.url).origin === new URL(v).origin));
    hostChecks.push(...(await checkHostVariants(fetcher, start, variants)));
    // Sitemaps: robots.txt Sitemap lines (same origin), else /sitemap.xml. Always read for the audit; crawled when useSitemaps.
    const declared = robots.sitemaps.map((s) => normaliseUrl(s));
    const crossOrigin = declared.filter((s) => new URL(s).origin !== origin);
    const sameOriginMaps = declared.filter((s) => new URL(s).origin === origin);
    const guessed = sameOriginMaps.length === 0 && declared.length === 0;
    const sm = await fetchSitemaps(fetcher, guessed ? [`${origin}/sitemap.xml`] : sameOriginMaps, SITEMAP_ENTRY_LIMIT, { isAllowed: allowed });
    // A missing, undeclared /sitemap.xml is not an error.
    const sitemapFiles = guessed ? sm.files.filter((f) => !(f.status === 404 && f.entries === 0)) : sm.files;
    for (const s of crossOrigin)
        sitemapFiles.push({ url: s, kind: 'invalid', status: 0, entries: 0, errors: ['Not fetched: sitemap on another origin'] });
    const sitemapUrls = sm.entries.map((e) => e.loc);
    const inSitemap = new Set(sitemapUrls);
    // BFS.
    const pages = [];
    const seen = new Set([start]);
    const queue = [{ url: start, depth: 0 }];
    const sitemapQueue = config.crawl.useSitemaps
        ? sitemapUrls.filter((u) => new URL(u).origin === origin).map((url) => ({ url, depth: 1 }))
        : [];
    const enqueue = (url, depth) => {
        if (seen.has(url))
            return;
        if (new URL(url).origin !== origin)
            return;
        seen.add(url);
        queue.push({ url, depth });
    };
    const pathOf = (u) => new URL(u).pathname;
    let rendered = 0;
    for (;;) {
        let item = queue.shift();
        while (!item && sitemapQueue.length > 0) {
            const next = sitemapQueue.shift();
            if (!seen.has(next.url)) {
                seen.add(next.url);
                item = next;
            }
        }
        if (!item)
            break;
        const { url, depth } = item;
        if (opts.signal?.aborted)
            break;
        if (pages.length >= config.crawl.maxPages) {
            skip(url, 'max-pages');
            continue;
        }
        const path = pathOf(url);
        if (url !== start && config.crawl.include.length > 0 && !config.crawl.include.some((p) => matchesPattern(path, p))) {
            skip(url, 'excluded');
            continue;
        }
        if (config.crawl.exclude.some((p) => matchesPattern(path, p))) {
            skip(url, 'excluded');
            continue;
        }
        if (!allowed(url)) {
            skip(url, 'robots');
            continue;
        }
        if (depth > config.crawl.maxDepth) {
            skip(url, 'max-depth');
            continue;
        }
        let fetched = prefetched.get(url);
        prefetched.delete(url);
        if (!fetched) {
            stats.requested++;
            fetched = await fetcher.fetch(url, { followRedirects: false });
        }
        if (fetched.error)
            stats.errors++;
        else
            stats.fetched++;
        const ctx = { site: origin, depth, inSitemap: inSitemap.has(url) };
        const loc = fetched.headers['location'];
        if (!fetched.error && fetched.status >= 300 && fetched.status < 400 && loc) {
            const target = normaliseUrl(loc, url);
            const page = extractPage({ ...fetched, body: undefined, contentType: undefined }, ctx);
            page.finalUrl = target;
            page.nonIndexableReasons = ['non-200'];
            pages.push(page);
            if (new URL(target).origin === origin)
                enqueue(target, depth);
            else
                skip(target, 'off-site');
        }
        else if (!fetched.error && fetched.status >= 200 && fetched.status < 300 && fetched.contentType && !/html/i.test(fetched.contentType)) {
            skip(url, 'non-html');
        }
        else {
            const page = extractPage(fetched, ctx);
            pages.push(page);
            for (const l of page.links)
                if (l.internal && !l.nofollow)
                    enqueue(l.href, depth + 1);
            if (page.canonical?.startsWith('http'))
                enqueue(page.canonical, depth + 1);
            for (const h of page.hreflang)
                if (h.href.startsWith('http'))
                    enqueue(h.href, depth + 1);
            if (renderer && fetched.body && (config.crawl.render === 'always' || (looksLikeSkeleton(page) && rendered < AUTO_RENDER_LIMIT))) {
                rendered++;
                // Rendering bypasses PoliteFetcher, so wait one rate interval first.
                await d.sleep(1000 / config.crawl.ratePerSecond);
                try {
                    const out = await renderer.render(url);
                    const renderedPage = extractPage({ ...fetched, body: out.html, finalUrl: out.finalUrl }, ctx);
                    page.rendered = diffRendered(page, renderedPage);
                }
                catch {
                    /* a render failure leaves the raw page as is */
                }
            }
        }
        opts.onProgress?.({ fetched: pages.length, queued: queue.length + sitemapQueue.length, url });
    }
    await renderer?.close();
    // Templates (configured, else inferred from URL shapes) and link depth.
    const templates = config.templates.length > 0 ? config.templates : inferTemplates(pages.map((p) => p.url));
    for (const p of pages) {
        const t = assignTemplate(p.url, templates);
        if (t)
            p.template = t;
        else
            delete p.template;
    }
    const result = finish(pages, sitemapFiles, sitemapUrls);
    const graph = buildLinkGraph(result);
    const depthOf = new Map(graph.nodes.map((n) => [n.url, n.depth]));
    for (const p of pages)
        p.depth = depthOf.get(p.url) ?? -1;
    return result;
}
//# sourceMappingURL=crawl.js.map