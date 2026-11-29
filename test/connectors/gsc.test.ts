import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { gscDateRange, inspectUrl, listSitemaps, querySearchAnalytics, searchConsoleSummary, submitSitemap } from '../../src/connectors/gsc.js';
import { errorText, fakeDeps, fixture } from './fake-fetch.js';

const TOKEN = 'ya29.secret-token-value';
const auth = { token: async () => TOKEN };
const SITE = 'sc-domain:example.com';

describe('querySearchAnalytics', () => {
  it('POSTs the documented body with a bearer token and maps rows', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('gsc-searchanalytics.json') });
    const rows = await querySearchAnalytics(
      {
        siteUrl: SITE,
        startDate: '2026-11-01',
        endDate: '2026-11-28',
        dimensions: ['query'],
        filters: [{ dimension: 'country', operator: 'equals', expression: 'ltu' }],
        type: 'web',
        dataState: 'final',
        rowLimit: 100,
      },
      auth,
      deps,
    );
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.method).toBe('POST');
    expect(c.url).toBe('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query');
    expect(c.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(c.body).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-28',
      rowLimit: 100,
      startRow: 0,
      dimensions: ['query'],
      type: 'web',
      dataState: 'final',
      dimensionFilterGroups: [{ groupType: 'and', filters: [{ dimension: 'country', operator: 'equals', expression: 'ltu' }] }],
    });
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual({ keys: ['valčių nuoma'], clicks: 3, impressions: 90, ctr: 0.0333, position: 11.2 });
  });

  it('pages with startRow until a short page or maxRows', async () => {
    const page = (n: number, offset: number) => ({ rows: Array.from({ length: n }, (_, i) => ({ keys: [`q${offset + i}`], clicks: 1, impressions: 2, ctr: 0.5, position: 3 })) });
    const { deps, calls } = fakeDeps((call) => {
      const b = call.body as { startRow: number; rowLimit: number };
      return { json: b.startRow === 0 ? page(2, 0) : b.startRow === 2 ? page(2, 2) : page(1, 4) };
    });
    const rows = await querySearchAnalytics({ siteUrl: SITE, startDate: '2026-11-01', endDate: '2026-11-02', rowLimit: 2, maxRows: 10 }, auth, deps);
    expect(rows.map((r) => r.keys[0])).toEqual(['q0', 'q1', 'q2', 'q3', 'q4']);
    expect(calls.map((c) => (c.body as { startRow: number }).startRow)).toEqual([0, 2, 4]);

    const capped = fakeDeps(() => ({ json: page(2, 0) }));
    const r2 = await querySearchAnalytics({ siteUrl: SITE, startDate: '2026-11-01', endDate: '2026-11-02', rowLimit: 2, maxRows: 3 }, auth, capped.deps);
    expect(r2).toHaveLength(3);
    expect(capped.calls.map((c) => (c.body as { rowLimit: number }).rowLimit)).toEqual([2, 1]);
  });

  it('caps rowLimit at 25,000 and handles an empty response', async () => {
    const { deps, calls } = fakeDeps({ json: {} });
    expect(await querySearchAnalytics({ siteUrl: SITE, startDate: '2026-11-01', endDate: '2026-11-02', rowLimit: 99_999 }, auth, deps)).toEqual([]);
    expect((calls[0]!.body as { rowLimit: number }).rowLimit).toBe(25_000);
  });

  it('rejects bad dates and maps 403 to AUTH without leaking the token', async () => {
    await expect(querySearchAnalytics({ siteUrl: SITE, startDate: '2026/11/01', endDate: '2026-11-02' }, auth)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const { deps } = fakeDeps({ status: 403, json: fixture('google-error-403.json') });
    const err = await querySearchAnalytics({ siteUrl: SITE, startDate: '2026-11-01', endDate: '2026-11-02' }, auth, deps).catch((e) => e);
    expect(err).toMatchObject({ code: 'AUTH' });
    expect(err.hint).toMatch(/Search Console/);
    expect(errorText(err)).not.toContain(TOKEN);
  });

  it('adds the 15-minute hint on quota errors', async () => {
    const { deps } = fakeDeps({ status: 429, json: {} });
    await expect(querySearchAnalytics({ siteUrl: SITE, startDate: '2026-11-01', endDate: '2026-11-02' }, auth, deps)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      hint: expect.stringContaining('15 minutes'),
    });
  });
});

