import { describe, expect, it } from 'vitest';
import { getBingQueryStats, getBingSubmissionQuota, parseBingDate } from '../../src/connectors/bing.js';
import { submitIndexNow, validateIndexNowRequest } from '../../src/connectors/indexnow.js';
import { wikiPageviews, wikiPageviewsMany, wikiPageviewsUrl } from '../../src/connectors/wikimedia.js';
import { errorText, fakeDeps, fixture } from './fake-fetch.js';

const BING_KEY = 'bing-secret-0123456789';

describe('Bing Webmaster', () => {
  it('GetQueryStats: documented URL, "d" wrapper, WCF date', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('bing-getquerystats.json') });
    const rows = await getBingQueryStats('http://example.com', BING_KEY, deps);
    const u = new URL(calls[0]!.url);
    expect(u.origin + u.pathname).toBe('https://ssl.bing.com/webmaster/api.svc/json/GetQueryStats');
    expect(u.searchParams.get('siteUrl')).toBe('http://example.com');
    expect(u.searchParams.get('apikey')).toBe(BING_KEY);
    expect(rows).toEqual([
      { query: 'query', date: '2011-09-16T07:00:00.000Z', clicks: 15, impressions: 100, avgClickPosition: 18, avgImpressionPosition: 17 },
    ]);
  });

  it('GetUrlSubmissionQuota', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('bing-geturlsubmissionquota.json') });
    expect(await getBingSubmissionQuota('http://example.com', BING_KEY, deps)).toEqual({ daily: 5, monthly: 24 });
    expect(new URL(calls[0]!.url).pathname).toBe('/webmaster/api.svc/json/GetUrlSubmissionQuota');
  });

  it('maps the documented 400 InvalidApiKey body to AUTH and never shows the key', async () => {
    const { deps } = fakeDeps({ status: 400, json: fixture('bing-error.json') });
    const err = await getBingQueryStats('http://example.com', BING_KEY, deps).catch((e) => e);
    expect(err).toMatchObject({ code: 'AUTH' });
    expect(err.message).toContain('InvalidApiKey');
    expect(err.message).toContain('apikey=REDACTED');
    expect(errorText(err)).not.toContain(BING_KEY);
  });

  it('needs key and site', async () => {
    await expect(getBingQueryStats('http://example.com', '')).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    await expect(getBingQueryStats('', BING_KEY)).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    expect(parseBingDate('2026-01-01')).toBe('2026-01-01');
  });
});

