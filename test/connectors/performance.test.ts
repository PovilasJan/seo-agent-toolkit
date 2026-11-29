import { describe, expect, it } from 'vitest';
import { runPageSpeed } from '../../src/connectors/psi.js';
import { queryCrux, queryCruxHistory } from '../../src/connectors/crux.js';
import { errorText, fakeDeps, fixture } from './fake-fetch.js';

const KEY = 'test-crux-psi-key-123';

describe('runPageSpeed', () => {
  it('GETs runPagespeed with url, strategy, repeated category and maps lab + field data', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('psi-runpagespeed.json') });
    const r = await runPageSpeed('https://example.com/', { strategy: 'mobile', categories: ['performance', 'seo'], userAgent: 'ua/1' }, deps);
    const u = new URL(calls[0]!.url);
    expect(u.origin + u.pathname).toBe('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    expect(u.searchParams.get('url')).toBe('https://example.com/');
    expect(u.searchParams.get('strategy')).toBe('mobile');
    expect(u.searchParams.getAll('category')).toEqual(['performance', 'seo']);
    expect(u.searchParams.has('key')).toBe(false);
    expect(calls[0]!.headers['user-agent']).toBe('ua/1');
    expect(r).toEqual({
      url: 'https://example.com/',
      strategy: 'mobile',
      lab: { performance: 0.82, seo: 0.92, lcpMs: 2650.5, cls: 0.02, tbtMs: 120 },
      field: {
        key: { url: 'https://example.com/' },
        metrics: {
          FIRST_CONTENTFUL_PAINT_MS: {
            p75: 1800,
            histogram: [
              { start: 0, end: 1800, density: 0.75 },
              { start: 1800, end: 3000, density: 0.17 },
              { start: 3000, density: 0.08 },
            ],
          },
        },
      },
      fetchedAt: '2026-11-30T09:00:00.000Z',
    });
  });

  it('sends the key when set, never shows it in errors, and has no field data when Google has none', async () => {
    const { deps, calls } = fakeDeps([{ json: { lighthouseResult: { categories: {}, audits: {} } } }, { status: 400, json: { error: { code: 400, message: 'bad' } } }]);
    const r = await runPageSpeed('https://example.com/a', { strategy: 'desktop', apiKey: KEY, userAgent: 'ua/1' }, deps);
    expect(new URL(calls[0]!.url).searchParams.get('key')).toBe(KEY);
    expect(r.field).toBeUndefined();
    expect(r.lab).toEqual({});
    const err = await runPageSpeed('https://example.com/a', { strategy: 'desktop', apiKey: KEY, userAgent: 'ua/1' }, deps).catch((e) => e);
    expect(err).toMatchObject({ code: 'HTTP' });
    expect(errorText(err)).not.toContain(KEY);
  });

  it('rejects a relative URL and hints at PSI_API_KEY on 429 without a key', async () => {
    await expect(runPageSpeed('/x', { strategy: 'mobile', userAgent: 'u' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const { deps } = fakeDeps({ status: 429, json: {} });
    await expect(runPageSpeed('https://example.com/', { strategy: 'mobile', userAgent: 'u' }, deps)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      hint: expect.stringContaining('PSI_API_KEY'),
    });
  });
});

describe('queryCrux', () => {
  it('POSTs origin + formFactor with the key in the query and maps the record', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('crux-queryrecord.json') });
    const r = await queryCrux({ origin: 'https://example.com', formFactor: 'PHONE' }, KEY, deps);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe(`https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${KEY}`);
    expect(calls[0]!.body).toEqual({ origin: 'https://example.com', formFactor: 'PHONE' });
    expect(r?.key).toEqual({ formFactor: 'PHONE', origin: 'https://example.com' });
    expect(r?.metrics.largest_contentful_paint?.p75).toBe(2100);
    expect(r?.metrics.cumulative_layout_shift?.p75).toBe('0.05');
    expect(r?.metrics.navigation_types).toBeUndefined();
    expect(r?.collectionPeriod).toEqual({ firstDate: '2026-10-30', lastDate: '2026-11-26' });
  });

  it('returns null on 404 / NOT_FOUND (no data) and redacts the key in other errors', async () => {
    const nf = fakeDeps({ status: 404, json: fixture('google-error-404.json') });
    expect(await queryCrux({ url: 'https://example.com/rare' }, KEY, nf.deps)).toBeNull();
    const bad = fakeDeps({ status: 400, json: { error: { code: 400, message: 'invalid' } } });
    const err = await queryCrux({ url: 'https://example.com/' }, KEY, bad.deps).catch((e) => e);
    expect(err.message).toContain('key=REDACTED');
    expect(errorText(err)).not.toContain(KEY);
  });

  it('validates input and needs a key', async () => {
    await expect(queryCrux({}, KEY)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(queryCrux({ origin: 'https://a', url: 'https://a/b' }, KEY)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(queryCrux({ origin: 'https://a' }, '')).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });

  it('history: p75 per period, null kept for periods without data', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('crux-history.json') });
    const h = await queryCruxHistory({ origin: 'https://example.com', collectionPeriodCount: 2 }, KEY, deps);
    expect(calls[0]!.url).toBe(`https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord?key=${KEY}`);
    expect(calls[0]!.body).toEqual({ origin: 'https://example.com', collectionPeriodCount: 2 });
    expect(h).toEqual({
      key: { origin: 'https://example.com' },
      periods: [
        { firstDate: '2026-10-23', lastDate: '2026-11-19' },
        { firstDate: '2026-10-30', lastDate: '2026-11-26' },
      ],
      p75: { largest_contentful_paint: [2100, null] },
    });
    await expect(queryCruxHistory({ origin: 'https://a', collectionPeriodCount: 41 }, KEY)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
