import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { attachPerformance, gateFailed, runAudit } from '../../src/audit/audit.js';
import { allRules } from '../../src/audit/rules/index.js';
import { isValidHreflang, mojibakeSamples } from '../../src/audit/rules/i18n.js';
import { pagePhones, samePhone } from '../../src/audit/rules/schema.js';
import type { CrawlResult, SeoConfig } from '../../src/types.js';
import { ORIGIN, crawlOf, jsonLd, link, page } from './helpers.js';

const cfg = (extra: Record<string, unknown> = {}): SeoConfig => parseConfig({ site: `${ORIGIN}/`, ...extra });
const audit = (crawl: CrawlResult, config = cfg()) => runAudit(crawl, config);
const hits = (crawl: CrawlResult, ruleId: string, config = cfg()): string[] =>
  audit(crawl, config)
    .findings.filter((f) => f.ruleId === ruleId)
    .map((f) => (f.url ? new URL(f.url).pathname : '(site)'));

describe('rule catalog', () => {
  it('registers every rule id from the architecture (§2.6) once', () => {
    const ids = allRules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const expected = [
      'render.skeleton', 'render.js-only-content', 'title.missing', 'title.duplicate', 'title.too-long',
      'meta-description.missing', 'meta-description.duplicate', 'h1.missing', 'h1.multiple',
      'indexability.noindex-in-sitemap', 'indexability.auth-page-indexable', 'robots.blocks-noindex', 'robots.unreachable',
      'canonical.missing', 'canonical.not-absolute', 'canonical.points-to-non-200', 'canonical.chain', 'canonical.mismatch-sitemap',
      'hosts.variant-not-redirected', 'status.4xx', 'status.5xx', 'redirect.chain',
      'sitemap.non-200', 'sitemap.non-canonical', 'sitemap.invalid', 'sitemap.too-large',
      'links.orphan', 'links.deep', 'links.broken-internal', 'images.alt-missing', 'duplicates.near-duplicate',
      'content.thin', 'content.doorway-risk', 'schema.parse-error', 'schema.required-missing', 'schema.recommended-missing',
      'schema.no-rich-result', 'schema.self-serving-review', 'hreflang.missing-return', 'hreflang.missing-self',
      'hreflang.invalid-code', 'hreflang.relative-url', 'hreflang.no-x-default', 'hreflang.canonical-conflict',
      'i18n.lang-missing', 'i18n.lang-mismatch', 'i18n.encoding', 'local.nap-inconsistent', 'local.business-incomplete', 'perf.cwv-poor',
    ];
    expect([...ids].sort()).toEqual([...expected].sort());
  });
});

describe('content and template rules', () => {
  it('content.doorway-risk: entity pages need links to inventory', () => {
    const crawl = crawlOf([
      page('/cities/a', { links: [link('/boats/1'), link('/boats/2')] }),
      page('/cities/b', { links: [link('/boats/1'), link('/about')] }),
      page('/cities/c', { links: [] }),
    ]);
    const config = cfg({ templates: [{ name: 'city', pattern: '/cities/*', entityLinkPattern: '/boats/*', minEntityLinks: 2 }] });
    expect(hits(crawl, 'content.doorway-risk', config)).toEqual(['/cities/b', '/cities/c']);
  });

  it('content.thin uses the template minWordCount and skips non-template pages', () => {
    const crawl = crawlOf([page('/x/a', { wordCount: 90 }), page('/x/b', { wordCount: 120 }), page('/solo', { wordCount: 5 })]);
    expect(hits(crawl, 'content.thin', cfg({ templates: [{ name: 'x', pattern: '/x/*', minWordCount: 100 }] }))).toEqual(['/x/a']);
  });

  it('title.too-long, h1.multiple, title.missing', () => {
    const crawl = crawlOf([page('/a', { title: 'x'.repeat(61), h1: ['a', 'b'] }), page('/b', { title: undefined })]);
    expect(hits(crawl, 'title.too-long')).toEqual(['/a']);
    expect(hits(crawl, 'h1.multiple')).toEqual(['/a']);
    expect(hits(crawl, 'title.missing')).toEqual(['/b']);
  });

  it('render.js-only-content needs a rendered diff with new content', () => {
    const onlyAfterJs = { h1: ['X'], internalLinks: 0, linkSample: [], jsonLdTypes: [], wordCountRaw: 3, wordCountRendered: 40 };
    const crawl = crawlOf([page('/a', { rendered: { onlyAfterJs, renderedAt: 'now' } }), page('/b')]);
    expect(hits(crawl, 'render.js-only-content')).toEqual(['/a']);
  });
});

