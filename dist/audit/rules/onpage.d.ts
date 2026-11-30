import type { AuditRule } from '../../types.js';
/** Fewer visible words than this in raw HTML, together with a placeholder, marks a skeleton page. Heuristic. */
export declare const SKELETON_MAX_WORDS = 50;
/** Titles longer than this may be cut in results. Google states no limit; this is a notice-level heuristic. */
export declare const TITLE_MAX_CHARS = 60;
export declare const onPageRules: AuditRule[];
