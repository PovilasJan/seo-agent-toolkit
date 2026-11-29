import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { createEmbedder, type TransformersLike } from '../../src/keywords/embedder.js';
import { dataForSeoAdapter } from '../../src/keywords/adapters/dataforseo.js';
import { semrushAdapter } from '../../src/keywords/adapters/semrush.js';
import { errorText, fakeDeps, fixture } from '../connectors/fake-fetch.js';

const config = parseConfig({ site: 'https://example.com/', dataDir: '.seo-test' });

function fakeTransformers(log: unknown[]): TransformersLike {
  const env: TransformersLike['env'] = {};
  return {
    env,
    pipeline: async (task, model, opts) => {
      log.push({ task, model, opts, cacheDir: env.cacheDir, allowRemoteModels: env.allowRemoteModels });
      return async (texts, o) => {
        log.push({ texts, o });
        // 3-dim, not normalised on purpose: the embedder must normalise.
        const data = new Float32Array(texts.flatMap((t) => [t.length, 1, 0]));
        return { dims: [texts.length, 3], data };
      };
    },
  };
}

describe('createEmbedder', () => {
  it('throws OPTIONAL_DEP_MISSING with the setup hint when transformers.js is absent', async () => {
    const real = await createEmbedder(config).catch((e) => e);
    // The optional peer is not installed in this repo's dev setup.
    expect(real).toMatchObject({ code: 'OPTIONAL_DEP_MISSING', hint: expect.stringContaining('setup --embeddings') });
  });

  it('uses feature-extraction with q8, mean pooling, normalize, cache dir, batches, and L2-normalises', async () => {
    const log: unknown[] = [];
    const e = await createEmbedder(config, { importModule: async () => fakeTransformers(log), batchSize: 2 });
    expect(log[0]).toEqual({
      task: 'feature-extraction',
      model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      opts: { dtype: 'q8' },
      cacheDir: join('.seo-test', 'models'),
      allowRemoteModels: true,
    });
    const vs = await e.embed(['ab', 'abc', 'Nidà']);
    expect(vs).toHaveLength(3);
    for (const v of vs) expect(Math.hypot(...v)).toBeCloseTo(1, 5);
    expect(log.filter((l) => (l as { texts?: string[] }).texts).map((l) => (l as { texts: string[] }).texts)).toEqual([['ab', 'abc'], ['Nidà'.normalize('NFC')]]);
    expect((log[1] as { o: unknown }).o).toEqual({ pooling: 'mean', normalize: true });
    expect(e.dimensions).toBe(3);
    expect(e.id).toBe('Xenova/paraphrase-multilingual-MiniLM-L12-v2');
  });

  it('adds the "query: " prefix for e5 models and honours modelCacheDir / offline mode', async () => {
    const log: unknown[] = [];
    const c = parseConfig({ site: 'https://example.com/', keywords: { model: 'Xenova/multilingual-e5-small', modelCacheDir: '/models' } });
    const e = await createEmbedder(c, { importModule: async () => fakeTransformers(log), allowRemoteModels: false });
    await e.embed(['valčių nuoma']);
    expect(log[0]).toMatchObject({ cacheDir: '/models', allowRemoteModels: false });
    expect((log[1] as { texts: string[] }).texts).toEqual(['query: valčių nuoma']);
  });
});

