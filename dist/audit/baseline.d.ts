import type { AuditReport, BaselineDiff, CrawlResult, Snapshot } from '../types.js';
/**
 * Pages are keyed by path + query (not full URL), so a baseline taken on one host can be diffed against
 * another (e.g. production vs staging). Snapshot.site keeps the host.
 */
export declare function toSnapshot(crawl: CrawlResult, report: AuditReport): Snapshot;
export declare function diffSnapshots(baseline: Snapshot, current: Snapshot): BaselineDiff;
/** Exit code for `baseline diff`: 1 when there are regressions (EXIT.FAILED_GATE), else 0. */
export declare function baselineExitCode(diff: BaselineDiff): 0 | 1;
/** "2026-11-30T10:15:00.123Z" -> "20261130T101500Z". */
export declare function snapshotId(createdAt: string): string;
export declare function saveSnapshot(dataDir: string, snapshot: Snapshot): Promise<string>;
/** Loads <dataDir>/snapshots/<id>.json (for `baseline diff --against <id>`). */
export declare function loadSnapshot(dataDir: string, id: string): Promise<Snapshot>;
export declare function loadLatestSnapshot(dataDir: string): Promise<Snapshot | undefined>;
