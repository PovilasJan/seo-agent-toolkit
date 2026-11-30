// Owner: Stream C. Runs main(argv) in-process with every stream A/B library call stubbed (vi.mock). No network.
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXIT, buildProgram, main, type CliIO } from '../../src/cli/index.js';
import { SeoError } from '../../src/core/errors.js';
import { crawlSite } from '../../src/crawler/crawl.js';
import { runAudit } from '../../src/audit/audit.js';
import { diffSnapshots, loadLatestSnapshot, saveSnapshot, toSnapshot } from '../../src/audit/baseline.js';
import { buildLinkGraph } from '../../src/audit/graph.js';
import { renderBaselineDiff, renderReport } from '../../src/report/render.js';
import { fetchRobots, isAllowed } from '../../src/crawler/robots.js';
import { runPageSpeed } from '../../src/connectors/psi.js';
import { authorizeInstalledApp } from '../../src/connectors/google-auth.js';
import { submitSitemap } from '../../src/connectors/gsc.js';
import { queryCruxHistory } from '../../src/connectors/crux.js';
import { submitIndexNow } from '../../src/connectors/indexnow.js';
import { createEmbedder } from '../../src/keywords/embedder.js';
import { clusterQueries } from '../../src/keywords/cluster.js';
import { mapClustersToPages } from '../../src/keywords/map.js';
import { attachDemand } from '../../src/keywords/demand.js';
import { createIssues } from '../../src/issues/github.js';
import { KEYWORD_DISCLAIMER } from '../../src/keywords/disclaimer.js';
import { SITE, fakeCrawl, fakeDiff, fakeFinding, fakeReport, fakeSnapshot } from './fake-data.js';

vi.mock('../../src/crawler/crawl.js', () => ({ crawlSite: vi.fn() }));
vi.mock('../../src/audit/audit.js', () => ({ runAudit: vi.fn() }));
vi.mock('../../src/audit/baseline.js', () => ({ toSnapshot: vi.fn(), diffSnapshots: vi.fn(), saveSnapshot: vi.fn(), loadLatestSnapshot: vi.fn(), loadSnapshot: vi.fn() }));
vi.mock('../../src/audit/graph.js', () => ({ buildLinkGraph: vi.fn() }));
vi.mock('../../src/report/render.js', () => ({ renderReport: vi.fn(), renderBaselineDiff: vi.fn() }));
vi.mock('../../src/crawler/robots.js', () => ({ fetchRobots: vi.fn(), isAllowed: vi.fn(), parseRobots: vi.fn() }));
vi.mock('../../src/connectors/psi.js', () => ({ runPageSpeed: vi.fn() }));
vi.mock('../../src/connectors/google-auth.js', () => ({
  getGoogleAccessToken: vi.fn(async () => 'token'),
  authorizeInstalledApp: vi.fn(),
  GSC_READONLY_SCOPE: 'https://www.googleapis.com/auth/webmasters.readonly',
  GSC_WRITE_SCOPE: 'https://www.googleapis.com/auth/webmasters',
}));
vi.mock('../../src/connectors/gsc.js', () => ({ querySearchAnalytics: vi.fn(), listSitemaps: vi.fn(), inspectUrl: vi.fn(), searchConsoleSummary: vi.fn(), submitSitemap: vi.fn() }));
vi.mock('../../src/connectors/crux.js', () => ({ queryCrux: vi.fn(), queryCruxHistory: vi.fn() }));
vi.mock('../../src/connectors/indexnow.js', () => ({ submitIndexNow: vi.fn() }));
vi.mock('../../src/keywords/embedder.js', () => ({ createEmbedder: vi.fn() }));
vi.mock('../../src/keywords/cluster.js', () => ({ clusterQueries: vi.fn() }));
vi.mock('../../src/keywords/map.js', () => ({ mapClustersToPages: vi.fn() }));
vi.mock('../../src/keywords/demand.js', () => ({ attachDemand: vi.fn() }));
vi.mock('../../src/issues/github.js', async (importOriginal) => ({ ...(await importOriginal<object>()), createIssues: vi.fn() }));

