import { PoliteFetcher } from '../core/http.js';
import { type GoogleAuth, type SitemapSubmitResult } from '../connectors/gsc.js';
import { type CruxHistory } from '../connectors/crux.js';
import { createIssues } from '../issues/github.js';
import type { AuditReport, BaselineDiff, BingQueryStat, CrawlResult, CruxFormFactor, CruxRecord, DemandHint, Finding, FindingCategory, GscDimension, GscFilter, GscSitemapStatus, IndexNowResult, IssueDraft, KeywordCandidate, KeywordMapResult, KeywordVolume, PageData, PerformanceSummary, PsiStrategy, RenderMode, SearchAnalyticsQuery, SearchAnalyticsRow, SearchConsoleSummary, SeoConfig, Severity, SitemapFile, TemplateDef, UrlInspection } from '../types.js';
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
export declare function resolveConfig(o?: ConfigOverrides, file?: string, env?: Record<string, string | undefined>): Promise<SeoConfig>;
/** Loads config when a site is known, else only what's needed to read artifacts (data dir from env). */
export declare function resolveDataDir(file?: string, env?: Record<string, string | undefined>): Promise<string>;
export declare function fetcherFor(config: SeoConfig): PoliteFetcher;
export interface CrawlOutcome {
    crawlId: string;
    crawlPath: string;
    crawl: CrawlResult;
}
export declare function doCrawl(config: SeoConfig, onProgress?: (e: {
    fetched: number;
    queued: number;
    url: string;
}) => void): Promise<CrawlOutcome>;
export declare function crawlSummary(o: CrawlOutcome): {
    crawlId: string;
    pagesFetched: number;
    skipped: number;
    errors: number;
    durationMs: number;
    crawlPath: string;
};
export type FailOn = 'error' | 'warning';
export declare function gateFailed(report: AuditReport, failOn?: FailOn): boolean;
export interface AuditOutcome {
    crawlId: string;
    crawl: CrawlResult;
    report: AuditReport;
    reportPath: string;
    markdownPath?: string;
    gateFailed: boolean;
}
/** Crawls (or loads crawlId), runs every rule, saves reports/<id>.json and .md. */
export declare function doAudit(config: SeoConfig, opts?: {
    crawlId?: string;
    failOn?: FailOn;
    onProgress?: (e: {
        fetched: number;
        queued: number;
        url: string;
    }) => void;
}): Promise<AuditOutcome>;
export interface PageOutcome {
    page: PageData;
    findings: Finding[];
    performance?: PerformanceSummary;
    performanceError?: string;
}
/** Single-URL on-page check: crawl exactly that URL (robots still apply), run the rules, keep its findings. */
export declare function doPage(config: SeoConfig, url: string, opts?: {
    render?: boolean;
    withPerformance?: boolean;
    strategy?: PsiStrategy;
}): Promise<PageOutcome>;
/** Trims a PageData for agent output: textSample and link/image lists are capped. */
export declare function compactPage(page: PageData, maxList?: number): PageData;
export declare function doRenderDiff(config: SeoConfig, urls: string[]): Promise<{
    url: string;
    onlyAfterJs: NonNullable<PageData['rendered']>['onlyAfterJs'];
}[]>;
export declare function doRobots(config: SeoConfig, site: string, testUrls?: string[], userAgent?: string, ai?: {
    enabled: boolean;
    tokens?: string[];
}): Promise<{
    status: number;
    sitemaps: string[];
    groups: number;
    invalidLines: number;
    results: {
        url: string;
        allowed: boolean;
    }[];
    aiCrawlers?: {
        token: string;
        vendor: string;
        purpose: string;
        docs: string;
        allowed: {
            url: string;
            allowed: boolean;
        }[];
    }[];
}>;
export declare function doSitemap(config: SeoConfig, opts: {
    site?: string;
    sitemapUrl?: string;
}): Promise<{
    files: SitemapFile[];
    totalUrls: number;
    sample: string[];
    errors: string[];
}>;
export declare function doLinks(dataDir: string, opts?: {
    crawlId?: string;
    template?: string;
    limit?: number;
}): Promise<{
    crawlId: string;
    orphans: string[];
    maxDepth: number;
    deepPages: {
        url: string;
        depth: number;
    }[];
    leastLinked: {
        url: string;
        inlinks: number;
    }[];
}>;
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
export declare function doFindings(dataDir: string, f: FindingFilter): Promise<{
    crawlId: string;
    total: number;
    findings: Finding[];
}>;
export declare function doReport(dataDir: string, opts: {
    crawlId?: string;
    format: 'json' | 'md' | 'table';
}): Promise<{
    crawlId: string;
    path: string;
    report: AuditReport;
    text: string;
}>;
export declare function doBaselineSave(dataDir: string, crawlId?: string): Promise<{
    snapshotPath: string;
    crawlId: string;
}>;
/** Diffs the latest (or crawlId) audit against the latest saved snapshot (or `against`). */
export declare function doBaselineDiff(dataDir: string, opts?: {
    crawlId?: string;
    against?: string;
}): Promise<BaselineDiff>;
export declare function gscAuth(config: SeoConfig, scopes?: string[]): {
    siteUrl: string;
    auth: GoogleAuth;
};
export declare function doGscReport(config: SeoConfig, opts?: {
    days?: number;
    compare?: boolean;
}): Promise<SearchConsoleSummary & {
    previous?: SearchConsoleSummary['totals'] & {
        startDate: string;
        endDate: string;
    };
}>;
export declare function doGscQuery(config: SeoConfig, q: Omit<SearchAnalyticsQuery, 'siteUrl'> & {
    dimensions?: GscDimension[];
    filters?: GscFilter[];
}, cap?: number): Promise<{
    rows: SearchAnalyticsRow[];
    truncated: boolean;
}>;
export declare function doGscInspect(config: SeoConfig, url: string): Promise<UrlInspection>;
/** One-time browser consent for an OAuth client JSON (service accounts need none). --write adds the scope sitemap submission needs. */
export declare function doGscLogin(config: SeoConfig, opts: {
    write?: boolean;
    onUrl: (url: string) => void;
}): Promise<{
    tokenFile: string;
    scopes: string[];
}>;
/** Submits a sitemap to Search Console. Dry-run unless submit is true; needs the read/write scope. */
export declare function doGscSitemapSubmit(config: SeoConfig, sitemapUrl: string, submit: boolean): Promise<SitemapSubmitResult>;
export declare function doGscSitemaps(config: SeoConfig): Promise<{
    sitemaps: GscSitemapStatus[];
}>;
export type PsiCategory = 'performance' | 'seo' | 'accessibility' | 'best-practices';
export declare function doPsi(config: SeoConfig, url: string, opts?: {
    strategy?: PsiStrategy;
    categories?: PsiCategory[];
}): Promise<PerformanceSummary>;
export declare function doCrux(config: SeoConfig, target: {
    origin?: string;
    url?: string;
    formFactor?: CruxFormFactor;
}): Promise<{
    record: CruxRecord | null;
    note?: string;
}>;
/** CrUX History API: p75 per collection period (up to 40 periods), oldest first. */
export declare function doCruxHistory(config: SeoConfig, target: {
    origin?: string;
    url?: string;
    formFactor?: CruxFormFactor;
    collectionPeriodCount?: number;
}): Promise<{
    history: CruxHistory | null;
    note?: string;
}>;
export declare function doBingQueries(config: SeoConfig): Promise<{
    rows: BingQueryStat[];
}>;
export declare function doIndexNow(config: SeoConfig, urls: string[], submit: boolean): Promise<IndexNowResult>;
export declare function parseQueryList(text: string, lang?: string): KeywordCandidate[];
export declare function doKeywordMap(config: SeoConfig | (() => Promise<SeoConfig>), opts: {
    queries: (string | KeywordCandidate)[];
    crawlId?: string;
    crawlIfMissing?: boolean;
    clusterThreshold?: number;
    pageMatchThreshold?: number;
    gscRows?: SearchAnalyticsRow[];
}): Promise<KeywordMapResult & {
    reportPath: string;
    crawlId: string;
}>;
export declare function doKeywordDemand(config: SeoConfig, opts: {
    topics: {
        lang: string;
        article: string;
    }[];
    start: string;
    end: string;
    granularity?: 'monthly' | 'daily';
}): Promise<{
    hints: DemandHint[];
    disclaimer: string;
}>;
export declare function doKeywordVolume(config: SeoConfig, opts: {
    queries: string[];
    location: string;
    language: string;
    adapter: 'dataforseo' | 'semrush';
}): Promise<{
    volumes: KeywordVolume[];
    costNote: string;
    disclaimer: string;
}>;
export declare function readTextInput(source: string, stdin?: () => Promise<string>): Promise<string>;
export declare function readStdin(): Promise<string>;
export type DraftWithId = IssueDraft & {
    draftId: string;
};
export declare function doIssuesDraft(dataDir: string, opts?: {
    crawlId?: string;
    maxIssues?: number;
    ruleIds?: string[];
}): Promise<{
    crawlId: string;
    draftsPath: string;
    drafts: DraftWithId[];
}>;
export declare function doIssuesCreate(dataDir: string, opts: {
    repo: string;
    confirm: boolean;
    draftIds?: string[];
}, create?: typeof createIssues): Promise<{
    created: string[];
    skipped: string[];
}>;
/** "<CODE>: message\nhint: …" with secrets in URLs redacted. */
export declare function errorText(e: unknown): string;
