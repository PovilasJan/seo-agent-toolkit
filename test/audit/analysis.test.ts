import { describe, expect, it } from 'vitest';
import { hammingDistance, simhash, words } from '../../src/audit/similarity.js';
import { assignTemplate, inferTemplates, summariseTemplates } from '../../src/audit/templates.js';
import { buildLinkGraph } from '../../src/audit/graph.js';
import { crawlOf, jsonLd, link, page } from './helpers.js';

describe('similarity', () => {
  it('counts Unicode words after NFC', () => {
    expect(words('Ąžuolų g. 5, Šiauliai — café-bar don’t')).toEqual(['ąžuolų', 'g', '5', 'šiauliai', 'café-bar', 'don’t']);
    // NFD input normalises to the same words.
    expect(words('café')).toEqual(['café']);
  });

  it('near-identical texts are close, different texts are far', () => {
    const base = 'Inflatable river raft for up to six people with paddles and life jackets. Contact the owner to book a trip on the river this summer.';
    const a = simhash(base);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(hammingDistance(a, simhash(base))).toBe(0);
    expect(hammingDistance(a, simhash(`${base} Today.`))).toBeLessThanOrEqual(10);
    expect(hammingDistance(a, simhash('A two-seat canoe on Mirror Lake, pick-up at the north beach, morning slots only and a dry bag included.'))).toBeGreaterThan(10);
    expect(simhash('')).toBe('0000000000000000');
    expect(hammingDistance('ffffffffffffffff', '0000000000000000')).toBe(64);
  });
});

describe('templates', () => {
  it('infers templates from URL shapes', () => {
    const urls = ['/', '/search', '/listings/a', '/listings/b', '/listings/c/', '/cities/x/boats', '/cities/y/boats', '/lt/', '/about/team'].map((p) => `https://e.com${p}`);
    expect(inferTemplates(urls)).toEqual([
      { name: 'cities-boats', pattern: '/cities/*/boats' },
      { name: 'listings', pattern: '/listings/*' },
    ]);
    expect(assignTemplate('https://e.com/listings/z', inferTemplates(urls))).toBe('listings');
    expect(assignTemplate('https://e.com/about/team', inferTemplates(urls))).toBeUndefined();
  });

  it('summarises a template: medians, schema coverage, missing fields, near-duplicates', () => {
    const pages = [
      page('/', { links: [link('/l/a'), link('/l/b'), link('/l/c')] }),
      page('/l/a', { wordCount: 100, jsonLd: [jsonLd({ '@type': 'Product' })], simhash: '00000000000000ff' }),
      page('/l/b', { wordCount: 200, metaDescription: undefined, simhash: '00000000000000fe' }),
      page('/l/c', { wordCount: 300, canonical: undefined, simhash: 'ffffffff00000000' }),
    ];
    const crawl = crawlOf(pages);
    const graph = buildLinkGraph(crawl);
    const [t] = summariseTemplates(crawl, [{ name: 'l', pattern: '/l/*', expectedSchema: ['Product'] }], graph);
    expect(t).toEqual({
      name: 'l',
      pattern: '/l/*',
      pages: 3,
      indexable: 3,
      medianWordCount: 200,
      medianInlinks: 1,
      medianDepth: 1,
      schemaCoverage: { Product: 1 },
      missingFields: { metaDescription: 1, canonical: 1, 'schema:Product': 2 },
      nearDuplicateGroups: [['https://example.com/l/a', 'https://example.com/l/b']],
    });
  });
});

describe('link graph', () => {
  it('computes inlinks, BFS depth, orphans and ignores nofollow and self links', () => {
    const pages = [
      page('/', { links: [link('/a'), link('/'), { ...link('/hidden'), nofollow: true }] }),
      page('/a', { links: [link('/b')] }),
      page('/b', { links: [link('/c')] }),
      page('/c', { links: [link('/d')] }),
      page('/d', { inSitemap: true }),
      page('/hidden', { inSitemap: true }),
      page('/gone', { inSitemap: true, status: 404 }),
    ];
    const g = buildLinkGraph(crawlOf(pages));
    const node = (p: string) => g.nodes.find((n) => n.url === `https://example.com${p}`)!;
    expect(node('/').inlinks).toBe(0);
    expect(node('/d').depth).toBe(4);
    expect(node('/hidden').depth).toBeNull();
    expect(g.orphans).toEqual(['https://example.com/hidden']);
    expect(g.maxDepth).toBe(4);
  });
});
