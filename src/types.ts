/**
 * Shared contract for every stream. FROZEN after the scaffold commit:
 * a change here goes in its own small PR to main, approved by the PM,
 * before any stream depends on it. Streams may add types in their own
 * modules; anything another stream consumes must live here.
 *
 * Conventions:
 * - URLs are absolute, normalised strings (see core/url.ts normaliseUrl).
 * - Times are ISO-8601 strings; durations are milliseconds.
 * - Every exported function that touches the network takes `deps?: Deps`
 *   so tests can inject a fake fetch and clock.
 */

// ---------------------------------------------------------------------------
// Core: config, deps, errors
// ---------------------------------------------------------------------------

export type RenderMode = 'off' | 'auto' | 'always';

export interface TemplateDef {
  /** Human name, e.g. "listing". */
  name: string;
  /** Path pattern with `*` (one segment) and `**` (any), e.g. "/listings/*". */
  pattern: string;
  /** Pages of this template below this visible word count get content.thin. Default 150. */
  minWordCount?: number;
  /**
   * Entity/location pages: pattern of the inventory pages they must link to (e.g. "/listings/*")
   * and the minimum number of such links (doorway-risk check). Both optional.
   */
  entityLinkPattern?: string;
  minEntityLinks?: number;
  /** JSON-LD @type every page of this template should carry, e.g. ["LocalBusiness"]. */
  expectedSchema?: string[];
}

export interface NapDef {
  name?: string;
  address?: string;
  phone?: string;
}

export interface SeoConfig {
  /** Start URL / canonical origin, e.g. "https://example.com/". */
  site: string;
  userAgent: string;
  crawl: {
    maxPages: number;
    maxDepth: number;
    /** Requests per second per host. Default 1. Hard cap 5. */
    ratePerSecond: number;
    timeoutMs: number;
    /** Max response body bytes read per page. */
    maxBytes: number;
    include: string[];
    exclude: string[];
    render: RenderMode;
    /** Extra host variants to probe, e.g. ["https://www.example.com/"]. Derived when empty. */
    hostVariants: string[];
    /** Also crawl URLs found in sitemaps. */
    useSitemaps: boolean;
  };
  templates: TemplateDef[];
  local: { nap?: NapDef };
  /** Directory for cache, snapshots and reports. Default ".seo-agent". */
  dataDir: string;
  google: {
    /** "https://example.com/" or "sc-domain:example.com". */
    gscSiteUrl?: string;
    /** Path to a service-account JSON key or OAuth client JSON. Never inlined. */
    credentialsFile?: string;
    psiApiKey?: string;
    cruxApiKey?: string;
  };
  bing: { apiKey?: string; siteUrl?: string };
  indexnow: { key?: string; keyLocation?: string; endpoint: string };
  keywords: {
    /** Hugging Face model id for transformers.js. */
    model: string;
    /** Cosine threshold for clustering queries. */
    clusterThreshold: number;
    /** Cosine threshold for "this page covers this cluster". */
    pageMatchThreshold: number;
    /** Where model files are cached. Default `${dataDir}/models`. */
    modelCacheDir?: string;
  };
  adapters: {
    dataforseo?: { login: string; password: string };
    semrush?: { apiKey: string };
  };
}

/** Injected dependencies. Production uses globalThis.fetch and Date.now. */
export interface Deps {
  fetch: typeof globalThis.fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export type ErrorCode =
  | 'CONFIG_INVALID'
  | 'CONFIG_MISSING'
  | 'AUTH'
  | 'QUOTA'
  | 'RATE_LIMITED'
  | 'HTTP'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'ROBOTS_DISALLOWED'
  | 'OPTIONAL_DEP_MISSING'
  | 'INVALID_INPUT'
  | 'NOT_IMPLEMENTED';

// ---------------------------------------------------------------------------
// Findings (agent-friendly output)
// ---------------------------------------------------------------------------

export type Severity = 'error' | 'warning' | 'notice';

export type FindingCategory =
  | 'crawlability'
  | 'indexability'
  | 'rendering'
  | 'content'
  | 'duplicates'
  | 'links'
  | 'structured-data'
  | 'i18n'
  | 'local'
  | 'performance'
  | 'hosts'
  | 'sitemap'
  | 'search-console'
  | 'keywords';

export interface Evidence {
  kind: 'html' | 'header' | 'text' | 'metric' | 'url-list' | 'json' | 'status';
  /** Short human-readable statement of what was observed. */
  detail: string;
  /** Raw value (truncated to 500 chars by the producer). */
  value?: unknown;
}

export interface Finding {
  /**
   * Stable id: `${ruleId}:${fingerprint}`. Same problem on the same URL
   * gives the same id across runs (used by baseline diff and issue dedupe).
   */
  id: string;
  /** Dotted rule id, e.g. "title.duplicate", "render.skeleton". Never renamed once shipped. */
  ruleId: string;
  severity: Severity;
  category: FindingCategory;
  /** One-line statement of the problem. */
  message: string;
  /** Affected URL, or undefined for site-level findings. */
  url?: string;
  /** Template name when the finding is per template. */
  template?: string;
  /** Other URLs involved (duplicates, cannibalising pages, missing return links). */
  relatedUrls?: string[];
  evidence: Evidence[];
  /** Concrete suggested fix. */
  fix: string;
  /** Official docs backing the rule. */
  docs: string[];
}

// ---------------------------------------------------------------------------
// Fetching, robots, sitemaps
// ---------------------------------------------------------------------------

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  redirectChain: { url: string; status: number; location: string }[];
  contentType?: string;
  body?: string;
  bytes: number;
  truncated: boolean;
  fetchedAt: string;
  durationMs: number;
  /** Set when the request failed before an HTTP status (DNS, timeout, robots). */
  error?: { code: ErrorCode; message: string };
}

