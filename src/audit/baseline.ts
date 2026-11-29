// Owner: Stream A. Baseline snapshots and regression diff.
// Snapshots live in <dataDir>/snapshots/<id>.json, id = sortable UTC timestamp such as 20261130T101500Z.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AuditReport, BaselineDiff, CrawlResult, PageSnapshot, Regression, Snapshot } from '../types.js';
import { SeoError } from '../core/errors.js';
import { urlKey } from './rules/util.js';

/**
 * Pages are keyed by path + query (not full URL), so a baseline taken on one host can be diffed against
 * another (e.g. production vs staging). Snapshot.site keeps the host.
 */
export function toSnapshot(crawl: CrawlResult, report: AuditReport): Snapshot {
  const pages: Record<string, PageSnapshot> = {};
  for (const p of crawl.pages) {
    pages[urlKey(p.url)] = {
      status: p.status,
      ...(p.title ? { title: p.title } : {}),
      ...(p.h1[0] ? { h1: p.h1[0] } : {}),
      ...(p.canonical ? { canonical: p.canonical } : {}),
      indexable: p.indexable,
      noindex: p.nonIndexableReasons.includes('meta-robots-noindex') || p.nonIndexableReasons.includes('x-robots-tag-noindex'),
      inSitemap: p.inSitemap,
    };
  }
  return { schemaVersion: 1, site: crawl.site, createdAt: report.generatedAt, pages, findingIds: report.findings.map((f) => f.id).sort() };
}

const isError = (status: number): boolean => status === 0 || status >= 400;

export function diffSnapshots(baseline: Snapshot, current: Snapshot): BaselineDiff {
  const regressions: Regression[] = [];
  for (const [url, before] of Object.entries(baseline.pages)) {
    const after = current.pages[url];
    if (!after) {
      if (!isError(before.status)) regressions.push({ kind: 'page-missing', url, before: before.status, after: null });
      continue;
    }
    if (!isError(before.status) && isError(after.status)) regressions.push({ kind: 'new-error-status', url, before: before.status, after: after.status });
    if (before.title && !after.title && after.status === 200) regressions.push({ kind: 'lost-title', url, before: before.title, after: null });
    if (before.h1 && !after.h1 && after.status === 200) regressions.push({ kind: 'lost-h1', url, before: before.h1, after: null });
    if (before.canonical && !after.canonical && after.status === 200) regressions.push({ kind: 'lost-canonical', url, before: before.canonical, after: null });
    if (!before.noindex && after.noindex) regressions.push({ kind: 'new-noindex', url, before: false, after: true });
    if (before.inSitemap && !after.inSitemap) regressions.push({ kind: 'dropped-from-sitemap', url, before: true, after: false });
  }
  const b = new Set(baseline.findingIds);
  const c = new Set(current.findingIds);
  return {
    baselineCreatedAt: baseline.createdAt,
    currentCreatedAt: current.createdAt,
    regressions,
    newFindingIds: [...c].filter((id) => !b.has(id)).sort(),
    resolvedFindingIds: [...b].filter((id) => !c.has(id)).sort(),
    failed: regressions.length > 0,
  };
}

/** Exit code for `baseline diff`: 1 when there are regressions (EXIT.FAILED_GATE), else 0. */
export function baselineExitCode(diff: BaselineDiff): 0 | 1 {
  return diff.failed ? 1 : 0;
}

/** "2026-11-30T10:15:00.123Z" -> "20261130T101500Z". */
export function snapshotId(createdAt: string): string {
  return new Date(createdAt).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

export async function saveSnapshot(dataDir: string, snapshot: Snapshot): Promise<string> {
  const dir = join(dataDir, 'snapshots');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${snapshotId(snapshot.createdAt)}.json`);
  await writeFile(path, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return path;
}

async function readSnapshot(path: string): Promise<Snapshot> {
  const data = JSON.parse(await readFile(path, 'utf8')) as Snapshot;
  if (data.schemaVersion !== 1) throw new SeoError('INVALID_INPUT', `Unsupported snapshot schemaVersion in ${path}`);
  return data;
}

/** Loads <dataDir>/snapshots/<id>.json (for `baseline diff --against <id>`). */
export async function loadSnapshot(dataDir: string, id: string): Promise<Snapshot> {
  try {
    return await readSnapshot(join(dataDir, 'snapshots', `${id.replace(/\.json$/, '')}.json`));
  } catch (e) {
    if (e instanceof SeoError) throw e;
    throw new SeoError('INVALID_INPUT', `Snapshot ${id} not found in ${join(dataDir, 'snapshots')}`, { cause: e });
  }
}

export async function loadLatestSnapshot(dataDir: string): Promise<Snapshot | undefined> {
  let names: string[];
  try {
    names = (await readdir(join(dataDir, 'snapshots'))).filter((n) => /^\d{8}T\d{6}Z\.json$/.test(n)).sort();
  } catch {
    return undefined;
  }
  const last = names.at(-1);
  return last ? readSnapshot(join(dataDir, 'snapshots', last)) : undefined;
}
