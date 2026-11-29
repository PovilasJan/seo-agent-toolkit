// Owner: Stream C (scaffold seeds it).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXIT, buildProgram, main } from '../../src/cli/index.js';

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

describe('cli', () => {
  it('registers the planned commands', () => {
    const names = buildProgram().commands.map((c) => c.name());
    for (const n of ['crawl', 'audit', 'page', 'render-diff', 'baseline', 'gsc', 'psi', 'crux', 'bing', 'indexnow', 'keywords', 'issues', 'mcp']) {
      expect(names).toContain(n);
    }
  });

  it('--version exits 0', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    expect(await main(['--version'])).toBe(EXIT.OK);
  });

  it('unimplemented command exits 4', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await main(['audit'])).toBe(EXIT.NOT_IMPLEMENTED);
  });
});
