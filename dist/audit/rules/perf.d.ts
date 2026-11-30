import type { AuditRule, Finding, PerformanceSummary } from '../../types.js';
/** Poor when p75 is above these values (LCP and INP in ms, CLS unitless). */
export declare const CWV_POOR: {
    readonly largest_contentful_paint: 4000;
    readonly interaction_to_next_paint: 500;
    readonly cumulative_layout_shift: 0.25;
};
/**
 * Findings from performance summaries. runAudit has no performance data (AuditContext carries none),
 * so callers that fetched PSI/CrUX use this, or attachPerformance() in audit.ts.
 */
export declare function performanceFindings(perf: PerformanceSummary[]): Finding[];
/** Registered so the rule id appears in the catalog; it yields nothing without performance data. */
export declare const perfRules: AuditRule[];
