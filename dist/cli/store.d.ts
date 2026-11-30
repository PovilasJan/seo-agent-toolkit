import type { AuditReport, CrawlResult } from '../types.js';
export type ArtifactKind = 'crawls' | 'reports' | 'snapshots' | 'issues' | 'keywords';
/** Sortable UTC id, e.g. 20261130T101500Z. */
export declare function newId(now?: number): string;
export declare function isValidId(id: string): boolean;
export declare function artifactPath(dataDir: string, kind: ArtifactKind, file: string): string;
/** Ids of a kind, newest first. Files that don't match the id pattern are ignored. */
export declare function listIds(dataDir: string, kind: ArtifactKind, prefix?: string): Promise<string[]>;
/** Picks a fresh id: if one already exists for this second, appends -2, -3, … */
export declare function freshId(dataDir: string, kind: ArtifactKind, now?: number): Promise<string>;
export declare function saveCrawl(dataDir: string, crawl: CrawlResult, id?: string): Promise<{
    id: string;
    path: string;
}>;
export declare function loadCrawl(dataDir: string, id?: string): Promise<{
    id: string;
    path: string;
    crawl: CrawlResult;
}>;
/** Saves the JSON report and, when given, the Markdown rendering next to it. Report ids equal crawl ids. */
export declare function saveReport(dataDir: string, id: string, report: AuditReport, markdown?: string): Promise<{
    reportPath: string;
    markdownPath?: string;
}>;
export declare function loadReport(dataDir: string, id?: string): Promise<{
    id: string;
    path: string;
    report: AuditReport;
}>;
export declare function saveJsonArtifact(dataDir: string, kind: ArtifactKind, prefix: string, value: unknown): Promise<{
    id: string;
    path: string;
}>;
export declare function loadJsonArtifact<T>(dataDir: string, kind: ArtifactKind, prefix: string, id?: string): Promise<{
    id: string;
    path: string;
    value: T;
}>;
