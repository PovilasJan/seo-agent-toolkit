// Owner: Stream C. Talks raw JSON-RPC to the server over the SDK's in-memory transport, with every stream A/B
// library call stubbed (vi.mock). One test per tool. No network.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryTransport, LATEST_PROTOCOL_VERSION, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, MAX_INLINE_FINDINGS } from '../../src/mcp/server.js';
import { SeoError } from '../../src/core/errors.js';
import { crawlSite } from '../../src/crawler/crawl.js';
import { runAudit } from '../../src/audit/audit.js';
import { diffSnapshots, loadLatestSnapshot, loadSnapshot, saveSnapshot, toSnapshot } from '../../src/audit/baseline.js';
import { buildLinkGraph } from '../../src/audit/graph.js';
import { renderReport } from '../../src/report/render.js';
import { fetchRobots, isAllowed } from '../../src/crawler/robots.js';
import { fetchSitemaps } from '../../src/crawler/sitemap.js';
import { extractPage } from '../../src/crawler/extract.js';
import { createRenderer, diffRendered } from '../../src/crawler/render.js';
import { getGoogleAccessToken } from '../../src/connectors/google-auth.js';
import { inspectUrl, listSitemaps, querySearchAnalytics, searchConsoleSummary, submitSitemap } from '../../src/connectors/gsc.js';
import { runPageSpeed } from '../../src/connectors/psi.js';
import { queryCrux, queryCruxHistory } from '../../src/connectors/crux.js';
import { getBingQueryStats } from '../../src/connectors/bing.js';
import { submitIndexNow } from '../../src/connectors/indexnow.js';
import { wikiPageviews } from '../../src/connectors/wikimedia.js';
import { createEmbedder } from '../../src/keywords/embedder.js';
import { clusterQueries } from '../../src/keywords/cluster.js';
import { mapClustersToPages } from '../../src/keywords/map.js';
import { attachDemand } from '../../src/keywords/demand.js';
import { dataForSeoAdapter } from '../../src/keywords/adapters/dataforseo.js';
import { createIssues } from '../../src/issues/github.js';
import { KEYWORD_DISCLAIMER } from '../../src/keywords/disclaimer.js';
import { PoliteFetcher } from '../../src/core/http.js';
import { SITE, fakeCrawl, fakeDiff, fakePage, fakeReport, fakeSnapshot } from '../cli/fake-data.js';

vi.mock('../../src/crawler/crawl.js', () => ({ crawlSite: vi.fn() }));
vi.mock('../../src/audit/audit.js', () => ({ runAudit: vi.fn() }));
vi.mock('../../src/audit/baseline.js', () => ({ toSnapshot: vi.fn(), diffSnapshots: vi.fn(), saveSnapshot: vi.fn(), loadLatestSnapshot: vi.fn(), loadSnapshot: vi.fn() }));
vi.mock('../../src/audit/graph.js', () => ({ buildLinkGraph: vi.fn() }));
vi.mock('../../src/report/render.js', () => ({ renderReport: vi.fn(), renderBaselineDiff: vi.fn() }));
vi.mock('../../src/crawler/robots.js', () => ({ fetchRobots: vi.fn(), isAllowed: vi.fn(), parseRobots: vi.fn() }));
vi.mock('../../src/crawler/sitemap.js', () => ({ fetchSitemaps: vi.fn(), parseSitemap: vi.fn() }));
vi.mock('../../src/crawler/extract.js', () => ({ extractPage: vi.fn() }));
vi.mock('../../src/crawler/render.js', () => ({ createRenderer: vi.fn(), diffRendered: vi.fn() }));
vi.mock('../../src/connectors/google-auth.js', () => ({
  getGoogleAccessToken: vi.fn(),
  authorizeInstalledApp: vi.fn(),
  GSC_READONLY_SCOPE: 'https://www.googleapis.com/auth/webmasters.readonly',
  GSC_WRITE_SCOPE: 'https://www.googleapis.com/auth/webmasters',
}));
vi.mock('../../src/connectors/gsc.js', () => ({ querySearchAnalytics: vi.fn(), listSitemaps: vi.fn(), inspectUrl: vi.fn(), searchConsoleSummary: vi.fn(), submitSitemap: vi.fn() }));
vi.mock('../../src/connectors/psi.js', () => ({ runPageSpeed: vi.fn() }));
vi.mock('../../src/connectors/crux.js', () => ({ queryCrux: vi.fn(), queryCruxHistory: vi.fn() }));
vi.mock('../../src/connectors/bing.js', () => ({ getBingQueryStats: vi.fn(), getBingSubmissionQuota: vi.fn() }));
vi.mock('../../src/connectors/indexnow.js', () => ({ submitIndexNow: vi.fn() }));
vi.mock('../../src/connectors/wikimedia.js', () => ({ wikiPageviews: vi.fn() }));
vi.mock('../../src/keywords/embedder.js', () => ({ createEmbedder: vi.fn() }));
vi.mock('../../src/keywords/cluster.js', () => ({ clusterQueries: vi.fn() }));
vi.mock('../../src/keywords/map.js', () => ({ mapClustersToPages: vi.fn() }));
vi.mock('../../src/keywords/demand.js', () => ({ attachDemand: vi.fn() }));
vi.mock('../../src/keywords/adapters/dataforseo.js', () => ({ dataForSeoAdapter: vi.fn(), DATAFORSEO_COST_NOTE: 'DataForSEO charges per request.' }));
vi.mock('../../src/keywords/adapters/semrush.js', () => ({ semrushAdapter: vi.fn(), SEMRUSH_COST_NOTE: 'Semrush costs units.' }));
vi.mock('../../src/issues/github.js', async (importOriginal) => ({ ...(await importOriginal<object>()), createIssues: vi.fn() }));

