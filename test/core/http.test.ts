import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PoliteFetcher, apiFetch, redact } from '../../src/core/http.js';
import { startFixtureServer, type FixtureServer } from '../helpers/fixture-server.js';

let site: FixtureServer;
beforeAll(async () => {
  site = await startFixtureServer();
});
afterAll(async () => {
  await site.close();
});

describe('fixture server', () => {
  it('serves pages with {{origin}} replaced, and 404s', async () => {
    const f = new PoliteFetcher({ userAgent: 'test-agent/1.0', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 1_000_000 });
    const home = await f.fetch(`${site.origin}/`);
    expect(home.status).toBe(200);
    expect(home.body).toContain(`<link rel="canonical" href="${site.origin}/">`);
    const gone = await f.fetch(`${site.origin}/gone`);
    expect(gone.status).toBe(404);
  });

  it('keeps Lithuanian and Dutch diacritics intact', async () => {
    const f = new PoliteFetcher({ userAgent: 'test-agent/1.0', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 1_000_000 });
    expect((await f.fetch(`${site.origin}/lt/`)).body).toContain('ąčęėįšųūž ĄČĘĖĮŠŲŪŽ');
    expect((await f.fetch(`${site.origin}/nl/`)).body).toContain('Één klik');
  });

  it('alias host answers 200 (the bug the audit must catch)', async () => {
    const f = new PoliteFetcher({ userAgent: 'test-agent/1.0', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 1_000_000 });
    const r = await f.fetch(`${site.aliasOrigin}/`, { followRedirects: false });
    expect(r.status).toBe(200);
  });
});

describe('PoliteFetcher', () => {
  it('sends the configured User-Agent', async () => {
    const f = new PoliteFetcher({ userAgent: 'polite-check/9.9', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 1_000_000 });
    await f.fetch(`${site.origin}/robots.txt`);
    expect(site.requests.at(-1)?.userAgent).toBe('polite-check/9.9');
  });

  it('spaces requests to one host by the rate limit', async () => {
    const f = new PoliteFetcher({ userAgent: 't/1', ratePerSecond: 4, timeoutMs: 5000, maxBytes: 1_000_000 });
    const t0 = Date.now();
    await Promise.all([f.fetch(`${site.origin}/`), f.fetch(`${site.origin}/help`), f.fetch(`${site.origin}/search`)]);
    // 3 requests at 4/s: the third starts >= 500 ms after the first.
    expect(Date.now() - t0).toBeGreaterThanOrEqual(450);
  });

  it('records the redirect chain', async () => {
    const redirecting = await startFixtureServer({ aliasRedirects: true });
    try {
      const f = new PoliteFetcher({ userAgent: 't/1', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 1_000_000 });
      const r = await f.fetch(`${redirecting.aliasOrigin}/help`);
      expect(r.redirectChain).toEqual([{ url: `${redirecting.aliasOrigin}/help`, status: 301, location: `${redirecting.origin}/help` }]);
      expect(r.finalUrl).toBe(`${redirecting.origin}/help`);
      expect(r.status).toBe(200);
    } finally {
      await redirecting.close();
    }
  });

  it('truncates bodies over maxBytes', async () => {
    const f = new PoliteFetcher({ userAgent: 't/1', ratePerSecond: 5, timeoutMs: 5000, maxBytes: 500 });
    const r = await f.fetch(`${site.origin}/`);
    expect(r.status).toBe(200);
    expect(r.truncated).toBe(true);
    expect((r.body ?? '').length).toBeLessThanOrEqual(500);
  });
});

describe('apiFetch', () => {
  it('maps 403 to AUTH without leaking the key', async () => {
    const fakeFetch = (async () => new Response('{"error":"denied"}', { status: 403 })) as typeof fetch;
    await expect(
      apiFetch('https://api.example.test/x?key=SECRET123', { userAgent: 't/1' }, { fetch: fakeFetch, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: 'AUTH', message: expect.not.stringContaining('SECRET123') });
  });

  it('retries 429 then succeeds', async () => {
    let calls = 0;
    const fakeFetch = (async () => (++calls < 2 ? new Response('', { status: 429 }) : Response.json({ ok: true }))) as typeof fetch;
    const r = await apiFetch<{ ok: boolean }>('https://api.example.test/y', { userAgent: 't/1' }, { fetch: fakeFetch, sleep: async () => {} });
    expect(r.data.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it('redacts keys in strings', () => {
    expect(redact('https://x.test/a?url=b&key=abc&apikey=def')).toBe('https://x.test/a?url=b&key=REDACTED&apikey=REDACTED');
  });
});

describe('no-network guard', () => {
  it('blocks non-loopback hosts', async () => {
    await expect(fetch('https://www.google.com/')).rejects.toThrow(/disabled in tests/);
  });
});
