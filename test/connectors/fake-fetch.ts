// Stream B test helper: a recording fake fetch. No network.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Deps } from '../../src/types.js';

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
}

type Reply = { status?: number; json?: unknown; text?: string; headers?: Record<string, string> };
type Handler = (call: Call, index: number) => Reply;

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../fixtures/api/${name}`, import.meta.url)), 'utf8')) as T;
}

/** Returns deps with a fake fetch that answers via `handler`, plus the recorded calls. sleep is instant. */
export function fakeDeps(handler: Handler | Reply | Reply[]): { deps: Partial<Deps>; calls: Call[]; sleeps: number[] } {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    let body: unknown = init?.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        /* keep text */
      }
    }
    const call: Call = { url: input.toString(), method: init?.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}) };
    const i = calls.push(call) - 1;
    const r = typeof handler === 'function' ? handler(call, i) : Array.isArray(handler) ? (handler[i] ?? handler[handler.length - 1] ?? {}) : handler;
    const text = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : '');
    const status = r.status ?? 200;
    return new Response([204, 205, 304].includes(status) ? null : text, {
      status,
      headers: { 'content-type': r.json !== undefined ? 'application/json' : 'text/plain', ...r.headers },
    });
  }) as typeof globalThis.fetch;
  return {
    deps: { fetch, sleep: async (ms: number) => void sleeps.push(ms), now: () => Date.parse('2026-11-30T12:00:00Z') },
    calls,
    sleeps,
  };
}

/** Collects every string an error exposes (message, hint, details, cause), for secret-leak assertions. */
export function errorText(e: unknown): string {
  const err = e as { message?: string; hint?: string; details?: unknown; cause?: unknown };
  return [err?.message, err?.hint, JSON.stringify(err?.details ?? null), String((err?.cause as Error | undefined)?.message ?? '')].join('\n');
}