describe('IndexNow', () => {
  const KEY = 'a1b2c3d4e5f6a7b8';
  const req = { host: 'www.example.com', key: KEY, urlList: ['https://www.example.com/a', 'https://www.example.com/b'] };
  const opts = { endpoint: 'https://api.indexnow.org/indexnow', userAgent: 'ua/1' };

  it('dry run by default: checks the key file, sends nothing to the endpoint, masks the key', async () => {
    const { deps, calls } = fakeDeps({ text: KEY });
    const r = await submitIndexNow(req, { ...opts, submit: false }, deps);
    expect(calls.map((c) => c.url)).toEqual([`https://www.example.com/${KEY}.txt`]);
    expect(r.dryRun).toBe(true);
    expect(r.status).toBeUndefined();
    expect(r.meaning).toMatch(/dry run: nothing sent; key file found/);
    expect(r.request.key).toBe('a1b2…(16 chars)');
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('submit: POSTs the documented JSON and maps the status meaning', async () => {
    const { deps, calls } = fakeDeps((c) => (c.method === 'POST' ? { status: 202 } : { text: `${KEY}\n` }));
    const r = await submitIndexNow({ ...req, keyLocation: 'https://www.example.com/keys/k.txt' }, { ...opts, submit: true }, deps);
    expect(calls[0]!.url).toBe('https://www.example.com/keys/k.txt');
    expect(calls[1]).toMatchObject({
      method: 'POST',
      url: 'https://api.indexnow.org/indexnow',
      body: { host: 'www.example.com', key: KEY, keyLocation: 'https://www.example.com/keys/k.txt', urlList: req.urlList },
    });
    expect(calls[1]!.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(r).toMatchObject({ dryRun: false, status: 202, meaning: expect.stringContaining('key validation pending') });
  });

  it('submit refuses when the key file is missing; 422 is reported, not thrown', async () => {
    const missing = fakeDeps({ status: 404, text: 'nope' });
    await expect(submitIndexNow(req, { ...opts, submit: true }, missing.deps)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(missing.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    const unproc = fakeDeps({ status: 422 });
    const r = await submitIndexNow(req, { ...opts, submit: true, verifyKeyFile: false }, unproc.deps);
    expect(r).toMatchObject({ status: 422, meaning: expect.stringContaining('do not belong to the host') });
  });

  it('validates key format, hosts, keyLocation and count', () => {
    expect(() => validateIndexNowRequest({ ...req, key: 'short' })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => validateIndexNowRequest({ ...req, key: 'bad_key_with_underscore' })).toThrow(/8-128/);
    expect(() => validateIndexNowRequest({ ...req, urlList: ['https://other.example/x'] })).toThrow(/not on www.example.com/);
    expect(() => validateIndexNowRequest({ ...req, keyLocation: 'https://cdn.example/k.txt' })).toThrow(/same host/);
    expect(() => validateIndexNowRequest({ ...req, urlList: [] })).toThrow(/empty/);
    const many = Array.from({ length: 10_001 }, (_, i) => `https://www.example.com/${i}`);
    expect(() => validateIndexNowRequest({ ...req, urlList: many })).toThrow(/10000/);
    expect(() => validateIndexNowRequest({ ...req, urlList: many.slice(0, 10_000) })).not.toThrow();
  });
});

describe('Wikimedia pageviews', () => {
  const base = { start: '20260901', end: '20261031', granularity: 'monthly' as const, userAgent: 'seo-agent-toolkit-test (+https://example.com/contact)' };

  it('builds the per-article URL (agent=user, underscores, percent-encoding) and sums views', async () => {
    expect(wikiPageviewsUrl({ ...base, lang: 'lt', article: 'Bepilotis orlaivis' })).toBe(
      'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/lt.wikipedia.org/all-access/user/Bepilotis_orlaivis/monthly/20260901/20261031',
    );
    expect(wikiPageviewsUrl({ ...base, lang: 'fr', article: 'Jupiter (planète)' })).toContain('/Jupiter_(plan%C3%A8te)/');
    const { deps, calls } = fakeDeps({ json: fixture('wikimedia-per-article.json') });
    const h = await wikiPageviews({ ...base, lang: 'en', article: 'Unmanned aerial vehicle' }, deps);
    expect(calls[0]!.headers['user-agent']).toBe(base.userAgent);
    expect(h).toEqual({
      source: 'wikimedia-pageviews',
      value: 30598 + 28281,
      period: '2026-09-01..2026-10-31 monthly',
      note: expect.stringContaining('not search volume'),
      subject: 'en.wikipedia.org/wiki/Unmanned_aerial_vehicle',
    });
  });

  it('404 gives a 0 hint that says why; bad input is rejected', async () => {
    const { deps } = fakeDeps({ status: 404, json: { type: 'not_found' } });
    const h = await wikiPageviews({ ...base, lang: 'lt', article: 'Nėra tokio' }, deps);
    expect(h.value).toBe(0);
    expect(h.note).toMatch(/404.*title may be wrong/);
    expect(() => wikiPageviewsUrl({ ...base, lang: 'lt', article: 'x', start: '2026-09-01' })).toThrow(/YYYYMMDD/);
    expect(() => wikiPageviewsUrl({ ...base, lang: 'LT!', article: 'x' })).toThrow(/language/);
    expect(() => wikiPageviewsUrl({ ...base, lang: 'lt', article: 'x', start: '20261101', end: '20261001' })).toThrow(/before/);
  });

  it('many: strictly sequential', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const { deps } = fakeDeps(() => ({ json: { items: [{ views: 1 }] } }));
    const inner = deps.fetch!;
    deps.fetch = (async (...a: Parameters<typeof fetch>) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return inner(...a);
    }) as typeof fetch;
    const hints = await wikiPageviewsMany([{ lang: 'lt', article: 'A' }, { lang: 'nl', article: 'B' }, { lang: 'en', article: 'C' }], base, deps);
    expect(hints.map((h) => h.subject)).toEqual(['lt.wikipedia.org/wiki/A', 'nl.wikipedia.org/wiki/B', 'en.wikipedia.org/wiki/C']);
    expect(maxInFlight).toBe(1);
  });
});
