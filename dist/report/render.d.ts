import type { AuditReport, BaselineDiff, ReportFormat, Severity } from '../types.js';
/** json: stable machine output; md: report for humans/PRs; table: compact terminal table. */
export declare function renderReport(report: AuditReport, format: ReportFormat): string;
export declare function renderBaselineDiff(diff: BaselineDiff, format: ReportFormat): string;
/** Rule catalog (id, severity, category, title, docs) for docs and `--list-rules`-style output. */
export declare function ruleCatalog(): {
    id: string;
    severity: Severity;
    category: string;
    title: string;
    docs: string[];
}[];
