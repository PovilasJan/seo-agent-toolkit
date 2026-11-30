import type { Deps, IndexNowRequest, IndexNowResult } from '../types.js';
export declare const INDEXNOW_MAX_URLS = 10000;
/** Status meanings from indexnow.org. */
export declare const INDEXNOW_STATUS: Record<number, string>;
/** The key is public by design (hosted on the site), but results only show a short prefix. */
export declare const maskKey: (key: string) => string;
/** Validates key format, URL hosts, keyLocation host and count. Throws INVALID_INPUT. */
export declare function validateIndexNowRequest(req: IndexNowRequest): void;
export declare function keyFileUrl(req: IndexNowRequest, scheme?: 'https' | 'http'): string;
/** Fetches the hosted key file (one GET to the user's own site) and checks it contains the key. */
export declare function checkKeyFile(req: IndexNowRequest, userAgent: string, deps?: Partial<Deps>): Promise<{
    ok: boolean;
    url: string;
    detail: string;
}>;
/** Validates key format and URL hosts; POSTs only when opts.submit is true. Max 10,000 URLs. */
export declare function submitIndexNow(req: IndexNowRequest, opts: {
    endpoint: string;
    submit: boolean;
    userAgent: string;
    verifyKeyFile?: boolean;
}, deps?: Partial<Deps>): Promise<IndexNowResult>;
