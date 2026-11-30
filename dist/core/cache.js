import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
/**
 * Tiny JSON file cache under `${dataDir}/cache`. Used by connectors (GSC, PSI, CrUX, Wikimedia)
 * to avoid re-querying the same data (GSC docs: "avoid requerying the same data").
 * Keys are hashed; values never contain credentials.
 */
export class FileCache {
    dir;
    now;
    constructor(dir, now = Date.now) {
        this.dir = dir;
        this.now = now;
    }
    path(key) {
        return join(this.dir, `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`);
    }
    async get(key) {
        try {
            const entry = JSON.parse(await readFile(this.path(key), 'utf8'));
            return entry.expires > this.now() ? entry.value : undefined;
        }
        catch {
            return undefined;
        }
    }
    async set(key, value, ttlMs) {
        await mkdir(this.dir, { recursive: true });
        await writeFile(this.path(key), JSON.stringify({ expires: this.now() + ttlMs, value }), 'utf8');
    }
    async wrap(key, ttlMs, produce) {
        const hit = await this.get(key);
        if (hit !== undefined)
            return hit;
        const value = await produce();
        await this.set(key, value, ttlMs);
        return value;
    }
}
//# sourceMappingURL=cache.js.map