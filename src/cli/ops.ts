// Owner: Stream C. Operations shared by the CLI commands and the MCP tools. Each one calls the library
// functions from streams A and B through their contract signatures and keeps artifacts in the data dir.
import { readFile } from 'node:fs/promises';
import { loadConfig } from '../core/config.js';
import { SeoError } from '../core/errors.js';
import { PoliteFetcher, redact } from '../core/http.js';
import { matchesPattern } from '../core/url.js';
import { runAudit } from '../audit/audit.js';
import { diffSnapshots, loadLatestSnapshot, loadSnapshot, saveSnapshot, toSnapshot } from '../audit/baseline.js';
import { buildLinkGraph } from '../audit/graph.js';
import { crawlSite } from '../crawler/crawl.js';
import { extractPage } from '../crawler/extract.js';
import { createRenderer, diffRendered } from '../crawler/render.js';
import { fetchRobots, isAllowed } from '../crawler/robots.js';
import { fetchSitemaps } from '../crawler/sitemap.js';
import { renderReport } from '../report/render.js';
import { GSC_READONLY_SCOPE, GSC_WRITE_SCOPE, authorizeInstalledApp, getGoogleAccessToken } from '../connectors/google-auth.js';
import { inspectUrl, listSitemaps, querySearchAnalytics, searchConsoleSummary, submitSitemap, type GoogleAuth, type SitemapSubmitResult } from '../connectors/gsc.js';
import { runPageSpeed } from '../connectors/psi.js';
import { queryCrux, queryCruxHistory, type CruxHistory } from '../connectors/crux.js';
import { getBingQueryStats } from '../connectors/bing.js';
import { submitIndexNow } from '../connectors/indexnow.js';
import { wikiPageviews } from '../connectors/wikimedia.js';
import { createEmbedder } from '../keywords/embedder.js';
import { buildKeywordMap } from '../keywords/keyword-map.js';
import { KEYWORD_DISCLAIMER } from '../keywords/disclaimer.js';
import { DATAFORSEO_COST_NOTE, dataForSeoAdapter } from '../keywords/adapters/dataforseo.js';
import { SEMRUSH_COST_NOTE, semrushAdapter } from '../keywords/adapters/semrush.js';
import { createIssues, draftId, draftIssues } from '../issues/github.js';
import type {
  AuditReport,
  BaselineDiff,
  BingQueryStat,
  CrawlResult,
  CruxFormFactor,
  CruxRecord,
  DemandHint,
  Finding,
  FindingCategory,
  GscDimension,
  GscFilter,
  GscSitemapStatus,
  IndexNowResult,
  IssueDraft,
  KeywordCandidate,
  KeywordMapResult,
  KeywordVolume,
  PageData,
  PerformanceSummary,
  PsiStrategy,
  RenderMode,
  SearchAnalyticsQuery,
  SearchAnalyticsRow,
  SearchConsoleSummary,
  SeoConfig,
  Severity,
  SitemapFile,
  TemplateDef,
  UrlInspection,
} from '../types.js';
import { listIds, loadCrawl, loadJsonArtifact, loadReport, saveCrawl, saveJsonArtifact, saveReport } from './store.js';
import { aiCrawlerList } from './ai-crawlers.js';

/** Overrides accepted from CLI flags / MCP args; merged over the config file and env (core/config precedence). */
export interface ConfigOverrides {
  site?: string;
  userAgent?: string;
  maxPages?: number;
  maxDepth?: number;
  rate?: number;
  render?: RenderMode;
  include?: string[];
  exclude?: string[];
  templates?: TemplateDef[];
}

export async function resolveConfig(o: ConfigOverrides = {}, file?: string, env: Record<string, string | undefined> = process.env): Promise<SeoConfig> {
  const crawl: Record<string, unknown> = {};
  if (o.maxPages !== undefined) crawl.maxPages = o.maxPages;
  if (o.maxDepth !== undefined) crawl.maxDepth = o.maxDepth;
  if (o.rate !== undefined) crawl.ratePerSecond = o.rate;
  if (o.render !== undefined) crawl.render = o.render;
  if (o.include !== undefined) crawl.include = o.include;
  if (o.exclude !== undefined) crawl.exclude = o.exclude;
  const overrides: Record<string, unknown> = {};
  if (o.site) overrides.site = o.site;
  if (o.userAgent) overrides.userAgent = o.userAgent;
  if (Object.keys(crawl).length > 0) overrides.crawl = crawl;
  if (o.templates !== undefined) overrides.templates = o.templates;
  return loadConfig({ file, env, overrides });
}

