import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configFromEnv, loadConfig, parseConfig } from '../../src/core/config.js';
import { SeoError } from '../../src/core/errors.js';
import { matchesPattern, normaliseUrl } from '../../src/core/url.js';

describe('config', () => {
  it('fills polite defaults', () => {
    const c = parseConfig({ site: 'https://example.com/' });
    expect(c.crawl.ratePerSecond).toBe(1);
    expect(c.crawl.maxPages).toBe(200);
    expect(c.crawl.render).toBe('off');
    expect(c.userAgent).toMatch(/^seo-agent-toolkit\//);
    expect(c.indexnow.endpoint).toBe('https://api.indexnow.org/indexnow');
    expect(c.keywords.model).toBe('Xenova/paraphrase-multilingual-MiniLM-L12-v2');
  });

  it('rejects a crawl rate above the hard cap', () => {
    expect(() => parseConfig({ site: 'https://example.com/', crawl: { ratePerSecond: 50 } })).toThrow(SeoError);
  });

  it('reads secrets from env only', () => {
    const env = configFromEnv({ PSI_API_KEY: 'k1', DATAFORSEO_LOGIN: 'u', DATAFORSEO_PASSWORD: 'p', SEO_AGENT_SITE: 'https://e.com/' });
    expect(env).toMatchObject({ site: 'https://e.com/', google: { psiApiKey: 'k1' }, adapters: { dataforseo: { login: 'u', password: 'p' } } });
  });

  it('refuses a config file that contains a secret', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'seo-cfg-'));
    const file = join(dir, 'seo-agent.config.json');
    await writeFile(file, JSON.stringify({ site: 'https://example.com/', google: { psiApiKey: 'oops' } }));
    await expect(loadConfig({ file, env: {} })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('merges file < env < overrides', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'seo-cfg-'));
    const file = join(dir, 'seo-agent.config.json');
    await writeFile(file, JSON.stringify({ site: 'https://file.example/', crawl: { maxPages: 10 } }));
    const c = await loadConfig({ file, env: { SEO_AGENT_SITE: 'https://env.example/' }, overrides: { crawl: { maxPages: 5 } } });
    expect(c.site).toBe('https://env.example/');
    expect(c.crawl.maxPages).toBe(5);
  });

  it('asks for a site when none is given', async () => {
    await expect(loadConfig({ file: undefined, env: {} })).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
  });
});

describe('url helpers', () => {
  it('normalises', () => {
    expect(normaliseUrl('HTTPS://Example.COM:443/a?b=1#c')).toBe('https://example.com/a?b=1');
  });
  it('matches template patterns', () => {
    expect(matchesPattern('/listings/harbour-kayak', '/listings/*')).toBe(true);
    expect(matchesPattern('/listings/a/b', '/listings/*')).toBe(false);
    expect(matchesPattern('/listings/a/b', '/listings/**')).toBe(true);
  });
});
