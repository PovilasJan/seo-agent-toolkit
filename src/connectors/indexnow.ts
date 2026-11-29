// Owner: Stream B. IndexNow. Docs: https://www.indexnow.org/documentation
// POST JSON {host, key, keyLocation?, urlList} (max 10,000 URLs), content-type application/json; charset=utf-8.
// Key: 8..128 chars of a-z A-Z 0-9 and '-'; hosted as UTF-8 text at https://<host>/<key>.txt, or at `keyLocation`
// on the same host (a key file in a directory only covers URLs under that directory).
// Side effect: nothing is sent unless opts.submit === true (dry-run by default).
import type { Deps, IndexNowRequest, IndexNowResult } from '../types.js';
import { withDeps } from '../core/deps.js';
import { SeoError } from '../core/errors.js';

export const INDEXNOW_MAX_URLS = 10_000;
const KEY_RE = /^[a-zA-Z0-9-]{8,128}$/;

/** Status meanings from indexnow.org. */
export const INDEXNOW_STATUS: Record<number, string> = {
  200: 'OK: URL submitted successfully (receipt only, not a promise to index)',
  202: 'Accepted: URL received, IndexNow key validation pending',
  400: 'Bad request: invalid format',
  403: 'Forbidden: key not valid (key or key file not found, or key not in the file)',
  422: 'Unprocessable Entity: URLs do not belong to the host, or the key does not match the protocol schema',
  429: 'Too Many Requests: rate-limited (potential spam)',
};

/** The key is public by design (hosted on the site), but results only show a short prefix. */
export const maskKey = (key: string): string => (key.length <= 4 ? '****' : `${key.slice(0, 4)}…(${key.length} chars)`);

/** Validates key format, URL hosts, keyLocation host and count. Throws INVALID_INPUT. */
export function validateIndexNowRequest(req: IndexNowRequest): void {
  if (!KEY_RE.test(req.key ?? '')) {
    throw new SeoError('INVALID_INPUT', 'IndexNow key must be 8-128 characters of a-z, A-Z, 0-9 and "-"');
  }
  if (!req.host || /[/:]/.test(req.host)) throw new SeoError('INVALID_INPUT', 'host must be a bare hostname, e.g. www.example.com');
  if (req.urlList.length === 0) throw new SeoError('INVALID_INPUT', 'urlList is empty');
  if (req.urlList.length > INDEXNOW_MAX_URLS) {
    throw new SeoError('INVALID_INPUT', `IndexNow accepts at most ${INDEXNOW_MAX_URLS} URLs per request (got ${req.urlList.length})`);
  }
  const host = req.host.toLowerCase();
  const offHost: string[] = [];
  for (const u of req.urlList) {
    let parsed: URL;
    try {
      parsed = new URL(u);
    } catch {
      throw new SeoError('INVALID_INPUT', `Not an absolute URL: ${u.slice(0, 200)}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new SeoError('INVALID_INPUT', `Not an http(s) URL: ${u.slice(0, 200)}`);
    if (parsed.hostname.toLowerCase() !== host) offHost.push(u);
  }
  if (offHost.length > 0) {
    throw new SeoError('INVALID_INPUT', `${offHost.length} URL(s) are not on ${req.host}, e.g. ${offHost[0]?.slice(0, 200)}`);
  }
  if (req.keyLocation) {
    let loc: URL;
    try {
      loc = new URL(req.keyLocation);
    } catch {
      throw new SeoError('INVALID_INPUT', 'keyLocation must be an absolute URL');
    }
    if (loc.hostname.toLowerCase() !== host) throw new SeoError('INVALID_INPUT', 'keyLocation must be on the same host as the URLs');
  }
}

export function keyFileUrl(req: IndexNowRequest, scheme: 'https' | 'http' = 'https'): string {
  return req.keyLocation ?? `${scheme}://${req.host}/${req.key}.txt`;
}

/** Fetches the hosted key file (one GET to the user's own site) and checks it contains the key. */
export async function checkKeyFile(req: IndexNowRequest, userAgent: string, deps?: Partial<Deps>): Promise<{ ok: boolean; url: string; detail: string }> {
  const url = keyFileUrl(req);
  const d = withDeps(deps);
  try {
    const res = await d.fetch(url, { headers: { 'user-agent': userAgent }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      await res.body?.cancel();
      return { ok: false, url, detail: `key file returned HTTP ${res.status}` };
    }
    const text = (await res.text()).slice(0, 10_000);
    return text.includes(req.key)
      ? { ok: true, url, detail: 'key file found and contains the key' }
      : { ok: false, url, detail: 'key file does not contain the key' };
  } catch (e) {
    return { ok: false, url, detail: `key file not reachable (${(e as Error).name})` };
  }
}

/** Validates key format and URL hosts; POSTs only when opts.submit is true. Max 10,000 URLs. */
export async function submitIndexNow(
  req: IndexNowRequest,
  opts: { endpoint: string; submit: boolean; userAgent: string; verifyKeyFile?: boolean },
  deps?: Partial<Deps>,
): Promise<IndexNowResult> {
  validateIndexNowRequest(req);
  const body: IndexNowRequest = { host: req.host, key: req.key, ...(req.keyLocation ? { keyLocation: req.keyLocation } : {}), urlList: req.urlList };
  const shown: IndexNowRequest = { ...body, key: maskKey(req.key) };
  const checked = opts.verifyKeyFile === false ? undefined : await checkKeyFile(req, opts.userAgent, deps);
  const key = checked ? { ...checked, url: checked.url.split(req.key).join(maskKey(req.key)) } : undefined;

  if (opts.submit !== true) {
    const keyNote = key ? `; ${key.detail} (${key.url})` : '';
    return { dryRun: true, endpoint: opts.endpoint, request: shown, meaning: `dry run: nothing sent${keyNote}` };
  }
  if (key && !key.ok) {
    throw new SeoError('INVALID_INPUT', `Not submitting: ${key.detail} (${key.url})`, {
      hint: 'Host a UTF-8 text file containing the key at https://<host>/<key>.txt, or pass keyLocation.',
    });
  }
  const d = withDeps(deps);
  let res: Response;
  try {
    res = await d.fetch(opts.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', 'user-agent': opts.userAgent },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new SeoError((e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', `POST ${opts.endpoint} failed: ${(e as Error).name}`);
  }
  await res.body?.cancel();
  return {
    dryRun: false,
    endpoint: opts.endpoint,
    request: shown,
    status: res.status,
    meaning: INDEXNOW_STATUS[res.status] ?? `HTTP ${res.status} (not in the IndexNow status table)`,
  };
}
