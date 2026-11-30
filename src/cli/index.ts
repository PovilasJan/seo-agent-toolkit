#!/usr/bin/env node
// Owner: Stream C. Commands follow notes/10-architecture.md §2.3 (plus PM decision: `setup --embeddings --playwright`).
// Output: --format json (stable, for agents; default when stdout is not a TTY) | md | table (default on a TTY).
import { realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Command, Option } from 'commander';
import { isSeoError, SeoError } from '../core/errors.js';
import { TOOL_VERSION } from '../core/version.js';
import { renderBaselineDiff, renderReport } from '../report/render.js';
import type { FindingCategory, GscDimension, GscFilter, Severity, TemplateDef } from '../types.js';
import { formatResult, type OutputFormat } from './format.js';
import * as ops from './ops.js';
import { loadCrawl } from './store.js';
import { extrasDir } from '../core/optional.js';
import { planSetup, runSetup, type StepRunner } from './setup.js';

/** Exit codes: 0 ok, 1 regressions / --fail-on threshold hit, 2 usage or config error, 3 runtime error, 4 not implemented. */
export const EXIT = { OK: 0, FAILED_GATE: 1, USAGE: 2, RUNTIME: 3, NOT_IMPLEMENTED: 4 } as const;

export interface CliIO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  isTTY: boolean;
  readStdin: () => Promise<string>;
  env: Record<string, string | undefined>;
  setupRunner?: StepRunner;
  startMcp?: () => Promise<void>;
}

export function defaultIO(): CliIO {
  return {
    stdout: (s) => void process.stdout.write(s),
    stderr: (s) => void process.stderr.write(s),
    isTTY: Boolean(process.stdout.isTTY),
    readStdin: ops.readStdin,
    env: process.env,
  };
}

interface GlobalOpts {
  site?: string;
  config?: string;
  format?: OutputFormat;
  out?: string;
  maxPages?: number;
  rate?: number;
  userAgent?: string;
  quiet?: boolean;
}

const intArg = (name: string) => (v: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new SeoError('INVALID_INPUT', `${name} must be a non-negative integer, got "${v}"`);
  return n;
};
const numArg = (name: string) => (v: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new SeoError('INVALID_INPUT', `${name} must be a positive number, got "${v}"`);
  return n;
};
const collect = (v: string, prev: string[] = []): string[] => [...prev, v];

function withGlobals(cmd: Command): Command {
  return cmd
    .option('--site <url>', 'site URL (overrides SEO_AGENT_SITE and the config file)')
    .option('--config <file>', 'config file (default ./seo-agent.config.json)')
    .addOption(new Option('--format <format>', 'output format (default: table on a TTY, json otherwise)').choices(['json', 'md', 'table']))
    .option('--out <file>', 'write the output to a file instead of stdout')
    .option('--max-pages <n>', 'maximum pages to crawl', intArg('--max-pages'))
    .option('--rate <n>', 'requests per second per host (max 5)', numArg('--rate'))
    .option('--user-agent <ua>', 'crawler User-Agent')
    .option('--quiet', 'no progress output on stderr');
}

function parseTemplates(values: string[] | undefined): TemplateDef[] | undefined {
  if (!values || values.length === 0) return undefined;
  return values.map((v) => {
    const i = v.indexOf('=');
    if (i <= 0 || !v.slice(i + 1).startsWith('/')) throw new SeoError('INVALID_INPUT', `--template must look like name=/path/*, got "${v}"`);
    return { name: v.slice(0, i), pattern: v.slice(i + 1) };
  });
}

function parseFilters(values: string[] | undefined): GscFilter[] | undefined {
  if (!values || values.length === 0) return undefined;
  return values.map((v) => {
    const [dimension, operator, ...rest] = v.split(':');
    const expression = rest.join(':');
    if (!dimension || !operator || !expression) throw new SeoError('INVALID_INPUT', `--filter must look like dimension:operator:expression, got "${v}"`);
    return { dimension, operator, expression } as GscFilter;
  });
}

