// Owner: Stream A (C adds the CLI/MCP rows). Acceptance criteria from a real audit, reproduced generically
// in test/fixtures/site (see its README). Every case runs against the local fixture server; no network.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config.js';
import { crawlSite } from '../src/crawler/crawl.js';
import { runAudit } from '../src/audit/audit.js';
import { baselineExitCode, diffSnapshots, loadLatestSnapshot, saveSnapshot, toSnapshot } from '../src/audit/baseline.js';
import type { AuditReport, CrawlResult, SeoConfig } from '../src/types.js';
import { FIXTURE_SITE_DIR, startFixtureServer, type FixtureServer } from './helpers/fixture-server.js';

const UA = 'acceptance-bot/1.0 (+https://example.invalid/bot)';
const RATE = 5;

let server: FixtureServer;
let config: SeoConfig;
let crawl: CrawlResult;
let report: AuditReport;

const pathOf = (u?: string): string => (u ? new URL(u).pathname : '');
const on = (ruleId: string): string[] => report.findings.filter((f) => f.ruleId === ruleId).map((f) => pathOf(f.url)).sort();

beforeAll(async () => {
  server = await startFixtureServer();
  config = parseConfig({
    site: `${server.origin}/`,
    userAgent: UA,
    crawl: { ratePerSecond: RATE, maxPages: 50, hostVariants: [`${server.aliasOrigin}/`] },
  });
  crawl = await crawlSite(config);
  report = runAudit(crawl, config);
}, 60_000);

afterAll(async () => {
  await server?.close();
});

