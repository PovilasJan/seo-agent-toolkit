import { clusterQueries } from './cluster.js';
import { attachDemand } from './demand.js';
import { KEYWORD_DISCLAIMER } from './disclaimer.js';
import { mapClustersToPages } from './map.js';
export async function buildKeywordMap(input) {
    const candidates = input.queries.map((q) => (typeof q === 'string' ? { query: q, source: 'user' } : q));
    const clustered = await clusterQueries(candidates, input.embedder, input.clusterThreshold);
    const clusters = attachDemand(clustered, {
        ...(input.gscQueryRows ? { gscQueryRows: input.gscQueryRows } : {}),
        ...(input.gscPeriod ? { gscPeriod: input.gscPeriod } : {}),
        ...(input.extraDemand ? { extra: input.extraDemand } : {}),
    });
    const matches = await mapClustersToPages(clusters, input.pages, input.embedder, input.pageMatchThreshold);
    return {
        model: input.embedder.id,
        clusterThreshold: input.clusterThreshold,
        pageMatchThreshold: input.pageMatchThreshold,
        clusters,
        matches,
        disclaimer: KEYWORD_DISCLAIMER,
    };
}
//# sourceMappingURL=keyword-map.js.map