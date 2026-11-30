/** Unicode-aware word split after NFC normalisation and lower-casing. */
export declare function words(text: string): string[];
/** 64-bit SimHash of word shingles, as 16 hex chars. Empty text gives sixteen zeros. */
export declare function simhash(text: string): string;
export declare function hammingDistance(a: string, b: string): number;
