import type { ErrorCode } from '../types.js';
/** The only error type modules throw on purpose. The CLI maps it to exit codes, the MCP server to isError results. */
export declare class SeoError extends Error {
    readonly code: ErrorCode;
    readonly hint?: string;
    readonly details?: unknown;
    constructor(code: ErrorCode, message: string, opts?: {
        hint?: string;
        details?: unknown;
        cause?: unknown;
    });
}
export declare function notImplemented(what: string): never;
export declare function isSeoError(e: unknown): e is SeoError;