let dir: string;
let out: string[];
let err: string[];
let stdinText: string;

function io(env: Record<string, string | undefined> = {}, extra: Partial<CliIO> = {}): CliIO {
  return {
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    isTTY: false,
    readStdin: async () => stdinText,
    env: { SEO_AGENT_DATA_DIR: dir, ...env },
    ...extra,
  };
}
const run = (argv: string[], env?: Record<string, string | undefined>, extra?: Partial<CliIO>) => main(argv, io(env, extra));
const stdoutJson = <T = Record<string, unknown>>(): T => JSON.parse(out.join('')) as T;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'seo-cli-'));
  out = [];
  err = [];
  stdinText = '';
  vi.mocked(crawlSite).mockResolvedValue(fakeCrawl());
  vi.mocked(runAudit).mockReturnValue(fakeReport());
  vi.mocked(renderReport).mockImplementation((_r, f) => `RENDERED ${f}\n`);
  vi.mocked(renderBaselineDiff).mockImplementation((_d, f) => `DIFF ${f}\n`);
  vi.mocked(toSnapshot).mockReturnValue(fakeSnapshot());
});

afterEach(async () => {
  vi.clearAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('program', () => {
  it('registers the planned commands and subcommands', () => {
    const { program } = buildProgram(io());
    const names = program.commands.map((c) => c.name());
    for (const n of ['crawl', 'audit', 'page', 'render-diff', 'robots', 'sitemap', 'links', 'findings', 'report', 'baseline', 'gsc', 'psi', 'crux', 'bing', 'indexnow', 'keywords', 'issues', 'setup', 'mcp']) {
      expect(names).toContain(n);
    }
    const sub = (n: string) => program.commands.find((c) => c.name() === n)?.commands.map((c) => c.name());
    expect(sub('baseline')).toEqual(['save', 'diff']);
    expect(sub('gsc')).toEqual(['report', 'query', 'inspect', 'sitemaps', 'login']);
    expect(program.commands.find((c) => c.name() === 'gsc')?.commands.find((c) => c.name() === 'sitemaps')?.commands.map((c) => c.name())).toEqual(['submit']);
    expect(sub('keywords')).toEqual(['map', 'demand', 'volume']);
    expect(sub('issues')).toEqual(['draft', 'create']);
    expect(sub('bing')).toEqual(['queries']);
  });

  it('--version exits 0 and prints the version', async () => {
    expect(await run(['--version'])).toBe(EXIT.OK);
    expect(out.join('')).toContain('0.1.0');
  });

  it('an unknown option or bad --format value is a usage error (exit 2)', async () => {
    expect(await run(['crawl', '--nope'])).toBe(EXIT.USAGE);
    expect(await run(['crawl', '--site', SITE, '--format', 'xml'])).toBe(EXIT.USAGE);
  });
});

describe('crawl and audit', () => {
  it('crawl saves crawls/<id>.json, prints a JSON summary and announces the limits on stderr', async () => {
    expect(await run(['crawl', '--site', SITE, '--max-pages', '20', '--rate', '0.5'])).toBe(EXIT.OK);
    const res = stdoutJson<{ crawlId: string; pagesFetched: number; skipped: number; errors: number; crawlPath: string }>();
    expect(res).toMatchObject({ pagesFetched: 3, skipped: 1, errors: 1 });
    expect(res.crawlId).toMatch(/^\d{8}T\d{6}Z/);
    expect(JSON.parse(await readFile(res.crawlPath, 'utf8')).site).toBe(SITE);
    const cfg = vi.mocked(crawlSite).mock.calls[0]?.[0];
    expect(cfg?.crawl.maxPages).toBe(20);
    expect(cfg?.crawl.ratePerSecond).toBe(0.5);
    expect(err.join('')).toMatch(/max 20 pages.*0\.5 req\/s.*robots\.txt obeyed/);
  });

  it('--quiet suppresses stderr progress', async () => {
    expect(await run(['crawl', '--site', SITE, '--quiet'])).toBe(EXIT.OK);
    expect(err.join('')).toBe('');
  });

  it('audit prints the AuditReport as JSON and writes reports/<id>.json and .md', async () => {
    expect(await run(['audit', '--site', SITE])).toBe(EXIT.OK);
    expect(stdoutJson().site).toBe(SITE);
    const files = (await readdir(join(dir, 'reports'))).sort();
    expect(files.some((f) => f.endsWith('.json'))).toBe(true);
    expect(files.some((f) => f.endsWith('.md'))).toBe(true);
    expect(vi.mocked(renderReport)).toHaveBeenCalledWith(expect.anything(), 'md');
  });

  it('audit --fail-on warning exits 1 when warnings exist; --fail-on error exits 0 without errors', async () => {
    expect(await run(['audit', '--site', SITE, '--fail-on', 'warning'])).toBe(EXIT.FAILED_GATE);
    expect(await run(['audit', '--site', SITE, '--fail-on', 'error'])).toBe(EXIT.OK);
  });

  it('audit --crawl <id> reuses the saved crawl (no new crawl) and its site', async () => {
    await run(['crawl', '--site', SITE]);
    const { crawlId } = stdoutJson<{ crawlId: string }>();
    vi.mocked(crawlSite).mockClear();
    out = [];
    expect(await run(['audit', '--crawl', crawlId, '--template', 'listing=/listings/*'])).toBe(EXIT.OK);
    expect(crawlSite).not.toHaveBeenCalled();
    const cfg = vi.mocked(runAudit).mock.calls[0]?.[1];
    expect(cfg?.site).toBe(SITE);
    expect(cfg?.templates).toEqual([{ name: 'listing', pattern: '/listings/*' }]);
  });

  it('--format md uses the report renderer; --out writes the file', async () => {
    const file = join(dir, 'report.md');
    expect(await run(['audit', '--site', SITE, '--format', 'md', '--out', file])).toBe(EXIT.OK);
    expect(await readFile(file, 'utf8')).toBe('RENDERED md\n');
    expect(out.join('')).toBe('');
  });

  it('no site configured -> CONFIG_MISSING, exit 2', async () => {
    expect(await run(['crawl'])).toBe(EXIT.USAGE);
    expect(err.join('')).toContain('CONFIG_MISSING');
  });

  it('non-http(s) site URLs are a usage error before anything is fetched (#8)', async () => {
    for (const site of ['file:///C:/Windows/win.ini', 'ftp://example.com/']) {
      err = [];
      expect(await run(['crawl', '--site', site, '--max-pages', '1'])).toBe(EXIT.USAGE);
      expect(err.join('')).toContain('CONFIG_INVALID');
      expect(err.join('')).toContain('http:// or https://');
    }
    expect(crawlSite).not.toHaveBeenCalled();
  });

  it('a stubbed library function -> exit 4; a runtime error -> exit 3 with secrets redacted', async () => {
    vi.mocked(crawlSite).mockRejectedValueOnce(new SeoError('NOT_IMPLEMENTED', 'crawlSite is not implemented yet'));
    expect(await run(['crawl', '--site', SITE])).toBe(EXIT.NOT_IMPLEMENTED);
    vi.mocked(crawlSite).mockRejectedValueOnce(new SeoError('NETWORK', 'GET https://api.example/x?key=SECRET123 failed'));
    expect(await run(['crawl', '--site', SITE])).toBe(EXIT.RUNTIME);
    expect(err.join('')).toContain('key=REDACTED');
    expect(err.join('')).not.toContain('SECRET123');
  });
});

describe('reading saved artifacts', () => {
  beforeEach(async () => {
    await run(['audit', '--site', SITE]);
    out = [];
  });

  it('findings filters and pages', async () => {
    expect(await run(['findings', '--rule', 'title', '--limit', '5', '--offset', '25'])).toBe(EXIT.OK);
    const r = stdoutJson<{ total: number; findings: { id: string }[] }>();
    expect(r.total).toBe(30);
    expect(r.findings.map((f) => f.id)).toEqual(['title.duplicate:0025', 'title.duplicate:0026', 'title.duplicate:0027', 'title.duplicate:0028', 'title.duplicate:0029']);
  });

  it('links summarises the link graph of the latest crawl', async () => {
    vi.mocked(buildLinkGraph).mockReturnValue({
      nodes: [
        { url: `${SITE}deep`, depth: 5, inlinks: 1, outlinks: 0 },
        { url: SITE, depth: 0, inlinks: 9, outlinks: 3 },
      ],
      orphans: [`${SITE}orphan`],
      maxDepth: 5,
    });
    expect(await run(['links', '--limit', '1'])).toBe(EXIT.OK);
    expect(stdoutJson()).toMatchObject({ orphans: [`${SITE}orphan`], maxDepth: 5, deepPages: [{ url: `${SITE}deep`, depth: 5 }], leastLinked: [{ url: `${SITE}deep`, inlinks: 1 }] });
  });

  it('baseline diff exits 1 on regressions, 0 without', async () => {
    vi.mocked(loadLatestSnapshot).mockResolvedValue(fakeSnapshot());
    vi.mocked(diffSnapshots).mockReturnValueOnce(fakeDiff(true));
    expect(await run(['baseline', 'diff'])).toBe(EXIT.FAILED_GATE);
    expect(stdoutJson<{ failed: boolean }>().failed).toBe(true);
    vi.mocked(diffSnapshots).mockReturnValueOnce(fakeDiff(false));
    expect(await run(['baseline', 'diff', '--format', 'table'])).toBe(EXIT.OK);
    expect(out.at(-1)).toBe('DIFF table\n');
  });

  it('baseline diff without a snapshot is a usage error; baseline save calls saveSnapshot', async () => {
    vi.mocked(loadLatestSnapshot).mockResolvedValue(undefined);
    expect(await run(['baseline', 'diff'])).toBe(EXIT.USAGE);
    vi.mocked(saveSnapshot).mockResolvedValue(join(dir, 'snapshots', 'x.json'));
    expect(await run(['baseline', 'save'])).toBe(EXIT.OK);
    expect(saveSnapshot).toHaveBeenCalledWith(dir, fakeSnapshot());
  });

  it('report re-renders the saved report', async () => {
    expect(await run(['report', '--format', 'table'])).toBe(EXIT.OK);
    expect(out.join('')).toBe('RENDERED table\n');
  });
});

describe('data sources', () => {
  it('psi passes the env key to the connector and never prints it', async () => {
    vi.mocked(runPageSpeed).mockResolvedValue({ url: SITE, strategy: 'desktop', lab: { performance: 0.9 }, fetchedAt: 'now' });
    expect(await run(['psi', SITE, '--strategy', 'desktop'], { PSI_API_KEY: 'PSIKEY999' })).toBe(EXIT.OK);
    expect(vi.mocked(runPageSpeed).mock.calls[0]?.[1]).toMatchObject({ strategy: 'desktop', apiKey: 'PSIKEY999' });
    expect(out.join('') + err.join('')).not.toContain('PSIKEY999');
  });

  it('gsc report without credentials -> CONFIG_MISSING, exit 2', async () => {
    expect(await run(['gsc', 'report', '--site', SITE])).toBe(EXIT.USAGE);
    expect(err.join('')).toContain('Search Console is not configured');
  });

  it('gsc login prints the consent URL and asks for the write scope with --write', async () => {
    vi.mocked(authorizeInstalledApp).mockImplementation(async (_c, _s, o) => {
      o.onUrl('https://consent.example/auth');
      return { tokenFile: join(dir, 'google-oauth-token.json') };
    });
    const env = { GOOGLE_APPLICATION_CREDENTIALS: join(dir, 'client.json'), GSC_SITE_URL: 'sc-domain:acme-boats.example' };
    expect(await run(['gsc', 'login', '--write'], env)).toBe(EXIT.OK);
    expect(err.join('')).toContain('https://consent.example/auth');
    expect(vi.mocked(authorizeInstalledApp).mock.calls[0]?.[1]).toEqual(['https://www.googleapis.com/auth/webmasters']);
    expect(stdoutJson()).toMatchObject({ tokenFile: join(dir, 'google-oauth-token.json') });
    expect(await run(['gsc', 'login'])).toBe(EXIT.USAGE);
  });

  it('gsc sitemaps submit is a dry-run unless --submit', async () => {
    vi.mocked(submitSitemap).mockImplementation(async (_site, _feed, _auth, o) => ({ dryRun: !o.submit, method: 'PUT', url: 'u' }));
    const env = { GOOGLE_APPLICATION_CREDENTIALS: 'sa.json', GSC_SITE_URL: SITE };
    expect(await run(['gsc', 'sitemaps', 'submit', `${SITE}sitemap.xml`], env)).toBe(EXIT.OK);
    expect(err.join('')).toContain('dry-run');
    expect(await run(['gsc', 'sitemaps', 'submit', `${SITE}sitemap.xml`, '--submit'], env)).toBe(EXIT.OK);
    expect(vi.mocked(submitSitemap).mock.calls.map((c) => [c[0], c[1], c[3].submit])).toEqual([
      [SITE, `${SITE}sitemap.xml`, false],
      [SITE, `${SITE}sitemap.xml`, true],
    ]);
  });

  it('crux --history calls the History API', async () => {
    vi.mocked(queryCruxHistory).mockResolvedValue(null);
    expect(await run(['crux', '--origin', 'https://acme-boats.example', '--history', '--periods', '5'], { CRUX_API_KEY: 'k' })).toBe(EXIT.OK);
    expect(stdoutJson()).toMatchObject({ history: null });
    expect(vi.mocked(queryCruxHistory).mock.calls[0]?.[0]).toMatchObject({ collectionPeriodCount: 5 });
  });

  it('robots tests URLs with the given UA', async () => {
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 200, groups: [{ userAgents: ['*'], rules: [] }], sitemaps: [], invalidLines: [] });
    vi.mocked(isAllowed).mockReturnValue(false);
    expect(await run(['robots', `${SITE}private`, '--site', SITE, '--ua', 'GPTBot'])).toBe(EXIT.OK);
    expect(stdoutJson()).toMatchObject({ status: 200, groups: 1, results: [{ url: `${SITE}private`, allowed: false }] });
    expect(vi.mocked(isAllowed).mock.calls[0]?.[2]).toBe('GPTBot');
  });

  it('robots --ai tests the default AI crawler tokens against the home page', async () => {
    vi.mocked(fetchRobots).mockResolvedValue({ url: `${SITE}robots.txt`, status: 200, groups: [], sitemaps: [], invalidLines: [] });
    vi.mocked(isAllowed).mockImplementation((_r, _u, ua) => ua !== 'GPTBot');
    expect(await run(['robots', '--site', SITE, '--ai'])).toBe(EXIT.OK);
    const r = stdoutJson<{ aiCrawlers: { token: string; docs: string; allowed: { url: string; allowed: boolean }[] }[] }>();
    expect(r.aiCrawlers.map((a) => a.token)).toContain('ClaudeBot');
    expect(r.aiCrawlers.every((a) => a.docs.startsWith('https://'))).toBe(true);
    expect(r.aiCrawlers.find((a) => a.token === 'GPTBot')?.allowed).toEqual([{ url: 'https://acme-boats.example/', allowed: false }]);
    out = [];
    expect(await run(['robots', '--site', SITE, '--ai-crawlers', 'MyBot,CCBot'])).toBe(EXIT.OK);
    expect(stdoutJson<{ aiCrawlers: { token: string; vendor: string }[] }>().aiCrawlers.map((a) => [a.token, a.vendor])).toEqual([
      ['MyBot', 'custom'],
      ['CCBot', 'Common Crawl'],
    ]);
  });

  it('indexnow is a dry-run unless --submit; reads URLs from stdin with -', async () => {
    vi.mocked(submitIndexNow).mockImplementation(async (req, o) => ({ dryRun: !o.submit, endpoint: o.endpoint, request: req }));
    stdinText = `${SITE}a\n# comment\n${SITE}b\n`;
    expect(await run(['indexnow', '--urls', '-'], { INDEXNOW_KEY: 'abcdef12' })).toBe(EXIT.OK);
    expect(vi.mocked(submitIndexNow).mock.calls[0]?.[1].submit).toBe(false);
    expect(vi.mocked(submitIndexNow).mock.calls[0]?.[0].urlList).toEqual([`${SITE}a`, `${SITE}b`]);
    expect(err.join('')).toContain('dry-run');
    stdinText = `${SITE}a\n`;
    expect(await run(['indexnow', '--urls', '-', '--submit'], { INDEXNOW_KEY: 'abcdef12' })).toBe(EXIT.OK);
    expect(vi.mocked(submitIndexNow).mock.calls[1]?.[1].submit).toBe(true);
  });

  it('indexnow without a key -> exit 2', async () => {
    stdinText = `${SITE}a\n`;
    expect(await run(['indexnow', '--urls', '-'])).toBe(EXIT.USAGE);
  });
});

