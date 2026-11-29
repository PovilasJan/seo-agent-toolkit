// Owner: Stream B. Signature is the contract; replace the body.
// Docs: https://learn.microsoft.com/en-us/bingwebmaster/getting-access
import type { BingQueryStat, Deps } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** GET https://ssl.bing.com/webmaster/api.svc/json/GetQueryStats?siteUrl=...&apikey=... */
export async function getBingQueryStats(_siteUrl: string, _apiKey: string, _deps?: Partial<Deps>): Promise<BingQueryStat[]> {
  return notImplemented('getBingQueryStats');
}

/** GET .../json/GetUrlSubmissionQuota?siteUrl=...&apikey=... */
export async function getBingSubmissionQuota(
  _siteUrl: string,
  _apiKey: string,
  _deps?: Partial<Deps>,
): Promise<{ daily: number; monthly: number }> {
  return notImplemented('getBingSubmissionQuota');
}
