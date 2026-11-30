import { z } from 'zod';
import type { SeoConfig } from '../types.js';
/**
 * Precedence, lowest to highest: defaults < seo-agent.config.json < env vars < explicit overrides (CLI flags / MCP args).
 * Secrets come from env vars only. A config file that holds a secret is rejected, so it can't be committed by accident.
 */
export declare const CONFIG_FILE = "seo-agent.config.json";
/** Only http: and https: URLs can be crawled; file:, ftp: and others are rejected as CONFIG_INVALID / INVALID_INPUT (#8). */
export declare const httpUrl: () => z.ZodURL;
type Env = Record<string, string | undefined>;
type Obj = Record<string, unknown>;
/** Env vars documented in .env.example. */
export declare function configFromEnv(env: Env): Obj;
export declare function parseConfig(input: unknown): SeoConfig;
export declare function loadConfig(opts?: {
    file?: string;
    env?: Env;
    overrides?: Obj;
}): Promise<SeoConfig>;
export {};
