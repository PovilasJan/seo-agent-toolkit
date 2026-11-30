import { describe, expect, it } from 'vitest';
import { runAudit } from '../../src/audit/audit.js';
import { diffSnapshots } from '../../src/audit/baseline.js';
import { parseConfig } from '../../src/core/config.js';
import { renderBaselineDiff, renderReport, ruleCatalog } from '../../src/report/render.js';
import { ORIGIN, crawlOf, link, page } from '../audit/helpers.js';

const config = parseConfig({ site: `${ORIGIN}/`, templates: [{ name: 'item', pattern: '/items/*' }] });
const crawl = crawlOf(
  [
    page('/', { links: [link('/items/a'), link('/items/b')] }),
    page('/items/a', { h1: [], title: 'Same | pipe', wordCount: 20 }),
    page('/items/b', { title: 'Same | pipe', wordCount: 20 }),
  ],
  { hostChecks: [{ url: 'https://www.example.com/', status: 200, redirectsToCanonical: false }] },
);
const report = runAudit(crawl, config);

describe('renderReport', () => {
  it('json is the AuditReport unchanged', () => {
    expect(JSON.parse(renderReport(report, 'json'))).toEqual(report);
  });

  it('md has summary, templates, host variants, findings with fix/docs and a not-checked section', () => {
    const md = renderReport(report, 'md');
    expect(md).toContain(`# SEO audit: ${ORIGIN}/`);
    expect(md).toMatch(/- Findings: \d+ errors, \d+ warnings, \d+ notices/);
    expect(md).toContain('| item | `/items/*` | 2 | 2 | 20 |');
    expect(md).toContain('| https://www.example.com/ | 200 | - | no |');
    expect(md).toContain('### ERROR `h1.missing` (1)');
    expect(md).toContain('**Fix:**');
    expect(md).toContain('Same \\| pipe');
    expect(md).toContain('## Not checked');
    expect(md).toContain('Core Web Vitals');
  });

  it('table is compact and starts with the summary line', () => {
    const t = renderReport(report, 'table').split('\n');
    expect(t[0]).toMatch(/^https:\/\/example\.com\/ {2}pages 3 \(indexable 3\) {2}errors \d+/);
    expect(t[2]).toMatch(/^SEV {6}RULE/);
    expect(t.some((l) => l.includes('h1.missing') && l.includes('/items/a'))).toBe(true);
  });
});

describe('renderBaselineDiff', () => {
  const base = { schemaVersion: 1 as const, site: 's', createdAt: 'a', findingIds: [], pages: { '/x': { status: 200, h1: 'H', indexable: true, noindex: false, inSitemap: true } } };
  const cur = { ...base, createdAt: 'b', pages: { '/x': { status: 200, indexable: true, noindex: false, inSitemap: true } } };
  const diff = diffSnapshots(base, cur);

  it('renders json, md and table', () => {
    expect(JSON.parse(renderBaselineDiff(diff, 'json'))).toEqual(diff);
    expect(renderBaselineDiff(diff, 'md')).toContain('**FAILED: 1 regression(s)**');
    expect(renderBaselineDiff(diff, 'md')).toContain('| lost-h1 | `/x` | H | null |');
    expect(renderBaselineDiff(diff, 'table').split('\n')[0]).toBe('FAILED: 1 regression(s)');
    expect(renderBaselineDiff(diffSnapshots(base, base), 'table').split('\n')[0]).toBe('OK: no regressions');
  });
});

describe('ruleCatalog', () => {
  it('lists every rule with severity and docs', () => {
    const cat = ruleCatalog();
    expect(cat.length).toBe(50);
    expect(cat.find((r) => r.id === 'hreflang.missing-return')!.docs[0]).toContain('localized-versions');
  });
});

describe('md findings with different fixes under one rule (#6)', () => {
  it('lists each finding under its own fix text, not under the first one', () => {
    const base = report.findings[0]!;
    const mk = (id: string, url: string, message: string, fix: string) => ({
      ...base,
      id,
      ruleId: 'schema.required-missing',
      severity: 'error' as const,
      url,
      message,
      fix,
      docs: [`https://example.org/${id}`],
      evidence: [],
      relatedUrls: undefined,
      template: undefined,
    });
    const mixed = {
      ...report,
      findings: [
        mk('a', `${ORIGIN}/biz`, 'LocalBusiness is missing required address', 'Add address to the LocalBusiness markup.'),
        mk('b', `${ORIGIN}/p1`, 'Product is missing offers', 'Add offers to the Product markup.'),
        mk('c', `${ORIGIN}/p2`, 'Product is missing offers', 'Add offers to the Product markup.'),
      ],
    };
    const md = renderReport(mixed, 'md');
    const section = md.slice(md.indexOf('### ERROR `schema.required-missing` (3)'), md.indexOf('## Not checked'));
    expect(section).toContain('**Fix (1):** Add address to the LocalBusiness markup.');
    expect(section).toContain('**Fix (2):** Add offers to the Product markup.');
    const productFix = section.indexOf('Add offers to the Product markup.');
    expect(section.indexOf('`/p1`')).toBeGreaterThan(productFix);
    expect(section.indexOf('`/biz`')).toBeLessThan(productFix);
    expect(section).toContain('https://example.org/b');
  });
});