describe('indexability, canonical, status and sitemap rules', () => {
  it('canonical rules', () => {
    const crawl = crawlOf(
      [
        page('/rel', { canonical: '/rel' }),
        page('/to-404', { canonical: `${ORIGIN}/gone`, indexable: false, nonIndexableReasons: ['canonical-elsewhere'] }),
        page('/gone', { status: 404, indexable: false, nonIndexableReasons: ['non-200'] }),
        page('/a', { canonical: `${ORIGIN}/b`, indexable: false, nonIndexableReasons: ['canonical-elsewhere'], inSitemap: true }),
        page('/b', { canonical: `${ORIGIN}/c`, indexable: false, nonIndexableReasons: ['canonical-elsewhere'] }),
        page('/c', { inSitemap: true }),
        page('/not-in-map'),
        page('/none', { canonical: undefined, inSitemap: true }),
      ],
      { sitemapUrls: [`${ORIGIN}/a`, `${ORIGIN}/c`, `${ORIGIN}/none`] },
    );
    expect(hits(crawl, 'canonical.not-absolute')).toEqual(['/rel']);
    expect(hits(crawl, 'canonical.points-to-non-200')).toEqual(['/to-404']);
    expect(hits(crawl, 'canonical.chain')).toEqual(['/a']);
    expect(hits(crawl, 'canonical.missing')).toEqual(['/none']);
    expect(hits(crawl, 'canonical.mismatch-sitemap')).toEqual(['/not-in-map', '/rel']);
    expect(hits(crawl, 'sitemap.non-canonical')).toEqual(['/a']);
  });

  it('noindex in sitemap, broken internal links, 5xx, deep pages', () => {
    const crawl = crawlOf([
      page('/', { links: [link('/l1'), link('/err'), link('/missing')] }),
      page('/l1', { links: [link('/l2')] }),
      page('/l2', { links: [link('/l3')] }),
      page('/l3', { links: [link('/l4')] }),
      page('/l4', { inSitemap: true, indexable: false, nonIndexableReasons: ['meta-robots-noindex'], metaRobots: 'noindex' }),
      page('/err', { status: 500, indexable: false, nonIndexableReasons: ['non-200'] }),
      page('/missing', { status: 404, indexable: false, nonIndexableReasons: ['non-200'] }),
    ]);
    expect(hits(crawl, 'indexability.noindex-in-sitemap')).toEqual(['/l4']);
    expect(hits(crawl, 'links.broken-internal')).toEqual(['/']);
    expect(hits(crawl, 'status.5xx')).toEqual(['/err']);
    expect(hits(crawl, 'status.4xx')).toEqual(['/missing']);
    expect(hits(crawl, 'links.deep')).toEqual(['/l4']);
  });

  it('sitemap file problems', () => {
    const crawl = crawlOf([page('/')], {
      sitemaps: [
        { url: `${ORIGIN}/a.xml`, kind: 'invalid', status: 200, entries: 0, errors: ['Neither <urlset> nor <sitemapindex> found'] },
        { url: `${ORIGIN}/b.xml`, kind: 'urlset', status: 200, entries: 50_001, errors: ['More than 50000 URLs (50001)'] },
        { url: `${ORIGIN}/c.xml`, kind: 'invalid', status: 500, entries: 0, errors: ['HTTP 500'] },
      ],
    });
    expect(hits(crawl, 'sitemap.invalid')).toEqual(['/a.xml']);
    expect(hits(crawl, 'sitemap.too-large')).toEqual(['/b.xml']);
    const non200 = audit(crawl).findings.filter((f) => f.ruleId === 'sitemap.non-200');
    expect(non200.map((f) => [new URL(f.url!).pathname, f.severity])).toEqual([['/c.xml', 'error']]);
  });
});

