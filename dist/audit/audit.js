import { TOOL_NAME, TOOL_VERSION } from '../core/version.js';
import { buildLinkGraph } from './graph.js';
import { allRules } from './rules/index.js';
import { performanceFindings } from './rules/perf.js';
import { assignTemplate, inferTemplates, summariseTemplates } from './templates.js';
const SEVERITY_ORDER = { error: 0, warning: 1, notice: 2 };
export function sortFindings(findings) {
    return [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        a.category.localeCompare(b.category) ||
        (a.url ?? '').localeCompare(b.url ?? '') ||
        a.ruleId.localeCompare(b.ruleId) ||
        a.id.localeCompare(b.id));
}
function summarise(pages, findings) {
    const counts = { error: 0, warning: 0, notice: 0 };
    const byCategory = {};
    for (const f of findings) {
        counts[f.severity]++;
        byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
    }
    return { pagesCrawled: pages.length, pagesIndexable: pages.filter((p) => p.indexable).length, findings: counts, byCategory };
}
/** Pure: builds graph and templates, runs every rule, sorts findings (severity, then category, then url). */
export function runAudit(crawl, config) {
    const templates = config.templates.length > 0 ? config.templates : inferTemplates(crawl.pages.map((p) => p.url));
    const pages = crawl.pages.map((p) => {
        const t = assignTemplate(p.url, templates);
        const { template: _drop, ...rest } = p;
        return t ? { ...rest, template: t } : rest;
    });
    const c = { ...crawl, pages };
    const graph = buildLinkGraph(c);
    const ctx = { config, crawl: c, graph, templates: summariseTemplates(c, templates, graph) };
    const findings = [];
    const seen = new Set();
    for (const rule of allRules) {
        for (const f of rule.check(ctx)) {
            if (seen.has(f.id))
                continue;
            seen.add(f.id);
            findings.push(f);
        }
    }
    const sorted = sortFindings(findings);
    return {
        tool: { name: TOOL_NAME, version: TOOL_VERSION },
        site: crawl.site,
        generatedAt: new Date().toISOString(),
        summary: summarise(pages, sorted),
        findings: sorted,
        templates: ctx.templates,
        graph: { orphans: graph.orphans, maxDepth: graph.maxDepth },
        hostChecks: crawl.hostChecks,
    };
}
/** Adds PSI/CrUX data and its perf.cwv-poor findings to a report (returns a new report). */
export function attachPerformance(report, performance) {
    const extra = performanceFindings(performance).filter((f) => !report.findings.some((x) => x.id === f.id));
    const findings = sortFindings([...report.findings, ...extra]);
    const counts = { error: 0, warning: 0, notice: 0 };
    const byCategory = {};
    for (const f of findings) {
        counts[f.severity]++;
        byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
    }
    return { ...report, performance, findings, summary: { ...report.summary, findings: counts, byCategory } };
}
/** The `--fail-on` gate: true when the report has findings at or above the threshold (CLI exits 1). */
export function gateFailed(report, failOn) {
    return report.summary.findings.error > 0 || (failOn === 'warning' && report.summary.findings.warning > 0);
}
//# sourceMappingURL=audit.js.map