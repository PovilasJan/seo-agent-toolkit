#!/usr/bin/env node
// Owner: Stream C. MCP server exposing the toolkit as tools (notes/10-architecture.md §2.4).
// SDK: @modelcontextprotocol/server 2.4.0 (installed .d.mts): McpServer.registerTool(name, {title, description,
// inputSchema: z.object, outputSchema: z.object, annotations}, handler); StdioServerTransport from '/stdio'.
// The SDK validates input (invalid args -> isError result) and structuredContent against outputSchema.
// Rules: stdout is the protocol channel, so log to stderr only. Results never contain secrets: errors pass
// through redact(), and seo_version reports only whether keys are set.
import { existsSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import { TOOL_NAME, TOOL_VERSION } from '../core/version.js';
import { SeoError } from '../core/errors.js';
import * as ops from '../cli/ops.js';
import { loadCrawl } from '../cli/store.js';
import type { SeoConfig } from '../types.js';
import * as s from './schemas.js';

/** Findings returned inline per tool call; the rest are paged with seo_findings (Claude Code output limits). */
export const MAX_INLINE_FINDINGS = 25;
/** Hard cap on pages per MCP crawl; default 50 (architecture §2.8.8). */
export const MCP_MAX_PAGES = 1000;
export const MCP_DEFAULT_PAGES = 50;
export const MCP_GSC_ROW_CAP = 500;
const PREVIEW_CHARS = 20_000;

type ToolResult = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

export function ok(out: object): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out as Record<string, unknown> };
}

export function fail(e: unknown): ToolResult {
  if (!(e instanceof SeoError)) console.error(e);
  return { content: [{ type: 'text', text: ops.errorText(e) }], isError: true };
}

async function guard(fn: () => Promise<object>): Promise<ToolResult> {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}

export interface ServerOptions {
  env?: Record<string, string | undefined>;
  /** Config file path; default ./seo-agent.config.json when present. */
  configFile?: string;
}

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const READ_NET = { readOnlyHint: true, openWorldHint: true } as const;
/** Writes local artifacts (crawls, reports) under the data dir; changes nothing remote. */
const LOCAL_WRITE_NET = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;
const LOCAL_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

