import type { Finding, IssueDraft } from '../types.js';
/** Marker written into every issue body, one per finding id; dedupe reads these back from open issues. */
export declare const FINDING_MARKER_PREFIX = "<!-- seo-agent-finding: ";
/** Runs a command without a shell. Injectable for tests. */
export type CommandRunner = (cmd: string, args: string[], opts?: {
    input?: string;
}) => Promise<{
    stdout: string;
    stderr: string;
}>;
export declare const defaultRunner: CommandRunner;
/** Stable id for a draft: same finding ids give the same draft id. */
export declare function draftId(draft: IssueDraft): string;
/** Groups findings by ruleId (+template) into issue drafts; body lists evidence, fix and docs. */
export declare function draftIssues(findings: Finding[], opts: {
    maxIssues: number;
}): IssueDraft[];
/** Finding ids already tracked in open issues of the repo (read from body markers). */
export declare function trackedFindingIds(repo: string, run?: CommandRunner): Promise<Set<string>>;
/**
 * Skips drafts whose finding ids already appear in an open issue (search by id marker).
 * A draft is skipped when every one of its finding ids is already tracked. Labels that don't exist in the repo
 * are left off (gh refuses unknown labels), so the call never creates labels.
 * `created` holds the issue URLs gh printed; `skipped` holds the titles of skipped drafts.
 */
export declare function createIssues(drafts: IssueDraft[], opts: {
    repo: string;
    confirm: boolean;
}, run?: CommandRunner): Promise<{
    created: string[];
    skipped: string[];
}>;
