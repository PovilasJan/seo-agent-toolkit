// Owner: Stream B.
// Google credentials for Search Console. Supported credential files (path from GOOGLE_APPLICATION_CREDENTIALS):
// - service account JSON key ("type": "service_account"): add its client_email as a user on the Search Console property;
// - authorized user JSON ("type": "authorized_user"), e.g. from gcloud application-default login;
// - OAuth client JSON for an installed/desktop app ("installed" or "web" key): needs a one-time browser consent via
//   `authorizeInstalledApp`, which stores the refresh token in `${dataDir}/google-oauth-token.json` (git-ignored dir).
// Scopes: https://developers.google.com/webmaster-tools/v1/how-tos/authorizing
// Desktop flow (loopback 127.0.0.1 + PKCE S256): https://developers.google.com/identity/protocols/oauth2/native-app
// google-auth-library is imported lazily so commands that never touch Google don't load it.
import { createServer } from 'node:http';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { SeoConfig } from '../types.js';
import { SeoError } from '../core/errors.js';
import { redact } from '../core/http.js';

export const GSC_READONLY_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
/** Read/write scope. Only needed for sitemap submit (sitemaps.submit requires it). */
export const GSC_WRITE_SCOPE = 'https://www.googleapis.com/auth/webmasters';

export const OAUTH_TOKEN_FILE = 'google-oauth-token.json';

type CredentialKind = 'service_account' | 'authorized_user' | 'oauth_client';

interface OAuthClientKeys {
  client_id: string;
  client_secret?: string;
}

/** The parts of google-auth-library we use; injectable for tests. */
export interface GoogleAuthLib {
  GoogleAuth: new (opts: { keyFile?: string; scopes?: string | string[] }) => {
    getAccessToken(): Promise<string | null | undefined>;
  };
  OAuth2Client: new (opts: { clientId?: string; clientSecret?: string; redirectUri?: string }) => {
    setCredentials(c: { refresh_token?: string | null }): void;
    getAccessToken(): Promise<{ token?: string | null }>;
    generateAuthUrl(opts: Record<string, unknown>): string;
    generateCodeVerifierAsync(): Promise<{ codeVerifier: string; codeChallenge?: string }>;
    getToken(opts: { code: string; codeVerifier?: string; redirect_uri?: string }): Promise<{
      tokens: { refresh_token?: string | null; scope?: string };
    }>;
  };
}

export interface GoogleAuthOptions {
  /** Test seam: replaces `import('google-auth-library')`. */
  lib?: GoogleAuthLib;
}

async function loadLib(opts?: GoogleAuthOptions): Promise<GoogleAuthLib> {
  if (opts?.lib) return opts.lib;
  return (await import('google-auth-library')) as unknown as GoogleAuthLib;
}

function credentialsPath(config: SeoConfig): string {
  const file = config.google.credentialsFile;
  if (!file) {
    throw new SeoError('CONFIG_MISSING', 'No Google credentials file configured', {
      hint: 'Set GOOGLE_APPLICATION_CREDENTIALS to the path of a service-account JSON key or an OAuth client JSON.',
    });
  }
  return file;
}

/** Reads the credentials file and classifies it. Never returns or logs the file content. */
async function readCredentials(file: string): Promise<{ kind: CredentialKind; oauth?: OAuthClientKeys }> {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch (e) {
    // Only the error class/code, never the content (a JSON parse error message can quote file text).
    const code = (e as NodeJS.ErrnoException).code ?? (e as Error).name;
    throw new SeoError('CONFIG_INVALID', `Cannot read Google credentials file (${code})`, {
      hint: 'Check that GOOGLE_APPLICATION_CREDENTIALS points to a readable JSON file.',
    });
  }
  if (parsed.type === 'service_account') return { kind: 'service_account' };
  if (parsed.type === 'authorized_user') return { kind: 'authorized_user' };
  const client = (parsed.installed ?? parsed.web) as OAuthClientKeys | undefined;
  if (client && typeof client.client_id === 'string') return { kind: 'oauth_client', oauth: client };
  throw new SeoError('CONFIG_INVALID', 'Unrecognised Google credentials file', {
    hint: 'Expected a service-account key ("type": "service_account"), an authorized-user file, or an OAuth client JSON ("installed").',
  });
}

function tokenPath(config: SeoConfig): string {
  return join(config.dataDir, OAUTH_TOKEN_FILE);
}

