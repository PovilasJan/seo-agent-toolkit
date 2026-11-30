import { SeoError } from '../core/errors.js';
import { centroid, dot, embedCached } from './vectors.js';
/** Text embedded per page: title + h1 + first 300 chars of the visible text, NFC-normalised. */
export function pageText(p) {
    return [p.title ?? '', p.h1.join(' '), p.textSample.slice(0, 300)]
        .map((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' | ');
}
/** Embeds title + h1 + first 300 chars of textSample per indexable page; gap = 0 pages >= threshold, cannibalised = 2+. */
export async function mapClustersToPages(clusters, pages, embedder, threshold) {
    if (!(threshold > 0 && threshold <= 1))
        throw new SeoError('INVALID_INPUT', 'pageMatchThreshold must be in (0, 1]');
    // One entry per final URL; only indexable 2xx pages with some text.
    const byUrl = new Map();
    for (const p of pages) {
        if (!p.indexable || p.status < 200 || p.status >= 300)
            continue;
        const text = pageText(p);
        const url = p.finalUrl || p.url;
        if (text && !byUrl.has(url))
            byUrl.set(url, { url, text });
    }
    const candidates = [...byUrl.values()];
    const pageVecs = await embedCached(embedder, candidates.map((c) => c.text));
    const out = [];
    for (const cl of clusters) {
        const qv = await embedCached(embedder, cl.queries.map((q) => q.query));
        const c = centroid(qv, embedder.dimensions);
        const hits = candidates
            .map((p, i) => ({ url: p.url, similarity: Math.round(dot(c, pageVecs[i]) * 1000) / 1000 }))
            .filter((h) => h.similarity >= threshold)
            .sort((a, b) => b.similarity - a.similarity || (a.url < b.url ? -1 : 1));
        out.push({ clusterId: cl.id, status: hits.length === 0 ? 'gap' : hits.length === 1 ? 'covered' : 'cannibalised', pages: hits });
    }
    return out;
}
//# sourceMappingURL=map.js.map