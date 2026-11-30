import type { AuditRule } from '../../types.js';
/** Paths that look like sign-in / account pages (10-tech-audit #11). Matched per path segment. */
export declare const AUTH_PATH_RE: RegExp;
/** Pages deeper than this many clicks from the start URL get links.deep. Heuristic. */
export declare const DEEP_PAGE_CLICKS = 3;
export declare const siteRules: AuditRule[];
