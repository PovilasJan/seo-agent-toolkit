// Owner: Stream B. Bing Webmaster Tools API (JSON protocol).
// Endpoint format and error body: https://learn.microsoft.com/en-us/bingwebmaster/getting-started
// GetQueryStats: https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi.getquerystats
// GetUrlSubmissionQuota: https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi.geturlsubmissionquota
// API key: Bing Webmaster Tools > Settings > API Access: https://learn.microsoft.com/en-us/bingwebmaster/getting-access
import type { BingQueryStat, Deps } from '../types.js';
import { SeoError } from '../core/errors.js';
import { apiFetch } from '../core/http.js';
import { DEFAULT_USER_AGENT } from '../core/version.js';

export const BING_API_BASE = 'https://ssl.bing.com/webmaster/api.svc/json';

/** Documented error body: HTTP 400 with {"ErrorCode":3,"Message":"InvalidApiKey"}. */
interface BingError {
  ErrorCode?: number;
  Message?: string;
}

async function bingGet<T>(method: string, siteUrl: string, apiKey: string, deps?: Partial<Deps>): Promise<T> {
  if (!apiKey) throw new SeoError('CONFIG_MISSING', 'Bing needs an API key', { hint: 'Set BING_WEBMASTER_API_KEY (Bing Webmaster Tools > Settings > API Access).' });
  if (!siteUrl) throw new SeoError('CONFIG_MISSING', 'No Bing site configured', { hint: 'Set BING_SITE_URL to the site as verified in Bing Webmaster Tools.' });
  const qs = new URLSearchParams({ siteUrl, apikey: apiKey });
  try {
    const { data } = await apiFetch<{ d?: T }>(`${BING_API_BASE}/${method}?${qs}`, { userAgent: DEFAULT_USER_AGENT }, deps);
    return data?.d as T;
  } catch (e) {
    if (e instanceof SeoError) {
      const body = e.details as BingError | undefined;
      if (body && typeof body === 'object' && body.Message) {
        // The URL in e.message is already redacted (apikey=REDACTED).
        const auth = /apikey|unauthor|notauthorized/i.test(body.Message);
        throw new SeoError(auth ? 'AUTH' : e.code, `${e.message}: Bing error ${body.ErrorCode ?? '?'} ${body.Message}`, {
          details: body,
          ...(auth ? { hint: 'Check BING_WEBMASTER_API_KEY.' } : {}),
        });
      }
    }
    throw e;
  }
}

/** Parses the WCF JSON date "/Date(1316156400000-0700)/" to an ISO string. Returns the input when it doesn't match. */
export function parseBingDate(s: string): string {
  const m = /\/Date\((-?\d+)([+-]\d{4})?\)\//.exec(s);
  return m ? new Date(Number(m[1])).toISOString() : s;
}

interface RawQueryStats {
  Query?: string;
  Date?: string;
  Clicks?: number;
  Impressions?: number;
  AvgClickPosition?: number;
  AvgImpressionPosition?: number;
}

/** GET .../json/GetQueryStats?siteUrl=...&apikey=... Top queries; Bing updates the data weekly. */
export async function getBingQueryStats(siteUrl: string, apiKey: string, deps?: Partial<Deps>): Promise<BingQueryStat[]> {
  const rows = (await bingGet<RawQueryStats[]>('GetQueryStats', siteUrl, apiKey, deps)) ?? [];
  return rows.map((r) => ({
    query: r.Query ?? '',
    date: r.Date ? parseBingDate(r.Date) : '',
    clicks: r.Clicks ?? 0,
    impressions: r.Impressions ?? 0,
    avgClickPosition: r.AvgClickPosition ?? 0,
    avgImpressionPosition: r.AvgImpressionPosition ?? 0,
  }));
}

/** GET .../json/GetUrlSubmissionQuota?siteUrl=...&apikey=... */
export async function getBingSubmissionQuota(siteUrl: string, apiKey: string, deps?: Partial<Deps>): Promise<{ daily: number; monthly: number }> {
  const q = await bingGet<{ DailyQuota?: number; MonthlyQuota?: number }>('GetUrlSubmissionQuota', siteUrl, apiKey, deps);
  return { daily: q?.DailyQuota ?? 0, monthly: q?.MonthlyQuota ?? 0 };
}