const SECRET = 'TOPSECRET-KEY-123';
let dir: string;
let env: Record<string, string | undefined>;

type Rpc = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
interface CallResult {
  structuredContent?: Record<string, unknown>;
  content: { type: string; text: string }[];
  isError?: boolean;
}

async function connect(): Promise<{ request: Rpc; call: (name: string, args?: Record<string, unknown>) => Promise<CallResult> }> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const pending = new Map<number, (m: Record<string, unknown>) => void>();
  clientSide.onmessage = (m: JSONRPCMessage) => {
    const msg = m as Record<string, unknown>;
    if (typeof msg.id === 'number') pending.get(msg.id)?.(msg);
  };
  await createServer({ env }).connect(serverSide);
  await clientSide.start();
  let id = 0;
  const request: Rpc = (method, params = {}) =>
    new Promise((resolve) => {
      const reqId = ++id;
      pending.set(reqId, resolve);
      void clientSide.send({ jsonrpc: '2.0', id: reqId, method, params } as JSONRPCMessage);
    });
  const init = await request('initialize', {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.0.0' },
  });
  expect(init.error, JSON.stringify(init.error)).toBeUndefined();
  await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as JSONRPCMessage);
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<CallResult> => {
    const res = await request('tools/call', { name, arguments: args });
    expect(res.error, JSON.stringify(res.error)).toBeUndefined();
    return res.result as CallResult;
  };
  return { request, call };
}

function okResult(r: CallResult): Record<string, unknown> {
  expect(r.isError ?? false, r.content[0]?.text).toBe(false);
  expect(JSON.parse(r.content[0]?.text ?? '{}')).toEqual(r.structuredContent);
  return r.structuredContent as Record<string, unknown>;
}

const EXPECTED_TOOLS = [
  'seo_version', 'seo_crawl', 'seo_audit', 'seo_findings', 'seo_page', 'seo_render_diff', 'seo_robots', 'seo_sitemap',
  'seo_link_graph', 'seo_baseline', 'seo_report', 'seo_gsc_report', 'seo_gsc_query', 'seo_gsc_inspect_url', 'seo_gsc_sitemaps', 'seo_gsc_sitemap_submit',
  'seo_pagespeed', 'seo_crux', 'seo_bing_queries', 'seo_indexnow', 'seo_keyword_map', 'seo_keyword_demand', 'seo_keyword_volume',
  'seo_issues_draft', 'seo_issues_create',
];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'seo-mcp-'));
  env = { SEO_AGENT_DATA_DIR: dir };
  vi.mocked(crawlSite).mockResolvedValue(fakeCrawl());
  vi.mocked(runAudit).mockReturnValue(fakeReport());
  vi.mocked(renderReport).mockImplementation((_r, f) => `# Report (${f})\n`);
  vi.mocked(toSnapshot).mockReturnValue(fakeSnapshot());
  vi.mocked(getGoogleAccessToken).mockResolvedValue('token');
});

