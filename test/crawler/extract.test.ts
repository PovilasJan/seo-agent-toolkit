import { describe, expect, it } from 'vitest';
import { extractPage } from '../../src/crawler/extract.js';
import { diffRendered } from '../../src/crawler/render.js';
import type { FetchResult } from '../../src/types.js';

const fetched = (body: string, extra: Partial<FetchResult> = {}): FetchResult => ({
  requestedUrl: 'https://example.com/p',
  finalUrl: 'https://example.com/p',
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  redirectChain: [],
  contentType: 'text/html; charset=utf-8',
  body,
  bytes: body.length,
  truncated: false,
  fetchedAt: '2026-11-30T00:00:00.000Z',
  durationMs: 1,
  ...extra,
});
const ctx = { site: 'https://example.com/', depth: 1, inSitemap: true };

const PAGE = `<!doctype html><html lang="lt"><head><meta charset="utf-8"><title> Valčių  nuoma </title>
<meta name="description" content="Aprašas"><link rel="canonical" href="/p">
<link rel="alternate" hreflang="lt" href="https://example.com/p"><link rel="alternate" hreflang="en" href="/en/p">
<meta property="og:title" content="OG">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"X"},{"@type":["Product","schema:Thing"]}]}</script>
<script type="application/ld+json">{bad json</script></head>
<body><nav><a href="/nav">Nav</a></nav><main><h1>Ąžuolas</h1><h2>Sub</h2><p>Žodžiai čia, Één café.</p>
<a href="/x#frag" rel="nofollow">X</a><a href="https://other.com/">Out</a><a href="mailto:a@b.c">m</a><a href="#top">t</a>
<img src="/a.jpg"><img src="/b.jpg" alt="" srcset="/b2.jpg 2x"><img src="/c.jpg" alt="C" width="10" height="5"></main>
<footer>Footer words here</footer></body></html>`;

describe('extractPage', () => {
  it('extracts head, links, images, JSON-LD and Unicode text', () => {
    const p = extractPage(fetched(PAGE), ctx);
    expect(p.title).toBe('Valčių nuoma');
    expect(p.metaDescription).toBe('Aprašas');
    expect(p.canonical).toBe('/p');
    expect(p.htmlLang).toBe('lt');
    expect(p.charset).toBe('utf-8');
    expect(p.hreflang).toEqual([
      { hreflang: 'lt', href: 'https://example.com/p' },
      { hreflang: 'en', href: '/en/p' },
    ]);
    expect(p.h1).toEqual(['Ąžuolas']);
    expect(p.headings.map((h) => h.level)).toEqual([1, 2]);
    expect(p.links.map((l) => [l.href, l.internal, l.nofollow])).toEqual([
      ['https://example.com/nav', true, false],
      ['https://example.com/x', true, true],
      ['https://other.com/', false, false],
    ]);
    expect(p.images.map((i) => i.alt)).toEqual([null, '', 'C']);
    expect(p.images[1]!.hasSrcset).toBe(true);
    expect(p.jsonLd[0]!.types).toEqual(['Organization', 'Product', 'Thing']);
    expect(p.jsonLd[1]!.parseError).toBeTruthy();
    expect(p.openGraph).toEqual({ 'og:title': 'OG' });
    // main only: nav/footer words are not counted; diacritics kept.
    expect(p.textSample).toContain('Žodžiai čia, Één café.');
    expect(p.textSample).not.toContain('Footer');
    expect(p.wordCount).toBe(10);
    expect(p.indexable).toBe(true);
    expect(p.simhash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('noindex, X-Robots-Tag and canonical elsewhere make a page non-indexable', () => {
    const p = extractPage(
      fetched('<html><head><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="https://example.com/other"></head><body><a href="/a">a</a></body></html>', {
        headers: { 'x-robots-tag': 'noindex', 'content-type': 'text/html' },
      }),
      ctx,
    );
    expect(p.nonIndexableReasons).toEqual(['meta-robots-noindex', 'x-robots-tag-noindex', 'canonical-elsewhere']);
    expect(p.links[0]!.nofollow).toBe(true);
  });

  it('detects skeleton placeholders and empty app roots; body text without <main>', () => {
    const p = extractPage(fetched('<html><body><header>Top menu</header><div id="root"></div><p class="s">Loading the page…</p></body></html>'), ctx);
    expect(p.placeholders).toEqual(['Loading the page…', 'empty #root container']);
    expect(p.textSample).toBe('Loading the page…');
  });

  it('non-HTML and error responses give an empty, non-indexable page', () => {
    const p = extractPage(fetched('', { status: 0, body: undefined, contentType: undefined, headers: {}, error: { code: 'NETWORK', message: 'x' } }), ctx);
    expect(p.indexable).toBe(false);
    expect(p.nonIndexableReasons).toContain('non-200');
    const pdf = extractPage(fetched('%PDF', { contentType: 'application/pdf' }), ctx);
    expect(pdf.nonIndexableReasons).toEqual(['non-html']);
  });
});

describe('diffRendered', () => {
  it('lists what only exists after JS', () => {
    const raw = extractPage(fetched('<html><head><title>A</title></head><body><main><p>Loading…</p><a href="/n">n</a></main></body></html>'), ctx);
    const rendered = extractPage(
      fetched('<html><head><title>B</title><script type="application/ld+json">{"@type":"Product"}</script></head><body><main><h1>Find</h1><a href="/n">n</a><a href="/l1">1</a><a href="/l2">2</a><a href="/l2">2</a></main></body></html>'),
      ctx,
    );
    const d = diffRendered(raw, rendered).onlyAfterJs;
    expect(d).toMatchObject({ title: 'B', h1: ['Find'], internalLinks: 2, jsonLdTypes: ['Product'], linkSample: ['https://example.com/l1', 'https://example.com/l2'] });
    expect(d.wordCountRendered).toBeGreaterThan(0);
  });
});