describe('keywords', () => {
  it('keywords map clusters queries against the latest crawl and always carries the disclaimer', async () => {
    await run(['crawl', '--site', SITE]);
    out = [];
    const file = join(dir, 'q.txt');
    await writeFile(file, 'kayak rental\n# skip\nkajakų nuoma\n', 'utf8');
    vi.mocked(createEmbedder).mockResolvedValue({ id: 'fake', dimensions: 2, embed: async () => [] });
    vi.mocked(clusterQueries).mockResolvedValue([{ id: 'c1', label: 'kayak rental', queries: [{ query: 'kayak rental', source: 'user' }], demand: [] }]);
    vi.mocked(attachDemand).mockImplementation((c) => c);
    vi.mocked(mapClustersToPages).mockResolvedValue([{ clusterId: 'c1', status: 'gap', pages: [] }]);
    expect(await run(['keywords', 'map', '--queries', file, '--lang', 'lt', '--site', SITE])).toBe(EXIT.OK);
    const r = stdoutJson<{ disclaimer: string; matches: unknown[]; reportPath: string }>();
    expect(r.disclaimer).toBe(KEYWORD_DISCLAIMER);
    expect(r.matches).toEqual([{ clusterId: 'c1', status: 'gap', pages: [] }]);
    expect(vi.mocked(clusterQueries).mock.calls[0]?.[0]).toEqual([
      { query: 'kayak rental', source: 'user', lang: 'lt' },
      { query: 'kajakų nuoma', source: 'user', lang: 'lt' },
    ]);
    // only indexable pages are mapped
    expect(vi.mocked(mapClustersToPages).mock.calls[0]?.[1]).toHaveLength(2);
    expect(crawlSite).toHaveBeenCalledTimes(1);
  });

  it('keywords map uses the saved crawl (and its site) when no --site is given (#7)', async () => {
    await run(['crawl', '--site', SITE]);
    out = [];
    const file = join(dir, 'q.txt');
    await writeFile(file, 'kayak rental\n', 'utf8');
    vi.mocked(createEmbedder).mockResolvedValue({ id: 'fake', dimensions: 2, embed: async () => [] });
    vi.mocked(clusterQueries).mockResolvedValue([{ id: 'c1', label: 'kayak rental', queries: [{ query: 'kayak rental', source: 'user' }], demand: [] }]);
    vi.mocked(attachDemand).mockImplementation((c) => c);
    vi.mocked(mapClustersToPages).mockResolvedValue([{ clusterId: 'c1', status: 'gap', pages: [] }]);
    expect(await run(['keywords', 'map', '--queries', file])).toBe(EXIT.OK);
    expect(stdoutJson<{ crawlId: string }>().crawlId).toBeTruthy();
    expect(crawlSite).toHaveBeenCalledTimes(1); // only the explicit crawl above, no new one
    expect(vi.mocked(createEmbedder).mock.calls[0]?.[0].site).toBe(SITE);
  });

  it('keywords map without --site and without a saved crawl is still CONFIG_MISSING (#7)', async () => {
    const file = join(dir, 'q.txt');
    await writeFile(file, 'kayak rental\n', 'utf8');
    expect(await run(['keywords', 'map', '--queries', file])).toBe(EXIT.USAGE);
    expect(err.join('')).toContain('CONFIG_MISSING');
  });

  it('keywords volume refuses without --paid', async () => {
    const file = join(dir, 'q.txt');
    await writeFile(file, 'a\n', 'utf8');
    expect(await run(['keywords', 'volume', '--queries', file, '--location', 'Lithuania', '--language', 'lt', '--adapter', 'dataforseo'])).toBe(EXIT.USAGE);
    expect(err.join('')).toContain('--paid');
  });
});

