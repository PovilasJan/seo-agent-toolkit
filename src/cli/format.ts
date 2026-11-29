// Owner: Stream C. Generic output for commands whose result is not an AuditReport / BaselineDiff
// (those use renderReport / renderBaselineDiff from src/report). json is the stable machine format.
export type OutputFormat = 'json' | 'md' | 'table';

type Row = Record<string, unknown>;

function cell(v: unknown, max = 80): string {
  let s: string;
  if (v === null || v === undefined) s = '';
  else if (typeof v === 'object') s = Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : JSON.stringify(v);
  else s = String(v);
  s = s.replace(/\s+/g, ' ');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function isRowArray(v: unknown): v is Row[] {
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'object' && x !== null && !Array.isArray(x));
}

function columns(rows: Row[]): string[] {
  const cols: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return cols;
}

export function mdTable(rows: Row[], maxRows = 200): string {
  const cols = columns(rows);
  const esc = (s: string): string => s.replace(/\|/g, '\\|');
  const lines = [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`];
  for (const r of rows.slice(0, maxRows)) lines.push(`| ${cols.map((c) => esc(cell(r[c]))).join(' | ')} |`);
  if (rows.length > maxRows) lines.push(`\n… ${rows.length - maxRows} more rows (use --format json)`);
  return lines.join('\n');
}

export function textTable(rows: Row[], maxRows = 200): string {
  const cols = columns(rows);
  const body = rows.slice(0, maxRows).map((r) => cols.map((c) => cell(r[c], 60)));
  const widths = cols.map((c, i) => Math.max(c.length, ...body.map((b) => (b[i] as string).length)));
  const fmt = (vals: string[]): string => vals.map((v, i) => v.padEnd(widths[i] as number)).join('  ').trimEnd();
  const lines = [fmt(cols), fmt(widths.map((w) => '-'.repeat(w))), ...body.map(fmt)];
  if (rows.length > maxRows) lines.push(`… ${rows.length - maxRows} more rows (use --format json)`);
  return lines.join('\n');
}

/** Renders any JSON-able result: scalars as key/value lines, arrays of objects as tables. */
export function formatResult(value: unknown, format: OutputFormat, title?: string): string {
  if (format === 'json') return `${JSON.stringify(value, null, 2)}\n`;
  const md = format === 'md';
  const out: string[] = [];
  if (title) out.push(md ? `# ${title}` : title);
  const table = md ? mdTable : textTable;
  if (isRowArray(value)) {
    out.push(table(value));
  } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const scalars: string[] = [];
    const sections: string[] = [];
    for (const [k, v] of Object.entries(value as Row)) {
      if (isRowArray(v)) sections.push(`${md ? `## ${k}\n\n` : `${k}:\n`}${table(v)}`);
      else if (Array.isArray(v) && v.length === 0) scalars.push(md ? `- **${k}:** (none)` : `${k}: (none)`);
      else if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) {
        if (v.length <= 5) scalars.push(md ? `- **${k}:** ${cell(v, 400)}` : `${k}: ${cell(v, 400)}`);
        else sections.push(`${md ? `## ${k}\n\n` : `${k}:\n`}${v.map((x) => `- ${String(x)}`).join('\n')}`);
      } else scalars.push(md ? `- **${k}:** ${cell(v, 400)}` : `${k}: ${cell(v, 400)}`);
    }
    if (scalars.length) out.push(scalars.join('\n'));
    out.push(...sections);
  } else {
    out.push(cell(value, 10_000));
  }
  return `${out.join('\n\n')}\n`;
}
