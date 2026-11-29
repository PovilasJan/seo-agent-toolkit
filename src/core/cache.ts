import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Tiny JSON file cache under `${dataDir}/cache`. Used by connectors (GSC, PSI, CrUX, Wikimedia)
 * to avoid re-querying the same data (GSC docs: "avoid requerying the same data").
 * Keys are hashed; values never contain credentials.
 */
export class FileCache {
  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {}

  private path(key: string): string {
    return join(this.dir, `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`);
  }

  async get<T>(key: string): Promise<T | undefined> {
    try {
      const entry = JSON.parse(await readFile(this.path(key), 'utf8')) as { expires: number; value: T };
      return entry.expires > this.now() ? entry.value : undefined;
    } catch {
      return undefined;
    }
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(key), JSON.stringify({ expires: this.now() + ttlMs, value }), 'utf8');
  }

  async wrap<T>(key: string, ttlMs: number, produce: () => Promise<T>): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await produce();
    await this.set(key, value, ttlMs);
    return value;
  }
}