function authError(e: unknown): SeoError {
  if (e instanceof SeoError) return e;
  // Error text from the auth library can include request URLs; redact and keep it short.
  const msg = redact(String((e as Error)?.message ?? e)).slice(0, 300);
  return new SeoError('AUTH', `Google authentication failed: ${msg}`, {
    hint: 'Check the credentials file, that the Search Console API is enabled, and that the account has access to the property.',
  });
}

/** Returns a bearer token for the given scopes. Never logs or returns the credentials file content. */
export async function getGoogleAccessToken(config: SeoConfig, scopes: string[], opts?: GoogleAuthOptions): Promise<string> {
  const file = credentialsPath(config);
  const { kind, oauth } = await readCredentials(file);
  const lib = await loadLib(opts);
  try {
    if (kind === 'oauth_client' && oauth) {
      let refresh: string | undefined;
      try {
        const stored = JSON.parse(await readFile(tokenPath(config), 'utf8')) as { refresh_token?: string };
        refresh = stored.refresh_token;
      } catch {
        refresh = undefined;
      }
      if (!refresh) {
        throw new SeoError('AUTH', 'OAuth client file found but no stored consent', {
          hint: 'Run the one-time Google login (seo-agent gsc login) to authorise this tool in your browser.',
        });
      }
      const client = new lib.OAuth2Client({ clientId: oauth.client_id, clientSecret: oauth.client_secret });
      client.setCredentials({ refresh_token: refresh });
      const { token } = await client.getAccessToken();
      if (!token) throw new SeoError('AUTH', 'Google returned no access token');
      return token;
    }
    const auth = new lib.GoogleAuth({ keyFile: file, scopes });
    const token = await auth.getAccessToken();
    if (!token) throw new SeoError('AUTH', 'Google returned no access token');
    return token;
  } catch (e) {
    throw authError(e);
  }
}

/** Convenience: the `GoogleAuth` shape the GSC connector takes. The token is fetched per call (the library caches it). */
export function googleAuthFromConfig(config: SeoConfig, scopes: string[] = [GSC_READONLY_SCOPE], opts?: GoogleAuthOptions) {
  return { token: () => getGoogleAccessToken(config, scopes, opts) };
}

/**
 * One-time desktop consent for an OAuth client JSON: starts a loopback server on 127.0.0.1 (random port),
 * hands the consent URL to `onUrl` (the CLI prints it), waits for the redirect, exchanges the code with PKCE,
 * and stores only the refresh token in `${dataDir}/google-oauth-token.json` (mode 0600 where supported).
 */
export async function authorizeInstalledApp(
  config: SeoConfig,
  scopes: string[],
  io: { onUrl: (url: string) => void; timeoutMs?: number },
  opts?: GoogleAuthOptions,
): Promise<{ tokenFile: string }> {
  const { kind, oauth } = await readCredentials(credentialsPath(config));
  if (kind !== 'oauth_client' || !oauth) {
    throw new SeoError('INVALID_INPUT', 'Browser login is only needed for an OAuth client JSON', {
      hint: 'Service-account and authorized-user credentials work without a login step.',
    });
  }
  const lib = await loadLib(opts);
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  try {
    const client = new lib.OAuth2Client({ clientId: oauth.client_id, clientSecret: oauth.client_secret, redirectUri });
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const url = client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const code = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new SeoError('TIMEOUT', 'Timed out waiting for Google consent')), io.timeoutMs ?? 300_000);
      server.on('request', (req, res) => {
        const u = new URL(req.url ?? '/', redirectUri);
        if (u.pathname !== '/oauth2callback') {
          res.writeHead(404).end();
          return;
        }
        const c = u.searchParams.get('code');
        const err = u.searchParams.get('error');
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(c ? 'Authorised. You can close this tab and return to the terminal.' : 'Authorisation failed. Return to the terminal.');
        clearTimeout(timer);
        if (c) resolve(c);
        else reject(new SeoError('AUTH', `Google consent was not granted (${err ?? 'no code'})`));
      });
      io.onUrl(url);
    }).finally(() => clearTimeout(timer));
    const { tokens } = await client.getToken({ code, codeVerifier, redirect_uri: redirectUri });
    if (!tokens.refresh_token) throw new SeoError('AUTH', 'Google returned no refresh token');
    const file = tokenPath(config);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ refresh_token: tokens.refresh_token, scope: tokens.scope }), { encoding: 'utf8', mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
    return { tokenFile: file };
  } catch (e) {
    throw authError(e);
  } finally {
    // Close the browser's keep-alive connection too, so no handle keeps the CLI process alive (#5).
    server.closeAllConnections();
    server.close();
  }
}