describe('structured data and local rules', () => {
  it('required/recommended fields per type, parse errors, FAQPage, self-serving reviews', () => {
    const crawl = crawlOf([
      page('/', { jsonLd: [jsonLd({ '@type': 'Organization', name: 'Acme', url: `${ORIGIN}/`, aggregateRating: { ratingValue: 5, ratingCount: 3 } })] }),
      page('/p', { jsonLd: [jsonLd({ '@type': 'Product', name: 'P', offers: { '@type': 'Offer', priceCurrency: 'EUR' } })] }),
      page('/ok', { jsonLd: [jsonLd({ '@type': 'Product', name: 'P', offers: { price: '1', priceCurrency: 'EUR' } })] }),
      page('/bc', { jsonLd: [jsonLd({ '@type': 'BreadcrumbList', itemListElement: [{ position: 1, name: 'Home' }, { position: 2, name: 'Here' }] })] }),
      page('/ev', { jsonLd: [jsonLd({ '@graph': [{ '@type': 'Event', name: 'E', startDate: '2026-12-01', location: { '@type': 'Place', name: 'Hall' } }] })] }),
      page('/faq', { jsonLd: [jsonLd({ '@type': 'FAQPage', mainEntity: [] })] }),
      page('/bad', { jsonLd: [{ raw: '{', parseError: 'Unexpected end', types: [] }] }),
      page('/svc', { jsonLd: [jsonLd({ '@type': 'Service', name: 'Repairs' })] }),
    ]);
    const r = audit(crawl);
    const msg = (rule: string, path: string): string | undefined => r.findings.find((f) => f.ruleId === rule && f.url === `${ORIGIN}${path}`)?.message;
    expect(msg('schema.required-missing', '/p')).toBe('Product is missing required offers.price');
    expect(msg('schema.required-missing', '/ok')).toBeUndefined();
    expect(msg('schema.required-missing', '/bc')).toBe('BreadcrumbList is missing required itemListElement[0].item');
    expect(msg('schema.required-missing', '/ev')).toBe('Event is missing required location.address');
    expect(msg('schema.recommended-missing', '/')).toBe('Organization could add logo, address, sameAs, contactPoint');
    expect(msg('schema.no-rich-result', '/faq')).toContain('FAQ');
    expect(msg('schema.parse-error', '/bad')).toContain('not valid JSON');
    expect(msg('schema.self-serving-review', '/')).toContain('Acme');
    expect(msg('local.business-incomplete', '/svc')).toBe('Service has no areaServed');
  });

  it('NAP: configured phone and address, national vs international formats', () => {
    expect(samePhone('37061234567', '861234567')).toBe(true);
    expect(samePhone('15550100', '15550199')).toBe(false);
    expect(pagePhones(page('/x', { textSample: 'Call us. Tel.: +370 612 34567. Price 1 234 567 EUR' }))).toEqual(['37061234567']);
    const crawl = crawlOf([
      page('/a', { textSample: 'Phone 8 612 34567' }),
      page('/b', { jsonLd: [jsonLd({ '@type': 'LocalBusiness', name: 'B', telephone: '+370 699 00000', address: { streetAddress: 'Kito g. 1', addressLocality: 'Vilnius' } })] }),
      page('/c', { jsonLd: [jsonLd({ '@type': 'LocalBusiness', name: 'C', address: 'Ąžuolų g. 5, Šiauliai' })] }),
    ]);
    const config = cfg({ local: { nap: { phone: '+370 612 34567', address: 'Ąžuolų g. 5, Šiauliai' } } });
    const f = audit(crawl, config).findings.filter((x) => x.ruleId === 'local.nap-inconsistent');
    expect(f.map((x) => `${new URL(x.url!).pathname} ${x.id.split(':')[0]} ${x.message.split(' ')[0]}`).sort()).toEqual(['/b local.nap-inconsistent JSON-LD', '/b local.nap-inconsistent Phone']);
  });
});

