// Owner: Stream A. Template detection and per-template summaries.
import type { CrawlResult, LinkGraph, PageData, TemplateDef, TemplateSummary } from '../types.js';
import { matchesPattern } from '../core/url.js';
import { hammingDistance } from './similarity.js';

/** Default content.thin threshold (visible words) when a template sets none. A heuristic starting value. */
export const DEFAULT_MIN_WORDS = 150;
/** Near-duplicate: SimHash Hamming distance at or below this inside one template. A heuristic starting value. */
export const NEAR_DUPLICATE_MAX_DISTANCE = 3;
/** Pages with fewer words are not compared for near-duplicates (SimHash is unstable on tiny texts). */
export const NEAR_DUPLICATE_MIN_WORDS = 5;

const segmentsOf = (url: string): string[] => new URL(url).pathname.split('/').filter(Boolean);

/**
 * When no templates are configured, infer them from URL shapes (e.g. /listings/a, /listings/b -> /listings/*).
 * A template needs at least 2 URLs that share every path segment but one; the first segment is never a wildcard.
 * The name is the fixed segments joined by "-" (e.g. "listings", "cities-boats" for /cities/x/boats).
 */
export function inferTemplates(urls: string[]): TemplateDef[] {
  const paths = [...new Set(urls.map((u) => segmentsOf(u)).filter((s) => s.length >= 2).map((s) => s.join('/')))].map((p) => p.split('/'));
  const counts = new Map<string, number>();
  const keysFor = (segs: string[]): string[] => segs.slice(1).map((_, j) => segs.map((s, k) => (k === j + 1 ? '*' : s)).join('/'));
  for (const segs of paths) for (const k of keysFor(segs)) counts.set(k, (counts.get(k) ?? 0) + 1);
  const chosen = new Set<string>();
  for (const segs of paths) {
    let best: { key: string; n: number; pos: number } | undefined;
    keysFor(segs).forEach((key, pos) => {
      const n = counts.get(key) ?? 0;
      // Bigger group wins; on a tie the later wildcard position (closer to the leaf) wins.
      if (n >= 2 && (!best || n > best.n || (n === best.n && pos > best.pos))) best = { key, n, pos };
    });
    if (best) chosen.add(best.key);
  }
  const used = new Set<string>();
  return [...chosen].sort().map((key) => {
    const base = key.split('/').filter((s) => s !== '*').join('-') || 'template';
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}-${i}`;
    used.add(name);
    return { name, pattern: `/${key}` };
  });
}

/** First template whose pattern matches the URL path. */
export function assignTemplate(url: string, templates: TemplateDef[]): string | undefined {
  const path = new URL(url).pathname;
  return templates.find((t) => matchesPattern(path, t.pattern))?.name;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Groups of near-duplicate pages (union-find over pairs with Hamming distance <= NEAR_DUPLICATE_MAX_DISTANCE). */
export function nearDuplicateGroups(pages: PageData[]): string[][] {
  const eligible = pages.filter((p) => p.status === 200 && p.indexable && p.wordCount >= NEAR_DUPLICATE_MIN_WORDS);
  const parent = eligible.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      if (hammingDistance(eligible[i]!.simhash, eligible[j]!.simhash) <= NEAR_DUPLICATE_MAX_DISTANCE) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, string[]>();
  eligible.forEach((p, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), p.url]);
  });
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort());
}

export function summariseTemplates(crawl: CrawlResult, templates: TemplateDef[], graph: LinkGraph): TemplateSummary[] {
  const nodeByUrl = new Map(graph.nodes.map((n) => [n.url, n]));
  return templates.map((t) => {
    const pages = crawl.pages.filter((p) => (p.template ?? assignTemplate(p.url, templates)) === t.name && p.status === 200);
    const schemaCoverage: Record<string, number> = {};
    const missingFields: Record<string, number> = {};
    const miss = (field: string): void => {
      missingFields[field] = (missingFields[field] ?? 0) + 1;
    };
    for (const p of pages) {
      const types = new Set(p.jsonLd.flatMap((b) => b.types));
      for (const ty of types) schemaCoverage[ty] = (schemaCoverage[ty] ?? 0) + 1;
      if (!p.title) miss('title');
      if (!p.metaDescription) miss('metaDescription');
      if (p.h1.length === 0) miss('h1');
      if (!p.canonical) miss('canonical');
      for (const ty of t.expectedSchema ?? []) if (!types.has(ty)) miss(`schema:${ty}`);
    }
    const depths = pages.map((p) => nodeByUrl.get(p.url)?.depth).filter((x): x is number => typeof x === 'number');
    return {
      name: t.name,
      pattern: t.pattern,
      pages: pages.length,
      indexable: pages.filter((p) => p.indexable).length,
      medianWordCount: median(pages.map((p) => p.wordCount)),
      medianInlinks: median(pages.map((p) => nodeByUrl.get(p.url)?.inlinks ?? 0)),
      medianDepth: depths.length > 0 ? median(depths) : null,
      schemaCoverage,
      missingFields,
      nearDuplicateGroups: nearDuplicateGroups(pages),
    };
  });
}
