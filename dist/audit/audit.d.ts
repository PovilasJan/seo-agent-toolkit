import type { AuditReport, CrawlResult, Finding, PerformanceSummary, SeoConfig } from '../types.js';
export declare function sortFindings(findings: Finding[]): Finding[];
/** Pure: builds graph and templates, runs every rule, sorts findings (severity, then category, then url). */
export declare function runAudit(crawl: CrawlResult, config: SeoConfig): AuditReport;
/** Adds PSI/CrUX data and its perf.cwv-poor findings to a report (returns a new report). */
export declare function attachPerformance(report: AuditReport, performance: PerformanceSummary[]): AuditReport;
/** The `--fail-on` gate: true when the report has findings at or above the threshold (CLI exits 1). */
export declare function gateFailed(report: AuditReport, failOn: 'error' | 'warning'): boolean;
