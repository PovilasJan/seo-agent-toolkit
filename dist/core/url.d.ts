/** Normalise for de-duplication: lower-case host, drop default port and fragment, keep the query. */
export declare function normaliseUrl(input: string, base?: string): string;
export declare function sameOrigin(a: string, b: string): boolean;
/** Match a URL path against a template pattern: `*` = one segment, `**` = any number of segments. */
export declare function matchesPattern(pathname: string, pattern: string): boolean;
