// Owner: scaffold. Guards the shared contract and the plugin packaging.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';
import { TOOL_VERSION } from '../src/core/version.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = async (rel: string): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(join(ROOT, rel), 'utf8')) as Record<string, unknown>;

describe('public API', () => {
  it('exports every module entry point', () => {
    for (const name of ['crawlSite', 'runAudit', 'renderReport', 'querySearchAnalytics', 'runPageSpeed', 'queryCrux', 'clusterQueries', 'draftIssues']) {
      expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('version constant matches package.json', async () => {
    expect((await readJson('package.json')).version).toBe(TOOL_VERSION);
  });
});

describe('plugin packaging', () => {
  it('plugin.json has a kebab-case name, version and MIT licence', async () => {
    const p = await readJson('.claude-plugin/plugin.json');
    expect(p.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(p.name).not.toMatch(/^(claude|anthropic)/);
    expect(p.version).toBe(TOOL_VERSION);
    expect(p.license).toBe('MIT');
  });

  it('marketplace.json lists the plugin under the same name', async () => {
    const m = await readJson('.claude-plugin/marketplace.json');
    const p = await readJson('.claude-plugin/plugin.json');
    const plugins = m.plugins as { name: string; source: unknown }[];
    expect(m.owner).toBeTruthy();
    expect(plugins.map((x) => x.name)).toContain(p.name);
  });

  it('.mcp.json starts the server from the plugin root', async () => {
    const m = (await readJson('.mcp.json')) as { mcpServers: Record<string, { command: string; args: string[] }> };
    const servers = Object.values(m.mcpServers);
    expect(servers.length).toBe(1);
    expect(JSON.stringify(servers[0])).toContain('${CLAUDE_PLUGIN_ROOT}');
  });

  it('every skill has a description in its frontmatter', async () => {
    const dirs = await readdir(join(ROOT, 'skills'));
    expect(dirs.length).toBeGreaterThan(0);
    for (const d of dirs) {
      const text = await readFile(join(ROOT, 'skills', d, 'SKILL.md'), 'utf8');
      expect(text.startsWith('---\n') || text.startsWith('---\r\n'), d).toBe(true);
      expect(text, d).toMatch(/\ndescription: .{20,}/);
    }
  });

  it('there is no top-level bin/ directory (claude.ai would refuse the plugin)', async () => {
    const entries = await readdir(ROOT);
    expect(entries).not.toContain('bin');
  });
});

describe('repo hygiene', () => {
  it('.env.example has no values filled in', async () => {
    const text = await readFile(join(ROOT, '.env.example'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const [, value] = line.split('=');
      expect(value ?? '', line).toBe('');
    }
  });
});

describe('stubs', () => {
  it('unimplemented functions throw NOT_IMPLEMENTED (remove a line once the stream ships it)', () => {
    const stillStubbed: [string, () => unknown][] = [
      ['simhash', () => api.simhash('x')],
      ['buildLinkGraph', () => api.buildLinkGraph({} as never)],
      ['attachDemand', () => api.attachDemand([], {})],
      ['draftIssues', () => api.draftIssues([], { maxIssues: 1 })],
    ];
    for (const [name, call] of stillStubbed) {
      expect(call, name).toThrow(expect.objectContaining({ code: 'NOT_IMPLEMENTED' }));
    }
  });
});