afterEach(async () => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('tools/list', () => {
  it('lists every planned tool with object input and output schemas and annotations', async () => {
    const { request } = await connect();
    const res = await request('tools/list');
    const tools = (res.result as { tools: { name: string; description: string; inputSchema: unknown; outputSchema?: unknown; annotations?: { readOnlyHint?: boolean } }[] }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
    for (const t of tools) {
      expect(t.inputSchema, t.name).toMatchObject({ type: 'object' });
      expect(t.outputSchema, t.name).toMatchObject({ type: 'object' });
      expect(t.description.length, t.name).toBeGreaterThan(30);
      expect(typeof t.annotations?.readOnlyHint, t.name).toBe('boolean');
    }
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.seo_findings?.annotations?.readOnlyHint).toBe(true);
    expect(byName.seo_issues_create?.annotations?.readOnlyHint).toBe(false);
    expect(byName.seo_indexnow?.annotations?.readOnlyHint).toBe(false);
  });
});

describe('tools', () => {
  it('seo_version reports configured sources without secrets', async () => {
    env = { ...env, PSI_API_KEY: SECRET, CRUX_API_KEY: SECRET };
    const { call } = await connect();
    const r = await call('seo_version');
    expect(okResult(r)).toMatchObject({ name: 'seo-agent-toolkit', version: '0.1.0', configured: { psiKey: true, cruxKey: true, gsc: false, bing: false } });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('seo_crawl defaults to 50 pages and refuses more than 1000', async () => {
    const { call } = await connect();
    const out = okResult(await call('seo_crawl', { site: SITE }));
    expect(out).toMatchObject({ pagesFetched: 3, skipped: 1, errors: 1 });
    expect(vi.mocked(crawlSite).mock.calls[0]?.[0].crawl.maxPages).toBe(50);
    const tooMany = await call('seo_crawl', { site: SITE, maxPages: 5000 });
    expect(tooMany.isError).toBe(true);
    expect(crawlSite).toHaveBeenCalledTimes(1);
  });

  it('seo_crawl rejects non-http(s) site URLs without crawling (#8)', async () => {
    const { call } = await connect();
    for (const site of ['file:///etc/passwd', 'ftp://example.com/']) {
      const r = await call('seo_crawl', { site });
      expect(r.isError).toBe(true);
      expect(r.content[0]?.text).not.toMatch(/^INTERNAL/);
    }
    expect(crawlSite).not.toHaveBeenCalled();
  });

  it('seo_audit returns at most 25 findings plus report paths', async () => {
    const { call } = await connect();
    const out = okResult(await call('seo_audit', { site: SITE, failOn: 'warning' }));
    expect((out.topFindings as unknown[]).length).toBe(MAX_INLINE_FINDINGS);
    expect(out.reportPath).toMatch(/reports[\\/]\d{8}T\d{6}Z\.json$/);
    expect(out.markdownPath).toMatch(/\.md$/);
    expect(out.gateFailed).toBe(true);
  });

  it('seo_audit with crawlId reuses the crawl', async () => {
    const { call } = await connect();
    const { crawlId } = okResult(await call('seo_crawl', { site: SITE })) as { crawlId: string };
    vi.mocked(crawlSite).mockClear();
    const out = okResult(await call('seo_audit', { crawlId }));
    expect(out.crawlId).toBe(crawlId);
    expect(crawlSite).not.toHaveBeenCalled();
  });

  it('seo_findings pages through the last report', async () => {
    const { call } = await connect();
    await call('seo_audit', { site: SITE });
    const out = okResult(await call('seo_findings', { ruleId: 'title', limit: 10, offset: 25 }));
    expect(out.total).toBe(30);
    expect((out.findings as unknown[]).length).toBe(5);
    const bad = await call('seo_findings', { limit: 500 });
    expect(bad.isError).toBe(true);
  });

  it('seo_findings without a report is a tool error with a hint', async () => {
    const { call } = await connect();
    const r = await call('seo_findings', {});
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toMatch(/^INVALID_INPUT: No reports found.*\nhint: /s);
  });

  it('seo_page truncates the page and keeps its findings', async () => {
    const page = fakePage('/listings/a');
    vi.mocked(crawlSite).mockResolvedValueOnce({ ...fakeCrawl(), pages: [page] });
    vi.mocked(runPageSpeed).mockResolvedValue({ url: page.url, strategy: 'mobile', lab: { performance: 0.5 }, fetchedAt: 'now' });
    const { call } = await connect();
    const out = okResult(await call('seo_page', { url: page.url, withPerformance: true }));
    expect((out.page as { textSample: string }).textSample.length).toBe(500);
    expect((out.page as { links: unknown[] }).links.length).toBe(50);
    expect(out.performance).toMatchObject({ lab: { performance: 0.5 } });
    const cfg = vi.mocked(crawlSite).mock.calls[0]?.[0];
    expect(cfg?.crawl).toMatchObject({ maxPages: 1, maxDepth: 0, useSitemaps: false });
  });

  it('seo_render_diff reports OPTIONAL_DEP_MISSING when playwright is absent', async () => {
    vi.mocked(createRenderer).mockRejectedValue(new SeoError('OPTIONAL_DEP_MISSING', 'playwright is not installed', { hint: 'seo-agent setup --playwright' }));
    const { call } = await connect();
    const r = await call('seo_render_diff', { urls: [SITE] });
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toBe('OPTIONAL_DEP_MISSING: playwright is not installed\nhint: seo-agent setup --playwright');
  });

  it('seo_render_diff diffs raw vs rendered for allowed URLs', async () => {
    const close = vi.fn(async () => {});
    vi.mocked(createRenderer).mockResolvedValue({ render: async () => ({ html: '<h1>x</h1>', finalUrl: SITE }), close });
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 200, groups: [], sitemaps: [], invalidLines: [] });
    vi.mocked(isAllowed).mockReturnValue(true);
    vi.spyOn(PoliteFetcher.prototype, 'fetch').mockResolvedValue({ requestedUrl: SITE, finalUrl: SITE, status: 200, headers: {}, redirectChain: [], bytes: 1, truncated: false, fetchedAt: 'now', durationMs: 1, body: '<p>' });
    vi.mocked(extractPage).mockReturnValue(fakePage('/'));
    const onlyAfterJs = { h1: ['x'], internalLinks: 0, linkSample: [], jsonLdTypes: [], wordCountRaw: 0, wordCountRendered: 1 };
    vi.mocked(diffRendered).mockReturnValue({ onlyAfterJs, renderedAt: 'now' });
    const { call } = await connect();
    const out = okResult(await call('seo_render_diff', { urls: [SITE] }));
    expect(out.diffs).toEqual([{ url: SITE, onlyAfterJs }]);
    expect(close).toHaveBeenCalled();
    expect(vi.mocked(extractPage).mock.calls[1]?.[0].body).toBe('<h1>x</h1>');
  });

  it('seo_robots tests URLs', async () => {
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 200, groups: [], sitemaps: [`${SITE}sitemap.xml`], invalidLines: [{ line: 3, text: 'x' }] });
    vi.mocked(isAllowed).mockReturnValue(true);
    const { call } = await connect();
    const out = okResult(await call('seo_robots', { site: SITE, testUrls: [`${SITE}a`], userAgent: 'ClaudeBot' }));
    expect(out).toEqual({ status: 200, sitemaps: [`${SITE}sitemap.xml`], groups: 0, invalidLines: 1, results: [{ url: `${SITE}a`, allowed: true }] });
  });

  it('seo_sitemap falls back to /sitemap.xml', async () => {
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 404, groups: [], sitemaps: [], invalidLines: [] });
    vi.mocked(fetchSitemaps).mockResolvedValue({
      files: [{ url: `${SITE}sitemap.xml`, kind: 'urlset', status: 200, entries: 1, errors: ['bad lastmod'] }],
      entries: [{ loc: SITE, source: `${SITE}sitemap.xml` }],
    });
    const { call } = await connect();
    const out = okResult(await call('seo_sitemap', { site: SITE }));
    expect(vi.mocked(fetchSitemaps).mock.calls[0]?.[1]).toEqual(['https://acme-boats.example/sitemap.xml']);
    expect(out).toMatchObject({ totalUrls: 1, sample: [SITE], errors: [`${SITE}sitemap.xml: bad lastmod`] });
  });

  it('seo_link_graph summarises the crawl graph', async () => {
    vi.mocked(buildLinkGraph).mockReturnValue({ nodes: [{ url: `${SITE}listings/a`, depth: 4, inlinks: 0, outlinks: 1 }], orphans: [], maxDepth: 4 });
    const { call } = await connect();
    await call('seo_crawl', { site: SITE });
    const out = okResult(await call('seo_link_graph', { template: 'listing' }));
    expect(out).toMatchObject({ maxDepth: 4, deepPages: [{ url: `${SITE}listings/a`, depth: 4 }] });
  });

  it('seo_baseline saves and diffs', async () => {
    vi.mocked(saveSnapshot).mockResolvedValue(join(dir, 'snapshots', 's.json'));
    vi.mocked(loadLatestSnapshot).mockResolvedValue(fakeSnapshot());
    vi.mocked(diffSnapshots).mockReturnValue(fakeDiff(true));
    const { call } = await connect();
    await call('seo_audit', { site: SITE });
    expect(okResult(await call('seo_baseline', { mode: 'save' }))).toEqual({ mode: 'save', snapshotPath: join(dir, 'snapshots', 's.json') });
    const diff = okResult(await call('seo_baseline', { mode: 'diff' }));
    expect(diff).toMatchObject({ mode: 'diff', diff: { failed: true, regressions: [{ kind: 'lost-title' }] } });
  });

  it('seo_baseline diff against a snapshot id uses loadSnapshot', async () => {
    vi.mocked(loadSnapshot).mockResolvedValue(fakeSnapshot());
    vi.mocked(diffSnapshots).mockReturnValue(fakeDiff(false));
    const { call } = await connect();
    await call('seo_audit', { site: SITE });
    expect(okResult(await call('seo_baseline', { mode: 'diff', against: '20261129T100000Z' }))).toMatchObject({ diff: { failed: false } });
    expect(vi.mocked(loadSnapshot).mock.calls[0]).toEqual([dir, '20261129T100000Z']);
    expect(loadLatestSnapshot).not.toHaveBeenCalled();
  });

  it('seo_robots aiCrawlers tests the AI crawler tokens', async () => {
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 200, groups: [], sitemaps: [], invalidLines: [] });
    vi.mocked(isAllowed).mockReturnValue(true);
    const out = okResult(await (await connect()).call('seo_robots', { site: SITE, aiCrawlerTokens: ['ClaudeBot'] }));
    expect(out.aiCrawlers).toEqual([expect.objectContaining({ token: 'ClaudeBot', vendor: 'Anthropic', allowed: [{ url: 'https://acme-boats.example/', allowed: true }] })]);
  });

  it('seo_report returns a preview of the Markdown report', async () => {
    const { call } = await connect();
    await call('seo_audit', { site: SITE });
    const out = okResult(await call('seo_report', { format: 'md' }));
    expect(out.preview).toBe('# Report (md)\n');
    expect(out.path).toMatch(/\.md$/);
    expect(out.truncated).toBe(false);
  });

  it('seo_gsc_report needs GSC env; with it, adds previous-period totals', async () => {
    let r = await (await connect()).call('seo_gsc_report', {});
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toContain('CONFIG_MISSING');

    env = { ...env, GOOGLE_APPLICATION_CREDENTIALS: join(dir, 'sa.json'), GSC_SITE_URL: 'sc-domain:acme-boats.example' };
    vi.mocked(searchConsoleSummary).mockResolvedValue({
      siteUrl: 'sc-domain:acme-boats.example',
      startDate: '2026-11-01',
      endDate: '2026-11-28',
      totals: { clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
      topQueries: [],
      topPages: [],
      sitemaps: [],
    });
    vi.mocked(querySearchAnalytics).mockResolvedValue([{ keys: [], clicks: 5, impressions: 50, ctr: 0.1, position: 6 }]);
    r = await (await connect()).call('seo_gsc_report', { days: 28 });
    const out = okResult(r);
    expect(out.previous).toEqual({ startDate: '2026-10-04', endDate: '2026-10-31', clicks: 5, impressions: 50, ctr: 0.1, position: 6 });
    expect(vi.mocked(querySearchAnalytics).mock.calls[0]?.[0]).toMatchObject({ siteUrl: 'sc-domain:acme-boats.example', startDate: '2026-10-04', endDate: '2026-10-31' });
  });

  it('seo_gsc_query caps rows at 500', async () => {
    env = { ...env, GOOGLE_APPLICATION_CREDENTIALS: 'sa.json', GSC_SITE_URL: SITE };
    vi.mocked(querySearchAnalytics).mockResolvedValue(Array.from({ length: 600 }, (_, i) => ({ keys: [`q${i}`], clicks: 1, impressions: 1, ctr: 1, position: 1 })));
    const out = okResult(await (await connect()).call('seo_gsc_query', { startDate: '2026-11-01', endDate: '2026-11-28', dimensions: ['query'] }));
    expect((out.rows as unknown[]).length).toBe(500);
    expect(out.truncated).toBe(true);
  });

  it('seo_gsc_inspect_url and seo_gsc_sitemaps call the connector with the property', async () => {
    env = { ...env, GOOGLE_APPLICATION_CREDENTIALS: 'sa.json', GSC_SITE_URL: SITE };
    vi.mocked(inspectUrl).mockResolvedValue({ url: `${SITE}a`, verdict: 'PASS', coverageState: 'Submitted and indexed' });
    vi.mocked(listSitemaps).mockResolvedValue([{ path: `${SITE}sitemap.xml`, isPending: false, isSitemapsIndex: false, warnings: 0, errors: 0, submitted: 3 }]);
    const { call } = await connect();
    expect(okResult(await call('seo_gsc_inspect_url', { url: `${SITE}a` }))).toMatchObject({ verdict: 'PASS' });
    expect(vi.mocked(inspectUrl).mock.calls[0]?.slice(0, 2)).toEqual([SITE, `${SITE}a`]);
    expect(okResult(await call('seo_gsc_sitemaps'))).toMatchObject({ sitemaps: [{ submitted: 3 }] });
  });

  it('seo_pagespeed passes the key but never returns it', async () => {
    env = { ...env, PSI_API_KEY: SECRET };
    vi.mocked(runPageSpeed).mockResolvedValue({ url: SITE, strategy: 'mobile', lab: { lcpMs: 2000 }, fetchedAt: 'now' });
    const r = await (await connect()).call('seo_pagespeed', { url: SITE });
    expect(okResult(r)).toMatchObject({ lab: { lcpMs: 2000 } });
    expect(vi.mocked(runPageSpeed).mock.calls[0]?.[1].apiKey).toBe(SECRET);
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('seo_pagespeed connector errors are redacted', async () => {
    env = { ...env, PSI_API_KEY: SECRET };
    vi.mocked(runPageSpeed).mockRejectedValue(new SeoError('HTTP', `GET https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=x&key=${SECRET} returned 500`));
    const r = await (await connect()).call('seo_pagespeed', { url: SITE });
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toContain('key=REDACTED');
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('seo_crux needs a key and returns null with a note when CrUX has no data', async () => {
    let r = await (await connect()).call('seo_crux', { origin: 'https://acme-boats.example' });
    expect(r.isError).toBe(true);
    env = { ...env, CRUX_API_KEY: SECRET };
    vi.mocked(queryCrux).mockResolvedValue(null);
    r = await (await connect()).call('seo_crux', { origin: 'https://acme-boats.example', formFactor: 'PHONE' });
    expect(okResult(r)).toEqual({ record: null, note: expect.stringContaining('no data') });
    expect(vi.mocked(queryCrux).mock.calls[0]?.[0]).toEqual({ origin: 'https://acme-boats.example', url: undefined, formFactor: 'PHONE' });
  });

  it('seo_crux history: true uses the CrUX History API', async () => {
    env = { ...env, CRUX_API_KEY: SECRET };
    const history = { key: { origin: 'https://acme-boats.example' }, periods: [{ firstDate: '2026-10-01', lastDate: '2026-10-28' }], p75: { largest_contentful_paint: [2100] } };
    vi.mocked(queryCruxHistory).mockResolvedValue(history);
    const r = await (await connect()).call('seo_crux', { origin: 'https://acme-boats.example', history: true, periods: 10 });
    expect(okResult(r)).toEqual({ history });
    expect(vi.mocked(queryCruxHistory).mock.calls[0]?.[0]).toMatchObject({ origin: 'https://acme-boats.example', collectionPeriodCount: 10 });
    expect(queryCrux).not.toHaveBeenCalled();
  });

  it('seo_gsc_sitemap_submit is a dry-run unless submit is true and asks for the write scope', async () => {
    env = { ...env, GOOGLE_APPLICATION_CREDENTIALS: 'sa.json', GSC_SITE_URL: SITE };
    vi.mocked(submitSitemap).mockImplementation(async (_site, feed, _auth, o) => ({ dryRun: !o.submit, method: 'PUT', url: `x/${encodeURIComponent(feed)}`, ...(o.submit ? { status: 200 } : {}) }));
    const { call } = await connect();
    expect(okResult(await call('seo_gsc_sitemap_submit', { sitemapUrl: `${SITE}sitemap.xml` }))).toMatchObject({ dryRun: true });
    expect(okResult(await call('seo_gsc_sitemap_submit', { sitemapUrl: `${SITE}sitemap.xml`, submit: true }))).toMatchObject({ dryRun: false, status: 200 });
    expect(vi.mocked(submitSitemap).mock.calls.map((c) => c[3].submit)).toEqual([false, true]);
    await vi.mocked(submitSitemap).mock.calls[1]?.[2].token();
    expect(vi.mocked(getGoogleAccessToken).mock.calls.at(-1)?.[1]).toEqual(['https://www.googleapis.com/auth/webmasters']);
  });

  it('seo_bing_queries uses BING_SITE_URL', async () => {
    env = { ...env, BING_WEBMASTER_API_KEY: SECRET, BING_SITE_URL: SITE };
    vi.mocked(getBingQueryStats).mockResolvedValue([{ query: 'kayak', date: '2026-11-01', clicks: 1, impressions: 10, avgClickPosition: 3, avgImpressionPosition: 4 }]);
    const r = await (await connect()).call('seo_bing_queries');
    expect(okResult(r)).toMatchObject({ rows: [{ query: 'kayak' }] });
    expect(vi.mocked(getBingQueryStats).mock.calls[0]?.slice(0, 2)).toEqual([SITE, SECRET]);
  });

  it('seo_indexnow is a dry-run unless submit is true', async () => {
    env = { ...env, INDEXNOW_KEY: 'abcdef12' };
    vi.mocked(submitIndexNow).mockImplementation(async (req, o) => ({ dryRun: !o.submit, endpoint: o.endpoint, request: req }));
    const { call } = await connect();
    expect(okResult(await call('seo_indexnow', { urls: [`${SITE}a`] }))).toMatchObject({ dryRun: true, request: { host: 'acme-boats.example' } });
    expect(okResult(await call('seo_indexnow', { urls: [`${SITE}a`], submit: true }))).toMatchObject({ dryRun: false });
    expect(vi.mocked(submitIndexNow).mock.calls.map((c) => c[1].submit)).toEqual([false, true]);
  });

  it('seo_keyword_map crawls the site when no crawl exists and returns the disclaimer', async () => {
    vi.mocked(createEmbedder).mockResolvedValue({ id: 'fake', dimensions: 2, embed: async () => [] });
    vi.mocked(clusterQueries).mockResolvedValue([{ id: 'c1', label: 'kayak', queries: [{ query: 'kayak', source: 'agent' }], demand: [] }]);
    vi.mocked(attachDemand).mockImplementation((c) => c);
    vi.mocked(mapClustersToPages).mockResolvedValue([{ clusterId: 'c1', status: 'covered', pages: [{ url: SITE, similarity: 0.8 }] }]);
    const out = okResult(await (await connect()).call('seo_keyword_map', { site: SITE, queries: ['kayak', { query: 'kajakas', lang: 'lt', source: 'agent' }] }));
    expect(out.disclaimer).toBe(KEYWORD_DISCLAIMER);
    expect(out.model).toBe('fake');
    expect(crawlSite).toHaveBeenCalledTimes(1);
    expect(vi.mocked(clusterQueries).mock.calls[0]?.[0]).toEqual([
      { query: 'kayak', source: 'user' },
      { query: 'kajakas', lang: 'lt', source: 'agent' },
    ]);
  });

  it('seo_keyword_map without site or crawl is a tool error', async () => {
    const r = await (await connect()).call('seo_keyword_map', { queries: ['kayak'] });
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toContain('No crawls found');
  });

  it('seo_keyword_demand fetches topics one at a time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    vi.mocked(wikiPageviews).mockImplementation(async (o) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return { source: 'wikimedia-pageviews', value: 100, period: `${o.start}..${o.end}`, note: 'topic interest, not search volume', subject: o.article };
    });
    const out = okResult(
      await (await connect()).call('seo_keyword_demand', { topics: [{ lang: 'lt', article: 'Baidarė' }, { lang: 'nl', article: 'Kajak' }], start: '20260901', end: '20261031' }),
    );
    expect((out.hints as unknown[]).length).toBe(2);
    expect(maxInFlight).toBe(1);
    expect(out.disclaimer).toBe(KEYWORD_DISCLAIMER);
  });

  it('seo_keyword_volume refuses without adapter credentials and calls the adapter with them', async () => {
    let r = await (await connect()).call('seo_keyword_volume', { queries: ['a'], location: 'Lithuania', language: 'lt', adapter: 'dataforseo' });
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toContain('DataForSEO is not configured');
    env = { ...env, DATAFORSEO_LOGIN: 'me', DATAFORSEO_PASSWORD: SECRET };
    const volumes = vi.fn(async () => [{ query: 'a', searchVolume: 10, source: 'dataforseo' as const }]);
    vi.mocked(dataForSeoAdapter).mockReturnValue({ name: 'dataforseo', volumes });
    r = await (await connect()).call('seo_keyword_volume', { queries: ['a'], location: 'Lithuania', language: 'lt', adapter: 'dataforseo' });
    expect(okResult(r)).toMatchObject({ volumes: [{ query: 'a', searchVolume: 10 }], costNote: expect.stringContaining('Paid') });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('seo_issues_draft and seo_issues_create (confirm: true required)', async () => {
    const { call } = await connect();
    await call('seo_audit', { site: SITE });
    const drafts = okResult(await call('seo_issues_draft', { maxIssues: 5 })) as { drafts: { draftId: string; findingIds: string[] }[] };
    expect(drafts.drafts).toHaveLength(1);
    expect(drafts.drafts[0]?.findingIds).toHaveLength(30);

    const refused = await call('seo_issues_create', { repo: 'octo/site', confirm: false });
    expect(refused.isError).toBe(true);
    const noConfirm = await call('seo_issues_create', { repo: 'octo/site' });
    expect(noConfirm.isError).toBe(true);
    expect(createIssues).not.toHaveBeenCalled();

    vi.mocked(createIssues).mockResolvedValue({ created: ['https://github.com/octo/site/issues/7'], skipped: [] });
    const out = okResult(await call('seo_issues_create', { repo: 'octo/site', confirm: true, draftIds: [drafts.drafts[0]?.draftId] }));
    expect(out).toEqual({ created: ['https://github.com/octo/site/issues/7'], skipped: [] });
    expect(vi.mocked(createIssues).mock.calls[0]?.[1]).toEqual({ repo: 'octo/site', confirm: true });
  });
});

describe('packaging', () => {
  const root = join(import.meta.dirname, '..', '..');

  it('docs/mcp-tools.md documents every tool (regenerate with scripts/gen-mcp-docs.mjs)', async () => {
    const { readFile } = await import('node:fs/promises');
    const doc = await readFile(join(root, 'docs', 'mcp-tools.md'), 'utf8');
    for (const name of EXPECTED_TOOLS) expect(doc, name).toContain(`| \`${name}\` |`);
  });

  it('.mcp.json passes env through ${VAR} references only, never literal values', async () => {
    const { readFile } = await import('node:fs/promises');
    const m = JSON.parse(await readFile(join(root, '.mcp.json'), 'utf8')) as { mcpServers: { seo: { env: Record<string, string> } } };
    for (const [k, v] of Object.entries(m.mcpServers.seo.env)) expect(v, k).toMatch(/^\$\{[A-Z_]+(:-)?\}/);
  });

  it('SEO_AGENT_CONFIG is used only when the file exists', async () => {
    const { configFileFromEnv } = await import('../../src/mcp/server.js');
    expect(configFileFromEnv({ SEO_AGENT_CONFIG: join(dir, 'missing.json') })).toBeUndefined();
    expect(configFileFromEnv({ SEO_AGENT_CONFIG: join(root, 'package.json') })).toBe(join(root, 'package.json'));
    expect(configFileFromEnv({})).toBeUndefined();
  });
});