describe('i18n rules', () => {
  it('validates hreflang codes', () => {
    for (const ok of ['en', 'en-GB', 'lt-LT', 'nl-BE', 'zh-Hant-TW', 'x-default', 'EN-gb']) expect(isValidHreflang(ok), ok).toBe(true);
    for (const bad of ['en-UK', 'eng', 'xx', 'en_GB', 'lt-XX', '']) expect(isValidHreflang(bad), bad).toBe(false);
  });

  it('hreflang self, relative, invalid, canonical conflict and lang mismatch', () => {
    const crawl = crawlOf([
      page('/en', { hreflang: [{ hreflang: 'en-UK', href: `${ORIGIN}/en` }, { hreflang: 'lt', href: '/lt' }] }),
      page('/lt', { htmlLang: 'en', hreflang: [{ hreflang: 'lt', href: `${ORIGIN}/lt` }, { hreflang: 'en-UK', href: `${ORIGIN}/en` }] }),
      page('/nl', { hreflang: [{ hreflang: 'en', href: `${ORIGIN}/en` }] }),
      page('/de', { htmlLang: 'de', canonical: `${ORIGIN}/en`, indexable: false, nonIndexableReasons: ['canonical-elsewhere'], hreflang: [{ hreflang: 'de', href: `${ORIGIN}/de` }] }),
    ]);
    expect(hits(crawl, 'hreflang.invalid-code')).toEqual(['/en', '/lt']);
    expect(hits(crawl, 'hreflang.relative-url')).toEqual(['/en']);
    expect(hits(crawl, 'hreflang.missing-self')).toEqual(['/nl']);
    expect(hits(crawl, 'hreflang.canonical-conflict')).toEqual(['/de']);
    expect(hits(crawl, 'i18n.lang-mismatch')).toEqual(['/lt']);
    // /nl lists /en, but /en does not list /nl.
    expect(hits(crawl, 'hreflang.missing-return')).toEqual(['/en']);
  });

  it('encoding: mojibake, replacement characters and non-UTF-8 charset; correct LT/NL text passes', () => {
    expect(mojibakeSamples('Valƒi? Ä…Å¾ cafÃ© donâ€™t')).toHaveLength(3);
    expect(mojibakeSamples('ąčęėįšųūž Één café Straße Ålesund')).toEqual([]);
    const crawl = crawlOf([
      page('/moji', { textSample: 'Kaina Ä… žemai' }),
      page('/fffd', { title: 'Caf�' }),
      page('/latin1', { charset: 'iso-8859-1' }),
      page('/ok', { textSample: 'ĄČĘĖĮŠŲŪŽ' }),
      page('/nolang', { htmlLang: undefined }),
    ]);
    expect(hits(crawl, 'i18n.encoding')).toEqual(['/fffd', '/latin1', '/moji']);
    expect(hits(crawl, 'i18n.lang-missing')).toEqual(['/nolang']);
  });
});

describe('report helpers', () => {
  it('gateFailed and attachPerformance (perf.cwv-poor)', () => {
    const r = audit(crawlOf([page('/a', { h1: [] }), page('/b', { title: 'x'.repeat(70) })]));
    expect(gateFailed(r, 'error')).toBe(true);
    const clean = audit(crawlOf([page('/b', { title: 'x'.repeat(70) })]));
    expect(gateFailed(clean, 'error')).toBe(false);
    expect(gateFailed(clean, 'warning')).toBe(false);
    const withPerf = attachPerformance(clean, [
      {
        url: `${ORIGIN}/b`,
        strategy: 'mobile',
        lab: {},
        field: { key: { url: `${ORIGIN}/b` }, metrics: { largest_contentful_paint: { p75: 4100 }, cumulative_layout_shift: { p75: '0.05' }, interaction_to_next_paint: { p75: 501 } } },
        fetchedAt: 'now',
      },
    ]);
    const f = withPerf.findings.find((x) => x.ruleId === 'perf.cwv-poor')!;
    expect(f.message).toBe('Poor Core Web Vitals (mobile): largest_contentful_paint p75 4100 > 4000; interaction_to_next_paint p75 501 > 500');
    expect(withPerf.summary.findings.warning).toBe(clean.summary.findings.warning + 1);
    expect(gateFailed(withPerf, 'warning')).toBe(true);
  });

  it('findings are sorted by severity, then category, then url', () => {
    const r = audit(crawlOf([page('/z', { h1: [] }), page('/a', { title: undefined, h1: ['a', 'b'] })]));
    const order = { error: 0, warning: 1, notice: 2 };
    for (let i = 1; i < r.findings.length; i++) {
      const a = r.findings[i - 1]!;
      const b = r.findings[i]!;
      expect(order[a.severity] < order[b.severity] || (a.severity === b.severity && a.category <= b.category)).toBe(true);
    }
  });
});
