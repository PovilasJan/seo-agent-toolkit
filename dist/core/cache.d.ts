/**
 * Tiny JSON file cache under `${dataDir}/cache`. Used by connectors (GSC, PSI, CrUX, Wikimedia)
 * to avoid re-querying the same data (GSC docs: "avoid requerying the same data").
 * Keys are hashed; values never contain credentials.
 */
export declare class FileCache {
    private readonly dir;
    private readonly now;
    constructor(dir: string, now?: () => number);
    private path;
    get<T>(key: string): Promise<T | undefined>;
    set<T>(key: string, value: T, ttlMs: number): Promise<void>;
    wrap<T>(key: string, ttlMs: number, produce: () => Promise<T>): Promise<T>;
}
