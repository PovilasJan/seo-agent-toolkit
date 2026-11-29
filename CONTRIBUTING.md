# Contributing

## Setup
```
npm ci
npm test        # typecheck + lint + unit tests (offline)
npm run build   # emits dist/
```
`npm test && npm run build` is the merge gate. It runs locally; CI is optional.

## Rules
- **No network in tests.** Tests use the local fixture site (`test/helpers/fixture-server.ts`) or inject a fake `fetch`
  through `deps`. `test/helpers/no-network.ts` blocks anything but loopback.
- **Docs-backed rules.** Every audit rule and API call cites the official doc it follows (`docs` on the rule, a URL comment on the connector).
- **Stable ids.** A rule id (`title.duplicate`) never changes once released; finding ids are `ruleId:fingerprint`.
- **No secrets.** Keys only via env vars. Never commit `.env`, credentials JSON or real Search Console exports. Fixtures are synthetic.
- **Polite by default.** Don't raise default crawl rate or page limits; never add Google SERP or autocomplete scraping.
- **Shared contract.** `src/types.ts` changes go in their own PR first.

## Adding an audit rule
1. Add the fixture case to `test/fixtures/site` and a row to its README.
2. Implement the rule in `src/audit/rules/<area>.ts`, register it in `rules/index.ts`.
3. Test both the positive case and the healthy pages (no false positive).

## Release checklist
1. Bump `version` in `package.json`, `src/core/version.ts` and `.claude-plugin/plugin.json` (a test checks they match).
2. `npm test && npm run build`.
3. Update the `release` branch with the built `dist/` (the plugin installs from it; see notes/10-architecture.md).
4. Tag `vX.Y.Z`; publish to npm if the npm channel is enabled.