export function buildProgram(io: CliIO = defaultIO()): { program: Command; state: { exitCode: number } } {
  const state = { exitCode: EXIT.OK as number };
  const program = new Command('seo-agent')
    .version(TOOL_VERSION)
    .description('Open SEO toolkit for AI agents: polite crawler, site audit, Search Console / PageSpeed / CrUX / Bing data, keyword mapping')
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .showHelpAfterError('(run with --help for usage)');

  const g = (cmd: Command): GlobalOpts => cmd.optsWithGlobals<GlobalOpts>();
  const fmt = (o: GlobalOpts): OutputFormat => o.format ?? (io.isTTY ? 'table' : 'json');
  const log = (o: GlobalOpts, s: string): void => {
    if (!o.quiet) io.stderr(`${s}\n`);
  };
  const emit = async (o: GlobalOpts, text: string): Promise<void> => {
    if (o.out) {
      await writeFile(o.out, text, 'utf8');
      log(o, `wrote ${o.out}`);
    } else io.stdout(text);
  };
  const show = (o: GlobalOpts, value: unknown, title?: string): Promise<void> => emit(o, formatResult(value, fmt(o), title));
  const config = (o: GlobalOpts, extra: ops.ConfigOverrides = {}) =>
    ops.resolveConfig({ site: o.site, userAgent: o.userAgent, maxPages: o.maxPages, rate: o.rate, ...extra }, o.config, io.env);
  const dataDir = (o: GlobalOpts) => ops.resolveDataDir(o.config, io.env);
  /** For commands that don't need a site (Wikimedia, paid volumes): a placeholder only when none is configured. */
  const configNoSite = (o: GlobalOpts) =>
    config(o).catch((e: unknown) => {
      if (isSeoError(e) && e.code === 'CONFIG_MISSING') return config({ ...o, site: 'https://example.invalid/' });
      throw e;
    });
  const announceCrawl = (o: GlobalOpts, c: Awaited<ReturnType<typeof config>>): void =>
    log(
      o,
      `Crawling ${c.site}: max ${c.crawl.maxPages} pages, depth ${c.crawl.maxDepth}, ${c.crawl.ratePerSecond} req/s per host, ` +
        `render ${c.crawl.render}, robots.txt obeyed, User-Agent "${c.userAgent}"`,
    );
  const progress = (o: GlobalOpts) => (e: { fetched: number; queued: number; url: string }) => log(o, `[${e.fetched} fetched, ${e.queued} queued] ${e.url}`);
  const crawlOverrides = (opts: { render?: ops.ConfigOverrides['render']; include?: string[]; exclude?: string[]; maxDepth?: number }): ops.ConfigOverrides => ({
    render: opts.render,
    include: opts.include,
    exclude: opts.exclude,
    maxDepth: opts.maxDepth,
  });

  // crawl -------------------------------------------------------------------
  withGlobals(program.command('crawl').description('Crawl a site politely and save crawls/<id>.json'))
    .addOption(new Option('--render <mode>', 'JS rendering (needs playwright)').choices(['off', 'auto', 'always']))
    .option('--include <glob>', 'only crawl matching paths (repeatable)', collect)
    .option('--exclude <glob>', 'skip matching paths (repeatable)', collect)
    .option('--max-depth <n>', 'maximum click depth', intArg('--max-depth'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config(o, crawlOverrides(opts));
      announceCrawl(o, c);
      const out = await ops.doCrawl(c, progress(o));
      await show(o, ops.crawlSummary(out), 'Crawl');
    });

  // audit -------------------------------------------------------------------
  withGlobals(program.command('audit').description('Crawl (or load --crawl <id>) and run every audit rule; writes the JSON and Markdown report'))
    .option('--crawl <id>', 'audit a saved crawl instead of crawling again')
    .addOption(new Option('--fail-on <severity>', 'exit 1 when findings of this severity (or worse) exist').choices(['error', 'warning']))
    .option('--template <name=pattern>', 'URL template, e.g. listing=/listings/* (repeatable)', collect)
    .addOption(new Option('--render <mode>', 'JS rendering (needs playwright)').choices(['off', 'auto', 'always']))
    .option('--include <glob>', 'only crawl matching paths (repeatable)', collect)
    .option('--exclude <glob>', 'skip matching paths (repeatable)', collect)
    .option('--max-depth <n>', 'maximum click depth', intArg('--max-depth'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const templates = parseTemplates(opts.template);
      const c = opts.crawl
        ? await config({ ...o, site: o.site ?? (await loadCrawl(await dataDir(o), opts.crawl)).crawl.site }, { templates })
        : await config(o, { ...crawlOverrides(opts), templates });
      if (!opts.crawl) announceCrawl(o, c);
      const r = await ops.doAudit(c, { crawlId: opts.crawl, failOn: opts.failOn, onProgress: progress(o) });
      const format = fmt(o);
      await emit(o, format === 'json' ? `${JSON.stringify(r.report, null, 2)}\n` : renderReport(r.report, format));
      log(o, `report: ${r.reportPath}${r.markdownPath ? `\nmarkdown: ${r.markdownPath}` : ''}`);
      if (r.gateFailed) {
        log(o, `gate failed: findings at or above "${opts.failOn}"`);
        state.exitCode = EXIT.FAILED_GATE;
      }
    });

  // page ----------------------------------------------------------------------
  withGlobals(program.command('page').description('On-page check of one URL (+ PageSpeed lab/field data with --performance)'))
    .argument('<url>')
    .addOption(new Option('--strategy <s>', 'PageSpeed strategy').choices(['mobile', 'desktop']).default('mobile'))
    .option('--render', 'also render with a browser (needs playwright)')
    .option('--performance', 'add PageSpeed Insights data (PSI_API_KEY optional)')
    .action(async (url: string, opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? url });
      const r = await ops.doPage(c, url, { render: opts.render, withPerformance: opts.performance, strategy: opts.strategy });
      await show(o, fmt(o) === 'json' ? r : { ...r, page: ops.compactPage(r.page, 10) }, `Page ${url}`);
    });

  // render-diff ---------------------------------------------------------------
  withGlobals(program.command('render-diff').description('Compare raw HTML with the JS-rendered DOM (needs playwright; see `setup --playwright`)'))
    .argument('<urls...>')
    .action(async (urls: string[], _opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? urls[0] });
      await show(o, { diffs: await ops.doRenderDiff(c, urls) }, 'Raw vs rendered');
    });

  // robots --------------------------------------------------------------------
  withGlobals(program.command('robots').description('Fetch robots.txt and test URLs against it'))
    .argument('[urls...]', 'URLs to test')
    .option('--ua <token>', 'user-agent to test as (default: the crawler UA)')
    .option('--ai', 'also test the default AI crawler tokens (GPTBot, ClaudeBot, Google-Extended, …; see README)')
    .option('--ai-crawlers <tokens>', 'comma-separated AI crawler tokens to test instead of the default list')
    .action(async (urls: string[], opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? urls[0] });
      const tokens = opts.aiCrawlers ? String(opts.aiCrawlers).split(',').map((t) => t.trim()).filter(Boolean) : undefined;
      const r = await ops.doRobots(c, c.site, urls, opts.ua, { enabled: Boolean(opts.ai || tokens), tokens });
      const human = r.aiCrawlers
        ? { ...r, aiCrawlers: r.aiCrawlers.map((a) => ({ token: a.token, vendor: a.vendor, allowed: a.allowed.every((x) => x.allowed) ? 'yes' : a.allowed.some((x) => x.allowed) ? 'partly' : 'no' })) }
        : r;
      await show(o, fmt(o) === 'json' ? r : human, 'robots.txt');
    });

  // sitemap -------------------------------------------------------------------
  withGlobals(program.command('sitemap').description('Fetch and validate sitemaps (from robots.txt, else /sitemap.xml)'))
    .argument('[url]', 'sitemap URL')
    .action(async (url: string | undefined, _opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? url });
      await show(o, await ops.doSitemap(c, { site: c.site, sitemapUrl: url }), 'Sitemaps');
    });

  // links ---------------------------------------------------------------------
  withGlobals(program.command('links').description('Internal link graph of the last crawl: orphans, deep pages, least linked'))
    .option('--crawl <id>', 'crawl id (default: latest)')
    .option('--template <name>', 'only pages of this template (name or /pattern/*)')
    .option('--limit <n>', 'rows per list', intArg('--limit'), 25)
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      await show(o, await ops.doLinks(await dataDir(o), { crawlId: opts.crawl, template: opts.template, limit: opts.limit }), 'Link graph');
    });

  // findings / report ---------------------------------------------------------
  withGlobals(program.command('findings').description('Filter and page through the findings of the last report'))
    .option('--crawl <id>', 'report id (default: latest)')
    .option('--rule <id>', 'rule id or prefix, e.g. title or title.duplicate')
    .addOption(new Option('--severity <s>').choices(['error', 'warning', 'notice']))
    .option('--category <c>')
    .option('--template <name>')
    .option('--url <url>')
    .option('--limit <n>', 'page size', intArg('--limit'), 25)
    .option('--offset <n>', 'page offset', intArg('--offset'), 0)
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const r = await ops.doFindings(await dataDir(o), {
        crawlId: opts.crawl,
        ruleId: opts.rule,
        severity: opts.severity as Severity | undefined,
        category: opts.category as FindingCategory | undefined,
        template: opts.template,
        url: opts.url,
        limit: opts.limit,
        offset: opts.offset,
      });
      const rows = fmt(o) === 'json' ? r : { crawlId: r.crawlId, total: r.total, findings: r.findings.map((f) => ({ id: f.id, severity: f.severity, url: f.url ?? '', message: f.message })) };
      await show(o, rows, 'Findings');
    });

  withGlobals(program.command('report').description('Print a saved audit report (json | md | table)'))
    .option('--crawl <id>', 'report id (default: latest)')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const r = await ops.doReport(await dataDir(o), { crawlId: opts.crawl, format: fmt(o) });
      await emit(o, r.text);
    });

  // baseline ------------------------------------------------------------------
  const baseline = program.command('baseline').description('Save a snapshot of the last audit, or diff the last audit against it (exit 1 on regressions)');
  withGlobals(baseline.command('save').description('Snapshot the latest (or --crawl) audit'))
    .option('--crawl <id>', 'report id (default: latest)')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      await show(o, await ops.doBaselineSave(await dataDir(o), opts.crawl), 'Baseline saved');
    });
  withGlobals(baseline.command('diff').description('Diff the latest (or --crawl) audit against the latest snapshot (or --against <id>)'))
    .option('--crawl <id>', 'report id (default: latest)')
    .option('--against <id>', 'snapshot id (default: latest)')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const diff = await ops.doBaselineDiff(await dataDir(o), { crawlId: opts.crawl, against: opts.against });
      const format = fmt(o);
      await emit(o, format === 'json' ? `${JSON.stringify(diff, null, 2)}\n` : renderBaselineDiff(diff, format));
      if (diff.failed) state.exitCode = EXIT.FAILED_GATE;
    });

  // gsc -----------------------------------------------------------------------
  /** GSC commands need no crawl site; derive one from the property when none is configured. */
  const gscSite = (): string | undefined => io.env.SEO_AGENT_SITE || io.env.GSC_SITE_URL?.replace(/^sc-domain:(.*)$/, 'https://$1/') || undefined;
  const gsc = program.command('gsc').description('Google Search Console (your own verified property; GOOGLE_APPLICATION_CREDENTIALS + GSC_SITE_URL)');
  withGlobals(gsc.command('report').description('Performance summary with the previous period for comparison'))
    .option('--days <n>', 'days (data lags a few days)', intArg('--days'), 28)
    .option('--no-compare', 'skip the previous-period totals')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? gscSite() });
      await show(o, await ops.doGscReport(c, { days: opts.days, compare: opts.compare }), 'Search Console');
    });
  withGlobals(gsc.command('query').description('Raw searchAnalytics.query'))
    .requiredOption('--start <date>', 'YYYY-MM-DD')
    .requiredOption('--end <date>', 'YYYY-MM-DD')
    .option('--dimensions <list>', 'comma-separated: query,page,country,device,date,searchAppearance,hour')
    .option('--filter <dim:op:expr>', 'dimension filter, e.g. page:contains:/listings/ (repeatable)', collect)
    .addOption(new Option('--type <t>').choices(['web', 'image', 'video', 'news', 'discover', 'googleNews']))
    .option('--row-limit <n>', 'rows per request (max 25000)', intArg('--row-limit'))
    .option('--max-rows <n>', 'total rows', intArg('--max-rows'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? gscSite() });
      const r = await ops.doGscQuery(c, {
        startDate: opts.start,
        endDate: opts.end,
        dimensions: opts.dimensions ? (String(opts.dimensions).split(',') as GscDimension[]) : undefined,
        filters: parseFilters(opts.filter),
        type: opts.type,
        rowLimit: opts.rowLimit,
        maxRows: opts.maxRows,
      });
      await show(o, r, 'Search analytics');
    });
  withGlobals(gsc.command('inspect').description('URL Inspection (quota 2000/day per property)'))
    .argument('<url>')
    .action(async (url: string, _opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? url });
      await show(o, await ops.doGscInspect(c, url), `URL inspection ${url}`);
    });
  const gscSitemaps = withGlobals(gsc.command('sitemaps').description('Sitemaps submitted in Search Console (`sitemaps submit <url>` to submit one)'));
  gscSitemaps
    .action(async (_opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? gscSite() });
      await show(o, await ops.doGscSitemaps(c), 'Search Console sitemaps');
    });
  withGlobals(gscSitemaps.command('submit').description('Submit a sitemap to Search Console: dry-run unless --submit (needs the write scope)'))
    .argument('<sitemap-url>')
    .option('--submit', 'actually send the request (default: dry-run)')
    .action(async (sitemapUrl: string, opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? gscSite() ?? sitemapUrl });
      if (!opts.submit) log(o, 'dry-run: nothing is sent; add --submit to send');
      await show(o, await ops.doGscSitemapSubmit(c, sitemapUrl, Boolean(opts.submit)), 'Sitemap submission');
    });
  withGlobals(gsc.command('login').description('One-time browser consent for an OAuth client JSON (service accounts need none)'))
    .option('--write', 'also grant the read/write scope (needed for `gsc sitemaps submit`)')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? gscSite() ?? 'https://example.invalid/' });
      const r = await ops.doGscLogin(c, {
        write: opts.write,
        onUrl: (url) => io.stderr(`Open this URL in your browser and approve access (waits up to 5 minutes):
${url}
`),
      });
      await show(o, r, 'Google login');
    });

  // psi / crux ----------------------------------------------------------------
  withGlobals(program.command('psi').description('PageSpeed Insights lab + field data (PSI_API_KEY optional)'))
    .argument('<url>')
    .addOption(new Option('--strategy <s>').choices(['mobile', 'desktop']).default('mobile'))
    .addOption(new Option('--category <c>', 'repeatable').choices(['performance', 'seo', 'accessibility', 'best-practices']).argParser(collect))
    .action(async (url: string, opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? url });
      await show(o, await ops.doPsi(c, url, { strategy: opts.strategy, categories: opts.category }), `PageSpeed ${url}`);
    });
  withGlobals(program.command('crux').description('Chrome UX Report field data (CRUX_API_KEY required)'))
    .option('--origin <url>')
    .option('--url <url>')
    .addOption(new Option('--form-factor <f>').choices(['PHONE', 'DESKTOP', 'TABLET']))
    .option('--history', 'CrUX History API: p75 per collection period')
    .option('--periods <n>', 'history periods (1-40, default 25)', intArg('--periods'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const target = opts.url ?? opts.origin;
      const c = await config({ ...o, site: o.site ?? target });
      const t = { origin: opts.origin, url: opts.url, formFactor: opts.formFactor };
      if (opts.history) await show(o, await ops.doCruxHistory(c, { ...t, collectionPeriodCount: opts.periods }), 'CrUX history');
      else await show(o, await ops.doCrux(c, t), 'CrUX');
    });

  // bing / indexnow -----------------------------------------------------------
  const bing = program.command('bing').description('Bing Webmaster Tools (BING_WEBMASTER_API_KEY, BING_SITE_URL)');
  withGlobals(bing.command('queries').description('Query stats'))
    .action(async (_opts, cmd: Command) => {
      const o = g(cmd);
      const c = await config({ ...o, site: o.site ?? io.env.BING_SITE_URL });
      await show(o, await ops.doBingQueries(c), 'Bing queries');
    });
  withGlobals(program.command('indexnow').description('Submit URLs to IndexNow: dry-run unless --submit'))
    .requiredOption('--urls <file>', 'file with one URL per line, or - for stdin')
    .option('--submit', 'actually send the request (default: dry-run)')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const urls = (await ops.readTextInput(opts.urls, io.readStdin))
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      const c = await config({ ...o, site: o.site ?? urls[0] });
      if (!opts.submit) log(o, 'dry-run: nothing is sent; add --submit to send');
      await show(o, await ops.doIndexNow(c, urls, Boolean(opts.submit)), 'IndexNow');
    });

  // keywords ------------------------------------------------------------------
  const kw = program.command('keywords').description('Cluster queries by meaning and map them to pages (similarity is not search volume)');
  withGlobals(kw.command('map').description('Cluster --queries and map clusters to the pages of the last crawl'))
    .requiredOption('--queries <file>', 'one query per line, a JSON array, or - for stdin')
    .option('--lang <code>', 'language for plain-text queries, e.g. lt')
    .option('--crawl <id>', 'crawl id (default: latest; crawls --site when none exists)')
    .option('--cluster-threshold <n>', 'cosine threshold for clustering', numArg('--cluster-threshold'))
    .option('--page-match-threshold <n>', 'cosine threshold for page matches', numArg('--page-match-threshold'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const queries = ops.parseQueryList(await ops.readTextInput(opts.queries, io.readStdin), opts.lang);
      // A site is only needed to crawl when no crawl is saved (#7): otherwise use the saved crawl's site.
      const c = await config(o).catch(async (e: unknown) => {
        if (!(isSeoError(e) && e.code === 'CONFIG_MISSING')) throw e;
        const saved = await loadCrawl(await dataDir(o), opts.crawl).catch(() => undefined);
        if (!saved) throw e;
        return config({ ...o, site: saved.crawl.site });
      });
      log(o, 'First run downloads the embedding model (~118 MB) into the model cache.');
      const r = await ops.doKeywordMap(c, {
        queries,
        crawlId: opts.crawl,
        crawlIfMissing: true,
        clusterThreshold: opts.clusterThreshold,
        pageMatchThreshold: opts.pageMatchThreshold,
      });
      const human = { disclaimer: r.disclaimer, model: r.model, reportPath: r.reportPath, clusters: r.clusters.map((cl) => ({ id: cl.id, label: cl.label, queries: cl.queries.length, status: r.matches.find((m) => m.clusterId === cl.id)?.status ?? '', pages: (r.matches.find((m) => m.clusterId === cl.id)?.pages ?? []).map((p) => p.url) })) };
      await show(o, fmt(o) === 'json' ? r : human, 'Keyword map');
    });
  withGlobals(kw.command('demand').description('Wikipedia pageviews per topic (topic interest, not search volume)'))
    .requiredOption('--topic <lang:Article>', 'e.g. lt:Bepilotis_orlaivis (repeatable)', collect)
    .requiredOption('--start <YYYYMMDD>')
    .requiredOption('--end <YYYYMMDD>')
    .addOption(new Option('--granularity <g>').choices(['monthly', 'daily']).default('monthly'))
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const topics = (opts.topic as string[]).map((t) => {
        const i = t.indexOf(':');
        if (i <= 0) throw new SeoError('INVALID_INPUT', `--topic must look like lang:Article, got "${t}"`);
        return { lang: t.slice(0, i), article: t.slice(i + 1) };
      });
      const c = await configNoSite(o);
      await show(o, await ops.doKeywordDemand(c, { topics, start: opts.start, end: opts.end, granularity: opts.granularity }), 'Topic demand');
    });
  withGlobals(kw.command('volume').description('PAID search volumes through your own DataForSEO or Semrush account (needs --paid)'))
    .requiredOption('--queries <file>', 'one query per line, or - for stdin')
    .requiredOption('--location <loc>', 'adapter location, e.g. a location name or code')
    .requiredOption('--language <lang>', 'adapter language, e.g. lt')
    .addOption(new Option('--adapter <name>').choices(['dataforseo', 'semrush']).makeOptionMandatory())
    .option('--paid', 'confirm that this call is billed to your account')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      if (!opts.paid) throw new SeoError('INVALID_INPUT', 'keywords volume calls a paid API', { hint: 'Add --paid to confirm the cost.' });
      const queries = ops.parseQueryList(await ops.readTextInput(opts.queries, io.readStdin)).map((q) => q.query);
      const c = await configNoSite(o);
      await show(o, await ops.doKeywordVolume(c, { queries, location: opts.location, language: opts.language, adapter: opts.adapter }), 'Search volume (paid)');
    });

  // issues --------------------------------------------------------------------
  const issues = program.command('issues').description('GitHub issues from findings via gh (drafts by default; create needs --yes)');
  withGlobals(issues.command('draft').description('Group findings of the last report into issue drafts (nothing is sent)'))
    .option('--crawl <id>', 'report id (default: latest)')
    .option('--max-issues <n>', 'maximum drafts', intArg('--max-issues'), 10)
    .option('--rule <id>', 'only these rule ids or prefixes (repeatable)', collect)
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      const r = await ops.doIssuesDraft(await dataDir(o), { crawlId: opts.crawl, maxIssues: opts.maxIssues, ruleIds: opts.rule });
      const human = { draftsPath: r.draftsPath, drafts: r.drafts.map((d) => ({ draftId: d.draftId, title: d.title, findings: d.findingIds.length })) };
      await show(o, fmt(o) === 'json' ? r : human, 'Issue drafts');
    });
  withGlobals(issues.command('create').description('Create issues from the latest drafts with gh; skips findings already in open issues'))
    .requiredOption('--repo <owner/name>', 'target repository')
    .option('--draft <id>', 'only these draft ids (repeatable)', collect)
    .option('--yes', 'confirm: actually create the issues')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      if (!opts.yes) {
        throw new SeoError('INVALID_INPUT', 'issues create needs --yes', { hint: 'Run `seo-agent issues draft`, review the drafts, then re-run with --yes.' });
      }
      await show(o, await ops.doIssuesCreate(await dataDir(o), { repo: opts.repo, confirm: true, draftIds: opts.draft }), 'Issues');
    });

  // setup ---------------------------------------------------------------------
  withGlobals(program.command('setup').description('Install optional heavy extras into the extras folder (SEO_AGENT_EXTRAS_DIR, default ~/.seo-agent-toolkit/extras; prints the plan; runs it with --yes)'))
    .option('--embeddings', '@huggingface/transformers for keyword clustering (model ~118 MB on first use)')
    .option('--playwright', 'playwright + Chromium for raw vs rendered diffs')
    .option('--yes', 'run the commands')
    .action(async (opts, cmd: Command) => {
      const o = g(cmd);
      if (!opts.embeddings && !opts.playwright) throw new SeoError('INVALID_INPUT', 'Choose what to install', { hint: 'seo-agent setup --embeddings and/or --playwright' });
      const plan = await planSetup({ embeddings: opts.embeddings, playwright: opts.playwright }, extrasDir(io.env));
      if (!opts.yes) {
        await show(
          o,
          { dryRun: true, extrasDir: plan.extrasDir, steps: plan.steps.map((s) => ({ description: s.description, command: `${s.cmd} ${s.args.join(' ')}`, cwd: s.cwd })) },
          'Setup plan (add --yes to run)',
        );
        return;
      }
      // Reports only what resolves from the extras folder afterwards; a package that did not land is an error (exit 3).
      await show(o, await runSetup(plan, io.setupRunner, (s) => log(o, s)), 'Setup done');
    });

  // mcp -----------------------------------------------------------------------
  program
    .command('mcp')
    .description('Start the MCP server on stdio')
    .action(async () => {
      if (io.startMcp) return io.startMcp();
      const { main: startServer } = await import('../mcp/server.js');
      await startServer();
    });

  return { program, state };
}