describe('acceptance: audit of the fixture site detects', () => {
  it('render.skeleton on /search and /help ("Loading…" placeholder, no h1, client-only content)', () => {
    expect(on('render.skeleton')).toEqual(['/help', '/search']);
    expect(report.findings.find((f) => f.ruleId === 'render.skeleton')!.severity).toBe('error');
  });

  it('h1.missing on /search and /help', () => {
    expect(on('h1.missing')).toEqual(['/help', '/search']);
  });

  it('title.duplicate and meta-description.duplicate across /, /search, /help, /login, /forgot-password', () => {
    const group = ['/', '/forgot-password', '/help', '/login', '/search'];
    for (const rule of ['title.duplicate', 'meta-description.duplicate']) {
      const found = on(rule);
      for (const p of group) expect(found, `${rule} ${p}`).toContain(p);
      const home = report.findings.find((f) => f.ruleId === rule && pathOf(f.url) === '/')!;
      expect(home.relatedUrls!.map(pathOf).sort()).toEqual(group.filter((p) => p !== '/'));
    }
  });

  it('hosts.variant-not-redirected: alias host answers 200 instead of 301 to the canonical host', () => {
    const f = report.findings.filter((x) => x.ruleId === 'hosts.variant-not-redirected');
    expect(f).toHaveLength(1);
    expect(f[0]!.url).toBe(`${server.aliasOrigin}/`);
    expect(crawl.hostChecks).toEqual([{ url: `${server.aliasOrigin}/`, status: 200, redirectsToCanonical: false }]);
  });

  it('indexability.auth-page-indexable on /login and /forgot-password', () => {
    expect(on('indexability.auth-page-indexable')).toEqual(['/forgot-password', '/login']);
  });

  it('images.alt-missing on /, /listings/lake-canoe, /listings/river-raft*; decorative alt="" is not flagged', () => {
    expect(on('images.alt-missing')).toEqual(['/', '/listings/lake-canoe', '/listings/river-raft', '/listings/river-raft-2']);
    const home = report.findings.find((f) => f.ruleId === 'images.alt-missing' && pathOf(f.url) === '/')!;
    expect(home.evidence[0]!.value).toEqual([`${server.origin}/img/hero.jpg`]);
  });

  it('robots.blocks-noindex on /account', () => {
    expect(on('robots.blocks-noindex')).toEqual(['/account']);
  });

  it('schema.required-missing: LocalBusiness without address on /listings/lake-canoe', () => {
    const f = report.findings.filter((x) => x.ruleId === 'schema.required-missing' && pathOf(x.url) === '/listings/lake-canoe');
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toContain('LocalBusiness');
    expect(f[0]!.message).toContain('address');
    expect(on('schema.required-missing')).not.toContain('/listings/harbour-kayak');
  });

  it('local.nap-inconsistent: phone on /listings/lake-canoe differs from the site NAP', () => {
    expect(on('local.nap-inconsistent')).toEqual(['/listings/lake-canoe']);
  });

  it('duplicates.near-duplicate: /listings/river-raft and /listings/river-raft-2 (template "listings")', () => {
    const f = report.findings.filter((x) => x.ruleId === 'duplicates.near-duplicate');
    expect(f.map((x) => pathOf(x.url)).sort()).toEqual(['/listings/river-raft', '/listings/river-raft-2']);
    expect(f.every((x) => x.template === 'listings')).toBe(true);
    const listings = report.templates.find((t) => t.name === 'listings')!;
    expect(listings.pattern).toBe('/listings/*');
    expect(listings.pages).toBe(4);
  });

  it('content.thin on /cities/emptyville', () => {
    const f = report.findings.find((x) => x.ruleId === 'content.thin' && pathOf(x.url) === '/cities/emptyville');
    expect(f?.template).toBe('cities');
  });

  it('links.orphan: /orphan-guide is in the sitemap but has no internal links', () => {
    expect(on('links.orphan')).toEqual(['/orphan-guide']);
    expect(report.graph.orphans.map(pathOf)).toEqual(['/orphan-guide']);
  });

  it('sitemap.non-200: /gone returns 404', () => {
    expect(on('sitemap.non-200')).toEqual(['/gone']);
    // Not linked from any page, so it is a sitemap problem, not a broken internal link.
    expect(on('status.4xx')).toEqual([]);
  });

  it('hreflang.missing-return: /nl/ does not link back to /lt/', () => {
    const f = report.findings.filter((x) => x.ruleId === 'hreflang.missing-return');
    expect(f).toHaveLength(1);
    expect(pathOf(f[0]!.url)).toBe('/nl/');
    expect(f[0]!.relatedUrls!.map(pathOf)).toEqual(['/lt/']);
  });

  it('LT/NL diacritics survive extraction', () => {
    const lt = crawl.pages.find((p) => pathOf(p.url) === '/lt/')!;
    const nl = crawl.pages.find((p) => pathOf(p.url) === '/nl/')!;
    expect(lt.textSample).toContain('ąčęėįšųūž ĄČĘĖĮŠŲŪŽ');
    expect(lt.title).toBe('Valčių nuoma — Acme Boats');
    expect(nl.metaDescription).toContain('Één klik');
    expect(nl.metaDescription).toContain('café');
    expect(on('i18n.encoding')).toEqual([]);
  });

  it('no false positives on the healthy pages: /, /listings/harbour-kayak, /cities/riverton (errors only)', () => {
    const healthy = ['/', '/listings/harbour-kayak', '/cities/riverton'];
    const errors = report.findings.filter((f) => f.severity === 'error' && healthy.includes(pathOf(f.url)));
    expect(errors).toEqual([]);
  });

  it('finding ids are stable across runs and hosts (path-based fingerprint)', () => {
    const again = runAudit(crawl, config);
    expect(again.findings.map((f) => f.id)).toEqual(report.findings.map((f) => f.id));
    for (const f of report.findings) expect(f.id.startsWith(`${f.ruleId}:`)).toBe(true);
  });
});

