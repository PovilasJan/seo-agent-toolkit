import type { Deps, FetchResult } from '../types.js';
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
/**
 * The single HTTP client for crawling. One instance per run, so the per-host rate limit holds
 * across the crawler, robots, sitemaps and host checks. Connectors to Google/Bing APIs use
 * `apiFetch` below instead (no per-host crawl delay, but the same timeout and retry rules).
 */
export declare class PoliteFetcher {
    private readonly opts;
    private readonly deps;
    private readonly nextSlot;
    constructor(opts: PoliteFetcherOptions);
    /** Waits for this host's next slot. Slots are reserved synchronously, so concurrent callers queue up. */
    private waitTurn;
    fetch(url: string, init?: {
        method?: 'GET' | 'HEAD';
        followRedirects?: boolean;
    }): Promise<FetchResult>;
    private fetchOnce;
    private readBody;
    private result;
}
/**
 * JSON API helper for official APIs (Google, Bing, IndexNow, Wikimedia, paid adapters).
 * Maps 401/403 to AUTH, 429 to RATE_LIMITED (after retries), other non-2xx to HTTP.
 * Never logs or echoes request headers (they can carry tokens).
 */
export declare function apiFetch<T>(url: string, init: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
    userAgent: string;
}, deps?: Partial<Deps>): Promise<{
    status: number;
    data: T;
}>;
/** Strips key/apikey/token query params from URLs before they reach logs or error messages. */
export declare function redact(s: string): string;