describe('issues', () => {
  beforeEach(async () => {
    vi.mocked(runAudit).mockReturnValue(fakeReport([fakeFinding(1), fakeFinding(2, { ruleId: 'h1.missing', id: 'h1.missing:1', severity: 'error' })]));
    await run(['audit', '--site', SITE]);
    out = [];
  });

  it('draft writes drafts with stable ids; create needs --yes and passes confirm', async () => {
    expect(await run(['issues', 'draft'])).toBe(EXIT.OK);
    const { drafts } = stdoutJson<{ drafts: { draftId: string; title: string }[] }>();
    expect(drafts).toHaveLength(2);
    expect(drafts[0]?.title).toContain('h1.missing');

    expect(await run(['issues', 'create', '--repo', 'octo/site'])).toBe(EXIT.USAGE);
    expect(createIssues).not.toHaveBeenCalled();

    vi.mocked(createIssues).mockResolvedValue({ created: ['https://github.com/octo/site/issues/1'], skipped: [] });
    out = [];
    expect(await run(['issues', 'create', '--repo', 'octo/site', '--yes', '--draft', drafts[1]?.draftId as string])).toBe(EXIT.OK);
    const [sent, opts] = vi.mocked(createIssues).mock.calls[0] ?? [];
    expect(opts).toEqual({ repo: 'octo/site', confirm: true });
    expect(sent).toHaveLength(1);
    expect(sent?.[0]?.findingIds).toEqual(['title.duplicate:0001']);
    expect(stdoutJson()).toEqual({ created: ['https://github.com/octo/site/issues/1'], skipped: [] });
  });

  it('create with an unknown draft id is a usage error', async () => {
    await run(['issues', 'draft']);
    expect(await run(['issues', 'create', '--repo', 'octo/site', '--yes', '--draft', 'nope'])).toBe(EXIT.USAGE);
  });
});