export function createServer(opts: ServerOptions = {}): McpServer {
  const env = opts.env ?? process.env;
  const server = new McpServer({ name: TOOL_NAME, version: TOOL_VERSION });
  const config = (o: ops.ConfigOverrides = {}): Promise<SeoConfig> => ops.resolveConfig(o, opts.configFile, env);
  /** For tools that don't need a site: a placeholder only when none is configured. */
  const configNoSite = (): Promise<SeoConfig> =>
    config().catch((e: unknown) => {
      if (e instanceof SeoError && e.code === 'CONFIG_MISSING') return config({ site: 'https://example.invalid/' });
      throw e;
    });
  const dataDir = (): Promise<string> => ops.resolveDataDir(opts.configFile, env);

  server.registerTool(
    'seo_version',
    {
      title: 'Toolkit version',
      description: 'Returns the seo-agent-toolkit version and which optional data sources are configured (never the secrets).',
      inputSchema: z.object({}),
      outputSchema: z.object({
        name: z.string(),
        version: z.string(),
        configured: z.object({ gsc: z.boolean(), psiKey: z.boolean(), cruxKey: z.boolean(), bing: z.boolean(), indexnow: z.boolean(), paidKeywords: z.boolean() }),
      }),
      annotations: READ,
    },
    async () =>
      ok({
        name: TOOL_NAME,
        version: TOOL_VERSION,
        configured: {
          gsc: Boolean(env.GOOGLE_APPLICATION_CREDENTIALS && env.GSC_SITE_URL),
          psiKey: Boolean(env.PSI_API_KEY),
          cruxKey: Boolean(env.CRUX_API_KEY),
          bing: Boolean(env.BING_WEBMASTER_API_KEY),
          indexnow: Boolean(env.INDEXNOW_KEY),
          paidKeywords: Boolean((env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD) || env.SEMRUSH_API_KEY),
        },
      }),
  );

  // --- Crawl and audit -------------------------------------------------------

  server.registerTool(
    'seo_crawl',
    {
      title: 'Crawl a site',
      description:
        'Politely crawl a site (obeys robots.txt, ~1 request/s, configurable User-Agent) and save the crawl. ' +
        `maxPages defaults to ${MCP_DEFAULT_PAGES}, hard cap ${MCP_MAX_PAGES}. Returns the crawl id; use seo_audit with crawlId to audit it.`,
      inputSchema: z.object({
        site: s.url,
        maxPages: z.number().int().min(1).max(MCP_MAX_PAGES).default(MCP_DEFAULT_PAGES),
        maxDepth: z.number().int().min(0).max(50).optional(),
        render: s.renderMode.optional(),
        include: z.array(z.string()).optional(),
        exclude: z.array(z.string()).optional(),
      }),
      outputSchema: z.object({ crawlId: z.string(), pagesFetched: z.number(), skipped: z.number(), errors: z.number(), durationMs: z.number(), crawlPath: z.string() }),
      annotations: LOCAL_WRITE_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.site, maxPages: a.maxPages, maxDepth: a.maxDepth, render: a.render, include: a.include, exclude: a.exclude });
        return ops.crawlSummary(await ops.doCrawl(c));
      }),
  );

  server.registerTool(
    'seo_audit',
    {
      title: 'Technical SEO audit',
      description:
        'Crawl a site (or reuse crawlId) and run every audit rule: indexability, rendering skeletons, titles/descriptions/h1, duplicates, ' +
        'thin and doorway-risk pages per template, internal links, structured data, hreflang, local NAP, host variants. ' +
        `Returns the summary, the top ${MAX_INLINE_FINDINGS} findings and paths to the full JSON and Markdown report. ` +
        'Page through the rest with seo_findings.',
      inputSchema: z.object({
        site: s.url.optional(),
        crawlId: s.crawlId.optional(),
        maxPages: z.number().int().min(1).max(MCP_MAX_PAGES).default(MCP_DEFAULT_PAGES),
        render: s.renderMode.optional(),
        templates: z.array(s.templateDef).optional(),
        failOn: z.enum(['error', 'warning']).optional(),
      }),
      outputSchema: z.object({
        crawlId: z.string(),
        summary: s.auditSummary,
        topFindings: z.array(s.finding),
        templates: z.array(s.templateSummary),
        hostChecks: z.array(s.hostCheck),
        reportPath: z.string(),
        markdownPath: z.string().optional(),
        gateFailed: z.boolean(),
      }),
      annotations: LOCAL_WRITE_NET,
    },
    async (a) =>
      guard(async () => {
        let site = a.site;
        if (!site && a.crawlId) site = (await loadCrawl(await dataDir(), a.crawlId)).crawl.site;
        const c = await config({ site, maxPages: a.maxPages, render: a.render, templates: a.templates });
        const r = await ops.doAudit(c, { crawlId: a.crawlId, failOn: a.failOn });
        return {
          crawlId: r.crawlId,
          summary: r.report.summary,
          topFindings: r.report.findings.slice(0, MAX_INLINE_FINDINGS),
          templates: r.report.templates,
          hostChecks: r.report.hostChecks,
          reportPath: r.reportPath,
          ...(r.markdownPath ? { markdownPath: r.markdownPath } : {}),
          gateFailed: r.gateFailed,
        };
      }),
  );

  server.registerTool(
    'seo_findings',
    {
      title: 'Page through findings',
      description: 'Filter and page through the findings of the latest (or crawlId) audit report. ruleId matches exactly or as a prefix (e.g. "title").',
      inputSchema: z.object({
        crawlId: s.crawlId.optional(),
        ruleId: z.string().optional(),
        severity: s.severity.optional(),
        category: s.category.optional(),
        template: z.string().optional(),
        url: z.string().optional(),
        limit: z.number().int().min(1).max(50).default(25),
        offset: z.number().int().min(0).default(0),
      }),
      outputSchema: z.object({ crawlId: z.string(), total: z.number(), findings: z.array(s.finding) }),
      annotations: READ,
    },
    async (a) => guard(async () => ops.doFindings(await dataDir(), a)),
  );

  server.registerTool(
    'seo_page',
    {
      title: 'On-page check of one URL',
      description: 'Fetch one URL (robots.txt obeyed) and run the page-level rules. withPerformance adds PageSpeed Insights lab and field data.',
      inputSchema: z.object({ url: s.url, render: z.boolean().optional(), withPerformance: z.boolean().optional(), strategy: z.enum(['mobile', 'desktop']).optional() }),
      outputSchema: z.object({ page: s.pageData, findings: z.array(s.finding), performance: s.performanceSummary.optional(), performanceError: z.string().optional() }),
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.url });
        const r = await ops.doPage(c, a.url, { render: a.render, withPerformance: a.withPerformance, strategy: a.strategy });
        return { ...r, page: ops.compactPage(r.page), findings: r.findings.slice(0, MAX_INLINE_FINDINGS) };
      }),
  );

  server.registerTool(
    'seo_render_diff',
    {
      title: 'Raw vs rendered HTML',
      description: 'Render 1-10 URLs in Chromium and report what exists only after JavaScript (title, h1, links, JSON-LD, words). Needs playwright (seo-agent setup --playwright).',
      inputSchema: z.object({ urls: z.array(s.url).min(1).max(10) }),
      outputSchema: z.object({ diffs: z.array(z.object({ url: z.string(), onlyAfterJs: s.onlyAfterJs })) }),
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.urls[0] });
        return { diffs: await ops.doRenderDiff(c, a.urls) };
      }),
  );

  server.registerTool(
    'seo_robots',
    {
      title: 'robots.txt check',
      description:
        'Fetch robots.txt (RFC 9309) and test URLs against it for a user agent (default: the crawler UA). ' +
        'aiCrawlers: true also tests the documented AI crawler tokens (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, ' +
        'Claude-User, Google-Extended, PerplexityBot, Perplexity-User, Applebot-Extended, CCBot) against testUrls or the home page; ' +
        'aiCrawlerTokens replaces that list.',
      inputSchema: z.object({
        site: s.url,
        testUrls: z.array(s.url).max(100).optional(),
        userAgent: z.string().optional(),
        aiCrawlers: z.boolean().optional(),
        aiCrawlerTokens: z.array(z.string().min(1)).max(50).optional(),
      }),
      outputSchema: z.object({
        status: z.number(),
        sitemaps: z.array(z.string()),
        groups: z.number(),
        invalidLines: z.number(),
        results: z.array(z.object({ url: z.string(), allowed: z.boolean() })),
        aiCrawlers: z
          .array(z.object({ token: z.string(), vendor: z.string(), purpose: z.string(), docs: z.string(), allowed: z.array(z.object({ url: z.string(), allowed: z.boolean() })) }))
          .optional(),
      }),
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.site });
        const tokens = a.aiCrawlerTokens;
        return ops.doRobots(c, a.site, a.testUrls ?? [], a.userAgent, { enabled: Boolean(a.aiCrawlers || tokens), tokens });
      }),
  );

  server.registerTool(
    'seo_sitemap',
    {
      title: 'Sitemap check',
      description: 'Fetch and validate sitemaps (from robots.txt Sitemap lines, else /sitemap.xml, or the given sitemapUrl).',
      inputSchema: z.object({ site: s.url.optional(), sitemapUrl: s.url.optional() }),
      outputSchema: z.object({ files: z.array(s.sitemapFile), totalUrls: z.number(), sample: z.array(z.string()), errors: z.array(z.string()) }),
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.site ?? a.sitemapUrl });
        return ops.doSitemap(c, { site: a.site, sitemapUrl: a.sitemapUrl });
      }),
  );

  server.registerTool(
    'seo_link_graph',
    {
      title: 'Internal link graph',
      description: 'Orphans (in sitemap, no internal inlinks), click depth and least-linked pages of the latest (or crawlId) crawl, optionally for one template.',
      inputSchema: z.object({ crawlId: s.crawlId.optional(), template: z.string().optional(), limit: z.number().int().min(1).max(200).default(25) }),
      outputSchema: z.object({
        crawlId: z.string(),
        orphans: z.array(z.string()),
        maxDepth: z.number(),
        deepPages: z.array(z.object({ url: z.string(), depth: z.number() })),
        leastLinked: z.array(z.object({ url: z.string(), inlinks: z.number() })),
      }),
      annotations: READ,
    },
    async (a) => guard(async () => ops.doLinks(await dataDir(), a)),
  );

  server.registerTool(
    'seo_baseline',
    {
      title: 'Baseline snapshot / regression diff',
      description:
        'mode "save": snapshot the latest audit. mode "diff": compare the latest audit with the latest snapshot (or `against`) and list regressions ' +
        '(lost title/h1/canonical, new noindex, dropped from sitemap, new error status, missing page). failed=true means regressions.',
      inputSchema: z.object({ mode: z.enum(['save', 'diff']), against: s.crawlId.optional(), crawlId: s.crawlId.optional() }),
      outputSchema: z.object({
        mode: z.enum(['save', 'diff']),
        snapshotPath: z.string().optional(),
        diff: s.baselineDiff.optional(),
      }),
      annotations: LOCAL_WRITE,
    },
    async (a) =>
      guard(async () => {
        const dir = await dataDir();
        if (a.mode === 'save') return { mode: 'save', snapshotPath: (await ops.doBaselineSave(dir, a.crawlId)).snapshotPath };
        const diff = await ops.doBaselineDiff(dir, { crawlId: a.crawlId, against: a.against });
        return { mode: 'diff', diff: { ...diff, regressions: diff.regressions.slice(0, 200) } };
      }),
  );

  server.registerTool(
    'seo_report',
    {
      title: 'Saved audit report',
      description: `Path, summary and a preview (first ${PREVIEW_CHARS} characters) of the latest (or crawlId) report as JSON or Markdown. Read the file for more.`,
      inputSchema: z.object({ crawlId: s.crawlId.optional(), format: z.enum(['json', 'md']).default('md') }),
      outputSchema: z.object({ crawlId: z.string(), path: z.string(), summary: s.auditSummary, preview: z.string(), truncated: z.boolean() }),
      annotations: READ,
    },
    async (a) =>
      guard(async () => {
        const r = await ops.doReport(await dataDir(), { crawlId: a.crawlId, format: a.format });
        let text = r.text;
        if (a.format === 'md') {
          // Prefer the file written at audit time when it exists.
          text = await readFile(r.path, 'utf8').catch(() => r.text);
        }
        return { crawlId: r.crawlId, path: r.path, summary: r.report.summary, preview: text.slice(0, PREVIEW_CHARS), truncated: text.length > PREVIEW_CHARS };
      }),
  );

  // --- Search Console -------------------------------------------------------

  server.registerTool(
    'seo_gsc_report',
    {
      title: 'Search Console performance',
      description:
        'Totals, top queries and pages, and sitemaps for the configured property (GOOGLE_APPLICATION_CREDENTIALS + GSC_SITE_URL), ' +
        'plus totals for the previous period of equal length when compare is true.',
      inputSchema: z.object({ days: z.number().int().min(1).max(480).default(28), compare: z.boolean().default(true) }),
      outputSchema: z.looseObject({
        siteUrl: z.string(),
        startDate: z.string(),
        endDate: z.string(),
        totals: s.totals,
        topQueries: z.array(s.analyticsRow),
        topPages: z.array(s.analyticsRow),
        sitemaps: z.array(s.gscSitemap),
        previous: s.totals.extend({ startDate: z.string(), endDate: z.string() }).optional(),
      }),
      annotations: READ_NET,
    },
    async (a) => guard(async () => ops.doGscReport(await gscConfig(), a)),
  );

  /** GSC needs no crawl site; fall back to the property URL when no site is configured. */
  const gscConfig = (): Promise<SeoConfig> =>
    config().catch((e: unknown) => {
      if (!(e instanceof SeoError && e.code === 'CONFIG_MISSING')) throw e;
      const prop = env.GSC_SITE_URL ?? '';
      const site = prop.startsWith('sc-domain:') ? `https://${prop.slice('sc-domain:'.length)}/` : prop || 'https://example.invalid/';
      return config({ site });
    });

  server.registerTool(
    'seo_gsc_query',
    {
      title: 'Search Console query',
      description: `searchAnalytics.query for the configured property. At most ${MCP_GSC_ROW_CAP} rows are returned per call (truncated=true when cut).`,
      inputSchema: z.object({
        startDate: s.isoDate,
        endDate: s.isoDate,
        dimensions: z.array(s.gscDimension).optional(),
        filters: z.array(s.gscFilter).optional(),
        type: z.enum(['web', 'image', 'video', 'news', 'discover', 'googleNews']).optional(),
        rowLimit: z.number().int().min(1).max(25_000).optional(),
        maxRows: z.number().int().min(1).optional(),
      }),
      outputSchema: z.object({ rows: z.array(s.analyticsRow), truncated: z.boolean() }),
      annotations: READ_NET,
    },
    async (a) => guard(async () => ops.doGscQuery(await gscConfig(), a, MCP_GSC_ROW_CAP)),
  );

  server.registerTool(
    'seo_gsc_inspect_url',
    {
      title: 'Search Console URL inspection',
      description: 'Index status of one URL of the configured property (coverage, indexing state, Google vs user canonical). Quota 2000/day per property.',
      inputSchema: z.object({ url: s.url }),
      outputSchema: s.urlInspection,
      annotations: READ_NET,
    },
    async (a) => guard(async () => ops.doGscInspect(await gscConfig(), a.url)),
  );

  server.registerTool(
    'seo_gsc_sitemaps',
    {
      title: 'Search Console sitemaps',
      description: 'Sitemaps submitted for the configured property with their warnings and errors.',
      inputSchema: z.object({}),
      outputSchema: z.object({ sitemaps: z.array(s.gscSitemap) }),
      annotations: READ_NET,
    },
    async () => guard(async () => ops.doGscSitemaps(await gscConfig())),
  );

  server.registerTool(
    'seo_gsc_sitemap_submit',
    {
      title: 'Submit a sitemap to Search Console',
      description:
        'Submit a sitemap URL for the configured property. Dry-run by default (returns the request); it sends only with submit: true, ' +
        "which needs the read/write scope (OAuth: run `seo-agent gsc login --write` once). Get the user's explicit confirmation before submitting.",
      inputSchema: z.object({ sitemapUrl: s.url, submit: z.boolean().default(false) }),
      outputSchema: z.object({ dryRun: z.boolean(), method: z.literal('PUT'), url: z.string(), status: z.number().optional() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (a) => guard(async () => ops.doGscSitemapSubmit(await gscConfig(), a.sitemapUrl, a.submit)),
  );

  // --- Performance -----------------------------------------------------------

  server.registerTool(
    'seo_pagespeed',
    {
      title: 'PageSpeed Insights',
      description: 'Lighthouse lab scores and metrics plus CrUX field data from PageSpeed Insights v5 (PSI_API_KEY optional).',
      inputSchema: z.object({
        url: s.url,
        strategy: z.enum(['mobile', 'desktop']).default('mobile'),
        categories: z.array(z.enum(['performance', 'seo', 'accessibility', 'best-practices'])).optional(),
      }),
      outputSchema: s.performanceSummary,
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.url });
        return ops.doPsi(c, a.url, { strategy: a.strategy, categories: a.categories });
      }),
  );

  server.registerTool(
    'seo_crux',
    {
      title: 'Chrome UX Report',
      description:
        'Real-user p75 metrics for an origin or URL (CRUX_API_KEY required). record is null when CrUX has too little traffic. ' +
        'history: true uses the CrUX History API instead (p75 per collection period, oldest first; periods 1-40, default 25).',
      inputSchema: z.object({
        origin: s.url.optional(),
        url: s.url.optional(),
        formFactor: z.enum(['PHONE', 'DESKTOP', 'TABLET']).optional(),
        history: z.boolean().optional(),
        periods: z.number().int().min(1).max(40).optional(),
      }),
      outputSchema: z.object({
        record: s.cruxRecord.nullable().optional(),
        history: s.cruxHistory.nullable().optional(),
        note: z.string().optional(),
      }),
      annotations: READ_NET,
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.origin ?? a.url });
        const target = { origin: a.origin, url: a.url, formFactor: a.formFactor };
        if (a.history) return ops.doCruxHistory(c, { ...target, collectionPeriodCount: a.periods });
        return ops.doCrux(c, target);
      }),
  );

  // --- Bing / IndexNow -------------------------------------------------------

  server.registerTool(
    'seo_bing_queries',
    {
      title: 'Bing query stats',
      description: 'Bing Webmaster Tools query stats for BING_SITE_URL (BING_WEBMASTER_API_KEY required).',
      inputSchema: z.object({}),
      outputSchema: z.object({ rows: z.array(s.bingQueryStat) }),
      annotations: READ_NET,
    },
    async () => guard(async () => ops.doBingQueries(await config({ site: env.BING_SITE_URL || undefined }))),
  );

  server.registerTool(
    'seo_indexnow',
    {
      title: 'IndexNow submission',
      description:
        'Build and validate an IndexNow request for up to 10,000 URLs of one host. Dry-run by default; it sends only with submit: true. ' +
        'Get the user\'s explicit confirmation before submitting.',
      inputSchema: z.object({ urls: z.array(s.url).min(1).max(10_000), submit: z.boolean().default(false) }),
      outputSchema: s.indexNowResult,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (a) =>
      guard(async () => {
        const c = await config({ site: a.urls[0] });
        return ops.doIndexNow(c, a.urls, a.submit);
      }),
  );

  // --- Keywords --------------------------------------------------------------

  server.registerTool(
    'seo_keyword_map',
    {
      title: 'Keyword map',
      description:
        'Cluster candidate queries by meaning with a local multilingual embedding model and map each cluster to the crawled pages: ' +
        'gap (no page), covered (one page) or cannibalised (several). Uses the latest crawl (or crawlId; crawls `site` when none exists). ' +
        'First run downloads the model (~118 MB). Similarity is not search volume; repeat the disclaimer to the user.',
      inputSchema: z.object({
        queries: z.array(z.union([z.string().min(1), s.keywordCandidate])).min(1).max(2000),
        crawlId: s.crawlId.optional(),
        site: s.url.optional(),
        clusterThreshold: z.number().min(0).max(1).optional(),
        pageMatchThreshold: z.number().min(0).max(1).optional(),
      }),
      outputSchema: z.object({
        model: z.string(),
        clusterThreshold: z.number(),
        pageMatchThreshold: z.number(),
        clusters: z.array(s.keywordCluster),
        matches: z.array(s.clusterMatch),
        disclaimer: z.string(),
        reportPath: z.string(),
        crawlId: z.string(),
      }),
      annotations: LOCAL_WRITE_NET,
    },
    async (a) =>
      guard(async () => {
        const c = a.site ? await config({ site: a.site }) : await configNoSite();
        return ops.doKeywordMap(c, {
          queries: a.queries,
          crawlId: a.crawlId,
          crawlIfMissing: Boolean(a.site),
          clusterThreshold: a.clusterThreshold,
          pageMatchThreshold: a.pageMatchThreshold,
        });
      }),
  );

  server.registerTool(
    'seo_keyword_demand',
    {
      title: 'Topic demand (Wikipedia pageviews)',
      description:
        'Wikipedia pageviews per article and language wiki, fetched one at a time. A topic-interest hint, not search volume. ' +
        'Article titles must come from the user or you; the tool does not search Wikipedia.',
      inputSchema: z.object({
        topics: z.array(z.object({ lang: z.string().min(2).max(20), article: z.string().min(1) })).min(1).max(50),
        start: z.string().regex(/^\d{8}$/, 'YYYYMMDD'),
        end: z.string().regex(/^\d{8}$/, 'YYYYMMDD'),
        granularity: z.enum(['monthly', 'daily']).default('monthly'),
      }),
      outputSchema: z.object({ hints: z.array(s.demandHint), disclaimer: z.string() }),
      annotations: READ_NET,
    },
    async (a) => guard(async () => ops.doKeywordDemand(await configNoSite(), a)),
  );

  server.registerTool(
    'seo_keyword_volume',
    {
      title: 'Search volume (PAID)',
      description:
        'Search volumes from the user\'s own DataForSEO or Semrush account. Paid per request: call only when the user asked for it ' +
        'and the adapter env vars are set.',
      inputSchema: z.object({
        queries: z.array(z.string().min(1)).min(1).max(1000),
        location: z.string().min(1),
        language: z.string().min(1),
        adapter: z.enum(['dataforseo', 'semrush']),
      }),
      outputSchema: z.object({ volumes: z.array(s.keywordVolume), costNote: z.string(), disclaimer: z.string() }),
      annotations: READ_NET,
    },
    async (a) => guard(async () => ops.doKeywordVolume(await configNoSite(), a)),
  );

  // --- GitHub issues ---------------------------------------------------------

  server.registerTool(
    'seo_issues_draft',
    {
      title: 'Draft GitHub issues',
      description: 'Group findings of the latest (or crawlId) report by rule and template into issue drafts. Nothing is sent. Show the drafts to the user.',
      inputSchema: z.object({ crawlId: s.crawlId.optional(), maxIssues: z.number().int().min(1).max(50).default(10), ruleIds: z.array(z.string()).optional() }),
      outputSchema: z.object({ crawlId: z.string(), draftsPath: z.string(), drafts: z.array(s.issueDraft) }),
      annotations: LOCAL_WRITE,
    },
    async (a) => guard(async () => ops.doIssuesDraft(await dataDir(), a)),
  );

  server.registerTool(
    'seo_issues_create',
    {
      title: 'Create GitHub issues',
      description:
        'Create the latest drafts (or only draftIds) as issues in repo with the gh CLI. Requires confirm: true, which you may send only after the ' +
        'user said yes to the listed drafts and repo in this conversation. Skips drafts whose findings are already in open issues.',
      inputSchema: z.object({
        repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'owner/name'),
        confirm: z.literal(true),
        draftIds: z.array(z.string()).optional(),
      }),
      outputSchema: z.object({ created: z.array(z.string()), skipped: z.array(z.string()) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (a) => guard(async () => ops.doIssuesCreate(await dataDir(), a)),
  );

  return server;
}

/** SEO_AGENT_CONFIG (set by the plugin's .mcp.json to the project's seo-agent.config.json) is used only when the file exists. */
export function configFileFromEnv(env: Record<string, string | undefined> = process.env): string | undefined {
  const file = env.SEO_AGENT_CONFIG;
  return file && existsSync(file) ? file : undefined;
}

export async function main(): Promise<void> {
  const server = createServer({ configFile: configFileFromEnv() });
  await server.connect(new StdioServerTransport());
  console.error(`${TOOL_NAME} MCP server ${TOOL_VERSION} running on stdio`);
}

const isEntry = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isEntry) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
