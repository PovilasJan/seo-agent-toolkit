// Owner: Stream C. Signature is the contract.
// Uses the gh CLI via execFile (no shell). Creating issues needs confirm === true.
// gh flags used here were checked against `gh issue create --help`, `gh issue list --help` and `gh label list --help`
// (gh 2.96.0): --repo, --title, --body-file - (stdin), --label, --state open, --json, --limit.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SeoError } from '../core/errors.js';
import type { Finding, IssueDraft, Severity } from '../types.js';

/** Marker written into every issue body, one per finding id; dedupe reads these back from open issues. */
export const FINDING_MARKER_PREFIX = '<!-- seo-agent-finding: ';
const MARKER_RE = /<!-- seo-agent-finding: ([^\s]+) -->/g;
/** GitHub caps an issue body at 65,536 characters; stay well below. */
const MAX_BODY = 60_000;
const MAX_LISTED_FINDINGS = 50;

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, notice: 2 };

/** Runs a command without a shell. Injectable for tests. */
export type CommandRunner = (cmd: string, args: string[], opts?: { input?: string }) => Promise<{ stdout: string; stderr: string }>;

export const defaultRunner: CommandRunner = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { maxBuffer: 20 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const e = err as NodeJS.ErrnoException;
        if (e.code === 'ENOENT') {
          reject(new SeoError('OPTIONAL_DEP_MISSING', `${cmd} was not found on PATH`, { hint: 'Install the GitHub CLI (https://cli.github.com/) and run `gh auth login`.' }));
          return;
        }
        reject(new SeoError('HTTP', `${cmd} ${args[0] ?? ''} ${args[1] ?? ''} failed: ${String(stderr || e.message).trim().slice(0, 500)}`));
        return;
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });

/** Stable id for a draft: same finding ids give the same draft id. */
export function draftId(draft: IssueDraft): string {
  return createHash('sha256').update([...draft.findingIds].sort().join('\n')).digest('hex').slice(0, 12);
}

function worst(findings: Finding[]): Severity {
  return findings.reduce<Severity>((w, f) => (SEVERITY_ORDER[f.severity] < SEVERITY_ORDER[w] ? f.severity : w), 'notice');
}

function oneLine(s: string, max = 300): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const sameMessage = (group: Finding[]): boolean => group.every((f) => f.message === group[0]?.message);

/** Distinct fix texts with their counts, in first-seen order. */
function distinctFixes(group: Finding[]): [string, number][] {
  const m = new Map<string, number>();
  for (const f of group) m.set(f.fix, (m.get(f.fix) ?? 0) + 1);
  return [...m.entries()];
}

function renderBody(group: Finding[], ruleId: string, template: string | undefined): string {
  const first = group[0] as Finding;
  const same = sameMessage(group);
  const lines: string[] = [];
  lines.push(`**Rule:** \`${ruleId}\` (${first.category}, ${worst(group)})`);
  if (template) lines.push(`**Template:** \`${template}\``);
  lines.push(`**Affected:** ${group.length} finding${group.length === 1 ? '' : 's'}`, '');
  // Problem, fix and docs describe every finding in the group, not only the first one (#6).
  lines.push(same ? `**Problem:** ${oneLine(first.message)}` : '**Problem:** the findings below differ in detail; each one lists its own message.', '');
  const fixes = distinctFixes(group);
  if (fixes.length === 1) lines.push(`**Suggested fix:** ${oneLine(first.fix, 1000)}`, '');
  else {
    lines.push('**Suggested fixes:**');
    for (const [fix, n] of fixes) lines.push(`- ${oneLine(fix, 1000)} (${n} finding${n === 1 ? '' : 's'})`);
    lines.push('');
  }
  const docs = [...new Set(group.flatMap((f) => f.docs))];
  if (docs.length > 0) {
    lines.push('**Docs:**');
    for (const d of docs) lines.push(`- ${d}`);
    lines.push('');
  }
  lines.push('**Findings:**');
  for (const f of group.slice(0, MAX_LISTED_FINDINGS)) {
    const where = f.url ?? 'site-wide';
    const msg = same ? '' : `: ${oneLine(f.message, 300)}`;
    const ev = f.evidence[0] ? ` — ${oneLine(f.evidence[0].detail, 200)}` : '';
    lines.push(`- \`${f.id}\` ${where}${msg}${ev}`);
  }
  if (group.length > MAX_LISTED_FINDINGS) lines.push(`- … and ${group.length - MAX_LISTED_FINDINGS} more (see the JSON report)`);
  lines.push('', '_Drafted by seo-agent-toolkit from a site audit. Evidence is public page data._', '');
  let body = lines.join('\n');
  // Markers for every finding id (dedupe), even the ones not listed above, as long as the body stays under the cap.
  for (const f of group) {
    const marker = `${FINDING_MARKER_PREFIX}${f.id} -->\n`;
    if (body.length + marker.length > MAX_BODY) break;
    body += marker;
  }
  return body;
}

