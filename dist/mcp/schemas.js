// Owner: Stream C. zod schemas for MCP tool inputs and outputs, mirroring src/types.ts.
// Output schemas are validated by the SDK on every successful call (McpServer.validateToolOutput),
// so they describe the contract loosely (extra fields allowed) rather than duplicating every field.
import * as z from 'zod';
import { httpUrl } from '../core/config.js';
export const url = httpUrl();
export const severity = z.enum(['error', 'warning', 'notice']);
export const category = z.enum([
    'crawlability',
    'indexability',
    'rendering',
    'content',
    'duplicates',
    'links',
    'structured-data',
    'i18n',
    'local',
    'performance',
    'hosts',
    'sitemap',
    'search-console',
    'keywords',
]);
export const renderMode = z.enum(['off', 'auto', 'always']);
export const crawlId = z.string().regex(/^\d{8}T\d{6}Z(-\d+)?$/, 'ids look like 20261130T101500Z');
export const templateDef = z.object({
    name: z.string().min(1),
    pattern: z.string().startsWith('/'),
    minWordCount: z.number().int().min(0).optional(),
    entityLinkPattern: z.string().startsWith('/').optional(),
    minEntityLinks: z.number().int().min(0).optional(),
    expectedSchema: z.array(z.string()).optional(),
});
export const evidence = z.looseObject({ kind: z.string(), detail: z.string(), value: z.unknown().optional() });
export const finding = z.looseObject({
    id: z.string(),
    ruleId: z.string(),
    severity,
    category: z.string(),
    message: z.string(),
    url: z.string().optional(),
    template: z.string().optional(),
    relatedUrls: z.array(z.string()).optional(),
    evidence: z.array(evidence),
    fix: z.string(),
    docs: z.array(z.string()),
});
export const auditSummary = z.looseObject({
    pagesCrawled: z.number(),
    pagesIndexable: z.number(),
    findings: z.looseObject({ error: z.number(), warning: z.number(), notice: z.number() }),
    byCategory: z.record(z.string(), z.number()),
});
export const templateSummary = z.looseObject({
    name: z.string(),
    pattern: z.string(),
    pages: z.number(),
    indexable: z.number(),
    medianWordCount: z.number(),
    medianInlinks: z.number(),
    medianDepth: z.number().nullable(),
    schemaCoverage: z.record(z.string(), z.number()),
    missingFields: z.record(z.string(), z.number()),
    nearDuplicateGroups: z.array(z.array(z.string())),
});
export const hostCheck = z.looseObject({ url: z.string(), status: z.number(), location: z.string().optional(), redirectsToCanonical: z.boolean() });
export const pageData = z.looseObject({
    url: z.string(),
    finalUrl: z.string(),
    status: z.number(),
    indexable: z.boolean(),
    nonIndexableReasons: z.array(z.string()),
    title: z.string().optional(),
    metaDescription: z.string().optional(),
    h1: z.array(z.string()),
    canonical: z.string().optional(),
    wordCount: z.number(),
    textSample: z.string(),
});
export const onlyAfterJs = z.looseObject({
    title: z.string().optional(),
    metaDescription: z.string().optional(),
    canonical: z.string().optional(),
    h1: z.array(z.string()),
    internalLinks: z.number(),
    linkSample: z.array(z.string()),
    jsonLdTypes: z.array(z.string()),
    wordCountRaw: z.number(),
    wordCountRendered: z.number(),
});
export const sitemapFile = z.looseObject({ url: z.string(), kind: z.string(), status: z.number(), entries: z.number(), errors: z.array(z.string()) });
export const regression = z.looseObject({ kind: z.string(), url: z.string(), before: z.unknown().optional(), after: z.unknown().optional() });
export const baselineDiff = z.looseObject({
    baselineCreatedAt: z.string(),
    currentCreatedAt: z.string(),
    regressions: z.array(regression),
    newFindingIds: z.array(z.string()),
    resolvedFindingIds: z.array(z.string()),
    failed: z.boolean(),
});
export const analyticsRow = z.looseObject({ keys: z.array(z.string()), clicks: z.number(), impressions: z.number(), ctr: z.number(), position: z.number() });
export const totals = z.looseObject({ clicks: z.number(), impressions: z.number(), ctr: z.number(), position: z.number() });
export const gscSitemap = z.looseObject({
    path: z.string(),
    lastSubmitted: z.string().optional(),
    lastDownloaded: z.string().optional(),
    isPending: z.boolean(),
    isSitemapsIndex: z.boolean(),
    warnings: z.number(),
    errors: z.number(),
    submitted: z.number(),
});
export const gscDimension = z.enum(['country', 'device', 'page', 'query', 'searchAppearance', 'date', 'hour']);
export const gscFilter = z.object({
    dimension: z.enum(['country', 'device', 'page', 'query', 'searchAppearance']),
    operator: z.enum(['contains', 'equals', 'notContains', 'notEquals', 'includingRegex', 'excludingRegex']),
    expression: z.string().min(1),
});
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
export const urlInspection = z.looseObject({ url: z.string(), verdict: z.string() });
export const cruxRecord = z.looseObject({ key: z.looseObject({}), metrics: z.record(z.string(), z.unknown()) });
export const cruxHistory = z.looseObject({
    key: z.looseObject({}),
    periods: z.array(z.looseObject({ firstDate: z.string(), lastDate: z.string() })),
    p75: z.record(z.string(), z.array(z.union([z.number(), z.string(), z.null()]))),
});
export const performanceSummary = z.looseObject({ url: z.string(), strategy: z.enum(['mobile', 'desktop']), lab: z.looseObject({}), fetchedAt: z.string() });
export const bingQueryStat = z.looseObject({
    query: z.string(),
    date: z.string(),
    clicks: z.number(),
    impressions: z.number(),
    avgClickPosition: z.number(),
    avgImpressionPosition: z.number(),
});
export const indexNowResult = z.looseObject({
    dryRun: z.boolean(),
    endpoint: z.string(),
    request: z.looseObject({ host: z.string(), key: z.string(), keyLocation: z.string().optional(), urlList: z.array(z.string()) }),
    status: z.number().optional(),
    meaning: z.string().optional(),
});
export const keywordCandidate = z.object({
    query: z.string().min(1),
    lang: z.string().optional(),
    source: z.enum(['user', 'agent', 'gsc', 'adapter']),
});
export const demandHint = z.looseObject({ source: z.string(), value: z.number(), period: z.string(), note: z.string(), subject: z.string().optional() });
export const keywordCluster = z.looseObject({ id: z.string(), label: z.string(), queries: z.array(z.looseObject({ query: z.string() })), demand: z.array(demandHint) });
export const clusterMatch = z.looseObject({
    clusterId: z.string(),
    status: z.enum(['gap', 'covered', 'cannibalised']),
    pages: z.array(z.looseObject({ url: z.string(), similarity: z.number() })),
});
export const keywordVolume = z.looseObject({ query: z.string(), searchVolume: z.number().nullable(), source: z.string() });
export const issueDraft = z.looseObject({ draftId: z.string(), title: z.string(), body: z.string(), labels: z.array(z.string()), findingIds: z.array(z.string()) });
//# sourceMappingURL=schemas.js.map