describe('acceptance: crawler politeness', () => {
  it('never requests /account (Disallow) and fetches robots.txt first', () => {
    expect(server.requests[0]!.path).toBe('/robots.txt');
    expect(server.requests.some((r) => r.path.startsWith('/account'))).toBe(false);
    expect(crawl.skipped).toContainEqual({ url: `${server.origin}/account`, reason: 'robots' });
  });

  it('respects ratePerSecond (gaps between requests >= 1/rate) and maxPages', async () => {
    const host = new URL(server.origin).host;
    const times = server.requests.filter((r) => r.host === host).map((r) => r.at);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    const interval = 1000 / RATE;
    // Requests are sent on fixed slots; times are logged on arrival, so a busy machine (parallel test files) can bunch
    // two arrivals. Single gaps get a loose floor; the whole run must still keep the average rate (the politeness promise).
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(interval * 0.3);
    expect(times.at(-1)! - times[0]!).toBeGreaterThanOrEqual((times.length - 1) * interval * 0.9);

    const small = await startFixtureServer();
    try {
      const c = await crawlSite(parseConfig({ site: `${small.origin}/`, userAgent: UA, crawl: { ratePerSecond: RATE, maxPages: 3 } }));
      expect(c.pages).toHaveLength(3);
      expect(c.skipped.some((s) => s.reason === 'max-pages')).toBe(true);
    } finally {
      await small.close();
    }
  }, 30_000);

  it('sends the configured User-Agent on every request', () => {
    expect(server.requests.length).toBeGreaterThan(10);
    for (const r of server.requests) expect(r.userAgent).toBe(UA);
  });
});

const hasPlaywright = await import('playwright' as string).then(
  () => true,
  () => false,
);

describe.skipIf(!hasPlaywright)('acceptance: rendered diff (skipped when playwright is not installed)', () => {
  it('/search: h1 "Find a boat" and 2 internal links exist only after JS', async () => {
    const s = await startFixtureServer();
    try {
      const cfg = parseConfig({ site: `${s.origin}/`, userAgent: UA, crawl: { ratePerSecond: RATE, maxPages: 20, render: 'auto' } });
      const c = await crawlSite(cfg);
      const search = c.pages.find((p) => pathOf(p.url) === '/search')!;
      expect(search.rendered?.onlyAfterJs.h1).toEqual(['Find a boat']);
      expect(search.rendered?.onlyAfterJs.internalLinks).toBe(2);
    } finally {
      await s.close();
    }
  }, 60_000);
});

describe('acceptance: baseline', () => {
  it('saving a snapshot, then removing an h1 / adding noindex / dropping a sitemap URL gives regressions and exit code 1', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'seo-baseline-'));
    const siteDir = await mkdtemp(join(tmpdir(), 'seo-site-'));
    try {
      const baseline = toSnapshot(crawl, report);
      await saveSnapshot(dataDir, baseline);
      expect(await loadLatestSnapshot(dataDir)).toEqual(baseline);

      await cp(FIXTURE_SITE_DIR, siteDir, { recursive: true });
      const edit = async (rel: string, from: string | RegExp, to: string): Promise<void> => {
        const file = join(siteDir, rel);
        const before = await readFile(file, 'utf8');
        const after = before.replace(from, to);
        expect(after, rel).not.toBe(before);
        await writeFile(file, after, 'utf8');
      };
      await edit('listings/harbour-kayak.html', '<h1>Harbour kayak</h1>', '');
      await edit('cities/riverton.html', '<head>', '<head>\n<meta name="robots" content="noindex">');
      await edit('sitemap.xml', /\s*<url><loc>\{\{origin\}\}\/listings\/harbour-kayak<\/loc>.*?<\/url>/, '');

      const changed = await startFixtureServer({ root: siteDir });
      try {
        const cfg = parseConfig({ site: `${changed.origin}/`, userAgent: UA, crawl: { ratePerSecond: RATE, maxPages: 50 } });
        const c2 = await crawlSite(cfg);
        const diff = diffSnapshots(baseline, toSnapshot(c2, runAudit(c2, cfg)));
        const kinds = diff.regressions.map((r) => `${r.kind} ${r.url}`).sort();
        expect(kinds).toEqual(['dropped-from-sitemap /listings/harbour-kayak', 'lost-h1 /listings/harbour-kayak', 'new-noindex /cities/riverton']);
        expect(diff.failed).toBe(true);
        expect(baselineExitCode(diff)).toBe(1);
        expect(baselineExitCode(diffSnapshots(baseline, baseline))).toBe(0);
      } finally {
        await changed.close();
      }
    } finally {
      await rm(dataDir, { recursive: true, force: true });
      await rm(siteDir, { recursive: true, force: true });
    }
  }, 60_000);
});