/** A title scope that does not repeat one finding's details: "on 3 pages (template listings)" or "4 findings". */
function neutralScope(group: Finding[]): string {
  const first = group[0] as Finding;
  const pages = new Set(group.map((f) => f.url).filter(Boolean)).size;
  const what = pages === group.length ? `on ${pages} page${pages === 1 ? '' : 's'}` : `${group.length} findings`;
  return first.template ? `${what} (template ${first.template})` : what;
}

/** Groups findings by ruleId (+template) into issue drafts; body lists evidence, fix and docs. */
export function draftIssues(findings: Finding[], opts: { maxIssues: number }): IssueDraft[] {
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const key = `${f.ruleId}\u0000${f.template ?? ''}`;
    const g = groups.get(key);
    if (g) g.push(f);
    else groups.set(key, [f]);
  }
  const ranked = [...groups.entries()].sort(([ka, a], [kb, b]) => {
    const s = SEVERITY_ORDER[worst(a)] - SEVERITY_ORDER[worst(b)];
    if (s !== 0) return s;
    if (b.length !== a.length) return b.length - a.length;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return ranked.slice(0, Math.max(0, opts.maxIssues)).map(([, group]) => {
    const first = group[0] as Finding;
    const scope = first.template ? `template ${first.template}` : group.length === 1 && first.url ? new URL(first.url).pathname : `${group.length} URLs`;
    const sev = worst(group);
    return {
      title: oneLine(sameMessage(group) ? `[SEO] ${first.ruleId}: ${first.message.replace(/\.$/, '')} (${scope})` : `[SEO] ${first.ruleId} ${neutralScope(group)}`, 200),
      body: renderBody(group, first.ruleId, first.template),
      labels: ['seo', `severity:${sev}`],
      findingIds: group.map((f) => f.id),
    };
  });
}

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Finding ids already tracked in open issues of the repo (read from body markers). */
export async function trackedFindingIds(repo: string, run: CommandRunner = defaultRunner): Promise<Set<string>> {
  const { stdout } = await run('gh', ['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '1000', '--json', 'number,body']);
  const issues = JSON.parse(stdout || '[]') as { number: number; body?: string }[];
  const ids = new Set<string>();
  for (const issue of issues) for (const m of (issue.body ?? '').matchAll(MARKER_RE)) if (m[1]) ids.add(m[1]);
  return ids;
}

/**
 * Skips drafts whose finding ids already appear in an open issue (search by id marker).
 * A draft is skipped when every one of its finding ids is already tracked. Labels that don't exist in the repo
 * are left off (gh refuses unknown labels), so the call never creates labels.
 * `created` holds the issue URLs gh printed; `skipped` holds the titles of skipped drafts.
 */
export async function createIssues(
  drafts: IssueDraft[],
  opts: { repo: string; confirm: boolean },
  run: CommandRunner = defaultRunner,
): Promise<{ created: string[]; skipped: string[] }> {
  if (opts.confirm !== true) {
    throw new SeoError('INVALID_INPUT', 'Refusing to create GitHub issues without explicit confirmation', {
      hint: 'Review the drafts first, then pass --yes (CLI) or confirm: true (MCP).',
    });
  }
  if (!REPO_RE.test(opts.repo)) {
    throw new SeoError('INVALID_INPUT', `Invalid repo "${opts.repo}"`, { hint: 'Use owner/name, e.g. octo-org/website.' });
  }
  const tracked = await trackedFindingIds(opts.repo, run);
  let existingLabels: Set<string> | undefined;
  const created: string[] = [];
  const skipped: string[] = [];
  for (const d of drafts) {
    if (d.findingIds.length > 0 && d.findingIds.every((id) => tracked.has(id))) {
      skipped.push(d.title);
      continue;
    }
    if (d.labels.length > 0 && existingLabels === undefined) {
      const { stdout } = await run('gh', ['label', 'list', '--repo', opts.repo, '--limit', '1000', '--json', 'name']);
      existingLabels = new Set((JSON.parse(stdout || '[]') as { name: string }[]).map((l) => l.name));
    }
    const args = ['issue', 'create', '--repo', opts.repo, '--title', d.title, '--body-file', '-'];
    for (const l of d.labels) if (existingLabels?.has(l)) args.push('--label', l);
    const { stdout } = await run('gh', args, { input: d.body });
    const url = stdout.trim().split(/\r?\n/).find((line) => /^https?:\/\//.test(line)) ?? stdout.trim();
    created.push(url);
    for (const id of d.findingIds) tracked.add(id);
  }
  return { created, skipped };
}
