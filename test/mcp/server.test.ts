// Owner: Stream C (scaffold seeds it). Talks JSON-RPC to the server over the SDK's in-memory transport.
import { InMemoryTransport, LATEST_PROTOCOL_VERSION, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { createServer } from '../../src/mcp/server.js';

async function connect(): Promise<{ request: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>> }> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const pending = new Map<number, (m: Record<string, unknown>) => void>();
  clientSide.onmessage = (m: JSONRPCMessage) => {
    const msg = m as Record<string, unknown>;
    if (typeof msg.id === 'number') pending.get(msg.id)?.(msg);
  };
  await createServer().connect(serverSide);
  await clientSide.start();
  let id = 0;
  const request = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const reqId = ++id;
      pending.set(reqId, resolve);
      void clientSide.send({ jsonrpc: '2.0', id: reqId, method, params } as JSONRPCMessage);
    });
  const init = await request('initialize', {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.0.0' },
  });
  expect(init.error, JSON.stringify(init.error)).toBeUndefined();
  await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as JSONRPCMessage);
  return { request };
}

describe('MCP server', () => {
  it('lists seo_version with input and output schemas', async () => {
    const { request } = await connect();
    const res = await request('tools/list');
    const tools = (res.result as { tools: { name: string; inputSchema: unknown; outputSchema?: unknown }[] }).tools;
    const t = tools.find((x) => x.name === 'seo_version');
    expect(t).toBeDefined();
    expect(t?.inputSchema).toMatchObject({ type: 'object' });
    expect(t?.outputSchema).toMatchObject({ type: 'object' });
  });

  it('calls seo_version and returns structured content', async () => {
    const { request } = await connect();
    const res = await request('tools/call', { name: 'seo_version', arguments: {} });
    const result = res.result as { structuredContent: { name: string; version: string }; isError?: boolean };
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent.name).toBe('seo-agent-toolkit');
  });
});
