/** The only error type modules throw on purpose. The CLI maps it to exit codes, the MCP server to isError results. */
export class SeoError extends Error {
    code;
    hint;
    details;
    constructor(code, message, opts = {}) {
        super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
        this.name = 'SeoError';
        this.code = code;
        this.hint = opts.hint;
        this.details = opts.details;
    }
}
export function notImplemented(what) {
    throw new SeoError('NOT_IMPLEMENTED', `${what} is not implemented yet`);
}
export function isSeoError(e) {
    return e instanceof SeoError;
}
//# sourceMappingURL=errors.js.map