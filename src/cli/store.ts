// Owner: Stream C. Artifacts on disk under the data dir (default .seo-agent/), shared by the CLI and the MCP server.
// Layout (notes/10-architecture.md §2.2): crawls/<id>.json, reports/<id>.json|.md, snapshots/<id>.json,
// issues/drafts-<id>.json, keywords/<id>.json. <id> is a sortable UTC timestamp such as 20261130T101500Z.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SeoError } from '../core/errors.js';
import type { AuditReport, CrawlResult, Snapshot } from '../types.js';

export type ArtifactKind = 'crawls' | 'reports' | 'snapshots' | 'issues' | 'keywords';

const ID_RE = /^\d{8}T\d{6}Z(-\d+)?$/;

/** Sortable UTC id, e.g. 20261130T101500Z. */
export function newId(now: number = Date.now()): string {
  return new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function isValidId(id: string): boolean {
  return ID_RE.test(id);
}

function assertId(id: string): void {
  if (!isValidId(id)) {
    throw new SeoError('INVALID_INPUT', `Invalid artifact id "${id}"`, { hint: 'Ids look like 20261130T101500Z.' });
  }
}

export function artifactPath(dataDir: string, kind: ArtifactKind, file: string): string {
  return join(dataDir, kind, file);
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/** Ids of a kind, newest first. Files that don't match the id pattern are ignored. */
export async function listIds(dataDir: string, kind: ArtifactKind, prefix = ''): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(join(dataDir, kind));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(prefix) && n.endsWith('.json'))
    .map((n) => n.slice(prefix.length, -'.json'.length))
    .filter(isValidId)
    .sort()
    .reverse();
}

/** Picks a fresh id: if one already exists for this second, appends -2, -3, … */
export async function freshId(dataDir: string, kind: ArtifactKind, now?: number): Promise<string> {
  const base = newId(now);
  const taken = new Set(await listIds(dataDir, kind));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

async function readJson<T>(path: string, what: string): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new SeoError('INVALID_INPUT', `${what} not found: ${path}`);
    throw new SeoError('INVALID_INPUT', `Cannot read ${what} ${path}: ${(e as Error).message}`);
  }
}

async function resolveId(dataDir: string, kind: ArtifactKind, id: string | undefined, hint: string): Promise<string> {
  if (id) {
    assertId(id);
    return id;
  }
  const [latest] = await listIds(dataDir, kind);
  if (!latest) throw new SeoError('INVALID_INPUT', `No ${kind} found in ${dataDir}`, { hint });
  return latest;
}

export async function saveCrawl(dataDir: string, crawl: CrawlResult, id?: string): Promise<{ id: string; path: string }> {
  const crawlId = id ?? (await freshId(dataDir, 'crawls'));
  const path = artifactPath(dataDir, 'crawls', `${crawlId}.json`);
  await writeJson(path, crawl);
  return { id: crawlId, path };
}

export async function loadCrawl(dataDir: string, id?: string): Promise<{ id: string; path: string; crawl: CrawlResult }> {
  const crawlId = await resolveId(dataDir, 'crawls', id, 'Run `seo-agent crawl` or `seo-agent audit` first.');
  const path = artifactPath(dataDir, 'crawls', `${crawlId}.json`);
  return { id: crawlId, path, crawl: await readJson<CrawlResult>(path, 'crawl') };
}

/** Saves the JSON report and, when given, the Markdown rendering next to it. Report ids equal crawl ids. */
export async function saveReport(
  dataDir: string,
  id: string,
  report: AuditReport,
  markdown?: string,
): Promise<{ reportPath: string; markdownPath?: string }> {
  assertId(id);
  const reportPath = artifactPath(dataDir, 'reports', `${id}.json`);
  await writeJson(reportPath, report);
  if (markdown === undefined) return { reportPath };
  const markdownPath = artifactPath(dataDir, 'reports', `${id}.md`);
  await writeFile(markdownPath, markdown, 'utf8');
  return { reportPath, markdownPath };
}

export async function loadReport(dataDir: string, id?: string): Promise<{ id: string; path: string; report: AuditReport }> {
  const reportId = await resolveId(dataDir, 'reports', id, 'Run `seo-agent audit` (or the seo_audit tool) first.');
  const path = artifactPath(dataDir, 'reports', `${reportId}.json`);
  return { id: reportId, path, report: await readJson<AuditReport>(path, 'report') };
}

export async function loadSnapshotById(dataDir: string, id: string): Promise<Snapshot> {
  assertId(id);
  return readJson<Snapshot>(artifactPath(dataDir, 'snapshots', `${id}.json`), 'snapshot');
}

export async function saveJsonArtifact(dataDir: string, kind: ArtifactKind, prefix: string, value: unknown): Promise<{ id: string; path: string }> {
  const ids = new Set(await listIds(dataDir, kind, prefix));
  let id = newId();
  for (let i = 2; ids.has(id); i++) id = `${newId()}-${i}`;
  const path = artifactPath(dataDir, kind, `${prefix}${id}.json`);
  await writeJson(path, value);
  return { id, path };
}

export async function loadJsonArtifact<T>(dataDir: string, kind: ArtifactKind, prefix: string, id?: string): Promise<{ id: string; path: string; value: T }> {
  let resolved = id;
  if (resolved) assertId(resolved);
  else [resolved] = await listIds(dataDir, kind, prefix);
  if (!resolved) throw new SeoError('INVALID_INPUT', `No ${kind} artifacts found in ${dataDir}`);
  const path = artifactPath(dataDir, kind, `${prefix}${resolved}.json`);
  return { id: resolved, path, value: await readJson<T>(path, kind) };
}