describe('setup', () => {
  /** A step runner that "installs" fake packages the way npm would: node_modules/<name> in the step's cwd. */
  const fakeInstaller = (names: string[]) =>
    vi.fn(async (step: { cmd: string; cwd: string }) => {
      if (step.cmd !== 'npm') return 0;
      for (const name of names) {
        const pkgDir = join(step.cwd, 'node_modules', ...name.split('/'));
        await mkdir(pkgDir, { recursive: true });
        await writeFile(join(pkgDir, 'package.json'), JSON.stringify({ name, version: '9.9.9', type: 'module', exports: './index.js' }), 'utf8');
        await writeFile(join(pkgDir, 'index.js'), `export const marker = ${JSON.stringify(name)};\n`, 'utf8');
      }
      return 0;
    });

  it('prints the plan without --yes; installs into the extras folder, not the package root (#4)', async () => {
    const extras = join(dir, 'extras');
    const env = { SEO_AGENT_EXTRAS_DIR: extras };
    const runner = fakeInstaller(['@huggingface/transformers', 'playwright']);
    expect(await run(['setup', '--embeddings', '--playwright'], env, { setupRunner: runner })).toBe(EXIT.OK);
    expect(runner).not.toHaveBeenCalled();
    const plan = stdoutJson<{ dryRun: boolean; extrasDir: string; steps: { command: string; cwd: string }[] }>();
    expect(plan.dryRun).toBe(true);
    expect(plan.extrasDir).toBe(extras);
    expect(plan.steps.map((s) => s.command)).toEqual([
      'npm install --no-audit --no-fund @huggingface/transformers@^4.3.2 playwright@^1.65.0',
      'npx playwright install chromium',
    ]);
    expect(plan.steps.every((s) => s.cwd === extras)).toBe(true);
    expect(plan.steps[0]?.command).not.toContain('--no-save');

    out = [];
    expect(await run(['setup', '--embeddings', '--playwright', '--yes'], env, { setupRunner: runner })).toBe(EXIT.OK);
    expect(runner).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(join(extras, 'package.json'), 'utf8'))).toMatchObject({ private: true });
    const r = stdoutJson<{ extrasDir: string; installed: { name: string; version: string; resolved: string }[] }>();
    expect(r.installed.map((p) => [p.name, p.version])).toEqual([
      ['@huggingface/transformers', '9.9.9'],
      ['playwright', '9.9.9'],
    ]);
    expect(r.installed.every((p) => p.resolved.startsWith('file:'))).toBe(true);
    // ...and the library loader finds them there
    const { importOptional } = await import('../../src/core/optional.js');
    const notFound = Object.assign(new Error('nope'), { code: 'ERR_MODULE_NOT_FOUND' });
    const mod = await importOptional<{ marker: string }>('playwright', { extrasDir: extras, missing: { message: 'm', hint: 'h' }, bareImport: async () => Promise.reject(notFound) });
    expect(mod.marker).toBe('playwright');
  });

  it('npm exiting 0 without placing the package is a failure, not "Setup done" (#4 regression)', async () => {
    const env = { SEO_AGENT_EXTRAS_DIR: join(dir, 'extras') };
    expect(await run(['setup', '--embeddings', '--yes'], env, { setupRunner: async () => 0 })).toBe(EXIT.RUNTIME);
    expect(err.join('')).toContain('OPTIONAL_DEP_MISSING');
    expect(err.join('')).toContain('@huggingface/transformers does not resolve');
    expect(out.join('')).toBe('');
  });

  it('a failing step exits 3; no choice is a usage error', async () => {
    expect(await run(['setup', '--playwright', '--yes'], { SEO_AGENT_EXTRAS_DIR: join(dir, 'extras') }, { setupRunner: async () => 1 })).toBe(EXIT.RUNTIME);
    expect(await run(['setup'])).toBe(EXIT.USAGE);
  });
});

