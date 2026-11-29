import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DemandHint, Embedder, KeywordCandidate, PageData } from '../../src/types.js';
import { averageLinkage, clusterQueries } from '../../src/keywords/cluster.js';
import { createFakeEmbedder } from '../../src/keywords/fake-embedder.js';
import { mapClustersToPages, pageText } from '../../src/keywords/map.js';
import { attachDemand } from '../../src/keywords/demand.js';
import { buildKeywordMap } from '../../src/keywords/keyword-map.js';
import { KEYWORD_DISCLAIMER } from '../../src/keywords/disclaimer.js';
import { dot, l2normalise, normaliseQuery } from '../../src/keywords/vectors.js';

const fx = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/keywords/multilingual.json', import.meta.url)), 'utf8')) as {
  clusterThreshold: number;
  queries: KeywordCandidate[];
  expectedGroups: string[][];
};

const groupsOf = (clusters: { queries: KeywordCandidate[] }[]) =>
  clusters.map((c) => c.queries.map((q) => normaliseQuery(q.query)).sort()).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));

function page(url: string, title: string, extra: Partial<PageData> = {}): PageData {
  return {
    url,
    finalUrl: url,
    status: 200,
    depth: 1,
    inSitemap: true,
    indexable: true,
    nonIndexableReasons: [],
    title,
    h1: [title],
    headings: [],
    hreflang: [],
    links: [],
    images: [],
    jsonLd: [],
    openGraph: {},
    wordCount: 200,
    textSample: '',
    simhash: '0000000000000000',
    placeholders: [],
    bytes: 1000,
    ...extra,
  };
}

describe('fake embedder', () => {
  it('is deterministic, L2-normalised and NFC/case-insensitive', async () => {
    const e = createFakeEmbedder(32);
    const [a, b, c] = await e.embed(['Valčių nuoma', 'valčių NUOMA', 'boot huren']);
    expect(dot(a!, a!)).toBeCloseTo(1, 5);
    expect(dot(a!, b!)).toBeCloseTo(1, 5); // NFD input normalises to the same text
    expect(dot(a!, c!)).toBeLessThan(0.5);
    expect(Array.from((await e.embed(['Valčių nuoma']))[0]!)).toEqual(Array.from(a!));
    expect(e).toMatchObject({ id: 'fake', dimensions: 32 });
  });
});

