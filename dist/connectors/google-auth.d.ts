import type { SeoConfig } from '../types.js';
export declare const GSC_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
/** Read/write scope. Only needed for sitemap submit (sitemaps.submit requires it). */
export declare const GSC_WRITE_SCOPE = "https://www.googleapis.com/auth/webmasters";
export declare const OAUTH_TOKEN_FILE = "google-oauth-token.json";
/** The parts of google-auth-library we use; injectable for tests. */
export interface GoogleAuthLib {
    GoogleAuth: new (opts: {
        keyFile?: string;
        scopes?: string | string[];
    }) => {
        getAccessToken(): Promise<string | null | undefined>;
    };
    OAuth2Client: new (opts: {
        clientId?: string;
        clientSecret?: string;
        redirectUri?: string;
    }) => {
        setCredentials(c: {
            refresh_token?: string | null;
        }): void;
        getAccessToken(): Promise<{
            token?: string | null;
        }>;
        generateAuthUrl(opts: Record<string, unknown>): string;
        generateCodeVerifierAsync(): Promise<{
            codeVerifier: string;
            codeChallenge?: string;
        }>;
        getToken(opts: {
            code: string;
            codeVerifier?: string;
            redirect_uri?: string;
        }): Promise<{
            tokens: {
                refresh_token?: string | null;
                scope?: string;
            };
        }>;
    };
}
export interface GoogleAuthOptions {
    /** Test seam: replaces `import('google-auth-library')`. */
    lib?: GoogleAuthLib;
}
/** Returns a bearer token for the given scopes. Never logs or returns the credentials file content. */
export declare function getGoogleAccessToken(config: SeoConfig, scopes: string[], opts?: GoogleAuthOptions): Promise<string>;
/** Convenience: the `GoogleAuth` shape the GSC connector takes. The token is fetched per call (the library caches it). */
export declare function googleAuthFromConfig(config: SeoConfig, scopes?: string[], opts?: GoogleAuthOptions): {
    token: () => Promise<string>;
};
/**
 * One-time desktop consent for an OAuth client JSON: starts a loopback server on 127.0.0.1 (random port),
 * hands the consent URL to `onUrl` (the CLI prints it), waits for the redirect, exchanges the code with PKCE,
 * and stores only the refresh token in `${dataDir}/google-oauth-token.json` (mode 0600 where supported).
 */
export declare function authorizeInstalledApp(config: SeoConfig, scopes: string[], io: {
    onUrl: (url: string) => void;
    timeoutMs?: number;
}, opts?: GoogleAuthOptions): Promise<{
    tokenFile: string;
}>;
