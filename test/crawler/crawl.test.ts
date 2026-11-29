import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { crawlSite } from '../../src/crawler/crawl.js';
import { deriveHostVariants, swapWww } from '../../src/crawler/hosts.js';
import { runAudit } from '../../src/audit/audit.js';
import type { Deps } from '../../src/types.js';

type Route = { status: number; body?: string; location?: string; type?: string };

/** Fake site: a fetch that answers from a URL map, recording every request. */
function fakeSite(routes: Record<string, Route>): { deps: Partial<Deps>; calls: string[] } {
  const calls: string[] = [];
  let clock = 0;
  return {
    calls,
    deps: {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      fetch: async (input) => {
        const u = String(input);
        calls.push(u);
        const r = routes[u] ?? { status: 404, body: '<html><body>nf</body></html>' };
        const headers: Record<string, string> = { 'content-type': r.type ?? 'text/html; charset=utf-8' };
        if (r.location) headers['location'] = r.location;
        return new Response(r.body ?? '', { status: r.status, headers });
      },
    },
  };
}

const html = (body: string, head = ''): string => `<html lang="en"><head><title>T</title>${head}</head><body><main><h1>H</h1>${body}</main></body></html>`;

describe('hosts', () => {
  it('derives www/apex and http variants; none for localhost or IPs', () => {
    expect(deriveHostVariants('https://example.com/')).toEqual(['https://www.example.com/', 'http://example.com/', 'http://www.example.com/']);
    expect(deriveHostVariants('https://www.example.com/')).toEqual(['https://example.com/', 'http://www.example.com/', 'http://example.com/']);
    expect(deriveHostVariants('http://localhost:3000/')).toEqual([]);
    expect(swapWww('127.0.0.1')).toBeUndefined();
  });
});

