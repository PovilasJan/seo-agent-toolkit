export type OutputFormat = 'json' | 'md' | 'table';
type Row = Record<string, unknown>;
export declare function mdTable(rows: Row[], maxRows?: number): string;
export declare function textTable(rows: Row[], maxRows?: number): string;
/** Renders any JSON-able result: scalars as key/value lines, arrays of objects as tables. */
export declare function formatResult(value: unknown, format: OutputFormat, title?: string): string;
export {};
