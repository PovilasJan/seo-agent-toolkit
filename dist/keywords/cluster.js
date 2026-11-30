// Owner: Stream B.
// Agglomerative clustering (average linkage) on cosine similarity, cut at `threshold`.
// Uses the nearest-neighbour-chain algorithm (O(n^2) time and memory): average linkage is reducible, so the chain
// finds the same merges as the naive algorithm, and its dendrogram is monotone, so cutting = applying every merge
// whose linkage similarity is >= threshold.
import { createHash } from 'node:crypto';
import { SeoError } from '../core/errors.js';
import { centroid, dot, embedCached, normaliseQuery } from './vectors.js';
export const MAX_CLUSTER_QUERIES = 5000;
/** Dedupes by normalised query (first candidate wins after a stable sort) and drops empty strings. */
export function dedupeCandidates(queries) {
    const seen = new Map();
    const sorted = [...queries]
        .map((q) => ({ ...q, query: q.query.normalize('NFC').replace(/\s+/g, ' ').trim() }))
        .filter((q) => q.query.length > 0)
        .sort((a, b) => cmp(normaliseQuery(a.query), normaliseQuery(b.query)) || cmp(a.source, b.source) || cmp(a.lang ?? '', b.lang ?? ''));
    for (const q of sorted) {
        const k = normaliseQuery(q.query);
        if (!seen.has(k))
            seen.set(k, q);
    }
    return [...seen.values()];
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Returns groups of indices. Deterministic for the same vectors in the same order. */
export function averageLinkage(vectors, threshold) {
    const n = vectors.length;
    if (n === 0)
        return [];
    if (n === 1)
        return [[0]];
    // Distance = 1 - cosine (vectors are L2-normalised).
    const D = new Float32Array(n * n);
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const d = 1 - dot(vectors[i], vectors[j]);
            D[i * n + j] = d;
            D[j * n + i] = d;
        }
    }
    const size = new Array(n).fill(1);
    const active = new Array(n).fill(true);
    const merges = [];
    const chain = [];
    let remaining = n;
    const cut = 1 - threshold + 1e-6;
    while (remaining > 1) {
        if (chain.length === 0)
            chain.push(active.indexOf(true));
        const top = chain[chain.length - 1];
        const prev = chain.length > 1 ? chain[chain.length - 2] : -1;
        // Nearest active neighbour of `top`; prefer `prev` on ties (guarantees termination), then lowest index.
        let best = -1;
        let bestD = Infinity;
        for (let k = 0; k < n; k++) {
            if (!active[k] || k === top)
                continue;
            const d = D[top * n + k];
            if (d < bestD || (d === bestD && k === prev)) {
                best = k;
                bestD = d;
            }
        }
        if (best === prev) {
            chain.pop();
            chain.pop();
            const [a, b] = top < prev ? [top, prev] : [prev, top];
            merges.push({ a, b, d: bestD });
            // Lance-Williams update for average linkage; merged cluster lives in slot a.
            const na = size[a];
            const nb = size[b];
            for (let k = 0; k < n; k++) {
                if (!active[k] || k === a || k === b)
                    continue;
                const d = (na * D[a * n + k] + nb * D[b * n + k]) / (na + nb);
                D[a * n + k] = d;
                D[k * n + a] = d;
            }
            size[a] = na + nb;
            active[b] = false;
            remaining--;
        }
        else {
            chain.push(best);
        }
    }
    // Union-find over merges under the cut. Slot ids are reused (merged cluster keeps slot a), which matches the merge order.
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x) => {
        while (parent[x] !== x)
            x = parent[x] = parent[parent[x]];
        return x;
    };
    for (const m of merges) {
        if (m.d <= cut)
            parent[find(m.b)] = find(m.a);
    }
    const groups = new Map();
    for (let i = 0; i < n; i++) {
        const r = find(i);
        if (!groups.has(r))
            groups.set(r, []);
        groups.get(r).push(i);
    }
    return [...groups.values()];
}
export function clusterId(queries) {
    const key = queries.map((q) => normaliseQuery(q.query)).sort().join('\n');
    return `kc_${createHash('sha256').update(key).digest('hex').slice(0, 10)}`;
}
/** Agglomerative clustering on cosine similarity; deterministic order; ids stable for the same input. */
export async function clusterQueries(queries, embedder, threshold) {
    if (!(threshold > 0 && threshold <= 1))
        throw new SeoError('INVALID_INPUT', 'clusterThreshold must be in (0, 1]');
    const items = dedupeCandidates(queries);
    if (items.length > MAX_CLUSTER_QUERIES) {
        throw new SeoError('INVALID_INPUT', `Too many queries (${items.length}); the limit is ${MAX_CLUSTER_QUERIES}`);
    }
    if (items.length === 0)
        return [];
    const vectors = await embedCached(embedder, items.map((q) => q.query));
    const groups = averageLinkage(vectors, threshold);
    const clusters = groups.map((idx) => {
        const vs = idx.map((i) => vectors[i]);
        const c = centroid(vs, embedder.dimensions);
        let labelIdx = idx[0];
        let bestSim = -Infinity;
        for (const i of idx) {
            const s = dot(vectors[i], c);
            const better = s > bestSim + 1e-9 ||
                (Math.abs(s - bestSim) <= 1e-9 && cmp(normaliseQuery(items[i].query), normaliseQuery(items[labelIdx].query)) < 0);
            if (better) {
                bestSim = s;
                labelIdx = i;
            }
        }
        const members = idx.map((i) => items[i]);
        return { id: clusterId(members), label: items[labelIdx].query, queries: members, demand: [] };
    });
    return clusters.sort((a, b) => b.queries.length - a.queries.length || cmp(normaliseQuery(a.label), normaliseQuery(b.label)));
}
//# sourceMappingURL=cluster.js.map