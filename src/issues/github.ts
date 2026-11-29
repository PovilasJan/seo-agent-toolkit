// Owner: Stream C. Signature is the contract; replace the body.
// Uses the gh CLI via execFile (no shell). Creating issues needs confirm === true.
import type { Finding, IssueDraft } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Groups findings by ruleId (+template) into issue drafts; body lists evidence, fix and docs. */
export function draftIssues(_findings: Finding[], _opts: { maxIssues: number }): IssueDraft[] {
  return notImplemented('draftIssues');
}

/** Skips drafts whose finding ids already appear in an open issue (search by id marker). */
export async function createIssues(
  _drafts: IssueDraft[],
  _opts: { repo: string; confirm: boolean },
): Promise<{ created: string[]; skipped: string[] }> {
  return notImplemented('createIssues');
}