export function exitCodeFor(e: unknown): number {
  if (isSeoError(e)) {
    if (e.code === 'NOT_IMPLEMENTED') return EXIT.NOT_IMPLEMENTED;
    return e.code === 'CONFIG_INVALID' || e.code === 'CONFIG_MISSING' || e.code === 'INVALID_INPUT' ? EXIT.USAGE : EXIT.RUNTIME;
  }
  return EXIT.RUNTIME;
}

export async function main(argv: string[], io: CliIO = defaultIO()): Promise<number> {
  const { program, state } = buildProgram(io);
  try {
    await program.parseAsync(argv, { from: 'user' });
    return state.exitCode;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'commander.version' || code === 'commander.helpDisplayed' || code === 'commander.help') return EXIT.OK;
    if (isSeoError(e)) {
      io.stderr(`${ops.errorText(e)}\n`);
      return exitCodeFor(e);
    }
    if (typeof code === 'string' && code.startsWith('commander.')) return EXIT.USAGE;
    io.stderr(`${ops.errorText(e)}\n`);
    return EXIT.RUNTIME;
  }
}

const isEntry = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

/**
 * Ends a CLI run. The mcp command keeps running on stdio. Everything else sets the exit code and lets the event loop
 * drain: calling process.exit() while fetch/timer handles are still closing aborts on Windows with a libuv assertion
 * and exit code 127 (#5). The unref'd timer is only a safety net for a handle that never closes; it does not keep the
 * process alive by itself.
 */
export function finishCli(code: number, command: string | undefined, proc: Pick<NodeJS.Process, 'exit'> & { exitCode?: number | string | null } = process): void {
  if (command === 'mcp') return;
  proc.exitCode = code;
  setTimeout(() => proc.exit(code), 30_000).unref();
}

if (isEntry) {
  void main(process.argv.slice(2)).then((code) => finishCli(code, process.argv[2]));
}
