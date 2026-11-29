import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baselineExitCode, diffSnapshots, loadLatestSnapshot, loadSnapshot, saveSnapshot, snapshotId, toSnapshot } from '../../src/audit/baseline.js';
import { runAudit } from '../../src/audit/audit.js';
import { parseConfig } from '../../src/core/config.js';
import type { Snapshot } from '../../src/types.js';
import { ORIGIN, crawlOf, page } from './helpers.js';

const snap = (pages: Snapshot['pages'], findingIds: string[] = [], createdAt = '2026-11-30T10:15:00.000Z'): Snapshot => ({
  schemaVersion: 1,
  site: `${ORIGIN}/`,
  createdAt,
  pages,
  findingIds,
});
const ok = { status: 200, title: 'T', h1: 'H', canonical: 'c', indexable: true, noindex: false, inSitemap: true };

describe('baseline', () => {
  it('toSnapshot keys pages by path and keeps the regression fields', () => {
    const crawl = crawlOf([page('/a?x=1', { inSitemap: true, nonIndexableReasons: ['meta-robots-noindex'], indexable: false })]);
    const s = toSnapshot(crawl, runAudit(crawl, parseConfig({ site: `${ORIGIN}/` })));
    expect(Object.keys(s.pages)).toEqual(['/a?x=1']);
    expect(s.pages['/a?x=1']).toMatchObject({ status: 200, title: 'Title /a?x=1', noindex: true, indexable: false, inSitemap: true });
  });

  it('diff reports every regression kind, new/resolved findings, and the exit code', () => {
    const before = snap(
      { '/t': ok, '/h': ok, '/c': ok, '/n': ok, '/s': ok, '/e': ok, '/gone': ok, '/was-404': { ...ok, status: 404 } },
      ['a', 'b'],
    );
    const after = snap(
      {
        '/t': { ...ok, title: undefined },
        '/h': { ...ok, h1: undefined },
        '/c': { ...ok, canonical: undefined },
        '/n': { ...ok, noindex: true, indexable: false },
        '/s': { ...ok, inSitemap: false },
        '/e': { ...ok, status: 503 },
        '/new': ok,
      },
      ['b', 'c'],
      '2026-12-01T00:00:00.000Z',
    );
    const d = diffSnapshots(before, after);
    expect(d.regressions.map((r) => `${r.kind} ${r.url}`).sort()).toEqual([
      'dropped-from-sitemap /s',
      'lost-canonical /c',
      'lost-h1 /h',
      'lost-title /t',
      'new-error-status /e',
      'new-noindex /n',
      'page-missing /gone',
    ]);
    expect(d.newFindingIds).toEqual(['c']);
    expect(d.resolvedFindingIds).toEqual(['a']);
    expect(d.failed).toBe(true);
    expect(baselineExitCode(d)).toBe(1);
    expect(baselineExitCode(diffSnapshots(before, before))).toBe(0);
  });

  it('saves, loads latest and loads by id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'seo-snap-'));
    try {
      expect(await loadLatestSnapshot(dir)).toBeUndefined();
      const a = snap({ '/': ok }, [], '2026-11-30T10:15:00.000Z');
      const b = snap({ '/': ok }, ['x'], '2026-12-01T08:00:00.000Z');
      expect(snapshotId(a.createdAt)).toBe('20261130T101500Z');
      const pathB = await saveSnapshot(dir, b);
      await saveSnapshot(dir, a);
      expect(pathB).toBe(join(dir, 'snapshots', '20261201T080000Z.json'));
      await writeFile(join(dir, 'snapshots', 'notes.txt'), 'ignored');
      expect((await loadLatestSnapshot(dir))!.findingIds).toEqual(['x']);
      expect((await loadSnapshot(dir, '20261130T101500Z')).createdAt).toBe(a.createdAt);
      await expect(loadSnapshot(dir, 'nope')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      await mkdir(join(dir, 'x'), { recursive: true });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
