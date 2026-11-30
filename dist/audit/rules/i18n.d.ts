import type { AuditRule } from '../../types.js';
/** Valid: "x-default", or ISO 639-1 language, optional 4-letter script, optional ISO 3166-1 alpha-2 region. */
export declare function isValidHreflang(code: string): boolean;
export declare function mojibakeSamples(text: string): string[];
export declare const i18nRules: AuditRule[];