describe('DataForSEO adapter (paid)', () => {
  const creds = { login: 'me@example.com', password: 'dfs-secret-pass' };

  it('is key-gated', () => {
    expect(() => dataForSeoAdapter({ login: '', password: '' }, 'ua')).toThrow(expect.objectContaining({ code: 'CONFIG_MISSING' }));
  });

  it('POSTs one task with Basic auth, maps volumes, skips over-long keywords', async () => {
    const { deps, calls } = fakeDeps({ json: fixture('dataforseo-search-volume.json') });
    const long = 'x'.repeat(81);
    const r = await dataForSeoAdapter(creds, 'ua/1').volumes(['Boat rental', 'valčių nuoma', long], { location: '2440', language: 'en' }, deps);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live');
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from('me@example.com:dfs-secret-pass').toString('base64')}`);
    expect(calls[0]!.body).toEqual([{ keywords: ['Boat rental', 'valčių nuoma'], location_code: 2440, language_code: 'en' }]);
    expect(r).toEqual([
      { query: 'Boat rental', searchVolume: 590, source: 'dataforseo', location: '2440', language: 'en' },
      { query: 'valčių nuoma', searchVolume: null, source: 'dataforseo', location: '2440', language: 'en' },
      { query: long, searchVolume: null, source: 'dataforseo', location: '2440', language: 'en' },
    ]);
  });

  it('uses names when location/language are not codes, batches by 1000 with a pause, and surfaces API errors', async () => {
    const { deps, calls, sleeps } = fakeDeps({ json: { status_code: 20000, tasks: [{ status_code: 20000, result: [] }] } });
    const qs = Array.from({ length: 1001 }, (_, i) => `kw ${i}`);
    await dataForSeoAdapter(creds, 'ua').volumes(qs, { location: 'Lithuania', language: 'Lithuanian' }, deps);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.body).toMatchObject([{ location_name: 'Lithuania', language_name: 'Lithuanian' }]);
    expect(sleeps).toContain(5000);
    const bad = fakeDeps({ json: { status_code: 20000, tasks: [{ status_code: 40501, status_message: 'Invalid Field' }] } });
    const err = await dataForSeoAdapter(creds, 'ua').volumes(['a'], { location: '2440', language: 'en' }, bad.deps).catch((e) => e);
    expect(err.message).toContain('40501');
    expect(errorText(err)).not.toContain('dfs-secret-pass');
  });
});

describe('Semrush adapter (paid, v4)', () => {
  const KEY = 'semrush-secret-key';

  it('is key-gated and needs a 2-letter country', async () => {
    expect(() => semrushAdapter({ apiKey: '' }, 'ua')).toThrow(expect.objectContaining({ code: 'CONFIG_MISSING' }));
    await expect(semrushAdapter({ apiKey: KEY }, 'ua').volumes(['a'], { location: 'Lithuania', language: 'lt' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('one GET per keyword with the Apikey header; null when Semrush has no data', async () => {
    const { deps, calls } = fakeDeps([{ json: fixture('semrush-v4-metrics.json') }, { json: { meta: {}, data: { intents: [], trends: [], serp_features: [] } } }]);
    const r = await semrushAdapter({ apiKey: KEY }, 'ua/1').volumes(['boat rental', 'valčių nuoma'], { location: 'lt', language: 'lt' }, deps);
    expect(calls).toHaveLength(2);
    const u = new URL(calls[0]!.url);
    expect(u.origin + u.pathname).toBe('https://api.semrush.com/apis/v4/keywords/v1/metrics');
    expect(u.searchParams.get('keyword')).toBe('boat rental');
    expect(u.searchParams.get('country')).toBe('LT');
    expect(calls[0]!.url).not.toContain(KEY);
    expect(calls[0]!.headers.authorization).toBe(`Apikey ${KEY}`);
    expect(r).toEqual([
      { query: 'boat rental', searchVolume: 320, source: 'semrush', location: 'LT', language: 'lt' },
      { query: 'valčių nuoma', searchVolume: null, source: 'semrush', location: 'LT', language: 'lt' },
    ]);
  });

  it('401 is AUTH and the key is not in the error', async () => {
    const { deps } = fakeDeps({ status: 401, json: { meta: { success: false } } });
    const err = await semrushAdapter({ apiKey: KEY }, 'ua').volumes(['a'], { location: 'LT', language: 'lt' }, deps).catch((e) => e);
    expect(err).toMatchObject({ code: 'AUTH' });
    expect(errorText(err)).not.toContain(KEY);
  });
});
