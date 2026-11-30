import type { BingQueryStat, Deps } from '../types.js';
export declare const BING_API_BASE = "https://ssl.bing.com/webmaster/api.svc/json";
/** Parses the WCF JSON date "/Date(1316156400000-0700)/" to an ISO string. Returns the input when it doesn't match. */
export declare function parseBingDate(s: string): string;
/** GET .../json/GetQueryStats?siteUrl=...&apikey=... Top queries; Bing updates the data weekly. */
export declare function getBingQueryStats(siteUrl: string, apiKey: string, deps?: Partial<Deps>): Promise<BingQueryStat[]>;
/** GET .../json/GetUrlSubmissionQuota?siteUrl=...&apikey=... */
export declare function getBingSubmissionQuota(siteUrl: string, apiKey: string, deps?: Partial<Deps>): Promise<{
    daily: number;
    monthly: number;
}>;
