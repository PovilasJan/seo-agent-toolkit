#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
/** Findings returned inline per tool call; the rest are paged with seo_findings (Claude Code output limits). */
export declare const MAX_INLINE_FINDINGS = 25;
/** Hard cap on pages per MCP crawl; default 50 (architecture §2.8.8). */
export declare const MCP_MAX_PAGES = 1000;
export declare const MCP_DEFAULT_PAGES = 50;
export declare const MCP_GSC_ROW_CAP = 500;
type ToolResult = {
    content: {
        type: 'text';
        text: string;
    }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
};
export declare function ok(out: object): ToolResult;
export declare function fail(e: unknown): ToolResult;
export interface ServerOptions {
    env?: Record<string, string | undefined>;
    /** Config file path; default ./seo-agent.config.json when present. */
    configFile?: string;
}
export declare function createServer(opts?: ServerOptions): McpServer;
/** SEO_AGENT_CONFIG (set by the plugin's .mcp.json to the project's seo-agent.config.json) is used only when the file exists. */
export declare function configFileFromEnv(env?: Record<string, string | undefined>): string | undefined;
export declare function main(): Promise<void>;
export {};
