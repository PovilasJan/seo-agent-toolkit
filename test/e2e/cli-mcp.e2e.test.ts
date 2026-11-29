// Owner: Stream C. End to end: the real CLI (main) and MCP server with streams A's real crawler/audit, against the
// local fixture site. No mocks, no network beyond loopback.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryTransport, LATEST_PROTOCOL_VERSION, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXIT, main, type CliIO } from '../../src/cli/index.js';
import { createServer } from '../../src/mcp/server.js';
import { startFixtureServer, type FixtureServer } from '../helpers/fixture-server.js';

let server: FixtureServer;
let dir: string;
let site: string;
const UA = 'seo-agent-e2e/1.0';

function cli(): { io: CliIO; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (s) => void out.push(s),
      stderr: (s) => void err.push(s),
      isTTY: false,
      readStdin: async () => '',
      env: { SEO_AGENT_DATA_DIR: dir, SEO_AGENT_USER_AGENT: UA },
    },
  };
}
const common = () => ['--site', site, '--rate', '5', '--max-pages', '50', '--quiet'];

beforeAll(async () => {
  server = await startFixtureServer();
  site = `${server.origin}/`;
  dir = await mkdtemp(join(tmpdir(), 'seo-e2e-'));
});

afterAll(async () => {
  await server?.close();
  await rm(dir, { recursive: true, force: true });
});

describe('CLI against the fixture site', () => {
  let crawlId: string;

  it('audit crawls politely, writes JSON + Markdown and finds the known problems', async () => {
    const c = cli();
    expect(await main(['audit', ...common()], c.io)).toBe(EXIT.OK);
    const report = JSON.parse(c.out.join('')) as { site: string; summary: { pagesCrawled: number }; findings: { ruleId: string }[] };
    expect(report.summary.pagesCrawled).toBeGreaterThan(5);
    const rules = new Set(report.findings.map((f) => f.ruleId));
    for (const r of ['render.skeleton', 'images.alt-missing', 'indexability.auth-page-indexable']) expect(rules, r).toContain(r);
    expect(server.requests.every((r) => r.userAgent === UA)).toBe(true);
    const reports = await import('node:fs/promises').then((fs) => fs.readdir(join(dir, 'reports')));
    crawlId = (reports.find((f) => f.endsWith('.json')) as string).replace(/\.json$/, '');
    expect(await readFile(join(dir, 'reports', `${crawlId}.md`), 'utf8')).toMatch(/render\.skeleton/);
  }, 60_000);

  it('--fail-on error exits 1 on this site (it has errors)', async () => {
    const c = cli();
    expect(await main(['audit', '--crawl', crawlId, '--fail-on', 'error', '--quiet'], c.io), c.err.join('')).toBe(EXIT.FAILED_GATE);
  });

  it('baseline save then diff of the same audit has no regressions (exit 0)', async () => {
    expect(await main(['baseline', 'save', '--quiet'], cli().io)).toBe(EXIT.OK);
    const c = cli();
    expect(await main(['baseline', 'diff', '--quiet'], c.io)).toBe(EXIT.OK);
    expect(JSON.parse(c.out.join(''))).toMatchObject({ failed: false, regressions: [] });
  });

  it('findings, links and issues draft read the saved artifacts', async () => {
    let c = cli();
    expect(await main(['findings', '--rule', 'render.skeleton', '--quiet'], c.io)).toBe(EXIT.OK);
    expect((JSON.parse(c.out.join('')) as { total: number }).total).toBeGreaterThan(0);
    c = cli();
    expect(await main(['links', '--quiet'], c.io)).toBe(EXIT.OK);
    expect(JSON.parse(c.out.join(''))).toHaveProperty('orphans');
    c = cli();
    expect(await main(['issues', 'draft', '--max-issues', '3', '--quiet'], c.io)).toBe(EXIT.OK);
    expect((JSON.parse(c.out.join('')) as { drafts: unknown[] }).drafts).toHaveLength(3);
  });

  it('robots --ai reports the AI crawler tokens from the real robots.txt parser', async () => {
    const c = cli();
    expect(await main(['robots', '--site', site, '--ai', '--quiet'], c.io)).toBe(EXIT.OK);
    const r = JSON.parse(c.out.join('')) as { status: number; aiCrawlers: { token: string; allowed: { allowed: boolean }[] }[] };
    expect(r.status).toBe(200);
    expect(r.aiCrawlers.length).toBe(11);
  });
});

describe('MCP server against the fixture site', () => {
  it('seo_audit then seo_findings', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const pending = new Map<number, (m: Record<string, unknown>) => void>();
    clientSide.onmessage = (m: JSONRPCMessage) => {
      const msg = m as Record<string, unknown>;
      if (typeof msg.id === 'number') pending.get(msg.id)?.(msg);
    };
    await createServer({ env: { SEO_AGENT_DATA_DIR: join(dir, 'mcp'), SEO_AGENT_USER_AGENT: UA } }).connect(serverSide);
    await clientSide.start();
    let id = 0;
    const request = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const reqId = ++id;
        pending.set(reqId, resolve);
        void clientSide.send({ jsonrpc: '2.0', id: reqId, method, params } as JSONRPCMessage);
      });
    await request('initialize', { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
    await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as JSONRPCMessage);

    const audit = (await request('tools/call', { name: 'seo_audit', arguments: { site, maxPages: 50 } })).result as {
      isError?: boolean;
      content: { text: string }[];
      structuredContent: { summary: { pagesCrawled: number }; topFindings: unknown[]; reportPath: string };
    };
    expect(audit.isError ?? false, audit.content[0]?.text).toBe(false);
    expect(audit.structuredContent.summary.pagesCrawled).toBeGreaterThan(5);
    expect(audit.structuredContent.topFindings.length).toBeLessThanOrEqual(25);

    const findings = (await request('tools/call', { name: 'seo_findings', arguments: { severity: 'error', limit: 5 } })).result as {
      structuredContent: { total: number; findings: { severity: string }[] };
    };
    expect(findings.structuredContent.findings.every((f) => f.severity === 'error')).toBe(true);
  }, 60_000);
});