export interface RobotsRule {
  type: 'allow' | 'disallow';
  path: string;
}

export interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
}

export interface RobotsTxt {
  url: string;
  /** HTTP status, or 0 when unreachable. RFC 9309 2.3.1: 4xx = allow all, 5xx/unreachable = disallow all. */
  status: number;
  groups: RobotsGroup[];
  sitemaps: string[];
  /** Lines that could not be parsed (reported, not fatal). */
  invalidLines: { line: number; text: string }[];
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  /** Sitemap file the entry came from. */
  source: string;
  /** hreflang alternates declared via xhtml:link. */
  alternates?: { hreflang: string; href: string }[];
}

export interface SitemapFile {
  url: string;
  kind: 'urlset' | 'sitemapindex' | 'text' | 'invalid';
  status: number;
  entries: number;
  errors: string[];
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export interface LinkRef {
  href: string;
  text: string;
  rel: string[];
  internal: boolean;
  nofollow: boolean;
}

export interface ImageRef {
  src: string;
  /** null = attribute missing; "" = empty (decorative). */
  alt: string | null;
  width?: string;
  height?: string;
  hasSrcset: boolean;
}

export interface JsonLdBlock {
  raw: string;
  parsed?: unknown;
  parseError?: string;
  /** Flattened @type values, including @graph members. */
  types: string[];
}

export interface PageData {
  url: string;
  finalUrl: string;
  status: number;
  contentType?: string;
  depth: number;
  /** URL path template name, when matched. */
  template?: string;
  inSitemap: boolean;
  indexable: boolean;
  /** e.g. ["meta-robots-noindex", "x-robots-tag-noindex", "canonical-elsewhere", "non-200", "robots-disallowed"]. */
  nonIndexableReasons: string[];
  title?: string;
  metaDescription?: string;
  h1: string[];
  headings: { level: number; text: string }[];
  canonical?: string;
  metaRobots?: string;
  xRobotsTag?: string;
  htmlLang?: string;
  charset?: string;
  hreflang: { hreflang: string; href: string }[];
  links: LinkRef[];
  images: ImageRef[];
  jsonLd: JsonLdBlock[];
  openGraph: Record<string, string>;
  wordCount: number;
  /** First ~2000 chars of visible main text, whitespace-collapsed. */
  textSample: string;
  /** 64-bit SimHash as 16 hex chars, for near-duplicate detection. */
  simhash: string;
  /** Placeholder text found in the raw HTML (e.g. "Loading…"), signalling a client-only page. */
  placeholders: string[];
  bytes: number;
  /** Present when the page was also rendered with a browser. */
  rendered?: RenderedDiff;
}

export interface RenderedDiff {
  /** Fields present only after JS ran. */
  onlyAfterJs: {
    title?: string;
    metaDescription?: string;
    canonical?: string;
    h1: string[];
    internalLinks: number;
    linkSample: string[];
    jsonLdTypes: string[];
    wordCountRaw: number;
    wordCountRendered: number;
  };
  renderedAt: string;
}

export interface HostCheck {
  /** Variant probed, e.g. "https://www.example.com/". */
  url: string;
  status: number;
  location?: string;
  /** True when the variant redirects (301/308) to the canonical origin. */
  redirectsToCanonical: boolean;
}

export interface CrawlResult {
  site: string;
  startedAt: string;
  finishedAt: string;
  userAgent: string;
  robots: RobotsTxt;
  sitemaps: SitemapFile[];
  sitemapUrls: string[];
  pages: PageData[];
  skipped: { url: string; reason: 'robots' | 'excluded' | 'max-pages' | 'max-depth' | 'off-site' | 'non-html' }[];
  hostChecks: HostCheck[];
  stats: { requested: number; fetched: number; errors: number; durationMs: number };
}

export interface CrawlOptions {
  onProgress?: (event: { fetched: number; queued: number; url: string }) => void;
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Site analysis: link graph, templates, audit
// ---------------------------------------------------------------------------

export interface LinkGraphNode {
  url: string;
  depth: number | null;
  inlinks: number;
  outlinks: number;
}

export interface LinkGraph {
  nodes: LinkGraphNode[];
  /** In sitemap (or known) but no internal inlinks from crawled pages. */
  orphans: string[];
  maxDepth: number;
}

export interface TemplateSummary {
  name: string;
  pattern: string;
  pages: number;
  indexable: number;
  medianWordCount: number;
  medianInlinks: number;
  medianDepth: number | null;
  /** JSON-LD @types and how many pages of the template carry each. */
  schemaCoverage: Record<string, number>;
  /** Fields missing on some pages: field -> count of pages missing it. */
  missingFields: Record<string, number>;
  /** Pairs/groups of near-duplicate pages inside the template. */
  nearDuplicateGroups: string[][];
}

export interface AuditContext {
  config: SeoConfig;
  crawl: CrawlResult;
  graph: LinkGraph;
  templates: TemplateSummary[];
}

export interface AuditRule {
  /** Dotted, stable id. */
  id: string;
  title: string;
  category: FindingCategory;
  defaultSeverity: Severity;
  docs: string[];
  check: (ctx: AuditContext) => Finding[];
}

export interface AuditReport {
  tool: { name: string; version: string };
  site: string;
  generatedAt: string;
  summary: {
    pagesCrawled: number;
    pagesIndexable: number;
    findings: Record<Severity, number>;
    byCategory: Partial<Record<FindingCategory, number>>;
  };
  findings: Finding[];
  templates: TemplateSummary[];
  graph: { orphans: string[]; maxDepth: number };
  hostChecks: HostCheck[];
  /** Optional sections filled by connectors when configured. */
  searchConsole?: SearchConsoleSummary;
  performance?: PerformanceSummary[];
}

export type ReportFormat = 'json' | 'md' | 'table';

// ---------------------------------------------------------------------------
// Baseline / regression
// ---------------------------------------------------------------------------

export interface PageSnapshot {
  status: number;
  title?: string;
  h1?: string;
  canonical?: string;
  indexable: boolean;
  noindex: boolean;
  inSitemap: boolean;
}

export interface Snapshot {
  schemaVersion: 1;
  site: string;
  createdAt: string;
  pages: Record<string, PageSnapshot>;
  findingIds: string[];
}

export type RegressionKind =
  | 'lost-title'
  | 'lost-h1'
  | 'lost-canonical'
  | 'new-noindex'
  | 'dropped-from-sitemap'
  | 'new-error-status'
  | 'page-missing';

export interface Regression {
  kind: RegressionKind;
  url: string;
  before: unknown;
  after: unknown;
}

export interface BaselineDiff {
  baselineCreatedAt: string;
  currentCreatedAt: string;
  regressions: Regression[];
  newFindingIds: string[];
  resolvedFindingIds: string[];
  /** True when regressions.length > 0; the CLI exits 1. */
  failed: boolean;
}

// ---------------------------------------------------------------------------
// Google Search Console (webmasters v3 + searchconsole v1)
// Docs: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
// ---------------------------------------------------------------------------

export type GscDimension = 'country' | 'device' | 'page' | 'query' | 'searchAppearance' | 'date' | 'hour';

export interface GscFilter {
  dimension: 'country' | 'device' | 'page' | 'query' | 'searchAppearance';
  operator: 'contains' | 'equals' | 'notContains' | 'notEquals' | 'includingRegex' | 'excludingRegex';
  expression: string;
}

export interface SearchAnalyticsQuery {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions?: GscDimension[];
  type?: 'web' | 'image' | 'video' | 'news' | 'discover' | 'googleNews';
  filters?: GscFilter[];
  /** 1..25000; the connector pages with startRow up to `maxRows`. */
  rowLimit?: number;
  maxRows?: number;
  dataState?: 'final' | 'all';
}

export interface SearchAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscSitemapStatus {
  path: string;
  lastSubmitted?: string;
  lastDownloaded?: string;
  isPending: boolean;
  isSitemapsIndex: boolean;
  warnings: number;
  errors: number;
  submitted: number;
}

/** Subset of UrlInspectionResult.indexStatusResult. */
export interface UrlInspection {
  url: string;
  verdict: string;
  coverageState?: string;
  robotsTxtState?: string;
  indexingState?: string;
  pageFetchState?: string;
  lastCrawlTime?: string;
  googleCanonical?: string;
  userCanonical?: string;
  crawledAs?: string;
  richResults?: { type: string; issues: string[] }[];
  inspectionResultLink?: string;
}

export interface SearchConsoleSummary {
  siteUrl: string;
  startDate: string;
  endDate: string;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  topQueries: SearchAnalyticsRow[];
  topPages: SearchAnalyticsRow[];
  sitemaps: GscSitemapStatus[];
}

// ---------------------------------------------------------------------------
// PageSpeed Insights v5 + CrUX
// ---------------------------------------------------------------------------

export type PsiStrategy = 'mobile' | 'desktop';
export type CruxFormFactor = 'PHONE' | 'DESKTOP' | 'TABLET';

export interface CruxMetricP75 {
  p75: number | string | null;
  /** good / needs-improvement / poor densities when present. */
  histogram?: { start: number | string; end?: number | string; density: number }[];
}

export interface CruxRecord {
  key: { origin?: string; url?: string; formFactor?: CruxFormFactor };
  metrics: Record<string, CruxMetricP75>;
  collectionPeriod?: { firstDate: string; lastDate: string };
}

export interface PerformanceSummary {
  url: string;
  strategy: PsiStrategy;
  /** Lighthouse lab data (0..1 scores). */
  lab: {
    performance?: number;
    seo?: number;
    accessibility?: number;
    bestPractices?: number;
    lcpMs?: number;
    cls?: number;
    tbtMs?: number;
  };
  /** Field data from PSI loadingExperience or CrUX; undefined when Google has too little traffic. */
  field?: CruxRecord;
  fetchedAt: string;
}

// ---------------------------------------------------------------------------
// Bing Webmaster + IndexNow
// ---------------------------------------------------------------------------

export interface BingQueryStat {
  query: string;
  date: string;
  clicks: number;
  impressions: number;
  avgClickPosition: number;
  avgImpressionPosition: number;
}

export interface IndexNowRequest {
  host: string;
  key: string;
  keyLocation?: string;
  urlList: string[];
}

export interface IndexNowResult {
  dryRun: boolean;
  endpoint: string;
  request: IndexNowRequest;
  status?: number;
  /** Meaning of the status per indexnow.org (200, 202, 400, 403, 422, 429). */
  meaning?: string;
}

// ---------------------------------------------------------------------------
// Keywords (semantic clustering; similarity is NOT search volume)
// ---------------------------------------------------------------------------

export interface KeywordCandidate {
  query: string;
  /** BCP-47 language, e.g. "lt", "nl", "en". */
  lang?: string;
  source: 'user' | 'agent' | 'gsc' | 'adapter';
}

export interface Embedder {
  /** Model id, e.g. "Xenova/paraphrase-multilingual-MiniLM-L12-v2", or "fake" in tests. */
  id: string;
  dimensions: number;
  /** Returns L2-normalised vectors, one per input, same order. */
  embed: (texts: string[]) => Promise<Float32Array[]>;
}

export interface DemandHint {
  source: 'gsc-impressions' | 'wikimedia-pageviews' | 'dataforseo' | 'semrush';
  value: number;
  /** e.g. "2026-09-01..2026-10-31 monthly". */
  period: string;
  /** Plain-language caveat, always set for wikimedia ("topic interest, not search volume"). */
  note: string;
  /** e.g. the Wikipedia article or the GSC query. */
  subject?: string;
}

export interface KeywordCluster {
  id: string;
  /** Representative query (closest to centroid). */
  label: string;
  queries: KeywordCandidate[];
  demand: DemandHint[];
}

export interface ClusterPageMatch {
  clusterId: string;
  status: 'gap' | 'covered' | 'cannibalised';
  pages: { url: string; similarity: number }[];
}

export interface KeywordMapResult {
  model: string;
  clusterThreshold: number;
  pageMatchThreshold: number;
  clusters: KeywordCluster[];
  matches: ClusterPageMatch[];
  /** Always present; repeated in every report. */
  disclaimer: string;
}

export interface KeywordVolume {
  query: string;
  searchVolume: number | null;
  source: 'dataforseo' | 'semrush';
  location?: string;
  language?: string;
}

export interface KeywordVolumeAdapter {
  name: 'dataforseo' | 'semrush';
  /** Paid: never called unless the user configured credentials and passed --paid. */
  volumes: (queries: string[], opts: { location: string; language: string }, deps?: Partial<Deps>) => Promise<KeywordVolume[]>;
}

// ---------------------------------------------------------------------------
// Issues (GitHub via gh, always confirmed)
// ---------------------------------------------------------------------------

export interface IssueDraft {
  title: string;
  body: string;
  labels: string[];
  findingIds: string[];
}