describe('process exit (#5)', () => {
  it('sets process.exitCode and never calls exit() directly; the safety timer does not keep the process alive', async () => {
    const { finishCli } = await import('../../src/cli/index.js');
    vi.useFakeTimers();
    try {
      const proc = { exitCode: undefined as number | string | null | undefined, exit: vi.fn() as unknown as (code?: number) => never };
      finishCli(3, 'psi', proc);
      expect(proc.exitCode).toBe(3);
      expect(proc.exit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(29_000);
      expect(proc.exit).not.toHaveBeenCalled();
      const mcp = { exitCode: undefined as number | string | null | undefined, exit: vi.fn() as unknown as (code?: number) => never };
      finishCli(0, 'mcp', mcp);
      expect(mcp.exitCode).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the CLI source has no unconditional process.exit()', async () => {
    const src = await readFile(join(import.meta.dirname, '..', '..', 'src', 'cli', 'index.ts'), 'utf8');
    const calls = src.split('\n').filter((l) => /process\.exit\(/.test(l) && !l.trim().startsWith('//') && !l.trim().startsWith('*'));
    expect(calls).toEqual([]);
  });
});

describe('mcp', () => {
  it('starts the MCP server', async () => {
    const startMcp = vi.fn(async () => {});
    expect(await run(['mcp'], {}, { startMcp })).toBe(EXIT.OK);
    expect(startMcp).toHaveBeenCalledOnce();
  });
});
