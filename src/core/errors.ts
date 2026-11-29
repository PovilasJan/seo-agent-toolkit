import type { ErrorCode } from '../types.js';

/** The only error type modules throw on purpose. The CLI maps it to exit codes, the MCP server to isError results. */
export class SeoError extends Error {
  readonly code: ErrorCode;
  readonly hint?: string;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, opts: { hint?: string; details?: unknown; cause?: unknown } = {}) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = 'SeoError';
    this.code = code;
    this.hint = opts.hint;
    this.details = opts.details;
  }
}

export function notImplemented(what: string): never {
  throw new SeoError('NOT_IMPLEMENTED', `${what} is not implemented yet`);
}

export function isSeoError(e: unknown): e is SeoError {
  return e instanceof SeoError;
}
