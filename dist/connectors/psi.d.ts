import type { CruxRecord, Deps, PerformanceSummary, PsiStrategy } from '../types.js';
export declare const PSI_ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
type Category = 'performance' | 'seo' | 'accessibility' | 'best-practices';
interface RawLoadingExperience {
    id?: string;
    metrics?: Record<string, {
        percentile?: number;
        distributions?: {
            min?: number;
            max?: number;
            proportion?: number;
        }[];
        category?: string;
    }>;
    overall_category?: string;
    initial_url?: string;
}
/** PSI loadingExperience -> CrUX-like record. Metric names are kept as PSI returns them (e.g. FIRST_CONTENTFUL_PAINT_MS). */
export declare function loadingExperienceToRecord(le: RawLoadingExperience | undefined, key: {
    url?: string;
    origin?: string;
}): CruxRecord | undefined;
/** GET .../runPagespeed?url=...&strategy=...&category=... (key optional). Lab data from Lighthouse, field data when Google has enough traffic. */
export declare function runPageSpeed(url: string, opts: {
    strategy: PsiStrategy;
    categories?: Category[];
    apiKey?: string;
    userAgent: string;
}, deps?: Partial<Deps>): Promise<PerformanceSummary>;
export {};
