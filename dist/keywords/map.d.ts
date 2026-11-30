import type { ClusterPageMatch, Embedder, KeywordCluster, PageData } from '../types.js';
/** Text embedded per page: title + h1 + first 300 chars of the visible text, NFC-normalised. */
export declare function pageText(p: PageData): string;
/** Embeds title + h1 + first 300 chars of textSample per indexable page; gap = 0 pages >= threshold, cannibalised = 2+. */
export declare function mapClustersToPages(clusters: KeywordCluster[], pages: PageData[], embedder: Embedder, threshold: number): Promise<ClusterPageMatch[]>;
