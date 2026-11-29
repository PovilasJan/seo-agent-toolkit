// Owner: Stream C. Synthetic library results for CLI/MCP tests (no network, no real site).
import type { AuditReport, BaselineDiff, CrawlResult, Finding, PageData, Snapshot } from '../../src/types.js';

export const SITE = 'https://acme-boats.example/';

export function fakePage(path: string, extra: Partial<PageData> = {}): PageData {
  const url = new URL(path, SITE).toString();
  return {
    url,
    finalUrl: url,
    status: 200,
    depth: 1,
    inSitemap: true,
    indexable: true,
    nonIndexableReasons: [],
    title: `Title ${path}`,
    h1: [`H1 ${path}`],
    headings: [],
    hreflang: [],
    links: Array.from({ length: 80 }, (_, i) => ({ href: `${SITE}l${i}`, text: `l${i}`, rel: [], internal: true, nofollow: false })),
    images: [],
    jsonLd: [],
    openGraph: {},
    wordCount: 300,
    textSample: 'x'.repeat(2000),
    simhash: '0000000000000000',
    placeholders: [],
    bytes: 1000,
    ...extra,
  };
}

export function fakeCrawl(): CrawlResult {
  return {
    site: SITE,
    startedAt: '2026-11-30T10:00:00.000Z',
    finishedAt: '2026-11-30T10:00:05.000Z',
    userAgent: 'seo-agent-toolkit/0.1.0',
    robots: { url: `${SITE}robots.txt`, status: 200, groups: [], sitemaps: [], invalidLines: [] },
    sitemaps: [],
    sitemapUrls: [],
    pages: [fakePage('/'), fakePage('/listings/a', { template: 'listing' }), fakePage('/listings/b', { template: 'listing', indexable: false })],
    skipped: [{ url: `${SITE}admin`, reason: 'robots' }],
    hostChecks: [],
    stats: { requested: 4, fetched: 3, errors: 1, durationMs: 5000 },
  };
}

export function fakeFinding(i: number, extra: Partial<Finding> = {}): Finding {
  return {
    id: `title.duplicate:${String(i).padStart(4, '0')}`,
    ruleId: 'title.duplicate',
    severity: 'warning',
    category: 'content',
    message: 'Duplicate title.',
    url: `${SITE}p${i}`,
    evidence: [{ kind: 'text', detail: 'Same title as 3 other pages' }],
    fix: 'Write a unique title per page.',
    docs: ['https://developers.google.com/search/docs/appearance/title-link'],
    ...extra,
  };
}

export function fakeReport(findings: Finding[] = Array.from({ length: 30 }, (_, i) => fakeFinding(i))): AuditReport {
  const count = (s: string): number => findings.filter((f) => f.severity === s).length;
  return {
    tool: { name: 'seo-agent-toolkit', version: '0.1.0' },
    site: SITE,
    generatedAt: '2026-11-30T10:00:06.000Z',
    summary: { pagesCrawled: 3, pagesIndexable: 2, findings: { error: count('error'), warning: count('warning'), notice: count('notice') }, byCategory: { content: findings.length } },
    findings,
    templates: [],
    graph: { orphans: [], maxDepth: 1 },
    hostChecks: [],
  };
}

export function fakeSnapshot(): Snapshot {
  return { schemaVersion: 1, site: SITE, createdAt: '2026-11-29T10:00:00.000Z', pages: {}, findingIds: [] };
}

export function fakeDiff(failed: boolean): BaselineDiff {
  return {
    baselineCreatedAt: '2026-11-29T10:00:00.000Z',
    currentCreatedAt: '2026-11-30T10:00:00.000Z',
    regressions: failed ? [{ kind: 'lost-title', url: `${SITE}a`, before: 'A', after: undefined }] : [],
    newFindingIds: [],
    resolvedFindingIds: [],
    failed,
  };
}