/** Loads config when a site is known, else only what's needed to read artifacts (data dir from env). */
export async function resolveDataDir(file?: string, env: Record<string, string | undefined> = process.env): Promise<string> {
  try {
    return (await loadConfig({ file, env, overrides: { site: 'https://example.invalid/' } })).dataDir;
  } catch {
    return env.SEO_AGENT_DATA_DIR || '.seo-agent';
  }
}

export function fetcherFor(config: SeoConfig): PoliteFetcher {
  return new PoliteFetcher({
    userAgent: config.userAgent,
    ratePerSecond: config.crawl.ratePerSecond,
    timeoutMs: config.crawl.timeoutMs,
    maxBytes: config.crawl.maxBytes,
  });
}

function origin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    throw new SeoError('INVALID_INPUT', `Not an absolute URL: ${url}`);
  }
}

// ---------------------------------------------------------------------------
// Crawl / audit / page
// ---------------------------------------------------------------------------

export interface CrawlOutcome {
  crawlId: string;
  crawlPath: string;
  crawl: CrawlResult;
}

export async function doCrawl(config: SeoConfig, onProgress?: (e: { fetched: number; queued: number; url: string }) => void): Promise<CrawlOutcome> {
  const crawl = await crawlSite(config, onProgress ? { onProgress } : {});
  const { id, path } = await saveCrawl(config.dataDir, crawl);
  return { crawlId: id, crawlPath: path, crawl };
}

export function crawlSummary(o: CrawlOutcome): { crawlId: string; pagesFetched: number; skipped: number; errors: number; durationMs: number; crawlPath: string } {
  return {
    crawlId: o.crawlId,
    pagesFetched: o.crawl.pages.length,
    skipped: o.crawl.skipped.length,
    errors: o.crawl.stats.errors,
    durationMs: o.crawl.stats.durationMs,
    crawlPath: o.crawlPath,
  };
}

export type FailOn = 'error' | 'warning';

export function gateFailed(report: AuditReport, failOn?: FailOn): boolean {
  if (!failOn) return false;
  const f = report.summary.findings;
  return failOn === 'error' ? f.error > 0 : f.error + f.warning > 0;
}

export interface AuditOutcome {
  crawlId: string;
  crawl: CrawlResult;
  report: AuditReport;
  reportPath: string;
  markdownPath?: string;
  gateFailed: boolean;
}

/** Crawls (or loads crawlId), runs every rule, saves reports/<id>.json and .md. */
export async function doAudit(
  config: SeoConfig,
  opts: { crawlId?: string; failOn?: FailOn; onProgress?: (e: { fetched: number; queued: number; url: string }) => void } = {},
): Promise<AuditOutcome> {
  let crawlId: string;
  let crawl: CrawlResult;
  if (opts.crawlId) {
    ({ id: crawlId, crawl } = await loadCrawl(config.dataDir, opts.crawlId));
  } else {
    ({ crawlId, crawl } = await doCrawl(config, opts.onProgress));
  }
  const report = runAudit(crawl, config);
  const saved = await saveReport(config.dataDir, crawlId, report, renderReport(report, 'md'));
  return { crawlId, crawl, report, ...saved, gateFailed: gateFailed(report, opts.failOn) };
}

export interface PageOutcome {
  page: PageData;
  findings: Finding[];
  performance?: PerformanceSummary;
  performanceError?: string;
}

