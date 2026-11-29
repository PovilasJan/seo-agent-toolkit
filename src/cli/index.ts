#!/usr/bin/env node
// Owner: Stream C. The scaffold only wires --version and the command names from notes/10-architecture.md.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { isSeoError } from '../core/errors.js';
import { TOOL_VERSION } from '../core/version.js';

/** Exit codes: 0 ok, 1 regressions / --fail-on threshold hit, 2 usage or config error, 3 runtime error, 4 not implemented. */
export const EXIT = { OK: 0, FAILED_GATE: 1, USAGE: 2, RUNTIME: 3, NOT_IMPLEMENTED: 4 } as const;

const COMMANDS: [name: string, description: string][] = [
  ['crawl', 'Crawl a site politely and save the crawl'],
  ['audit', 'Crawl (or load a crawl) and run all audit rules'],
  ['page', 'Audit a single URL (on-page checker)'],
  ['render-diff', 'Compare raw HTML with the JS-rendered DOM (needs playwright)'],
  ['robots', 'Fetch and test robots.txt'],
  ['sitemap', 'Fetch and validate sitemaps'],
  ['baseline', 'Save a snapshot or diff against the last one (CI gate)'],
  ['gsc', 'Search Console: performance, sitemaps, URL inspection'],
  ['psi', 'PageSpeed Insights lab + field data'],
  ['crux', 'Chrome UX Report field data'],
  ['bing', 'Bing Webmaster query stats'],
  ['indexnow', 'Submit URLs to IndexNow (dry-run unless --submit)'],
  ['keywords', 'Cluster queries by meaning and map them to pages'],
  ['issues', 'Draft GitHub issues from findings (creates only with --yes)'],
  ['mcp', 'Start the MCP server on stdio'],
];

export function buildProgram(): Command {
  const program = new Command('seo-agent').version(TOOL_VERSION).description('Open SEO toolkit for AI agents');
  for (const [name, description] of COMMANDS) {
    program
      .command(name)
      .description(description)
      .allowUnknownOption(true)
      .action(() => {
        console.error(`${name}: not implemented yet`);
        process.exitCode = EXIT.NOT_IMPLEMENTED;
      });
  }
  return program;
}

export async function main(argv: string[]): Promise<number> {
  try {
    await buildProgram().exitOverride().parseAsync(argv, { from: 'user' });
    return typeof process.exitCode === 'number' ? process.exitCode : EXIT.OK;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'commander.version' || code === 'commander.helpDisplayed' || code === 'commander.help') return EXIT.OK;
    if (isSeoError(e)) {
      console.error(`${e.code}: ${e.message}${e.hint ? `\nhint: ${e.hint}` : ''}`);
      return e.code === 'CONFIG_INVALID' || e.code === 'CONFIG_MISSING' || e.code === 'INVALID_INPUT' ? EXIT.USAGE : EXIT.RUNTIME;
    }
    if (typeof code === 'string' && code.startsWith('commander.')) return EXIT.USAGE;
    console.error(e);
    return EXIT.RUNTIME;
  }
}

const isEntry = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isEntry) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
