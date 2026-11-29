import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import {
  GSC_READONLY_SCOPE,
  authorizeInstalledApp,
  getGoogleAccessToken,
  googleAuthFromConfig,
  type GoogleAuthLib,
} from '../../src/connectors/google-auth.js';
import { errorText } from './fake-fetch.js';

const PRIVATE_KEY = 'fake-key-material-SECRETSECRET';
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'seo-auth-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function fakeLib(log: unknown[], opts: { failWith?: string } = {}): GoogleAuthLib {
  class GoogleAuth {
    constructor(private readonly o: { keyFile?: string; scopes?: string | string[] }) {
      log.push({ GoogleAuth: o });
    }
    async getAccessToken() {
      if (opts.failWith) throw new Error(opts.failWith);
      return `sa-token-for-${String(this.o.scopes)}`;
    }
  }
  class OAuth2Client {
    creds: { refresh_token?: string | null } = {};
    constructor(o: unknown) {
      log.push({ OAuth2Client: o });
    }
    setCredentials(c: { refresh_token?: string | null }) {
      this.creds = c;
    }
    async getAccessToken() {
      return { token: this.creds.refresh_token ? 'user-token' : null };
    }
    generateAuthUrl(o: Record<string, unknown>) {
      log.push({ authUrl: o });
      return 'https://accounts.example/consent';
    }
    async generateCodeVerifierAsync() {
      return { codeVerifier: 'verifier', codeChallenge: 'challenge' };
    }
    async getToken(o: { code: string; codeVerifier?: string; redirect_uri?: string }) {
      log.push({ getToken: o });
      return { tokens: { refresh_token: 'refresh-123', scope: GSC_READONLY_SCOPE } };
    }
  }
  return { GoogleAuth, OAuth2Client } as unknown as GoogleAuthLib;
}

const cfg = (credentialsFile?: string) =>
  parseConfig({ site: 'https://example.com/', dataDir: join(dir, 'data'), google: credentialsFile ? { credentialsFile } : {} });

describe('getGoogleAccessToken', () => {
  it('service account: GoogleAuth with keyFile + scopes', async () => {
    const file = join(dir, 'sa.json');
    await writeFile(file, JSON.stringify({ type: 'service_account', client_email: 'x@y.iam.gserviceaccount.com', private_key: PRIVATE_KEY }));
    const log: unknown[] = [];
    const t = await getGoogleAccessToken(cfg(file), [GSC_READONLY_SCOPE], { lib: fakeLib(log) });
    expect(t).toBe(`sa-token-for-${GSC_READONLY_SCOPE}`);
    expect(log).toEqual([{ GoogleAuth: { keyFile: file, scopes: [GSC_READONLY_SCOPE] } }]);
    expect(await googleAuthFromConfig(cfg(file), undefined, { lib: fakeLib([]) }).token()).toContain('sa-token');
  });

  it('library errors become AUTH and never include the key material', async () => {
    const file = join(dir, 'sa2.json');
    await writeFile(file, JSON.stringify({ type: 'service_account', private_key: PRIVATE_KEY }));
    const err = await getGoogleAccessToken(cfg(file), [GSC_READONLY_SCOPE], {
      lib: fakeLib([], { failWith: 'invalid_grant https://oauth2.googleapis.com/token?access_token=leaky' }),
    }).catch((e) => e);
    expect(err).toMatchObject({ code: 'AUTH' });
    expect(errorText(err)).not.toContain('SECRETSECRET');
    expect(errorText(err)).not.toContain('leaky');
  });

  it('missing / unreadable / unknown credential files', async () => {
    await expect(getGoogleAccessToken(cfg(), [GSC_READONLY_SCOPE], { lib: fakeLib([]) })).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    const bad = join(dir, 'bad.json');
    await writeFile(bad, `{"private_key": "${'SECRETSECRET'}", oops`);
    const err = await getGoogleAccessToken(cfg(bad), [GSC_READONLY_SCOPE], { lib: fakeLib([]) }).catch((e) => e);
    expect(err).toMatchObject({ code: 'CONFIG_INVALID' });
    expect(errorText(err)).not.toContain('SECRETSECRET');
    const other = join(dir, 'other.json');
    await writeFile(other, JSON.stringify({ hello: 'world' }));
    await expect(getGoogleAccessToken(cfg(other), [GSC_READONLY_SCOPE], { lib: fakeLib([]) })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('OAuth client without stored consent asks for login; with consent uses the refresh token', async () => {
    const file = join(dir, 'client.json');
    await writeFile(file, JSON.stringify({ installed: { client_id: 'cid.apps.googleusercontent.com', client_secret: 'csecret' } }));
    const config = cfg(file);
    await expect(getGoogleAccessToken(config, [GSC_READONLY_SCOPE], { lib: fakeLib([]) })).rejects.toMatchObject({
      code: 'AUTH',
      hint: expect.stringContaining('login'),
    });

    // Loopback consent: simulate the browser redirect hitting our local server.
    const log: unknown[] = [];
    const { tokenFile } = await authorizeInstalledApp(
      config,
      [GSC_READONLY_SCOPE],
      {
        onUrl: () => {
          const urlLog = log.find((l) => (l as { OAuth2Client?: { redirectUri?: string } }).OAuth2Client?.redirectUri) as { OAuth2Client: { redirectUri: string } };
          void fetch(`${urlLog.OAuth2Client.redirectUri}?code=auth-code`).then((r) => r.text());
        },
        timeoutMs: 5000,
      },
      { lib: fakeLib(log) },
    );
    expect(log).toContainEqual({ authUrl: { access_type: 'offline', scope: [GSC_READONLY_SCOPE], code_challenge_method: 'S256', code_challenge: 'challenge' } });
    expect(log).toContainEqual({ getToken: { code: 'auth-code', codeVerifier: 'verifier', redirect_uri: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/oauth2callback$/) } });
    const stored = JSON.parse(await readFile(tokenFile, 'utf8'));
    expect(stored).toEqual({ refresh_token: 'refresh-123', scope: GSC_READONLY_SCOPE });
    expect(JSON.stringify(stored)).not.toContain('csecret');

    expect(await getGoogleAccessToken(config, [GSC_READONLY_SCOPE], { lib: fakeLib([]) })).toBe('user-token');
  });

  it('browser login is refused for service accounts', async () => {
    const file = join(dir, 'sa3.json');
    await writeFile(file, JSON.stringify({ type: 'service_account' }));
    await expect(authorizeInstalledApp(cfg(file), [GSC_READONLY_SCOPE], { onUrl: () => undefined }, { lib: fakeLib([]) })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });
});
