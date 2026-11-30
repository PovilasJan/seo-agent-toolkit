import { allRules } from '../audit/rules/index.js';
/** Findings shown per rule in Markdown before "… and N more". */
const MD_PER_RULE = 20;
/** Rows in the terminal table before "… and N more". */
const TABLE_ROWS = 50;
const esc = (s) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const pathOf = (url) => {
    if (!url)
        return '(site)';
    try {
        const u = new URL(url);
        return u.pathname + u.search;
    }
    catch {
        return url;
    }
};
const fmtValue = (v) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return s === undefined ? '' : s.length > 200 ? `${s.slice(0, 200)}\u2026` : s;
};
function groupByRule(findings) {
    const m = new Map();
    for (const f of findings)
        m.set(f.ruleId, [...(m.get(f.ruleId) ?? []), f]);
    return m;
}
/** Findings of one rule keyed by their fix text, in first-seen order. */
function groupByFix(findings) {
    const m = new Map();
    for (const f of findings)
        m.set(f.fix, [...(m.get(f.fix) ?? []), f]);
    return m;
}
function markdown(r) {
    const out = [];
    const s = r.summary;
    out.push(`# SEO audit: ${r.site}`, '');
    out.push(`Generated ${r.generatedAt} by ${r.tool.name} ${r.tool.version}.`, '');
    out.push('## Summary', '');
    out.push(`- Pages crawled: ${s.pagesCrawled} (indexable: ${s.pagesIndexable})`);
    out.push(`- Findings: ${s.findings.error} errors, ${s.findings.warning} warnings, ${s.findings.notice} notices`);
    const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
    if (cats.length > 0)
        out.push(`- By category: ${cats.map(([c, n]) => `${c} ${n}`).join(', ')}`);
    if (r.graph.orphans.length > 0)
        out.push(`- Orphan pages: ${r.graph.orphans.length}; max click depth: ${r.graph.maxDepth}`);
    out.push('');
    if (r.templates.length > 0) {
        out.push('## Templates', '');
        out.push('| Template | Pattern | Pages | Indexable | Median words | Median inlinks | Median depth | Schema types | Missing fields | Near-dup groups |');
        out.push('|---|---|---:|---:|---:|---:|---:|---|---|---:|');
        for (const t of r.templates) {
            const schema = Object.entries(t.schemaCoverage).map(([k, v]) => `${k} ${v}/${t.pages}`).join(', ') || '-';
            const missing = Object.entries(t.missingFields).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
            out.push(`| ${esc(t.name)} | \`${esc(t.pattern)}\` | ${t.pages} | ${t.indexable} | ${t.medianWordCount} | ${t.medianInlinks} | ${t.medianDepth ?? '-'} | ${esc(schema)} | ${esc(missing)} | ${t.nearDuplicateGroups.length} |`);
        }
        out.push('');
    }
    if (r.hostChecks.length > 0) {
        out.push('## Host variants', '');
        out.push('| Variant | Status | Location | Redirects to canonical |', '|---|---:|---|---|');
        for (const h of r.hostChecks)
            out.push(`| ${esc(h.url)} | ${h.status || '-'} | ${esc(h.location ?? '-')} | ${h.redirectsToCanonical ? 'yes' : 'no'} |`);
        out.push('');
    }
    out.push('## Findings', '');
    if (r.findings.length === 0)
        out.push('No findings.', '');
    for (const sev of ['error', 'warning', 'notice']) {
        const ofSev = r.findings.filter((f) => f.severity === sev);
        if (ofSev.length === 0)
            continue;
        for (const [ruleId, list] of groupByRule(ofSev)) {
            out.push(`### ${sev.toUpperCase()} \`${ruleId}\` (${list.length})`, '');
            // One rule can carry different fixes (e.g. schema.required-missing for LocalBusiness and for Product), so each
            // finding is listed under its own fix text, never under the first finding's (#6).
            const byFix = groupByFix(list);
            for (const [fix, ofFix] of byFix) {
                out.push(byFix.size > 1 ? `**Fix (${ofFix.length}):** ${fix}` : `**Fix:** ${fix}`, '');
                const docs = [...new Set(ofFix.flatMap((f) => f.docs))];
                if (docs.length > 0)
                    out.push(`Docs: ${docs.join(' , ')}`, '');
                for (const f of ofFix.slice(0, MD_PER_RULE)) {
                    out.push(`- \`${pathOf(f.url)}\`${f.template ? ` [${f.template}]` : ''}: ${f.message}`);
                    if (f.relatedUrls?.length)
                        out.push(`  - related: ${f.relatedUrls.slice(0, 5).map(pathOf).join(', ')}${f.relatedUrls.length > 5 ? ', \u2026' : ''}`);
                    for (const e of f.evidence.slice(0, 2))
                        out.push(`  - ${e.detail}${e.value !== undefined ? `: \`${esc(fmtValue(e.value))}\`` : ''}`);
                }
                if (ofFix.length > MD_PER_RULE)
                    out.push(`- \u2026 and ${ofFix.length - MD_PER_RULE} more (see the JSON report)`);
                out.push('');
            }
        }
    }
    out.push('## Not checked', '');
    out.push('- Pages beyond the crawl limits (maxPages / maxDepth), URLs disallowed by robots.txt and non-HTML files.');
    if (!r.findings.some((f) => f.ruleId === 'render.js-only-content')) {
        out.push('- Content added by JavaScript, unless rendering was enabled (`render: auto|always`, needs playwright).');
    }
    if (!r.performance)
        out.push('- Core Web Vitals (needs PageSpeed Insights / CrUX data).');
    if (!r.searchConsole)
        out.push('- Search Console data (needs GSC credentials).');
    out.push('- Rich-result requirements beyond the types listed in the docs (only parse and @type coverage for other types).');
    out.push('- Thresholds (thin words, near-duplicate distance, click depth) are heuristics; tune them in the config.', '');
    return out.join('\n');
}
function table(r) {
    const s = r.summary;
    const lines = [
        `${r.site}  pages ${s.pagesCrawled} (indexable ${s.pagesIndexable})  errors ${s.findings.error}  warnings ${s.findings.warning}  notices ${s.findings.notice}`,
        '',
    ];
    const rows = r.findings.slice(0, TABLE_ROWS).map((f) => [f.severity.toUpperCase(), f.ruleId, pathOf(f.url), f.message]);
    const header = ['SEV', 'RULE', 'URL', 'MESSAGE'];
    const widths = [7, Math.min(32, Math.max(4, ...rows.map((x) => x[1].length))), Math.min(40, Math.max(3, ...rows.map((x) => x[2].length)))];
    const cell = (v, w) => (v.length > w ? `${v.slice(0, w - 1)}\u2026` : v.padEnd(w));
    const fmt = (x) => `${cell(x[0], widths[0])}  ${cell(x[1], widths[1])}  ${cell(x[2], widths[2])}  ${x[3].slice(0, 100)}`;
    lines.push(fmt(header));
    for (const row of rows)
        lines.push(fmt(row));
    if (r.findings.length > TABLE_ROWS)
        lines.push(`\u2026 and ${r.findings.length - TABLE_ROWS} more (use --format json or md)`);
    return lines.join('\n');
}
/** json: stable machine output; md: report for humans/PRs; table: compact terminal table. */
export function renderReport(report, format) {
    if (format === 'json')
        return JSON.stringify(report, null, 2);
    if (format === 'md')
        return markdown(report);
    return table(report);
}
export function renderBaselineDiff(diff, format) {
    if (format === 'json')
        return JSON.stringify(diff, null, 2);
    const lines = [];
    const verdict = diff.failed ? `FAILED: ${diff.regressions.length} regression(s)` : 'OK: no regressions';
    if (format === 'md') {
        lines.push('# Baseline diff', '', `Baseline ${diff.baselineCreatedAt} vs current ${diff.currentCreatedAt}.`, '', `**${verdict}**`, '');
        if (diff.regressions.length > 0) {
            lines.push('| Kind | URL | Before | After |', '|---|---|---|---|');
            for (const x of diff.regressions)
                lines.push(`| ${x.kind} | \`${esc(x.url)}\` | ${esc(fmtValue(x.before))} | ${esc(fmtValue(x.after))} |`);
            lines.push('');
        }
        lines.push(`New findings: ${diff.newFindingIds.length}. Resolved findings: ${diff.resolvedFindingIds.length}.`);
        return lines.join('\n');
    }
    lines.push(verdict);
    for (const x of diff.regressions)
        lines.push(`${x.kind.padEnd(22)}${x.url}  ${fmtValue(x.before)} -> ${fmtValue(x.after)}`);
    lines.push(`new findings ${diff.newFindingIds.length}, resolved ${diff.resolvedFindingIds.length}`);
    return lines.join('\n');
}
/** Rule catalog (id, severity, category, title, docs) for docs and `--list-rules`-style output. */
export function ruleCatalog() {
    return allRules.map((r) => ({ id: r.id, severity: r.defaultSeverity, category: r.category, title: r.title, docs: r.docs }));
}
//# sourceMappingURL=render.js.map