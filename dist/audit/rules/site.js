import { normaliseUrl } from '../../core/url.js';
import { DOCS, defineRule, finding, indexablePages, isNoindex, okPages, pageMap, resolvedCanonical } from './util.js';
/** Paths that look like sign-in / account pages (10-tech-audit #11). Matched per path segment. */
export const AUTH_PATH_RE = /(^|\/)(log-?in|sign-?in|sign-?up|register|password|forgot-password|reset-password|reset|verify|account)(\/|$)/i;
/** Pages deeper than this many clicks from the start URL get links.deep. Heuristic. */
export const DEEP_PAGE_CLICKS = 3;
const robotsUnreachable = (status) => status === 0 || status >= 500;
/** Inlink count per URL from the graph. */
const inlinksOf = (nodes) => new Map(nodes.map((n) => [n.url, n.inlinks]));
export const siteRules = [
    defineRule('robots.unreachable', 'robots.txt unreachable', 'crawlability', 'error', [DOCS.robots], (ctx, rule) => robotsUnreachable(ctx.crawl.robots.status)
        ? [
            finding(rule, {
                url: ctx.crawl.robots.url,
                message: `robots.txt returned ${ctx.crawl.robots.status || 'no response'}: crawlers must assume the whole site is disallowed`,
                evidence: [{ kind: 'status', detail: 'robots.txt status', value: ctx.crawl.robots.status }],
                fix: 'Make /robots.txt answer 200 (or 404 if you have no rules); 5xx or no answer blocks crawling (RFC 9309 2.3.1.4).',
            }),
        ]
        : []),
    defineRule('robots.blocks-noindex', 'Disallowed URL: a noindex there cannot be seen', 'indexability', 'notice', [DOCS.blockIndexing, DOCS.robots], (ctx, rule) => {
        if (robotsUnreachable(ctx.crawl.robots.status))
            return [];
        const urls = [...new Set(ctx.crawl.skipped.filter((s) => s.reason === 'robots').map((s) => s.url))];
        return urls.map((url) => finding(rule, {
            url,
            message: 'Linked or listed URL is disallowed by robots.txt, so crawlers never see a noindex on it; the URL can still appear in results',
            evidence: [{ kind: 'text', detail: 'Skipped by the crawler: robots.txt Disallow' }],
            fix: 'If the page must stay out of search, allow crawling and serve noindex; if it only must not be crawled, keep the Disallow and remove links to it.',
        }));
    }),
    defineRule('indexability.noindex-in-sitemap', 'Sitemap lists a noindex page', 'indexability', 'warning', [DOCS.sitemaps, DOCS.blockIndexing], (ctx, rule) => okPages(ctx)
        .filter((p) => p.inSitemap && isNoindex(p))
        .map((p) => finding(rule, {
        page: p,
        message: 'Page is in the sitemap but has noindex',
        evidence: [{ kind: 'header', detail: 'robots directives', value: [p.metaRobots, p.xRobotsTag].filter(Boolean).join(' | ') }],
        fix: 'Remove the URL from the sitemap, or drop the noindex if the page should be indexed.',
    }))),
    defineRule('indexability.auth-page-indexable', 'Sign-in/account page is indexable', 'indexability', 'warning', [DOCS.blockIndexing], (ctx, rule) => indexablePages(ctx)
        .filter((p) => AUTH_PATH_RE.test(new URL(p.url).pathname))
        .map((p) => finding(rule, {
        page: p,
        message: 'Sign-in / account page returns 200 without noindex',
        fix: 'Add <meta name="robots" content="noindex"> (and keep it crawlable so the noindex is seen).',
    }))),
    defineRule('canonical.missing', 'No canonical link', 'indexability', 'notice', [DOCS.canonical], (ctx, rule) => indexablePages(ctx)
        .filter((p) => !p.canonical)
        .map((p) => finding(rule, { page: p, message: 'Page has no rel="canonical"', fix: 'Add a self-referencing absolute rel="canonical" link.' }))),
    defineRule('canonical.not-absolute', 'Relative canonical URL', 'indexability', 'warning', [DOCS.canonical], (ctx, rule) => okPages(ctx)
        .filter((p) => p.canonical && !/^https?:\/\//i.test(p.canonical))
        .map((p) => finding(rule, {
        page: p,
        message: `Canonical is not an absolute URL: ${p.canonical}`,
        evidence: [{ kind: 'html', detail: 'rel=canonical href', value: p.canonical }],
        fix: 'Use an absolute URL (https://host/path) in rel="canonical".',
    }))),
    defineRule('canonical.points-to-non-200', 'Canonical target is not 200', 'indexability', 'error', [DOCS.canonical], (ctx, rule) => {
        const pages = pageMap(ctx);
        return okPages(ctx).flatMap((p) => {
            const target = resolvedCanonical(p);
            if (!target || target === p.url)
                return [];
            const t = pages.get(normaliseUrl(target));
            if (!t || t.status === 200)
                return [];
            return [
                finding(rule, {
                    page: p,
                    message: `Canonical points to ${target}, which returned ${t.status || 'no response'}`,
                    relatedUrls: [target],
                    evidence: [{ kind: 'status', detail: 'Canonical target status', value: t.status }],
                    fix: 'Point the canonical at the final 200 URL of the preferred page.',
                }),
            ];
        });
    }),
    defineRule('canonical.chain', 'Canonical chain', 'indexability', 'warning', [DOCS.canonical], (ctx, rule) => {
        const pages = pageMap(ctx);
        return okPages(ctx).flatMap((p) => {
            const target = resolvedCanonical(p);
            if (!target || target === p.url)
                return [];
            const t = pages.get(normaliseUrl(target));
            const next = t && t.status === 200 ? resolvedCanonical(t) : undefined;
            if (!t || !next || next === t.url)
                return [];
            return [
                finding(rule, {
                    page: p,
                    message: `Canonical points to ${t.url}, whose canonical points on to ${next}`,
                    relatedUrls: [t.url, next],
                    fix: 'Point every canonical directly at the final preferred URL.',
                }),
            ];
        });
    }),
    defineRule('canonical.mismatch-sitemap', 'Canonical URL missing from the sitemap', 'sitemap', 'notice', [DOCS.canonical, DOCS.sitemaps], (ctx, rule) => {
        if (ctx.crawl.sitemapUrls.length === 0)
            return [];
        return indexablePages(ctx)
            .filter((p) => p.canonical && resolvedCanonical(p) === p.url && !p.inSitemap)
            .map((p) => finding(rule, {
            page: p,
            message: 'Self-canonical, indexable page is not listed in the sitemap',
            fix: 'List each canonical URL in the sitemap so the two signals agree.',
        }));
    }),
    defineRule('hosts.variant-not-redirected', 'Host variant not redirected', 'hosts', 'warning', [DOCS.redirects], (ctx, rule) => ctx.crawl.hostChecks
        .filter((h) => !h.redirectsToCanonical && h.status >= 200 && h.status < 400)
        .map((h) => finding(rule, {
        url: h.url,
        discriminator: new URL(h.url).origin,
        message: h.status < 300
            ? `${new URL(h.url).origin} answers ${h.status} instead of redirecting to ${new URL(ctx.crawl.site).origin}`
            : `${new URL(h.url).origin} redirects with ${h.status} to ${h.location ?? '?'}, not permanently to ${new URL(ctx.crawl.site).origin}`,
        evidence: [{ kind: 'status', detail: 'Variant response', value: { status: h.status, location: h.location } }],
        fix: `301/308-redirect every path on this host to the same path on ${new URL(ctx.crawl.site).origin}.`,
    }))),
    ...['4xx', '5xx'].map((cls) => defineRule(`status.${cls}`, `Linked page returns ${cls}`, 'crawlability', 'error', [], (ctx, rule) => {
        const inl = inlinksOf(ctx.graph.nodes);
        const start = normaliseUrl(ctx.crawl.site);
        return ctx.crawl.pages
            .filter((p) => (cls === '4xx' ? p.status >= 400 && p.status < 500 : p.status >= 500 || p.status === 0))
            .filter((p) => (inl.get(p.url) ?? 0) > 0 || p.url === start)
            .map((p) => finding(rule, {
            page: p,
            message: p.status === 0 ? 'Linked URL did not respond' : `Linked URL returns ${p.status}`,
            evidence: [{ kind: 'status', detail: 'HTTP status', value: p.status }],
            fix: cls === '4xx' ? 'Fix or remove the links, or redirect the URL to its replacement.' : 'Fix the server error; check logs for this URL.',
        }));
    })),
    defineRule('redirect.chain', 'Redirect chain', 'crawlability', 'notice', [DOCS.redirects], (ctx, rule) => {
        const pages = pageMap(ctx);
        const is3xx = (p) => !!p && p.status >= 300 && p.status < 400;
        return ctx.crawl.pages.filter(is3xx).flatMap((p) => {
            const chain = [p.url];
            let cur = p;
            while (is3xx(cur) && chain.length < 10) {
                chain.push(cur.finalUrl);
                cur = pages.get(cur.finalUrl);
                if (cur && chain.slice(0, -1).includes(cur.url))
                    break;
            }
            if (chain.length <= 2)
                return [];
            return [
                finding(rule, {
                    page: p,
                    message: `${chain.length - 1} redirect hops before the final URL`,
                    relatedUrls: chain.slice(1),
                    evidence: [{ kind: 'url-list', detail: 'Redirect chain', value: chain }],
                    fix: 'Redirect straight to the final URL, and update internal links to it.',
                }),
            ];
        });
    }),
    defineRule('sitemap.non-200', 'Sitemap file or URL does not return 200', 'sitemap', 'warning', [DOCS.sitemaps], (ctx, rule) => [
        ...ctx.crawl.sitemaps
            .filter((f) => f.status !== 200 && f.status !== 0)
            .map((f) => finding(rule, {
            url: f.url,
            severity: 'error',
            message: `Sitemap file returns ${f.status}`,
            evidence: [{ kind: 'status', detail: 'Sitemap status', value: f.status }],
            fix: 'Serve the sitemap with 200, or remove it from robots.txt / Search Console.',
        })),
        ...ctx.crawl.pages
            .filter((p) => p.inSitemap && p.status !== 200)
            .map((p) => finding(rule, {
            page: p,
            message: p.status >= 300 && p.status < 400 ? `Sitemap URL redirects (${p.status}) to ${p.finalUrl}` : `Sitemap URL returns ${p.status || 'no response'}`,
            evidence: [{ kind: 'status', detail: 'HTTP status', value: p.status }],
            fix: 'List only final, 200, canonical URLs in the sitemap.',
        })),
    ]),
    defineRule('sitemap.non-canonical', 'Sitemap lists a non-canonical URL', 'sitemap', 'warning', [DOCS.sitemaps, DOCS.canonical], (ctx, rule) => okPages(ctx)
        .filter((p) => p.inSitemap && p.nonIndexableReasons.includes('canonical-elsewhere'))
        .map((p) => finding(rule, {
        page: p,
        message: `Sitemap URL declares another canonical: ${p.canonical}`,
        relatedUrls: [resolvedCanonical(p) ?? p.canonical],
        fix: 'List the canonical URL in the sitemap instead.',
    }))),
    defineRule('sitemap.invalid', 'Invalid sitemap', 'sitemap', 'error', [DOCS.sitemaps], (ctx, rule) => ctx.crawl.sitemaps
        .map((f) => ({ f, errs: f.errors.filter((e) => !e.startsWith('More than') && !/^HTTP \d/.test(e)) }))
        .filter(({ f, errs }) => errs.length > 0 && (f.status === 200 || f.status === 0))
        .map(({ f, errs }) => finding(rule, {
        url: f.url,
        severity: f.kind === 'invalid' ? 'error' : 'warning',
        message: f.kind === 'invalid' ? `Sitemap could not be read: ${errs[0]}` : `Sitemap has ${errs.length} problem(s): ${errs[0]}`,
        evidence: [{ kind: 'text', detail: 'Errors', value: errs }],
        fix: 'Serve a valid <urlset>/<sitemapindex> (or a UTF-8 text list) with absolute URLs on the same host.',
    }))),
    defineRule('sitemap.too-large', 'Sitemap over the protocol limit', 'sitemap', 'error', [DOCS.sitemaps], (ctx, rule) => ctx.crawl.sitemaps
        .filter((f) => f.errors.some((e) => e.startsWith('More than')))
        .map((f) => finding(rule, {
        url: f.url,
        message: `Sitemap has ${f.entries} entries; the limit is 50,000 URLs (and 50 MB uncompressed)`,
        fix: 'Split it into several sitemaps listed in a sitemap index.',
    }))),
    defineRule('links.orphan', 'Orphan page', 'links', 'warning', [], (ctx, rule) => {
        const pages = pageMap(ctx);
        return ctx.graph.orphans.map((url) => finding(rule, {
            url,
            ...(pages.get(url) ? { page: pages.get(url) } : {}),
            message: 'In the sitemap but no crawled page links to it',
            fix: 'Link to it from relevant pages (category, location or related pages), or drop it from the sitemap.',
        }));
    }),
    defineRule('links.deep', 'Deep page', 'links', 'notice', [], (ctx, rule) => {
        const pages = pageMap(ctx);
        return ctx.graph.nodes
            .filter((n) => n.depth !== null && n.depth > DEEP_PAGE_CLICKS && pages.get(n.url)?.status === 200)
            .map((n) => finding(rule, {
            page: pages.get(n.url),
            message: `${n.depth} clicks from the start page`,
            evidence: [{ kind: 'metric', detail: 'Click depth', value: n.depth }],
            fix: `Link to it from pages closer to the home page (within ${DEEP_PAGE_CLICKS} clicks).`,
        }));
    }),
    defineRule('links.broken-internal', 'Page links to broken internal URLs', 'links', 'warning', [], (ctx, rule) => {
        const pages = pageMap(ctx);
        const broken = (u) => {
            const p = pages.get(u);
            return !!p && (p.status >= 400 || p.status === 0);
        };
        return okPages(ctx).flatMap((p) => {
            const targets = [...new Set(p.links.filter((l) => l.internal && broken(l.href)).map((l) => l.href))];
            if (targets.length === 0)
                return [];
            return [
                finding(rule, {
                    page: p,
                    message: `Links to ${targets.length} broken internal URL(s)`,
                    relatedUrls: targets,
                    evidence: [{ kind: 'url-list', detail: 'Broken targets', value: targets.map((t) => `${t} (${pages.get(t).status})`) }],
                    fix: 'Update or remove these links.',
                }),
            ];
        });
    }),
];
//# sourceMappingURL=site.js.map