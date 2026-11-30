import type { AuditContext, AuditRule, Evidence, Finding, FindingCategory, PageData, Severity } from '../../types.js';
/** Official docs cited by rules. Every URL here was opened by Stream A or listed as opened in notes/10-architecture.md §0. */
export declare const DOCS: {
    readonly robots: "https://www.rfc-editor.org/rfc/rfc9309.html";
    readonly blockIndexing: "https://developers.google.com/search/docs/crawling-indexing/block-indexing";
    readonly canonical: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls";
    readonly redirects: "https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes";
    readonly title: "https://developers.google.com/search/docs/appearance/title-link";
    readonly snippet: "https://developers.google.com/search/docs/appearance/snippet";
    readonly images: "https://developers.google.com/search/docs/appearance/google-images";
    readonly javascript: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics";
    readonly sitemaps: "https://www.sitemaps.org/protocol.html";
    readonly hreflang: "https://developers.google.com/search/docs/specialty/international/localized-versions";
    readonly spam: "https://developers.google.com/search/docs/essentials/spam-policies";
    readonly sdGallery: "https://developers.google.com/search/docs/appearance/structured-data/search-gallery";
    readonly sd: (slug: string) => string;
    readonly cwvThresholds: "https://web.dev/articles/defining-core-web-vitals-thresholds";
    readonly crux: "https://developer.chrome.com/docs/crux/api";
};
/** Path + query, so finding ids and snapshot keys stay the same across hosts (e.g. staging vs production). */
export declare function urlKey(url: string | undefined): string;
export declare function fingerprint(ruleId: string, url: string | undefined, discriminator?: string): string;
export declare function truncate(value: unknown, max?: number): unknown;
export interface FindingInput {
    url?: string;
    page?: PageData;
    discriminator?: string;
    message: string;
    evidence?: Evidence[];
    fix: string;
    severity?: Severity;
    relatedUrls?: string[];
    template?: string;
}
export type RuleDef = Omit<AuditRule, 'check'>;
export declare function finding(rule: RuleDef, input: FindingInput): Finding;
export declare function defineRule(id: string, title: string, category: FindingCategory, defaultSeverity: Severity, docs: string[], check: (ctx: AuditContext, rule: RuleDef) => Finding[]): AuditRule;
export declare const isHtml: (p: PageData) => boolean;
/** 200 HTML pages: every on-page rule looks at these. */
export declare const okPages: (ctx: AuditContext) => PageData[];
/** 200 HTML pages that are indexable: rules about search appearance look at these. */
export declare const indexablePages: (ctx: AuditContext) => PageData[];
export declare const pageMap: (ctx: AuditContext) => Map<string, PageData>;
export declare const isNoindex: (p: PageData) => boolean;
export declare function resolvedCanonical(p: PageData): string | undefined;
/** Groups items by key, keeping only groups with more than one member. */
export declare function duplicateGroups<T>(items: T[], key: (t: T) => string | undefined): T[][];