/** Single-URL on-page check: crawl exactly that URL (robots still apply), run the rules, keep its findings. */
export async function doPage(
  config: SeoConfig,
  url: string,
  opts: { render?: boolean; withPerformance?: boolean; strategy?: PsiStrategy } = {},
): Promise<PageOutcome> {
  origin(url);
  const single: SeoConfig = {
    ...config,
    site: url,
    crawl: { ...config.crawl, maxPages: 1, maxDepth: 0, useSitemaps: false, hostVariants: [], render: opts.render ? 'always' : 'off' },
  };
  const crawl = await crawlSite(single);
  const page = crawl.pages[0];
  if (!page) {
    const why = crawl.skipped.find((s) => s.url === url)?.reason;
    throw new SeoError(why === 'robots' ? 'ROBOTS_DISALLOWED' : 'HTTP', `Could not fetch ${url}${why ? ` (skipped: ${why})` : ''}`);
  }
  const report = runAudit(crawl, single);
  const findings = report.findings.filter((f) => f.url === undefined || f.url === page.url || f.url === page.finalUrl);
  const out: PageOutcome = { page, findings };
  if (opts.withPerformance) {
    try {
      out.performance = await runPageSpeed(url, { strategy: opts.strategy ?? 'mobile', apiKey: config.google.psiApiKey, userAgent: config.userAgent });
    } catch (e) {
      out.performanceError = errorText(e);
    }
  }
  return out;
}

/** Trims a PageData for agent output: textSample and link/image lists are capped. */
export function compactPage(page: PageData, maxList = 50): PageData {
  return {
    ...page,
    textSample: page.textSample.slice(0, 500),
    links: page.links.slice(0, maxList),
    images: page.images.slice(0, maxList),
    jsonLd: page.jsonLd.map((b) => ({ ...b, raw: b.raw.slice(0, 500) })),
  };
}

export async function doRenderDiff(config: SeoConfig, urls: string[]): Promise<{ url: string; onlyAfterJs: NonNullable<PageData['rendered']>['onlyAfterJs'] }[]> {
  const fetcher = fetcherFor(config);
  const renderer = await createRenderer({ userAgent: config.userAgent, timeoutMs: config.crawl.timeoutMs });
  const robotsByOrigin = new Map<string, Awaited<ReturnType<typeof fetchRobots>>>();
  const out: { url: string; onlyAfterJs: NonNullable<PageData['rendered']>['onlyAfterJs'] }[] = [];
  try {
    for (const url of urls) {
      const o = origin(url);
      let robots = robotsByOrigin.get(o);
      if (!robots) {
        robots = await fetchRobots(fetcher, o);
        robotsByOrigin.set(o, robots);
      }
      if (!isAllowed(robots, url, config.userAgent)) {
        throw new SeoError('ROBOTS_DISALLOWED', `robots.txt disallows ${url} for this user agent`);
      }
      const raw = await fetcher.fetch(url);
      const ctx = { site: o + '/', depth: 0, inSitemap: false };
      const rawPage = extractPage(raw, ctx);
      const rendered = await renderer.render(url);
      const renderedPage = extractPage({ ...raw, finalUrl: rendered.finalUrl, body: rendered.html, bytes: rendered.html.length, truncated: false }, ctx);
      out.push({ url, onlyAfterJs: diffRendered(rawPage, renderedPage).onlyAfterJs });
    }
  } finally {
    await renderer.close();
  }
  return out;
}

export async function doRobots(
  config: SeoConfig,
  site: string,
  testUrls: string[] = [],
  userAgent?: string,
  ai?: { enabled: boolean; tokens?: string[] },
): Promise<{
  status: number;
  sitemaps: string[];
  groups: number;
  invalidLines: number;
  results: { url: string; allowed: boolean }[];
  aiCrawlers?: { token: string; vendor: string; purpose: string; docs: string; allowed: { url: string; allowed: boolean }[] }[];
}> {
  const o = origin(site);
  const robots = await fetchRobots(fetcherFor(config), o);
  const ua = userAgent ?? config.userAgent;
  const out = {
    status: robots.status,
    sitemaps: robots.sitemaps,
    groups: robots.groups.length,
    invalidLines: robots.invalidLines.length,
    results: testUrls.map((url) => ({ url, allowed: isAllowed(robots, url, ua) })),
  };
  if (!ai?.enabled) return out;
  // AI crawlers are tested against the given URLs, or the home page when none are given.
  const urls = testUrls.length > 0 ? testUrls : [`${o}/`];
  return {
    ...out,
    aiCrawlers: aiCrawlerList(ai.tokens).map((c) => ({ ...c, allowed: urls.map((url) => ({ url, allowed: isAllowed(robots, url, c.token) })) })),
  };
}

