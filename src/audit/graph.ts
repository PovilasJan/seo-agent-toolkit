// Owner: Stream A. Internal link graph: inlinks, outlinks, BFS click depth, orphans.
import type { CrawlResult, LinkGraph, LinkGraphNode } from '../types.js';
import { normaliseUrl } from '../core/url.js';

/** Followed internal edges: source page -> distinct target URLs (redirects count as an edge to their target). */
export function internalEdges(crawl: CrawlResult): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>();
  for (const p of crawl.pages) {
    const out = new Set<string>();
    if (p.status >= 300 && p.status < 400) {
      if (p.finalUrl !== p.url) out.add(p.finalUrl);
    } else {
      for (const l of p.links) if (l.internal && !l.nofollow && l.href !== p.url) out.add(l.href);
    }
    edges.set(p.url, out);
  }
  return edges;
}

export function buildLinkGraph(crawl: CrawlResult): LinkGraph {
  const edges = internalEdges(crawl);
  const inlinks = new Map<string, number>();
  for (const targets of edges.values()) for (const t of targets) inlinks.set(t, (inlinks.get(t) ?? 0) + 1);

  const depth = new Map<string, number>();
  const start = normaliseUrl(crawl.site);
  depth.set(start, 0);
  const queue = [start];
  while (queue.length > 0) {
    const u = queue.shift()!;
    const du = depth.get(u)!;
    for (const t of edges.get(u) ?? []) {
      if (!depth.has(t)) {
        depth.set(t, du + 1);
        queue.push(t);
      }
    }
  }

  const nodes: LinkGraphNode[] = crawl.pages.map((p) => ({
    url: p.url,
    depth: depth.get(p.url) ?? null,
    inlinks: inlinks.get(p.url) ?? 0,
    outlinks: edges.get(p.url)?.size ?? 0,
  }));
  const byUrl = new Map(crawl.pages.map((p) => [p.url, p]));
  const orphans = [...new Set(crawl.sitemapUrls)].filter((u) => {
    const p = byUrl.get(u);
    return p !== undefined && p.status >= 200 && p.status < 300 && u !== start && (inlinks.get(u) ?? 0) === 0;
  });
  const maxDepth = nodes.reduce((m, n) => (n.depth !== null && n.depth > m ? n.depth : m), 0);
  return { nodes, orphans, maxDepth };
}
