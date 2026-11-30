import type { KeywordVolumeAdapter } from '../../types.js';
export declare const SEMRUSH_ENDPOINT = "https://api.semrush.com/apis/v4/keywords/v1/metrics";
export declare const SEMRUSH_COST_NOTE = "Semrush v4 keyword metrics cost 20 API units per keyword (one request per keyword and country).";
export declare function semrushAdapter(creds: {
    apiKey: string;
}, userAgent: string): KeywordVolumeAdapter;