describe('crawlSite', () => {
  it('adopts the www origin when the apex 301s to it, and checks the remaining variants', async () => {
    const { deps, calls } = fakeSite({
      'https://example.com/robots.txt': { status: 404 },
      'https://example.com/': { status: 301, location: 'https://www.example.com/' },
      'https://www.example.com/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /private', type: 'text/plain' },
      'https://www.example.com/sitemap.xml': { status: 404 },
      'http://www.example.com/': { status: 301, location: 'https://www.example.com/' },
      'http://example.com/': { status: 302, location: 'https://example.com/' },
      'https://www.example.com/': { status: 200, body: html('<a href="/a">a</a><a href="/private/x">p</a><a href="https://elsewhere.com/">e</a>') },
      'https://www.example.com/a': { status: 200, body: html('<a href="/">home</a>') },
    });
    const c = await crawlSite(parseConfig({ site: 'https://example.com/' }), {}, deps);
    expect(calls[0]).toBe('https://example.com/robots.txt');
    expect(c.site).toBe('https://www.example.com/');
    expect(c.pages.map((p) => p.url)).toEqual(['https://www.example.com/', 'https://www.example.com/a']);
    expect(c.skipped).toContainEqual({ url: 'https://www.example.com/private/x', reason: 'robots' });
    expect(calls.some((u) => u.includes('elsewhere.com') || u.includes('/private/'))).toBe(false);
    expect(c.hostChecks).toEqual([
      { url: 'https://example.com/', status: 301, location: 'https://www.example.com/', redirectsToCanonical: true },
      { url: 'http://www.example.com/', status: 301, location: 'https://www.example.com/', redirectsToCanonical: true },
      { url: 'http://example.com/', status: 302, location: 'https://example.com/', redirectsToCanonical: false },
    ]);
    // A missing, undeclared /sitemap.xml is not reported.
    expect(c.sitemaps).toEqual([]);
    const report = runAudit(c, parseConfig({ site: 'https://example.com/' }));
    expect(report.findings.filter((f) => f.ruleId === 'hosts.variant-not-redirected').map((f) => f.url)).toEqual(['http://example.com/']);
  });

  it('stops when robots.txt is unreachable (5xx = complete disallow)', async () => {
    const { deps, calls } = fakeSite({ 'https://example.com/robots.txt': { status: 503 } });
    const c = await crawlSite(parseConfig({ site: 'https://example.com/' }), {}, deps);
    expect(c.pages).toEqual([]);
    // 503 is retried twice by PoliteFetcher, then nothing else is requested.
    expect(calls.every((u) => u.endsWith('/robots.txt'))).toBe(true);
    const report = runAudit(c, parseConfig({ site: 'https://example.com/' }));
    expect(report.findings.map((f) => f.ruleId)).toEqual(['robots.unreachable']);
  });

  it('records redirect hops as pages, flags chains, and never follows off-site redirects', async () => {
    const { deps, calls } = fakeSite({
      'https://example.com/robots.txt': { status: 404 },
      'https://example.com/': { status: 200, body: html('<a href="/old">old</a><a href="/out">out</a><a href="/doc.pdf">pdf</a>') },
      'https://example.com/old': { status: 301, location: '/older' },
      'https://example.com/older': { status: 308, location: 'https://example.com/new' },
      'https://example.com/new': { status: 200, body: html('') },
      'https://example.com/out': { status: 302, location: 'https://other.example.org/' },
      'https://example.com/doc.pdf': { status: 200, type: 'application/pdf', body: '%PDF' },
    });
    const cfg = parseConfig({ site: 'https://example.com/', crawl: { hostVariants: [] } });
    const c = await crawlSite(cfg, {}, deps);
    expect(calls.some((u) => u.includes('other.example.org'))).toBe(false);
    expect(c.skipped).toContainEqual({ url: 'https://other.example.org/', reason: 'off-site' });
    expect(c.skipped).toContainEqual({ url: 'https://example.com/doc.pdf', reason: 'non-html' });
    const old = c.pages.find((p) => p.url === 'https://example.com/old')!;
    expect([old.status, old.finalUrl, old.indexable]).toEqual([301, 'https://example.com/older', false]);
    expect(c.pages.find((p) => p.url === 'https://example.com/new')!.depth).toBe(3);
    const report = runAudit(c, cfg);
    const chain = report.findings.find((f) => f.ruleId === 'redirect.chain')!;
    expect(chain.url).toBe('https://example.com/old');
    expect(chain.relatedUrls).toEqual(['https://example.com/older', 'https://example.com/new']);
  });

  it('honours include/exclude, maxDepth and an abort signal', async () => {
    const { deps } = fakeSite({
      'https://example.com/robots.txt': { status: 404 },
      'https://example.com/': { status: 200, body: html('<a href="/blog/1">b</a><a href="/shop/1">s</a><a href="/admin/x">a</a>') },
      'https://example.com/shop/1': { status: 200, body: html('<a href="/shop/2">2</a>') },
      'https://example.com/shop/2': { status: 200, body: html('') },
    });
    const cfg = parseConfig({ site: 'https://example.com/', crawl: { include: ['/shop/**'], exclude: ['/admin/**'], maxDepth: 1, hostVariants: [] } });
    const c = await crawlSite(cfg, {}, deps);
    expect(c.pages.map((p) => p.url)).toEqual(['https://example.com/', 'https://example.com/shop/1']);
    expect(c.skipped.map((s) => [new URL(s.url).pathname, s.reason])).toEqual([
      ['/blog/1', 'excluded'],
      ['/admin/x', 'excluded'],
      ['/shop/2', 'max-depth'],
    ]);
    const ac = new AbortController();
    ac.abort();
    const aborted = await crawlSite(cfg, { signal: ac.signal }, deps);
    expect(aborted.pages).toEqual([]);
  });

  it('fails fast with OPTIONAL_DEP_MISSING when rendering is requested without playwright', async () => {
    let has = true;
    await import('playwright' as string).catch(() => (has = false));
    if (has) return;
    const { deps } = fakeSite({});
    await expect(crawlSite(parseConfig({ site: 'https://example.com/', crawl: { render: 'auto' } }), {}, deps)).rejects.toMatchObject({ code: 'OPTIONAL_DEP_MISSING' });
  });
});
