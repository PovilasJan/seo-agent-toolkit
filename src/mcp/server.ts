#!/usr/bin/env node
// Owner: Stream C. The scaffold registers one tool to prove the MCP SDK v2 wiring compiles and runs.
// SDK: @modelcontextprotocol/server (v2), https://github.com/modelcontextprotocol/typescript-sdk
// Rule: stdout is the protocol channel. Log to stderr only.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import { TOOL_NAME, TOOL_VERSION } from '../core/version.js';

export function createServer(): McpServer {
  const server = new McpServer({ name: TOOL_NAME, version: TOOL_VERSION });

  server.registerTool(
    'seo_version',
    {
      title: 'Toolkit version',
      description: 'Returns the seo-agent-toolkit version and which optional data sources are configured (never the secrets).',
      inputSchema: z.object({}),
      outputSchema: z.object({
        name: z.string(),
        version: z.string(),
        configured: z.object({ gsc: z.boolean(), psiKey: z.boolean(), cruxKey: z.boolean(), bing: z.boolean() }),
      }),
    },
    async () => {
      const out = {
        name: TOOL_NAME,
        version: TOOL_VERSION,
        configured: {
          gsc: Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS && process.env.GSC_SITE_URL),
          psiKey: Boolean(process.env.PSI_API_KEY),
          cruxKey: Boolean(process.env.CRUX_API_KEY),
          bing: Boolean(process.env.BING_WEBMASTER_API_KEY),
        },
      };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    },
  );

  return server;
}

export async function main(): Promise<void> {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  console.error(`${TOOL_NAME} MCP server ${TOOL_VERSION} running on stdio`);
}

const isEntry = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isEntry) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
