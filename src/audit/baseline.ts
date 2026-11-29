// Owner: Stream A. Signature is the contract; replace the body.
// Snapshots live in <dataDir>/snapshots/<ISO timestamp>.json
import type { AuditReport, BaselineDiff, CrawlResult, Snapshot } from '../types.js';
import { notImplemented } from '../core/errors.js';

export function toSnapshot(_crawl: CrawlResult, _report: AuditReport): Snapshot {
  return notImplemented('toSnapshot');
}

export function diffSnapshots(_baseline: Snapshot, _current: Snapshot): BaselineDiff {
  return notImplemented('diffSnapshots');
}

export async function saveSnapshot(_dataDir: string, _snapshot: Snapshot): Promise<string> {
  return notImplemented('saveSnapshot');
}

export async function loadLatestSnapshot(_dataDir: string): Promise<Snapshot | undefined> {
  return notImplemented('loadLatestSnapshot');
}