export async function doSitemap(
  config: SeoConfig,
  opts: { site?: string; sitemapUrl?: string },
): Promise<{ files: SitemapFile[]; totalUrls: number; sample: string[]; errors: string[] }> {
  const fetcher = fetcherFor(config);
  let urls: string[];
  if (opts.sitemapUrl) {
    origin(opts.sitemapUrl);
    urls = [opts.sitemapUrl];
  } else {
    const o = origin(opts.site ?? config.site);
    const robots = await fetchRobots(fetcher, o);
    urls = robots.sitemaps.length > 0 ? robots.sitemaps : [`${o}/sitemap.xml`];
  }
  const { files, entries } = await fetchSitemaps(fetcher, urls, 50_000);
  return {
    files,
    totalUrls: entries.length,
    sample: entries.slice(0, 20).map((e) => e.loc),
    errors: files.flatMap((f) => f.errors.map((err) => `${f.url}: ${err}`)),
  };
}

export async function doLinks(
  dataDir: string,
  opts: { crawlId?: string; template?: string; limit?: number } = {},
): Promise<{ crawlId: string; orphans: string[]; maxDepth: number; deepPages: { url: string; depth: number }[]; leastLinked: { url: string; inlinks: number }[] }> {
  const { id, crawl } = await loadCrawl(dataDir, opts.crawlId);
  const graph = buildLinkGraph(crawl);
  const limit = opts.limit ?? 25;
  let keep: (url: string) => boolean = () => true;
  if (opts.template) {
    const t = opts.template;
    const inTemplate = new Set(crawl.pages.filter((p) => p.template === t).map((p) => p.url));
    keep = (url) => inTemplate.has(url) || (t.startsWith('/') && safePathMatch(url, t));
  }
  const nodes = graph.nodes.filter((n) => keep(n.url));
  return {
    crawlId: id,
    orphans: graph.orphans.filter(keep).slice(0, limit),
    maxDepth: graph.maxDepth,
    deepPages: nodes
      .filter((n): n is typeof n & { depth: number } => n.depth !== null && n.depth > 3)
      .sort((a, b) => b.depth - a.depth || (a.url < b.url ? -1 : 1))
      .slice(0, limit)
      .map((n) => ({ url: n.url, depth: n.depth })),
    leastLinked: [...nodes]
      .sort((a, b) => a.inlinks - b.inlinks || (a.url < b.url ? -1 : 1))
      .slice(0, limit)
      .map((n) => ({ url: n.url, inlinks: n.inlinks })),
  };
}

