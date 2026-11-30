import type { KeywordVolumeAdapter } from '../../types.js';
export declare const DATAFORSEO_ENDPOINT = "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live";
export declare const DATAFORSEO_COST_NOTE = "DataForSEO charges per request (up to 1,000 keywords each); see dataforseo.com/pricing for current rates. Volumes are Google Ads estimates.";
/** Keywords Google Ads would reject per the docs' limits; they get searchVolume null without being sent. */
export declare const dataForSeoAccepts: (k: string) => boolean;
export declare function dataForSeoAdapter(creds: {
    login: string;
    password: string;
}, userAgent: string): KeywordVolumeAdapter;
