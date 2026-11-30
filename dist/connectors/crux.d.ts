import type { CruxFormFactor, CruxRecord, Deps } from '../types.js';
export declare const CRUX_ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryRecord";
export declare const CRUX_HISTORY_ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord";
interface CruxDate {
    year: number;
    month: number;
    day: number;
}
export type CruxTarget = {
    origin?: string;
    url?: string;
    formFactor?: CruxFormFactor;
};
export declare const cruxDate: (d: CruxDate) => string;
/** POST .../records:queryRecord?key=... Returns null when CrUX has no data. */
export declare function queryCrux(target: CruxTarget, apiKey: string, deps?: Partial<Deps>): Promise<CruxRecord | null>;
/** Stream B type (not in types.ts): p75 per collection period, oldest first. `null` where a period had no data. */
export interface CruxHistory {
    key: CruxRecord['key'];
    periods: {
        firstDate: string;
        lastDate: string;
    }[];
    p75: Record<string, (number | string | null)[]>;
}
/** POST .../records:queryHistoryRecord?key=... (collectionPeriodCount 1..40, default 25). Null when no data. */
export declare function queryCruxHistory(target: CruxTarget & {
    collectionPeriodCount?: number;
}, apiKey: string, deps?: Partial<Deps>): Promise<CruxHistory | null>;
export {};
