import type { AuditRule, PageData } from '../../types.js';
type Obj = Record<string, unknown>;
/**
 * LocalBusiness and the schema.org subtypes we recognise (assumption: list typed from schema.org's LocalBusiness
 * hierarchy, not exhaustive; unknown subtypes only get @type coverage).
 */
export declare const LOCAL_BUSINESS_TYPES: Set<string>;
/** Top-level entities and @graph members of every parsed JSON-LD block. */
export declare function entities(p: PageData): Obj[];
/** Digits only. */
export declare const phoneDigits: (s: string) => string;
/** Two numbers match when their last 8 digits (or all, if shorter) agree, so "+370 612 34567" = "8 612 34567". */
export declare const samePhone: (a: string, b: string) => boolean;
/** Phones on a page: labelled numbers in the main text ("Phone +1 555 0100") and JSON-LD "telephone" values. */
export declare function pagePhones(p: PageData): string[];
export declare const schemaRules: AuditRule[];
export {};