describe('sitemaps', () => {
  it('lists sitemaps and coerces long fields', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('gsc-sitemaps-list.json') });
    const s = await listSitemaps('https://example.com/', auth, deps);
    expect(calls[0]!.url).toBe('https://www.googleapis.com/webmasters/v3/sites/https%3A%2F%2Fexample.com%2F/sitemaps');
    expect(calls[0]!.method).toBe('GET');
    expect(s).toEqual([
      {
        path: 'https://example.com/sitemap.xml',
        lastSubmitted: '2026-11-01T10:00:00.000Z',
        lastDownloaded: '2026-11-28T03:12:00.000Z',
        isPending: false,
        isSitemapsIndex: true,
        warnings: 2,
        errors: 0,
        submitted: 150,
      },
    ]);
  });

  it('submit is a dry run unless submit is true', async () => {
    const { deps, calls } = fakeDeps({ status: 204 });
    const dry = await submitSitemap(SITE, 'https://example.com/sitemap.xml', auth, { submit: false }, deps);
    expect(dry.dryRun).toBe(true);
    expect(calls).toHaveLength(0);
    expect(dry.url).toBe('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/sitemaps/https%3A%2F%2Fexample.com%2Fsitemap.xml');

    const real = await submitSitemap(SITE, 'https://example.com/sitemap.xml', auth, { submit: true }, deps);
    expect(real).toMatchObject({ dryRun: false, status: 204 });
    expect(calls[0]).toMatchObject({ method: 'PUT', url: dry.url });
    expect(calls[0]!.body).toBeUndefined();
  });

  it('submit maps 403 to AUTH and rejects a relative feed path', async () => {
    await expect(submitSitemap(SITE, '/sitemap.xml', auth, { submit: true })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const { deps } = fakeDeps({ status: 403, json: fixture('google-error-403.json') });
    const err = await submitSitemap(SITE, 'https://example.com/s.xml', auth, { submit: true }, deps).catch((e) => e);
    expect(err).toMatchObject({ code: 'AUTH' });
    expect(errorText(err)).not.toContain(TOKEN);
  });
});

describe('inspectUrl', () => {
  it('POSTs inspectionUrl + siteUrl and maps the documented fields', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('gsc-url-inspection.json') });
    const r = await inspectUrl('https://example.com/', 'https://example.com/listings/blue-boat', auth, deps);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
      body: { inspectionUrl: 'https://example.com/listings/blue-boat', siteUrl: 'https://example.com/' },
    });
    expect(r).toEqual({
      url: 'https://example.com/listings/blue-boat',
      verdict: 'PASS',
      coverageState: 'Submitted and indexed',
      robotsTxtState: 'ALLOWED',
      indexingState: 'INDEXING_ALLOWED',
      pageFetchState: 'SUCCESSFUL',
      lastCrawlTime: '2026-11-20T08:00:00Z',
      googleCanonical: 'https://example.com/listings/blue-boat',
      userCanonical: 'https://example.com/listings/blue-boat',
      crawledAs: 'MOBILE',
      richResults: [{ type: 'Product snippets', issues: ['WARNING: Missing field "priceCurrency"'] }],
      inspectionResultLink: 'https://search.google.com/search-console/inspect?resource_id=https://example.com/&id=abc',
    });
  });
});

describe('searchConsoleSummary', () => {
  it('runs totals, top queries, top pages and sitemaps sequentially', async () => {
    const config = parseConfig({ site: 'https://example.com/', google: { gscSiteUrl: SITE } });
    const { deps, calls } = fakeDeps((call) => {
      if (call.url.endsWith('/sitemaps')) return { json: fixture('gsc-sitemaps-list.json') };
      const dims = (call.body as { dimensions?: string[] }).dimensions;
      if (!dims) return { json: { rows: [{ keys: [], clicks: 20, impressions: 1000, ctr: 0.02, position: 9.1 }] } };
      return { json: fixture('gsc-searchanalytics.json') };
    });
    const s = await searchConsoleSummary(config, { days: 28 }, auth, deps);
    expect(s).toMatchObject({ siteUrl: SITE, startDate: '2026-11-02', endDate: '2026-11-29', totals: { clicks: 20, impressions: 1000, ctr: 0.02, position: 9.1 } });
    expect(s.topQueries).toHaveLength(3);
    expect(s.sitemaps).toHaveLength(1);
    expect(calls.map((c) => (c.body as { dimensions?: string[] } | undefined)?.dimensions?.[0] ?? (c.method === 'GET' ? 'sitemaps' : 'totals'))).toEqual([
      'totals',
      'query',
      'page',
      'sitemaps',
    ]);
  });

  it('needs GSC_SITE_URL', async () => {
    const config = parseConfig({ site: 'https://example.com/' });
    await expect(searchConsoleSummary(config, { days: 7 }, auth)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });

  it('date range helper', () => {
    expect(gscDateRange(1, Date.parse('2026-11-30T12:00:00Z'))).toEqual({ startDate: '2026-11-29', endDate: '2026-11-29' });
  });
});
