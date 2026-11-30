function cell(v, max = 80) {
    let s;
    if (v === null || v === undefined)
        s = '';
    else if (typeof v === 'object')
        s = Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : JSON.stringify(v);
    else
        s = String(v);
    s = s.replace(/\s+/g, ' ');
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
function isRowArray(v) {
    return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'object' && x !== null && !Array.isArray(x));
}
function columns(rows) {
    const cols = [];
    for (const r of rows)
        for (const k of Object.keys(r))
            if (!cols.includes(k))
                cols.push(k);
    return cols;
}
export function mdTable(rows, maxRows = 200) {
    const cols = columns(rows);
    const esc = (s) => s.replace(/\|/g, '\\|');
    const lines = [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`];
    for (const r of rows.slice(0, maxRows))
        lines.push(`| ${cols.map((c) => esc(cell(r[c]))).join(' | ')} |`);
    if (rows.length > maxRows)
        lines.push(`\n… ${rows.length - maxRows} more rows (use --format json)`);
    return lines.join('\n');
}
export function textTable(rows, maxRows = 200) {
    const cols = columns(rows);
    const body = rows.slice(0, maxRows).map((r) => cols.map((c) => cell(r[c], 60)));
    const widths = cols.map((c, i) => Math.max(c.length, ...body.map((b) => b[i].length)));
    const fmt = (vals) => vals.map((v, i) => v.padEnd(widths[i])).join('  ').trimEnd();
    const lines = [fmt(cols), fmt(widths.map((w) => '-'.repeat(w))), ...body.map(fmt)];
    if (rows.length > maxRows)
        lines.push(`… ${rows.length - maxRows} more rows (use --format json)`);
    return lines.join('\n');
}
/** Renders any JSON-able result: scalars as key/value lines, arrays of objects as tables. */
export function formatResult(value, format, title) {
    if (format === 'json')
        return `${JSON.stringify(value, null, 2)}\n`;
    const md = format === 'md';
    const out = [];
    if (title)
        out.push(md ? `# ${title}` : title);
    const table = md ? mdTable : textTable;
    if (isRowArray(value)) {
        out.push(table(value));
    }
    else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const scalars = [];
        const sections = [];
        for (const [k, v] of Object.entries(value)) {
            if (isRowArray(v))
                sections.push(`${md ? `## ${k}\n\n` : `${k}:\n`}${table(v)}`);
            else if (Array.isArray(v) && v.length === 0)
                scalars.push(md ? `- **${k}:** (none)` : `${k}: (none)`);
            else if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) {
                if (v.length <= 5)
                    scalars.push(md ? `- **${k}:** ${cell(v, 400)}` : `${k}: ${cell(v, 400)}`);
                else
                    sections.push(`${md ? `## ${k}\n\n` : `${k}:\n`}${v.map((x) => `- ${String(x)}`).join('\n')}`);
            }
            else
                scalars.push(md ? `- **${k}:** ${cell(v, 400)}` : `${k}: ${cell(v, 400)}`);
        }
        if (scalars.length)
            out.push(scalars.join('\n'));
        out.push(...sections);
    }
    else {
        out.push(cell(value, 10_000));
    }
    return `${out.join('\n\n')}\n`;
}
//# sourceMappingURL=format.js.map