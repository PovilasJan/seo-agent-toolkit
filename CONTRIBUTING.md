# Contributing

## Setup
Use **Node.js 22 or 24 (LTS)**. Node 25 works, but `npm install` prints engine warnings for some dev tools (vitest,
eslint), which declare support for even-numbered releases only.

```
npm ci
npm test        # typecheck + lint + unit tests (offline)
npm run build   # emits dist/
```
`npm test && npm run build` is the merge gate. It runs locally; CI is optional. Quote the summary lines
(`Test Files …`, `Tests …`) in your pull request.

## Rules
- **No network in tests.** Tests use the local fixture site (`test/helpers/fixture-server.ts`), inject a fake `fetch`
  through `deps`, or stub library calls with `vi.mock` (CLI and MCP tests). `test/helpers/no-network.ts` blocks
  anything but loopback. Never download models in tests; use `createFakeEmbedder()`.
- **Docs-backed rules.** Every audit rule and API call cites the official doc it follows (`docs` on the rule, a URL
  comment on the connector). No invented endpoints, fields or flags.
- **Stable ids.** A rule id (`title.duplicate`) never changes once released; finding ids are `ruleId:fingerprint`.
- **No secrets.** Keys only via env vars. Never commit `.env`, credential JSON files or real Search Console exports.
  Fixtures are synthetic.
- **Polite by default.** Don't raise the default crawl rate or page limits, and never add Google SERP or autocomplete
  scraping.
- **Side effects need an explicit step.** Anything that sends data out (IndexNow, GitHub issues, paid APIs) is a
  dry-run or refused unless the user passes a flag (`--submit`, `--yes`, `--paid`) or `confirm: true`.
- **Shared contract.** `src/types.ts` changes go in their own PR first.

## Layout
| Path | What |
|---|---|
| `src/core/` | config, polite HTTP client, cache, errors, URL helpers |
| `src/crawler/`, `src/audit/`, `src/report/` | crawler, audit rules, report rendering |
| `src/connectors/`, `src/keywords/` | Search Console, PageSpeed, CrUX, Bing, IndexNow, Wikimedia; keyword clustering |
| `src/cli/` | `seo-agent` CLI; `ops.ts` holds the operations the CLI and the MCP server share, `store.ts` the artifacts on disk |
| `src/mcp/` | MCP server (`server.ts`) and zod schemas (`schemas.ts`) |
| `src/issues/` | GitHub issue drafts and creation via `gh` |
| `skills/`, `.claude-plugin/`, `.mcp.json` | Claude Code plugin |
| `scripts/` | `release.mjs`, `gen-mcp-docs.mjs` |

## Adding an audit rule
1. Add the fixture case to `test/fixtures/site` and a row to its README.
2. Implement the rule in `src/audit/rules/<area>.ts`, register it in `rules/index.ts`.
3. Test both the positive case and the healthy pages (no false positive).

## Adding or changing an MCP tool
1. Register it in `src/mcp/server.ts` with `inputSchema` and `outputSchema` as `z.object(...)`, a description that
   says when to use it, and `annotations` (`readOnlyHint`, `openWorldHint`).
2. Keep outputs small (Claude Code warns above 10,000 tokens per tool result): cap lists and point to files on disk.
3. Add a test in `test/mcp/server.test.ts`, then regenerate the docs:
   `npm run build && node scripts/gen-mcp-docs.mjs`.

## Release
The plugin installs from the `release` branch, which carries the built `dist/` (Claude Code runs no build step when
it installs a plugin). `main` stays source-only.

1. Bump `version` in `package.json`, `src/core/version.ts` and `.claude-plugin/plugin.json` (a test checks they match;
   the release script refuses a mismatch). Update `package-lock.json` with `npm install`.
2. `npm test && npm run build`, and commit to `main`.
3. On a clean checkout of `main`: `node scripts/release.mjs`. It builds, then commits `dist/`, the plugin files,
   `package.json` and `package-lock.json` (without devDependencies) to the local `release` branch, through a temporary
   git worktree. It **never pushes**.
4. Review with `git log -1 --stat release`, check the plugin with `claude plugin validate`, then push:
   `git push origin release`.
5. Tag `vX.Y.Z` on `main`.