function safePathMatch(url: string, pattern: string): boolean {
  try {
    return matchesPattern(new URL(url).pathname, pattern);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Findings / report / baseline
// ---------------------------------------------------------------------------

export interface FindingFilter {
  crawlId?: string;
  ruleId?: string;
  severity?: Severity;
  category?: FindingCategory;
  template?: string;
  url?: string;
  limit?: number;
  offset?: number;
}

export async function doFindings(dataDir: string, f: FindingFilter): Promise<{ crawlId: string; total: number; findings: Finding[] }> {
  const { id, report } = await loadReport(dataDir, f.crawlId);
  const matched = report.findings.filter(
    (x) =>
      (!f.ruleId || x.ruleId === f.ruleId || x.ruleId.startsWith(`${f.ruleId}.`)) &&
      (!f.severity || x.severity === f.severity) &&
      (!f.category || x.category === f.category) &&
      (!f.template || x.template === f.template) &&
      (!f.url || x.url === f.url || (x.relatedUrls ?? []).includes(f.url)),
  );
  const offset = f.offset ?? 0;
  return { crawlId: id, total: matched.length, findings: matched.slice(offset, offset + (f.limit ?? 25)) };
}

export async function doReport(
  dataDir: string,
  opts: { crawlId?: string; format: 'json' | 'md' | 'table' },
): Promise<{ crawlId: string; path: string; report: AuditReport; text: string }> {
  const { id, path, report } = await loadReport(dataDir, opts.crawlId);
  const text = opts.format === 'json' ? `${JSON.stringify(report, null, 2)}\n` : renderReport(report, opts.format);
  const outPath = opts.format === 'md' ? path.replace(/\.json$/, '.md') : path;
  return { crawlId: id, path: outPath, report, text };
}

export async function doBaselineSave(dataDir: string, crawlId?: string): Promise<{ snapshotPath: string; crawlId: string }> {
  const { id, report } = await loadReport(dataDir, crawlId);
  const { crawl } = await loadCrawl(dataDir, id);
  const snapshotPath = await saveSnapshot(dataDir, toSnapshot(crawl, report));
  return { snapshotPath, crawlId: id };
}

/** Diffs the latest (or crawlId) audit against the latest saved snapshot (or `against`). */
export async function doBaselineDiff(dataDir: string, opts: { crawlId?: string; against?: string } = {}): Promise<BaselineDiff> {
  const baseline = opts.against ? await loadSnapshot(dataDir, opts.against) : await loadLatestSnapshot(dataDir);
  if (!baseline) {
    throw new SeoError('INVALID_INPUT', `No baseline snapshot in ${dataDir}`, { hint: 'Run `seo-agent baseline save` after a good audit first.' });
  }
  const { id, report } = await loadReport(dataDir, opts.crawlId);
  const { crawl } = await loadCrawl(dataDir, id);
  return diffSnapshots(baseline, toSnapshot(crawl, report));
}

// ---------------------------------------------------------------------------
// Search Console
// ---------------------------------------------------------------------------

export function gscAuth(config: SeoConfig, scopes: string[] = [GSC_READONLY_SCOPE]): { siteUrl: string; auth: GoogleAuth } {
  if (!config.google.credentialsFile || !config.google.gscSiteUrl) {
    throw new SeoError('CONFIG_MISSING', 'Search Console is not configured', {
      hint: 'Set GOOGLE_APPLICATION_CREDENTIALS (path to a service-account or OAuth client JSON) and GSC_SITE_URL. See README "Search Console".',
    });
  }
  let token: Promise<string> | undefined;
  return { siteUrl: config.google.gscSiteUrl, auth: { token: () => (token ??= getGoogleAccessToken(config, scopes)) } };
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const DAY = 86_400_000;

export async function doGscReport(
  config: SeoConfig,
  opts: { days?: number; compare?: boolean } = {},
): Promise<SearchConsoleSummary & { previous?: SearchConsoleSummary['totals'] & { startDate: string; endDate: string } }> {
  const { siteUrl, auth } = gscAuth(config);
  const days = opts.days ?? 28;
  const summary = await searchConsoleSummary(config, { days }, auth);
  if (opts.compare === false) return summary;
  const start = Date.parse(`${summary.startDate}T00:00:00Z`);
  const end = Date.parse(`${summary.endDate}T00:00:00Z`);
  const span = Math.round((end - start) / DAY) + 1;
  const prevEnd = isoDate(start - DAY);
  const prevStart = isoDate(start - span * DAY);
  const [row] = await querySearchAnalytics({ siteUrl, startDate: prevStart, endDate: prevEnd, rowLimit: 1 }, auth);
  const previous = { startDate: prevStart, endDate: prevEnd, clicks: row?.clicks ?? 0, impressions: row?.impressions ?? 0, ctr: row?.ctr ?? 0, position: row?.position ?? 0 };
  return { ...summary, previous };
}

export async function doGscQuery(
  config: SeoConfig,
  q: Omit<SearchAnalyticsQuery, 'siteUrl'> & { dimensions?: GscDimension[]; filters?: GscFilter[] },
  cap?: number,
): Promise<{ rows: SearchAnalyticsRow[]; truncated: boolean }> {
  const { siteUrl, auth } = gscAuth(config);
  const rows = await querySearchAnalytics({ ...q, siteUrl }, auth);
  if (cap !== undefined && rows.length > cap) return { rows: rows.slice(0, cap), truncated: true };
  return { rows, truncated: false };
}

export async function doGscInspect(config: SeoConfig, url: string): Promise<UrlInspection> {
  const { siteUrl, auth } = gscAuth(config);
  return inspectUrl(siteUrl, url, auth);
}

/** One-time browser consent for an OAuth client JSON (service accounts need none). --write adds the scope sitemap submission needs. */
export async function doGscLogin(config: SeoConfig, opts: { write?: boolean; onUrl: (url: string) => void }): Promise<{ tokenFile: string; scopes: string[] }> {
  if (!config.google.credentialsFile) {
    throw new SeoError('CONFIG_MISSING', 'GOOGLE_APPLICATION_CREDENTIALS is not set', { hint: 'Point it at your OAuth client JSON (Desktop app) first.' });
  }
  const scopes = opts.write ? [GSC_WRITE_SCOPE] : [GSC_READONLY_SCOPE];
  const { tokenFile } = await authorizeInstalledApp(config, scopes, { onUrl: opts.onUrl });
  return { tokenFile, scopes };
}

/** Submits a sitemap to Search Console. Dry-run unless submit is true; needs the read/write scope. */
export async function doGscSitemapSubmit(config: SeoConfig, sitemapUrl: string, submit: boolean): Promise<SitemapSubmitResult> {
  const { siteUrl, auth } = gscAuth(config, [GSC_WRITE_SCOPE]);
  return submitSitemap(siteUrl, sitemapUrl, auth, { submit });
}

export async function doGscSitemaps(config: SeoConfig): Promise<{ sitemaps: GscSitemapStatus[] }> {
  const { siteUrl, auth } = gscAuth(config);
  return { sitemaps: await listSitemaps(siteUrl, auth) };
}

// ---------------------------------------------------------------------------
// Performance, Bing, IndexNow
// ---------------------------------------------------------------------------

export type PsiCategory = 'performance' | 'seo' | 'accessibility' | 'best-practices';

export async function doPsi(config: SeoConfig, url: string, opts: { strategy?: PsiStrategy; categories?: PsiCategory[] } = {}): Promise<PerformanceSummary> {
  origin(url);
  return runPageSpeed(url, { strategy: opts.strategy ?? 'mobile', categories: opts.categories, apiKey: config.google.psiApiKey, userAgent: config.userAgent });
}

export async function doCrux(
  config: SeoConfig,
  target: { origin?: string; url?: string; formFactor?: CruxFormFactor },
): Promise<{ record: CruxRecord | null; note?: string }> {
  if (!config.google.cruxApiKey) {
    throw new SeoError('CONFIG_MISSING', 'CrUX needs an API key', { hint: 'Set CRUX_API_KEY (see .env.example).' });
  }
  if (!target.origin && !target.url) throw new SeoError('INVALID_INPUT', 'Pass an origin or a url');
  const record = await queryCrux(target, config.google.cruxApiKey);
  return record ? { record } : { record: null, note: NO_CRUX };
}

const NO_CRUX = 'CrUX has no data for this target (not enough real-user traffic).';

/** CrUX History API: p75 per collection period (up to 40 periods), oldest first. */
export async function doCruxHistory(
  config: SeoConfig,
  target: { origin?: string; url?: string; formFactor?: CruxFormFactor; collectionPeriodCount?: number },
): Promise<{ history: CruxHistory | null; note?: string }> {
  if (!config.google.cruxApiKey) throw new SeoError('CONFIG_MISSING', 'CrUX needs an API key', { hint: 'Set CRUX_API_KEY (see .env.example).' });
  if (!target.origin && !target.url) throw new SeoError('INVALID_INPUT', 'Pass an origin or a url');
  const history = await queryCruxHistory(target, config.google.cruxApiKey);
  return history ? { history } : { history: null, note: NO_CRUX };
}

export async function doBingQueries(config: SeoConfig): Promise<{ rows: BingQueryStat[] }> {
  if (!config.bing.apiKey) throw new SeoError('CONFIG_MISSING', 'Bing Webmaster is not configured', { hint: 'Set BING_WEBMASTER_API_KEY and BING_SITE_URL.' });
  return { rows: await getBingQueryStats(config.bing.siteUrl ?? config.site, config.bing.apiKey) };
}

export async function doIndexNow(config: SeoConfig, urls: string[], submit: boolean): Promise<IndexNowResult> {
  if (!config.indexnow.key) throw new SeoError('CONFIG_MISSING', 'IndexNow key is not configured', { hint: 'Set INDEXNOW_KEY and host it at https://<host>/<key>.txt.' });
  if (urls.length === 0) throw new SeoError('INVALID_INPUT', 'No URLs given');
  const host = new URL(urls[0] as string).host;
  const req = { host, key: config.indexnow.key, keyLocation: config.indexnow.keyLocation, urlList: urls };
  return submitIndexNow(req, { endpoint: config.indexnow.endpoint, submit, userAgent: config.userAgent });
}

// ---------------------------------------------------------------------------
// Keywords
// ---------------------------------------------------------------------------

export function parseQueryList(text: string, lang?: string): KeywordCandidate[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed) as (string | KeywordCandidate)[];
    return arr.map((q) => (typeof q === 'string' ? { query: q, source: 'user' as const, ...(lang ? { lang } : {}) } : q));
  }
  return trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((query) => ({ query, source: 'user' as const, ...(lang ? { lang } : {}) }));
}

export async function doKeywordMap(
  config: SeoConfig | (() => Promise<SeoConfig>),
  opts: {
    queries: (string | KeywordCandidate)[];
    crawlId?: string;
    crawlIfMissing?: boolean;
    clusterThreshold?: number;
    pageMatchThreshold?: number;
    gscRows?: SearchAnalyticsRow[];
  },
): Promise<KeywordMapResult & { reportPath: string; crawlId: string }> {
  const cfg = typeof config === 'function' ? await config() : config;
  if (opts.queries.length === 0) throw new SeoError('INVALID_INPUT', 'No queries given');
  const candidates: KeywordCandidate[] = opts.queries.map((q) => (typeof q === 'string' ? { query: q, source: 'user' } : q));
  let crawlId: string;
  let pages: PageData[];
  const haveCrawl = opts.crawlId !== undefined || (await listIds(cfg.dataDir, 'crawls')).length > 0;
  if (!haveCrawl && opts.crawlIfMissing) {
    const c = await doCrawl(cfg);
    crawlId = c.crawlId;
    pages = c.crawl.pages;
  } else {
    const c = await loadCrawl(cfg.dataDir, opts.crawlId);
    crawlId = c.id;
    pages = c.crawl.pages;
  }
  const clusterThreshold = opts.clusterThreshold ?? cfg.keywords.clusterThreshold;
  const pageMatchThreshold = opts.pageMatchThreshold ?? cfg.keywords.pageMatchThreshold;
  const embedder = await createEmbedder(cfg);
  const result = await buildKeywordMap({
    queries: candidates,
    pages: pages.filter((p) => p.indexable),
    embedder,
    clusterThreshold,
    pageMatchThreshold,
    ...(opts.gscRows ? { gscQueryRows: opts.gscRows } : {}),
  });
  const { path } = await saveJsonArtifact(cfg.dataDir, 'keywords', 'map-', result);
  return { ...result, reportPath: path, crawlId };
}

export async function doKeywordDemand(
  config: SeoConfig,
  opts: { topics: { lang: string; article: string }[]; start: string; end: string; granularity?: 'monthly' | 'daily' },
): Promise<{ hints: DemandHint[]; disclaimer: string }> {
  const hints: DemandHint[] = [];
  // Wikimedia access policy: one request at a time.
  for (const t of opts.topics) {
    hints.push(await wikiPageviews({ ...t, start: opts.start, end: opts.end, granularity: opts.granularity ?? 'monthly', userAgent: config.userAgent }));
  }
  return { hints, disclaimer: KEYWORD_DISCLAIMER };
}

export async function doKeywordVolume(
  config: SeoConfig,
  opts: { queries: string[]; location: string; language: string; adapter: 'dataforseo' | 'semrush' },
): Promise<{ volumes: KeywordVolume[]; costNote: string; disclaimer: string }> {
  let adapter;
  if (opts.adapter === 'dataforseo') {
    const creds = config.adapters.dataforseo;
    if (!creds) throw new SeoError('CONFIG_MISSING', 'DataForSEO is not configured', { hint: 'Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD. This adapter is paid.' });
    adapter = dataForSeoAdapter(creds, config.userAgent);
  } else {
    const creds = config.adapters.semrush;
    if (!creds) throw new SeoError('CONFIG_MISSING', 'Semrush is not configured', { hint: 'Set SEMRUSH_API_KEY. This adapter is paid.' });
    adapter = semrushAdapter(creds, config.userAgent);
  }
  const volumes = await adapter.volumes(opts.queries, { location: opts.location, language: opts.language });
  return {
    volumes,
    costNote: `Paid API (${opts.queries.length} keyword(s)). ${opts.adapter === 'dataforseo' ? DATAFORSEO_COST_NOTE : SEMRUSH_COST_NOTE}`,
    disclaimer: KEYWORD_DISCLAIMER,
  };
}

export async function readTextInput(source: string, stdin: () => Promise<string> = readStdin): Promise<string> {
  return source === '-' ? stdin() : readFile(source, 'utf8');
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export type DraftWithId = IssueDraft & { draftId: string };

export async function doIssuesDraft(
  dataDir: string,
  opts: { crawlId?: string; maxIssues?: number; ruleIds?: string[] } = {},
): Promise<{ crawlId: string; draftsPath: string; drafts: DraftWithId[] }> {
  const { id, report } = await loadReport(dataDir, opts.crawlId);
  const rules = opts.ruleIds;
  const findings = rules && rules.length > 0 ? report.findings.filter((f) => rules.some((r) => f.ruleId === r || f.ruleId.startsWith(`${r}.`))) : report.findings;
  const drafts = draftIssues(findings, { maxIssues: opts.maxIssues ?? 10 }).map((d) => ({ ...d, draftId: draftId(d) }));
  const { path } = await saveJsonArtifact(dataDir, 'issues', 'drafts-', { crawlId: id, site: report.site, drafts });
  return { crawlId: id, draftsPath: path, drafts };
}

export async function doIssuesCreate(
  dataDir: string,
  opts: { repo: string; confirm: boolean; draftIds?: string[] },
  create: typeof createIssues = createIssues,
): Promise<{ created: string[]; skipped: string[] }> {
  if (opts.confirm !== true) {
    throw new SeoError('INVALID_INPUT', 'Refusing to create GitHub issues without explicit confirmation', {
      hint: 'Show the drafts to the user, get a clear yes, then pass --yes (CLI) or confirm: true (MCP).',
    });
  }
  const { value } = await loadJsonArtifact<{ drafts: DraftWithId[] }>(dataDir, 'issues', 'drafts-');
  let drafts = value.drafts;
  if (opts.draftIds && opts.draftIds.length > 0) {
    const want = new Set(opts.draftIds);
    const unknown = opts.draftIds.filter((d) => !drafts.some((x) => x.draftId === d));
    if (unknown.length > 0) throw new SeoError('INVALID_INPUT', `Unknown draft id(s): ${unknown.join(', ')}`, { hint: 'Run issues draft again and use its draftIds.' });
    drafts = drafts.filter((d) => want.has(d.draftId));
  }
  return create(
    drafts.map(({ title, body, labels, findingIds }) => ({ title, body, labels, findingIds })),
    { repo: opts.repo, confirm: true },
  );
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** "<CODE>: message\nhint: …" with secrets in URLs redacted. */
export function errorText(e: unknown): string {
  if (e instanceof SeoError) return redact(`${e.code}: ${e.message}${e.hint ? `\nhint: ${e.hint}` : ''}`);
  return redact(`INTERNAL: ${e instanceof Error ? e.message : String(e)}`);
}

