import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { SeoConfig } from '../types.js';
import { SeoError } from './errors.js';
import { DEFAULT_USER_AGENT } from './version.js';

/**
 * Precedence, lowest to highest: defaults < seo-agent.config.json < env vars < explicit overrides (CLI flags / MCP args).
 * Secrets come from env vars only. A config file that holds a secret is rejected, so it can't be committed by accident.
 */
export const CONFIG_FILE = 'seo-agent.config.json';

const SECRET_KEYS = new Set(['psiApiKey', 'cruxApiKey', 'apiKey', 'password', 'key']);

/** Only http: and https: URLs can be crawled; file:, ftp: and others are rejected as CONFIG_INVALID / INVALID_INPUT (#8). */
export const httpUrl = (): z.ZodURL => z.url({ protocol: /^https?$/, error: 'must be an http:// or https:// URL' });

const configSchema = z.object({
  site: httpUrl(),
  userAgent: z.string().min(3).default(DEFAULT_USER_AGENT),
  crawl: z
    .object({
      maxPages: z.number().int().min(1).max(10_000).default(200),
      maxDepth: z.number().int().min(0).max(50).default(10),
      ratePerSecond: z.number().positive().max(5).default(1),
      timeoutMs: z.number().int().min(1000).max(120_000).default(20_000),
      maxBytes: z.number().int().min(10_000).default(5_000_000),
      include: z.array(z.string()).default([]),
      exclude: z.array(z.string()).default([]),
      render: z.enum(['off', 'auto', 'always']).default('off'),
      hostVariants: z.array(httpUrl()).default([]),
      useSitemaps: z.boolean().default(true),
    })
    .prefault({}),
  templates: z
    .array(
      z.object({
        name: z.string(),
        pattern: z.string().startsWith('/'),
        minWordCount: z.number().int().min(0).optional(),
        entityLinkPattern: z.string().startsWith('/').optional(),
        minEntityLinks: z.number().int().min(0).optional(),
        expectedSchema: z.array(z.string()).optional(),
      }),
    )
    .default([]),
  local: z
    .object({ nap: z.object({ name: z.string(), address: z.string(), phone: z.string() }).partial().optional() })
    .prefault({}),
  dataDir: z.string().default('.seo-agent'),
  google: z
    .object({
      gscSiteUrl: z.string().optional(),
      credentialsFile: z.string().optional(),
      psiApiKey: z.string().optional(),
      cruxApiKey: z.string().optional(),
    })
    .prefault({}),
  bing: z.object({ apiKey: z.string().optional(), siteUrl: z.string().optional() }).prefault({}),
  indexnow: z
    .object({
      key: z.string().optional(),
      keyLocation: z.string().optional(),
      endpoint: z.url().default('https://api.indexnow.org/indexnow'),
    })
    .prefault({}),
  keywords: z
    .object({
      model: z.string().default('Xenova/paraphrase-multilingual-MiniLM-L12-v2'),
      clusterThreshold: z.number().min(0).max(1).default(0.75),
      pageMatchThreshold: z.number().min(0).max(1).default(0.6),
      modelCacheDir: z.string().optional(),
    })
    .prefault({}),
  adapters: z
    .object({
      dataforseo: z.object({ login: z.string(), password: z.string() }).optional(),
      semrush: z.object({ apiKey: z.string() }).optional(),
    })
    .prefault({}),
});

type Env = Record<string, string | undefined>;
type Obj = Record<string, unknown>;

/** Env vars documented in .env.example. */
export function configFromEnv(env: Env): Obj {
  const out: Obj = {};
  const set = (section: string, key: string, value: string | undefined): void => {
    if (value === undefined || value === '') return;
    const s = (out[section] ??= {}) as Obj;
    s[key] = value;
  };
  if (env.SEO_AGENT_SITE) out.site = env.SEO_AGENT_SITE;
  if (env.SEO_AGENT_USER_AGENT) out.userAgent = env.SEO_AGENT_USER_AGENT;
  if (env.SEO_AGENT_DATA_DIR) out.dataDir = env.SEO_AGENT_DATA_DIR;
  set('keywords', 'modelCacheDir', env.SEO_AGENT_MODEL_DIR);
  set('google', 'gscSiteUrl', env.GSC_SITE_URL);
  set('google', 'credentialsFile', env.GOOGLE_APPLICATION_CREDENTIALS);
  set('google', 'psiApiKey', env.PSI_API_KEY);
  set('google', 'cruxApiKey', env.CRUX_API_KEY);
  set('bing', 'apiKey', env.BING_WEBMASTER_API_KEY);
  set('bing', 'siteUrl', env.BING_SITE_URL);
  set('indexnow', 'key', env.INDEXNOW_KEY);
  set('indexnow', 'keyLocation', env.INDEXNOW_KEY_LOCATION);
  const adapters: Obj = {};
  if (env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD) {
    adapters.dataforseo = { login: env.DATAFORSEO_LOGIN, password: env.DATAFORSEO_PASSWORD };
  }
  if (env.SEMRUSH_API_KEY) adapters.semrush = { apiKey: env.SEMRUSH_API_KEY };
  if (Object.keys(adapters).length > 0) out.adapters = adapters;
  return out;
}

function assertNoSecrets(value: unknown, path = ''): void {
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    const p = path ? `${path}.${k}` : k;
    if (k === 'dataforseo' || k === 'semrush' || (SECRET_KEYS.has(k) && typeof v === 'string' && v.length > 0)) {
      throw new SeoError('CONFIG_INVALID', `Secret field "${p}" found in ${CONFIG_FILE}`, {
        hint: 'Put secrets in environment variables (see .env.example), never in the config file.',
      });
    }
    assertNoSecrets(v, p);
  }
}

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(a: Obj, b: Obj): Obj {
  const out: Obj = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const prev = out[k];
    out[k] = isObj(v) && isObj(prev) ? deepMerge(prev, v) : v;
  }
  return out;
}

export function parseConfig(input: unknown): SeoConfig {
  const r = configSchema.safeParse(input);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new SeoError('CONFIG_INVALID', `Invalid config: ${msg}`);
  }
  return r.data as SeoConfig;
}

export async function loadConfig(opts: { file?: string; env?: Env; overrides?: Obj } = {}): Promise<SeoConfig> {
  let fileConfig: Obj = {};
  const file = opts.file ?? CONFIG_FILE;
  try {
    fileConfig = JSON.parse(await readFile(file, 'utf8')) as Obj;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' || opts.file) {
      throw new SeoError('CONFIG_INVALID', `Cannot read ${file}: ${(e as Error).message}`, { cause: e });
    }
  }
  assertNoSecrets(fileConfig);
  const merged = deepMerge(deepMerge(fileConfig, configFromEnv(opts.env ?? process.env)), opts.overrides ?? {});
  if (!merged.site) {
    throw new SeoError('CONFIG_MISSING', 'No site configured', {
      hint: `Pass --site https://example.com/, set SEO_AGENT_SITE, or add "site" to ${CONFIG_FILE}.`,
    });
  }
  return parseConfig(merged);
}
