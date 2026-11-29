// Public library API. Owner: scaffold (PM). Streams add exports here only through the PR that adds the module.
export type * from './types.js';
export { SeoError, isSeoError } from './core/errors.js';
export { loadConfig, parseConfig, configFromEnv, CONFIG_FILE } from './core/config.js';
export { PoliteFetcher, apiFetch, redact } from './core/http.js';
export { FileCache } from './core/cache.js';
export { normaliseUrl, matchesPattern, sameOrigin } from './core/url.js';
export { TOOL_NAME, TOOL_VERSION, DEFAULT_USER_AGENT } from './core/version.js';

// Stream A
export { parseRobots, isAllowed, fetchRobots } from './crawler/robots.js';
export { parseSitemap, fetchSitemaps } from './crawler/sitemap.js';
export { extractPage } from './crawler/extract.js';
export { createRenderer, diffRendered } from './crawler/render.js';
export { deriveHostVariants, checkHostVariants } from './crawler/hosts.js';
export { crawlSite } from './crawler/crawl.js';
export { simhash, hammingDistance } from './audit/similarity.js';
export { buildLinkGraph } from './audit/graph.js';
export { inferTemplates, summariseTemplates } from './audit/templates.js';
export { allRules } from './audit/rules/index.js';
export { runAudit } from './audit/audit.js';
export { toSnapshot, diffSnapshots, saveSnapshot, loadLatestSnapshot } from './audit/baseline.js';
export { renderReport, renderBaselineDiff } from './report/render.js';
// Stream A additions for the CLI/MCP (gate exit codes, snapshot by id, PSI/CrUX findings, rule catalog).
export { gateFailed, attachPerformance, sortFindings } from './audit/audit.js';
export { baselineExitCode, loadSnapshot, snapshotId } from './audit/baseline.js';
export { performanceFindings } from './audit/rules/perf.js';
export { ruleCatalog } from './report/render.js';
export { productToken, groupsFor } from './crawler/robots.js';

// Stream B
export { getGoogleAccessToken, GSC_READONLY_SCOPE } from './connectors/google-auth.js';
export { querySearchAnalytics, listSitemaps, inspectUrl, searchConsoleSummary } from './connectors/gsc.js';
export { runPageSpeed } from './connectors/psi.js';
export { queryCrux } from './connectors/crux.js';
export { getBingQueryStats, getBingSubmissionQuota } from './connectors/bing.js';
export { submitIndexNow } from './connectors/indexnow.js';
export { wikiPageviews } from './connectors/wikimedia.js';
export { createEmbedder } from './keywords/embedder.js';
export { createFakeEmbedder } from './keywords/fake-embedder.js';
export { clusterQueries } from './keywords/cluster.js';
export { mapClustersToPages } from './keywords/map.js';
export { attachDemand } from './keywords/demand.js';
export { KEYWORD_DISCLAIMER } from './keywords/disclaimer.js';
export { dataForSeoAdapter } from './keywords/adapters/dataforseo.js';
export { semrushAdapter } from './keywords/adapters/semrush.js';

// Stream B additions beyond the scaffold stubs (notes/22-stream-b.md)
export { GSC_WRITE_SCOPE, authorizeInstalledApp, googleAuthFromConfig } from './connectors/google-auth.js';
export { submitSitemap, gscDateRange } from './connectors/gsc.js';
export type { SitemapSubmitResult } from './connectors/gsc.js';
export { queryCruxHistory } from './connectors/crux.js';
export type { CruxHistory } from './connectors/crux.js';
export { validateIndexNowRequest, checkKeyFile } from './connectors/indexnow.js';
export { wikiPageviewsMany } from './connectors/wikimedia.js';
export { buildKeywordMap } from './keywords/keyword-map.js';
export { DOORWAY_REMINDER } from './keywords/disclaimer.js';
export { DATAFORSEO_COST_NOTE } from './keywords/adapters/dataforseo.js';
export { SEMRUSH_COST_NOTE } from './keywords/adapters/semrush.js';

// Stream C
export { draftIssues, createIssues, draftId } from './issues/github.js';
export { createServer as createMcpServer } from './mcp/server.js';
