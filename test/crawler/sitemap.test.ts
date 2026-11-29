import { describe, expect, it } from 'vitest';
import { PoliteFetcher } from '../../src/core/http.js';
import { fetchSitemaps, parseSitemap } from '../../src/crawler/sitemap.js';

const SRC = 'https://example.com/sitemap.xml';

describe('parseSitemap', () => {
  it('reads a urlset with lastmod and hreflang alternates', () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
      <url><loc> https://example.com/a </loc><lastmod>2026-01-01</lastmod>
        <xhtml:link rel="alternate" hreflang="lt" href="https://example.com/lt/a"/></url>
      <url><loc>not a url</loc></url><url></url></urlset>`;
    const p = parseSitemap(xml, SRC);
    expect(p.kind).toBe('urlset');
    expect(p.entries).toEqual([{ loc: 'https://example.com/a', lastmod: '2026-01-01', source: SRC, alternates: [{ hreflang: 'lt', href: 'https://example.com/lt/a' }] }]);
    expect(p.errors).toEqual(['Invalid <loc>: not a url', '<url> without <loc>']);
  });

  it('reads a sitemap index, a text sitemap and rejects junk', () => {
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>', SRC).children).toEqual(['https://example.com/s1.xml']);
    expect(parseSitemap('https://example.com/a\nhttps://example.com/b\n', SRC).kind).toBe('text');
    expect(parseSitemap('<html><body>hi</body></html>', SRC).kind).toBe('invalid');
    expect(parseSitemap('', SRC).kind).toBe('invalid');
  });

  it('flags more than 50,000 URLs', () => {
    const urls = Array.from({ length: 50_001 }, (_, i) => `<url><loc>https://example.com/${i}</loc></url>`).join('');
    expect(parseSitemap(`<urlset>${urls}</urlset>`, SRC).errors).toContain('More than 50000 URLs (50001)');
  });
});

describe('fetchSitemaps', () => {
  const files: Record<string, { status: number; body: string }> = {
    'https://example.com/index.xml': { status: 200, body: '<sitemapindex><sitemap><loc>https://example.com/a.xml</loc></sitemap><sitemap><loc>https://example.com/missing.xml</loc></sitemap><sitemap><loc>https://example.com/private/x.xml</loc></sitemap></sitemapindex>' },
    'https://example.com/a.xml': { status: 200, body: '<urlset><url><loc>https://example.com/1</loc></url><url><loc>https://example.com/2</loc></url><url><loc>https://example.com/1</loc></url></urlset>' },
  };
  const fetcher = new PoliteFetcher({
    userAgent: 'test/1',
    ratePerSecond: 5,
    timeoutMs: 1000,
    maxBytes: 1_000_000,
    deps: {
      fetch: async (u) => {
        const f = files[String(u)];
        return new Response(f?.body ?? 'nope', { status: f?.status ?? 404, headers: { 'content-type': 'application/xml' } });
      },
      sleep: async () => {},
    },
  });

  it('follows indexes, dedupes entries, reports non-200 and robots-blocked files', async () => {
    const r = await fetchSitemaps(fetcher, ['https://example.com/index.xml'], 100, { isAllowed: (u) => !u.includes('/private/') });
    expect(r.entries.map((e) => e.loc)).toEqual(['https://example.com/1', 'https://example.com/2']);
    expect(r.files.map((f) => [f.url, f.kind, f.status])).toEqual([
      ['https://example.com/index.xml', 'sitemapindex', 200],
      ['https://example.com/a.xml', 'urlset', 200],
      ['https://example.com/missing.xml', 'invalid', 404],
      ['https://example.com/private/x.xml', 'invalid', 0],
    ]);
  });

  it('caps the total entries', async () => {
    const r = await fetchSitemaps(fetcher, ['https://example.com/a.xml'], 1);
    expect(r.entries).toHaveLength(1);
  });
});
