// Synthetic crawl data for rule tests (no network).
import type { CrawlResult, PageData } from '../../src/types.js';

export const ORIGIN = 'https://example.com';

export function page(path: string, over: Partial<PageData> = {}): PageData {
  const url = `${ORIGIN}${path}`;
  return {
    url,
    finalUrl: url,
    status: 200,
    contentType: 'text/html',
    depth: 1,
    inSitemap: false,
    indexable: true,
    nonIndexableReasons: [],
    title: `Title ${path}`,
    metaDescription: `Description ${path}`,
    h1: [`H1 ${path}`],
    headings: [],
    canonical: url,
    htmlLang: 'en',
    charset: 'utf-8',
    hreflang: [],
    links: [],
    images: [],
    jsonLd: [],
    openGraph: {},
    wordCount: 300,
    textSample: `Text of ${path}`,
    simhash: Math.abs([...path].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(16).padStart(16, 'f').slice(0, 16),
    placeholders: [],
    bytes: 1000,
    ...over,
  };
}

export const link = (path: string, text = 'x'): PageData['links'][number] => ({ href: `${ORIGIN}${path}`, text, rel: [], internal: true, nofollow: false });

export const jsonLd = (obj: unknown): PageData['jsonLd'][number] => {
  const types: string[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object') {
      const t = (n as Record<string, unknown>)['@type'];
      if (typeof t === 'string') types.push(t);
      if ((n as Record<string, unknown>)['@graph']) walk((n as Record<string, unknown>)['@graph']);
    }
  };
  walk(obj);
  return { raw: JSON.stringify(obj), parsed: obj, types };
};

export function crawlOf(pages: PageData[], over: Partial<CrawlResult> = {}): CrawlResult {
  return {
    site: `${ORIGIN}/`,
    startedAt: '2026-11-30T00:00:00.000Z',
    finishedAt: '2026-11-30T00:00:01.000Z',
    userAgent: 'test/1',
    robots: { url: `${ORIGIN}/robots.txt`, status: 404, groups: [], sitemaps: [], invalidLines: [] },
    sitemaps: [],
    sitemapUrls: pages.filter((p) => p.inSitemap).map((p) => p.url),
    pages,
    skipped: [],
    hostChecks: [],
    stats: { requested: pages.length, fetched: pages.length, errors: 0, durationMs: 1 },
    ...over,
  };
}
