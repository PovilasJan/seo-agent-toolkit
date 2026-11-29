import type { Deps, FetchResult } from '../types.js';
import { withDeps } from './deps.js';
import { SeoError } from './errors.js';

export interface PoliteFetcherOptions {
  userAgent: string;
  /** Requests per second per host. */
  ratePerSecond: number;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  /** Retries for 429 / 503 / network errors. */
  maxRetries?: number;
  deps?: Partial<Deps>;
}

const TEXT_TYPES = /^(text\/|application\/(xhtml\+xml|xml|json|ld\+json|rss\+xml|atom\+xml))/i;

/**
 * The single HTTP client for crawling. One instance per run, so the per-host rate limit holds
 * across the crawler, robots, sitemaps and host checks. Connectors to Google/Bing APIs use
 * `apiFetch` below instead (no per-host crawl delay, but the same timeout and retry rules).
 */
export class PoliteFetcher {
  private readonly opts: Required<Omit<PoliteFetcherOptions, 'deps'>>;
  private readonly deps: Deps;
  private readonly nextSlot = new Map<string, number>();

  constructor(opts: PoliteFetcherOptions) {
    if (opts.ratePerSecond <= 0 || opts.ratePerSecond > 5) {
      throw new SeoError('CONFIG_INVALID', 'ratePerSecond must be > 0 and <= 5');
    }
    this.opts = { maxRedirects: 10, maxRetries: 2, ...opts };
    this.deps = withDeps(opts.deps);
  }

  /** Waits for this host's next slot. Slots are reserved synchronously, so concurrent callers queue up. */
  private async waitTurn(host: string): Promise<void> {
    const interval = 1000 / this.opts.ratePerSecond;
    const now = this.deps.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, slot + interval);
    if (slot > now) await this.deps.sleep(slot - now);
  }

  async fetch(url: string, init: { method?: 'GET' | 'HEAD'; followRedirects?: boolean } = {}): Promise<FetchResult> {
    const started = this.deps.now();
    const chain: FetchResult['redirectChain'] = [];
    let current = url;
    const follow = init.followRedirects ?? true;

    for (let hop = 0; hop <= this.opts.maxRedirects; hop++) {
      const res = await this.fetchOnce(current, init.method ?? 'GET');
      if ('error' in res) {
        return this.result(url, current, 0, {}, chain, started, { body: undefined, bytes: 0, truncated: false }, res.error);
      }
      const { response } = res;
      const headers: Record<string, string> = {};
      response.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
      const location = headers['location'];
      if (follow && response.status >= 300 && response.status < 400 && location) {
        const next = new URL(location, current).toString();
        chain.push({ url: current, status: response.status, location: next });
        await response.body?.cancel();
        current = next;
        continue;
      }
      const body = await this.readBody(response, headers['content-type']);
      return this.result(url, current, response.status, headers, chain, started, body);
    }
    return this.result(url, current, 0, {}, chain, started, { bytes: 0, truncated: false }, {
      code: 'HTTP',
      message: `More than ${this.opts.maxRedirects} redirects`,
    });
  }

  private async fetchOnce(
    url: string,
    method: 'GET' | 'HEAD',
  ): Promise<{ response: Response } | { error: NonNullable<FetchResult['error']> }> {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      await this.waitTurn(host);
      try {
        const response = await this.deps.fetch(url, {
          method,
          redirect: 'manual',
          headers: { 'user-agent': this.opts.userAgent, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
          signal: AbortSignal.timeout(this.opts.timeoutMs),
        });
        if ((response.status === 429 || response.status === 503) && attempt < this.opts.maxRetries) {
          const retryAfter = Number(response.headers.get('retry-after'));
          await response.body?.cancel();
          await this.deps.sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : 2000 * 2 ** attempt);
          continue;
        }
        return { response };
      } catch (e) {
        const timeout = (e as Error).name === 'TimeoutError';
        if (!timeout && attempt < this.opts.maxRetries) {
          await this.deps.sleep(1000 * 2 ** attempt);
          continue;
        }
        return { error: { code: timeout ? 'TIMEOUT' : 'NETWORK', message: (e as Error).message } };
      }
    }
  }

  private async readBody(response: Response, contentType?: string): Promise<{ body?: string; bytes: number; truncated: boolean }> {
    if (!response.body) return { bytes: 0, truncated: false };
    if (contentType && !TEXT_TYPES.test(contentType)) {
      await response.body.cancel();
      return { bytes: Number(response.headers.get('content-length') ?? 0), truncated: false };
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let truncated = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > this.opts.maxBytes) {
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    // UTF-8 is assumed; charset sniffing for legacy encodings is a crawler concern (Stream A).
    const body = new TextDecoder('utf-8').decode(Buffer.concat(chunks));
    return { body, bytes, truncated };
  }

  private result(
    requestedUrl: string,
    finalUrl: string,
    status: number,
    headers: Record<string, string>,
    redirectChain: FetchResult['redirectChain'],
    started: number,
    body: { body?: string; bytes: number; truncated: boolean },
    error?: FetchResult['error'],
  ): FetchResult {
    return {
      requestedUrl,
      finalUrl,
      status,
      headers,
      redirectChain,
      contentType: headers['content-type'],
      body: body.body,
      bytes: body.bytes,
      truncated: body.truncated,
      fetchedAt: new Date(this.deps.now()).toISOString(),
      durationMs: this.deps.now() - started,
      ...(error ? { error } : {}),
    };
  }
}

/**
 * JSON API helper for official APIs (Google, Bing, IndexNow, Wikimedia, paid adapters).
 * Maps 401/403 to AUTH, 429 to RATE_LIMITED (after retries), other non-2xx to HTTP.
 * Never logs or echoes request headers (they can carry tokens).
 */
export async function apiFetch<T>(
  url: string,
  init: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: unknown; timeoutMs?: number; userAgent: string },
  deps?: Partial<Deps>,
): Promise<{ status: number; data: T }> {
  const d = withDeps(deps);
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await d.fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          'user-agent': init.userAgent,
          accept: 'application/json',
          ...(init.body !== undefined ? { 'content-type': 'application/json; charset=utf-8' } : {}),
          ...init.headers,
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(init.timeoutMs ?? 60_000),
      });
    } catch (e) {
      if (attempt < 2) {
        await d.sleep(1000 * 2 ** attempt);
        continue;
      }
      throw new SeoError((e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', redact((e as Error).message), { cause: e });
    }
    if ((response.status === 429 || response.status >= 500) && attempt < 2) {
      await response.body?.cancel();
      await d.sleep(2000 * 2 ** attempt);
      continue;
    }
    const text = await response.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      /* keep text */
    }
    if (response.ok) return { status: response.status, data: data as T };
    const code = response.status === 401 || response.status === 403 ? 'AUTH' : response.status === 429 ? 'RATE_LIMITED' : 'HTTP';
    throw new SeoError(code, `${init.method ?? 'GET'} ${redact(url)} -> ${response.status}`, { details: data });
  }
}

/** Strips key/apikey/token query params from URLs before they reach logs or error messages. */
export function redact(s: string): string {
  return s.replace(/([?&](?:key|apikey|api_key|access_token|token)=)[^&\s]+/gi, '$1REDACTED');
}