describe('clusterQueries', () => {
  it('groups the LT/NL/EN fixture as expected and dedupes case variants', async () => {
    const clusters = await clusterQueries(fx.queries, createFakeEmbedder(), fx.clusterThreshold);
    expect(groupsOf(clusters)).toEqual([...fx.expectedGroups].map((g) => [...g].sort()).sort((a, b) => (a[0]! < b[0]! ? -1 : 1)));
    expect(clusters.reduce((n, c) => n + c.queries.length, 0)).toBe(8); // "Valčių nuoma Nida" duplicate dropped
    for (const c of clusters) {
      expect(c.id).toMatch(/^kc_[0-9a-f]{10}$/);
      expect(c.queries.map((q) => q.query)).toContain(c.label);
      expect(c.demand).toEqual([]);
    }
  });

  it('is deterministic: same ids, labels and order for shuffled input', async () => {
    const e = createFakeEmbedder();
    const a = await clusterQueries(fx.queries, e, fx.clusterThreshold);
    const b = await clusterQueries([...fx.queries].reverse(), createFakeEmbedder(), fx.clusterThreshold);
    expect(b.map((c) => [c.id, c.label])).toEqual(a.map((c) => [c.id, c.label]));
  });

  it('threshold 1 gives singletons; empty input gives nothing; bad threshold is rejected', async () => {
    const e = createFakeEmbedder();
    const singles = await clusterQueries(fx.queries.slice(0, 4), e, 1);
    expect(singles).toHaveLength(4);
    expect(await clusterQueries([{ query: '  ', source: 'user' }], e, 0.5)).toEqual([]);
    await expect(clusterQueries(fx.queries, e, 0)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('nearest-neighbour chain matches naive average linkage on random vectors', () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
    const vecs = Array.from({ length: 40 }, () => l2normalise(Float32Array.from({ length: 6 }, rand)));
    for (const t of [0.2, 0.5, 0.8]) {
      const fast = averageLinkage(vecs, t).map((g) => [...g].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
      // Naive: repeatedly merge the most similar pair (average linkage) while it is >= t.
      let groups = vecs.map((_, i) => [i]);
      const sim = (a: number[], b: number[]) => {
        let s = 0;
        for (const i of a) for (const j of b) s += 1 - (1 - dot(vecs[i]!, vecs[j]!));
        return s / (a.length * b.length);
      };
      for (;;) {
        let best: [number, number, number] | undefined;
        for (let i = 0; i < groups.length; i++)
          for (let j = i + 1; j < groups.length; j++) {
            const s = sim(groups[i]!, groups[j]!);
            if (!best || s > best[2]) best = [i, j, s];
          }
        if (!best || best[2] < t) break;
        const [i, j] = best;
        groups = groups.filter((_, k) => k !== i && k !== j).concat([[...groups[i]!, ...groups[j]!]]);
      }
      const naive = groups.map((g) => [...g].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
      expect(fast, `threshold ${t}`).toEqual(naive);
    }
  });
});

describe('mapClustersToPages', () => {
  it('marks covered, cannibalised and gap; skips non-indexable pages', async () => {
    const e = createFakeEmbedder();
    const clusters = await clusterQueries(fx.queries, e, fx.clusterThreshold);
    const pages = [
      page('https://example.com/lt/valciu-nuoma-nida', 'Valčių nuoma Nidoje', { textSample: 'Valčių nuoma Nida ir Nidoje' }),
      page('https://example.com/nl/boot-huren-amsterdam', 'Boot huren Amsterdam'),
      page('https://example.com/nl/boot-huren', 'Boot huren in Amsterdam'),
      page('https://example.com/fishing-noindex', 'Fishing charter Lisbon', { indexable: false }),
      page('https://example.com/gone', 'Fishing charters Lisbon', { status: 404 }),
    ];
    const matches = await mapClustersToPages(clusters, pages, e, 0.6);
    const byLabel = new Map(clusters.map((c, i) => [normaliseQuery(c.label), matches[i]!]));
    const lt = [...byLabel].find(([l]) => l.startsWith('valčių'))![1];
    const nl = [...byLabel].find(([l]) => l.includes('huren'))![1];
    const en = [...byLabel].find(([l]) => l.startsWith('fishing'))![1];
    expect(lt.status).toBe('covered');
    expect(lt.pages.map((p) => p.url)).toEqual(['https://example.com/lt/valciu-nuoma-nida']);
    expect(nl.status).toBe('cannibalised');
    expect(nl.pages).toHaveLength(2);
    expect(nl.pages[0]!.similarity).toBeGreaterThanOrEqual(nl.pages[1]!.similarity);
    expect(en).toMatchObject({ status: 'gap', pages: [] });
    expect(matches.map((m) => m.clusterId)).toEqual(clusters.map((c) => c.id));
  });

  it('page text = title | h1 | first 300 chars', () => {
    const t = pageText(page('https://e/x', 'T', { h1: ['H'], textSample: 'x'.repeat(400) }));
    expect(t).toBe(`T | H | ${'x'.repeat(300)}`);
  });
});

describe('attachDemand', () => {
  it('adds GSC impressions per matching query and extra hints by id/label/query, without mutating', async () => {
    const clusters = await clusterQueries(fx.queries, createFakeEmbedder(), fx.clusterThreshold);
    const nl = clusters.find((c) => c.label.toLowerCase().includes('huren'))!;
    const wiki: DemandHint = { source: 'wikimedia-pageviews', value: 1234, period: '2026-09-01..2026-10-31 monthly', note: 'topic interest, not search volume', subject: 'nl:Sloep' };
    const out = attachDemand(clusters, {
      gscQueryRows: [
        { keys: ['Boot huren Amsterdam'], clicks: 1, impressions: 40, ctr: 0.025, position: 9 },
        { keys: ['boot huren amsterdam'], clicks: 0, impressions: 5, ctr: 0, position: 20 },
        { keys: ['unrelated query'], clicks: 0, impressions: 999, ctr: 0, position: 50 },
      ],
      gscPeriod: '2026-11-01..2026-11-28',
      extra: { 'sloep huren amsterdam': [wiki] },
    });
    const nlOut = out.find((c) => c.id === nl.id)!;
    expect(nlOut.demand).toEqual([
      { source: 'gsc-impressions', value: 45, period: '2026-11-01..2026-11-28', note: expect.stringContaining('not total market search volume'), subject: 'Boot huren Amsterdam' },
      wiki,
    ]);
    expect(nl.demand).toEqual([]); // input untouched
    expect(out.flatMap((c) => c.demand).some((d) => d.value === 999)).toBe(false);
    expect(attachDemand(clusters, {}).every((c) => c.demand.length === 0)).toBe(true);
  });
});

describe('buildKeywordMap', () => {
  it('returns the contract shape with the disclaimer', async () => {
    const embedder: Embedder = createFakeEmbedder();
    const r = await buildKeywordMap({
      queries: ['boot huren amsterdam', { query: 'boot huren in amsterdam', source: 'agent' }],
      pages: [page('https://example.com/nl/boot', 'Boot huren Amsterdam')],
      embedder,
      clusterThreshold: 0.5,
      pageMatchThreshold: 0.6,
      gscQueryRows: [{ keys: ['boot huren amsterdam'], clicks: 1, impressions: 7, ctr: 0.1, position: 5 }],
    });
    expect(r.disclaimer).toBe(KEYWORD_DISCLAIMER);
    expect(r.disclaimer).toMatch(/Similarity is not search volume/);
    expect(r).toMatchObject({ model: 'fake', clusterThreshold: 0.5, pageMatchThreshold: 0.6 });
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0]!.demand[0]).toMatchObject({ source: 'gsc-impressions', value: 7 });
    expect(r.matches[0]).toMatchObject({ status: 'covered' });
  });
});
